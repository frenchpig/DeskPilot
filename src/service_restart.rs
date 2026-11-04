//! Reinicio gracioso del servicio (`service restart --graceful`) y ruta estable de su binario.
//!
//! El servicio vivo lleva el drenaje (`drain`); este módulo contiene lo que lo rodea: el plazo, la CLI
//! que lo orquesta fuera del árbol del servicio y la resolución de la ruta desde la que se relanza.
use super::{Result, TICK, call_at, directory, ensure_at};
use serde_json::{Value, json};
use std::ffi::OsString;
use std::fs::{self, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Plazo por defecto que se concede a los turnos en curso antes de cerrar igualmente.
pub(super) const DEFAULT_DRAIN_TIMEOUT: Duration = Duration::from_secs(60);
/// Tope del plazo de drenaje que acepta el servicio.
const MAX_DRAIN_TIMEOUT: Duration = Duration::from_secs(24 * 60 * 60);
/// Margen tras vencer el drenaje para que el servicio guarde y salga antes de darlo por colgado.
const EXIT_SLACK: Duration = Duration::from_secs(30);
/// Intervalo de sondeo del servicio mientras drena.
const POLL: Duration = Duration::from_millis(500);
/// Intervalo con el que el cliente relee el registro del proceso de reinicio.
const TAIL_POLL: Duration = Duration::from_millis(200);
/// Variable con la ruta del binario desde el que se lanza el servicio (anula la autodetección).
pub(super) const ENV_BIN: &str = "AGENT_TEAM_SERVICE_BIN";
/// Marca al proceso de reinicio ya separado de la sesión del cliente.
const ENV_CHILD: &str = "AGENT_TEAM_RESTART_CHILD";
/// Registro del reinicio, dentro del directorio del servicio.
const LOG_FILE: &str = "restart.log";
/// Prefijo de las líneas de progreso; la última línea del registro (sin prefijo) es el resultado.
const PROGRESS: &str = "· ";
/// Sufijo que Linux añade a `/proc/<pid>/exe` cuando el binario fue borrado o reemplazado.
const DELETED_SUFFIX: &[u8] = b" (deleted)";
const USAGE: &str = "uso: service restart --graceful [--timeout SEGUNDOS]";

/// Plazo de un drenaje en curso.
pub(super) struct Drain {
    deadline: Instant,
}

impl Drain {
    /// Drenaje que vence `timeout` después de `now`.
    pub(super) fn start(now: Instant, timeout: Duration) -> Self {
        Self { deadline: now + timeout }
    }

    /// Acorta el plazo si `timeout` vence antes que el actual; nunca lo alarga.
    pub(super) fn shorten(&mut self, now: Instant, timeout: Duration) {
        self.deadline = self.deadline.min(now + timeout);
    }

    /// Tiempo que queda hasta el vencimiento.
    pub(super) fn remaining(&self, now: Instant) -> Duration {
        self.deadline.saturating_duration_since(now)
    }

    /// `true` cuando ya no hay trabajo en curso o venció el plazo.
    pub(super) fn finished(&self, busy: usize, now: Instant) -> bool {
        busy == 0 || now >= self.deadline
    }
}

/// Plazo pedido en `params.timeout_s` (por defecto `DEFAULT_DRAIN_TIMEOUT`).
///
/// @throws si no es un entero entre 0 y el tope.
pub(super) fn drain_timeout(params: &Value) -> Result<Duration> {
    let Some(value) = params.get("timeout_s").filter(|v| !v.is_null()) else {
        return Ok(DEFAULT_DRAIN_TIMEOUT);
    };
    let seconds = value.as_u64().ok_or("timeout_s debe ser un entero de segundos")?;
    let timeout = Duration::from_secs(seconds);
    if timeout > MAX_DRAIN_TIMEOUT {
        return Err(format!("timeout_s supera el máximo de {} s", MAX_DRAIN_TIMEOUT.as_secs()));
    }
    Ok(timeout)
}

/// Ruta desde la que relanzar el servicio.
///
/// Prioridad: `AGENT_TEAM_SERVICE_BIN`; si no, el ejecutable actual. Un proceso vivo cuyo binario fue
/// reemplazado ve su ejecutable como «ruta (deleted)»: se quita el sufijo para usar la ruta instalada.
///
/// @throws si la ruta resultante no existe como archivo.
pub(super) fn service_binary() -> Result<PathBuf> {
    if let Some(path) = std::env::var_os(ENV_BIN).filter(|v| !v.is_empty()) {
        let path = PathBuf::from(path);
        return if path.is_file() { Ok(path) } else { Err(format!("{ENV_BIN} no apunta a un archivo: {}", path.display())) };
    }
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let path = if exe.is_file() { exe } else { strip_deleted(&exe) };
    if path.is_file() {
        Ok(path)
    } else {
        Err(format!("el binario {} ya no existe; reinstálalo o define {ENV_BIN}", path.display()))
    }
}

/// Quita el sufijo « (deleted)» de una ruta de ejecutable; las demás quedan igual.
pub(super) fn strip_deleted(path: &Path) -> PathBuf {
    match path.as_os_str().as_bytes().strip_suffix(DELETED_SUFFIX) {
        Some(bytes) => PathBuf::from(OsString::from_vec(bytes.to_vec())),
        None => path.to_path_buf(),
    }
}

/// `true` si el binario de este proceso fue borrado o reemplazado desde que arrancó (solo Linux).
pub(super) fn exe_replaced() -> bool {
    fs::read_link("/proc/self/exe").is_ok_and(|exe| strip_deleted(&exe) != exe && !exe.exists())
}

/// Hace que `command` arranque en una sesión propia, sin el terminal ni el árbol del cliente.
pub(super) fn detach_session(command: &mut Command) {
    // SAFETY: setsid es una syscall; el hijo no conserva el terminal del cliente.
    unsafe {
        command.pre_exec(|| if libc::setsid() < 0 { Err(std::io::Error::last_os_error()) } else { Ok(()) });
    }
}

/// Lee `--graceful` y `--timeout` de `service restart ...`.
///
/// @throws si falta `--graceful`, sobra un argumento o el plazo no es un entero de segundos.
fn parse_restart(args: &[String]) -> Result<Duration> {
    let (mut graceful, mut timeout) = (false, DEFAULT_DRAIN_TIMEOUT);
    let mut rest = args.iter().skip(2);
    while let Some(arg) = rest.next() {
        match arg.as_str() {
            "--graceful" => graceful = true,
            "--timeout" => {
                let seconds = rest.next().and_then(|v| v.parse::<u64>().ok()).ok_or(USAGE)?;
                timeout = Duration::from_secs(seconds);
            }
            _ => return Err(USAGE.into()),
        }
    }
    if !graceful {
        return Err(USAGE.into());
    }
    drain_timeout(&json!({"timeout_s": timeout.as_secs()}))
}

/// Verbo `service restart --graceful`.
///
/// El cliente se separa en un proceso propio (`setsid`) que hace el trabajo y escribe `restart.log`;
/// así el reinicio sobrevive aunque el cliente sea hijo del servicio que muere. El cliente muestra el
/// progreso y devuelve el resultado.
///
/// @throws si los argumentos son inválidos, el drenaje no termina o el servicio nuevo no responde.
pub(super) fn restart_cli(args: &[String]) -> Result<Value> {
    let timeout = parse_restart(args)?;
    let dir = directory()?;
    if std::env::var_os(ENV_CHILD).is_some() {
        return graceful_restart(&dir, timeout);
    }
    run_detached(&dir, args)
}

/// Lanza el proceso separado y relaya su progreso hasta que termina.
fn run_detached(dir: &Path, args: &[String]) -> Result<Value> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    let path = dir.join(LOG_FILE);
    let log = OpenOptions::new().create(true).truncate(true).write(true).mode(0o600).open(&path).map_err(|e| e.to_string())?;
    let mut command = Command::new(service_binary()?);
    command
        .args(args)
        .env(ENV_CHILD, "1")
        .env("AGENT_TEAM_SERVICE_DIR", dir)
        .stdin(Stdio::null())
        .stdout(log.try_clone().map_err(|e| e.to_string())?)
        .stderr(log);
    detach_session(&mut command);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let mut tail = Tail::open(&path)?;
    let status = loop {
        let exited = child.try_wait().map_err(|e| e.to_string())?;
        tail.print_progress()?;
        if let Some(status) = exited {
            break status;
        }
        std::thread::sleep(TAIL_POLL);
    };
    tail.print_progress()?;
    let last = tail.last_result().ok_or("el reinicio terminó sin resultado; consulta restart.log")?;
    if status.success() { serde_json::from_str(&last).map_err(|e| e.to_string()) } else { Err(last) }
}

/// Lector incremental del registro del reinicio.
struct Tail {
    file: fs::File,
    offset: u64,
    pending: String,
    last: Option<String>,
}

impl Tail {
    fn open(path: &Path) -> Result<Self> {
        Ok(Self { file: fs::File::open(path).map_err(|e| e.to_string())?, offset: 0, pending: String::new(), last: None })
    }

    /// Imprime las líneas de progreso nuevas y recuerda la última que no lo es (el resultado).
    fn print_progress(&mut self) -> Result<()> {
        self.file.seek(SeekFrom::Start(self.offset)).map_err(|e| e.to_string())?;
        let mut chunk = String::new();
        self.file.read_to_string(&mut chunk).map_err(|e| e.to_string())?;
        self.offset += chunk.len() as u64;
        self.pending.push_str(&chunk);
        while let Some(end) = self.pending.find('\n') {
            let line: String = self.pending.drain(..=end).collect();
            let line = line.trim_end();
            if line.starts_with(PROGRESS) {
                eprintln!("{line}");
            } else if !line.is_empty() {
                self.last = Some(line.to_string());
            }
        }
        Ok(())
    }

    /// Última línea que no es progreso: el JSON de resultado o el mensaje de error.
    fn last_result(&self) -> Option<String> {
        self.last.clone()
    }
}

/// Emite una línea de progreso (a `restart.log` y, relayada, a la terminal del cliente).
fn progress(message: &str) {
    println!("{PROGRESS}{message}");
}

/// Cuerpo del reinicio: drena el servicio vivo, espera su salida y lo relanza desde la ruta instalada.
///
/// @throws si el servicio es anterior a `drain_v1`, no sale a tiempo o el nuevo no responde.
fn graceful_restart(dir: &Path, timeout: Duration) -> Result<Value> {
    let Ok(before) = call_at(dir, "status", json!({})) else {
        progress("el servicio no estaba activo; arrancando");
        ensure_at(dir)?;
        return Ok(json!({"restarted": false, "started": true, "status": call_at(dir, "status", json!({}))?}));
    };
    if !before["features"].as_array().is_some_and(|f| f.iter().any(|f| f == "drain_v1")) {
        return Err("el servicio en ejecución es anterior a drain_v1 y no puede drenar; usa `service stop` (cierra los agentes) y `service start`".into());
    }
    let old_pid = before["pid"].as_i64().ok_or("status sin pid")?;
    progress(&format!("drenando el servicio {old_pid} (hasta {} s)", timeout.as_secs()));
    let started = call_at(dir, "drain", json!({"timeout_s": timeout.as_secs()}))?;
    progress(&format!("{} turno(s) activo(s); nuevos mensajes se encolan", started["busy"]));
    wait_for_exit(dir, old_pid, timeout)?;
    let binary = service_binary()?;
    progress(&format!("servicio anterior detenido; arrancando {}", binary.display()));
    ensure_at(dir)?;
    let after = call_at(dir, "status", json!({}))?;
    if after["pid"].as_i64() == Some(old_pid) {
        return Err("el servicio sigue siendo el anterior".into());
    }
    progress(&format!("servicio {} listo", after["pid"]));
    Ok(json!({"restarted": true, "old_pid": old_pid, "pid": after["pid"], "instance": after["instance"], "features": after["features"]}))
}

/// Espera a que el proceso `pid` termine, informando de los turnos que quedan.
///
/// @throws si sigue vivo pasado el plazo del drenaje más el margen de salida.
fn wait_for_exit(dir: &Path, pid: i64, timeout: Duration) -> Result<()> {
    let deadline = Instant::now() + timeout + EXIT_SLACK;
    let mut last_busy = None;
    while pid_alive(pid) {
        if Instant::now() >= deadline {
            return Err(format!("el servicio {pid} no terminó a tiempo; sigue drenando (consulta `service status`)"));
        }
        if let Ok(status) = call_at(dir, "status", json!({})) {
            let busy = status["drain_busy"].as_u64();
            if busy != last_busy {
                last_busy = busy;
                progress(&format!("esperando {} turno(s)", busy.unwrap_or(0)));
            }
        }
        std::thread::sleep(POLL.max(TICK));
    }
    Ok(())
}

/// `true` si el proceso existe y no es un zombi.
fn pid_alive(pid: i64) -> bool {
    let Ok(raw) = i32::try_from(pid) else { return false };
    // SAFETY: señal 0 solo comprueba la existencia del proceso.
    let exists = unsafe { libc::kill(raw, 0) } == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM);
    exists && !is_zombie(pid)
}

/// Un proceso terminado que nadie ha recogido sigue en `/proc` con estado `Z`.
fn is_zombie(pid: i64) -> bool {
    fs::read_to_string(format!("/proc/{pid}/stat"))
        .ok()
        .and_then(|stat| stat.rsplit_once(')').and_then(|(_, rest)| rest.trim_start().chars().next()))
        .is_some_and(|state| state == 'Z')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| (*s).to_string()).collect()
    }

    #[test]
    fn strips_the_deleted_suffix_only_when_present() {
        assert_eq!(strip_deleted(Path::new("/home/u/.local/bin/agent (deleted)")), PathBuf::from("/home/u/.local/bin/agent"));
        assert_eq!(strip_deleted(Path::new("/usr/bin/agent")), PathBuf::from("/usr/bin/agent"));
    }

    #[test]
    fn service_binary_prefers_a_valid_env_and_rejects_a_missing_one() {
        let dir = std::env::temp_dir().join(format!("service-bin-{}", crate::missions::id().unwrap()));
        fs::create_dir(&dir).unwrap();
        let bin = dir.join("agent");
        fs::write(&bin, "").unwrap();
        // SAFETY: único test que toca esta variable.
        unsafe { std::env::set_var(ENV_BIN, &bin) };
        assert_eq!(service_binary().unwrap(), bin);
        unsafe { std::env::set_var(ENV_BIN, dir.join("no-existe")) };
        assert!(service_binary().is_err());
        unsafe { std::env::remove_var(ENV_BIN) };
        assert!(service_binary().unwrap().is_file(), "sin variable usa el ejecutable actual");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn drain_finishes_when_idle_or_when_the_timeout_expires_with_busy_turns() {
        let now = Instant::now();
        let mut drain = Drain::start(now, Duration::from_secs(60));
        assert!(drain.finished(0, now), "sin turnos activos termina enseguida");
        assert!(!drain.finished(2, now + Duration::from_secs(59)));
        assert!(drain.finished(2, now + Duration::from_secs(60)), "vence con turnos busy");
        drain.shorten(now, Duration::from_secs(5));
        assert_eq!(drain.remaining(now), Duration::from_secs(5));
        drain.shorten(now, Duration::from_secs(500));
        assert_eq!(drain.remaining(now), Duration::from_secs(5), "no se alarga");
    }

    #[test]
    fn drain_timeout_defaults_and_validates() {
        assert_eq!(drain_timeout(&json!({})).unwrap(), DEFAULT_DRAIN_TIMEOUT);
        assert_eq!(drain_timeout(&json!({"timeout_s": 5})).unwrap(), Duration::from_secs(5));
        assert!(drain_timeout(&json!({"timeout_s": "x"})).is_err());
        assert!(drain_timeout(&json!({"timeout_s": MAX_DRAIN_TIMEOUT.as_secs() + 1})).is_err());
    }

    #[test]
    fn restart_arguments_require_graceful_and_a_numeric_timeout() {
        assert_eq!(parse_restart(&args(&["service", "restart", "--graceful"])).unwrap(), DEFAULT_DRAIN_TIMEOUT);
        assert_eq!(parse_restart(&args(&["service", "restart", "--graceful", "--timeout", "7"])).unwrap(), Duration::from_secs(7));
        assert!(parse_restart(&args(&["service", "restart"])).is_err());
        assert!(parse_restart(&args(&["service", "restart", "--graceful", "--timeout"])).is_err());
        assert!(parse_restart(&args(&["service", "restart", "--graceful", "--timeout", "x"])).is_err());
        assert!(parse_restart(&args(&["service", "restart", "--graceful", "--otra"])).is_err());
    }

    #[test]
    fn dead_and_missing_pids_are_not_alive() {
        assert!(pid_alive(i64::from(std::process::id())));
        assert!(!pid_alive(i64::from(i32::MAX)));
    }
}
