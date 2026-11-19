//! Reinicio por la fuerza del servicio (`service restart --force`).
//!
//! Es el camino de último recurso cuando el servicio no responde y no puede drenar: se localiza su
//! proceso, se comprueba que de verdad es un `service run`, se le pide terminar (SIGTERM, que cierra
//! las sesiones de forma ordenada) y, si no sale a tiempo, se mata (SIGKILL). Después se relanza.
//!
//! El pid sale del archivo `service.pid` que escribe el servicio al arrancar o, si no existe (servicio
//! antiguo), de `status`. Nunca se envía una señal a un pid sin comprobar antes `/proc/<pid>/cmdline`.

use super::service_restart::{pid_alive, process_start, same_process_alive};
use super::{Result, call_at, ensure_at};
use serde_json::{Value, json};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::Path;
use std::time::{Duration, Instant};

/// Archivo con el pid del servicio, dentro de su directorio.
pub(super) const PID_FILE: &str = "service.pid";
/// Cuánto se espera tras SIGTERM antes de pasar a SIGKILL.
pub(super) const TERM_GRACE: Duration = Duration::from_secs(15);
/// Cuánto se espera a que el proceso desaparezca tras SIGKILL.
const KILL_GRACE: Duration = Duration::from_secs(5);
/// Plazo para que `status` responda al buscar el pid de un servicio sin archivo de pid.
const STATUS_PROBE: Duration = Duration::from_secs(3);
/// Cada cuánto se comprueba si el proceso ya terminó.
const POLL: Duration = Duration::from_millis(100);

/// Escribe el pid del proceso actual en `dir` (lo llama el servicio al arrancar).
///
/// @throws si no se puede escribir el archivo.
pub(super) fn write_pidfile(dir: &Path) -> Result<()> {
    let mut file = OpenOptions::new().create(true).truncate(true).write(true).mode(0o600).open(dir.join(PID_FILE)).map_err(|e| e.to_string())?;
    writeln!(file, "{}", std::process::id()).map_err(|e| e.to_string())
}

/// Borra el archivo de pid (al cerrar el servicio); un fallo no importa.
pub(super) fn remove_pidfile(dir: &Path) {
    let _ = fs::remove_file(dir.join(PID_FILE));
}

/// `true` si el `cmdline` (argumentos separados por NUL) es el de un `service run`.
fn is_service_cmdline(cmdline: &[u8]) -> bool {
    let args: Vec<&[u8]> = cmdline.split(|b| *b == 0).filter(|a| !a.is_empty()).collect();
    args.windows(2).any(|pair| pair[0] == b"service" && pair[1] == b"run")
}

/// `true` si `pid` es un proceso `service run` vivo.
fn is_service_process(pid: i64) -> bool {
    pid_alive(pid) && fs::read(format!("/proc/{pid}/cmdline")).is_ok_and(|cmdline| is_service_cmdline(&cmdline))
}

/// Pid escrito en `service.pid`, si existe y es legible.
fn pidfile_pid(dir: &Path) -> Option<i64> {
    fs::read_to_string(dir.join(PID_FILE)).ok()?.trim().parse().ok()
}

/// El servicio anterior de `dir` murió sin cerrarse: dejó su `service.pid` (un cierre limpio lo borra) y
/// ese proceso ya no es un `service run` vivo.
///
/// Es la prueba de que el servicio cayó de verdad, a diferencia de una conexión que falla por lentitud.
pub(super) fn previous_run_crashed(dir: &Path) -> bool {
    pidfile_pid(dir).is_some_and(|pid| !is_service_process(pid))
}

/// Pid según `status`, con plazo: un servicio colgado puede no contestar nunca.
fn status_pid(dir: &Path) -> Option<i64> {
    let (tx, rx) = std::sync::mpsc::channel();
    let dir = dir.to_path_buf();
    std::thread::spawn(move || {
        let _ = tx.send(call_at(&dir, "status", json!({})).ok().and_then(|status| status["pid"].as_i64()));
    });
    rx.recv_timeout(STATUS_PROBE).ok().flatten()
}

/// Pid del servicio de `dir` verificado como `service run`; `None` si no hay ninguno vivo.
fn find_service(dir: &Path) -> Option<i64> {
    pidfile_pid(dir).filter(|pid| is_service_process(*pid)).or_else(|| status_pid(dir).filter(|pid| is_service_process(*pid)))
}

/// Espera a que `pid` (arrancado en `start`) desaparezca durante `grace`.
fn wait_gone(pid: i64, start: Option<u64>, grace: Duration) -> bool {
    let deadline = Instant::now() + grace;
    while same_process_alive(pid, start) {
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(POLL);
    }
    true
}

/// Envía `signal` a `pid`.
fn send(pid: i64, signal: libc::c_int) {
    if let Ok(raw) = i32::try_from(pid) {
        // SAFETY: `pid` se verificó como el servicio justo antes; kill no toca memoria propia.
        unsafe { libc::kill(raw, signal) };
    }
}

/// Termina `pid`: SIGTERM, y SIGKILL si sigue vivo pasado `term_grace`.
///
/// @returns `true` si hubo que usar SIGKILL.
/// @throws si el proceso sigue vivo tras SIGKILL y `kill_grace`.
fn terminate(pid: i64, term_grace: Duration, kill_grace: Duration) -> Result<bool> {
    let start = process_start(pid);
    send(pid, libc::SIGTERM);
    if wait_gone(pid, start, term_grace) {
        return Ok(false);
    }
    send(pid, libc::SIGKILL);
    if wait_gone(pid, start, kill_grace) {
        Ok(true)
    } else {
        Err(format!("el servicio {pid} no terminó ni con SIGKILL"))
    }
}

/// Mata el servicio de `dir` (si hay uno) y lo vuelve a lanzar.
///
/// Corta los turnos en curso: solo es el camino de último recurso cuando `drain` no es posible.
///
/// @param term_grace espera tras SIGTERM antes de SIGKILL (tope `TERM_GRACE`).
/// @returns `{forced, old_pid, killed, pid, instance}`.
/// @throws si el proceso no muere o el servicio nuevo no responde.
pub(super) fn force_restart(dir: &Path, term_grace: Duration) -> Result<Value> {
    let old_pid = find_service(dir);
    let killed = match old_pid {
        Some(pid) => terminate(pid, term_grace.min(TERM_GRACE), KILL_GRACE)?,
        None => false,
    };
    ensure_at(dir)?;
    let after = call_at(dir, "status", json!({}))?;
    Ok(json!({"forced": true, "old_pid": old_pid, "killed": killed, "pid": after["pid"], "instance": after["instance"]}))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("service-force-{tag}-{}", crate::missions::id().unwrap()));
        fs::create_dir(&dir).unwrap();
        dir
    }

    #[test]
    fn only_a_service_run_cmdline_counts_as_the_service() {
        assert!(is_service_cmdline(b"/home/u/.local/bin/agent-claude\0service\0run\0"));
        assert!(is_service_cmdline(b"agent-claude\0service\0run\0--safe\0"));
        assert!(!is_service_cmdline(b"agent-claude\0bridge\0"));
        assert!(!is_service_cmdline(b"agent-claude\0service\0status\0"));
        assert!(!is_service_cmdline(b"sleep\0infinity\0"));
        assert!(!is_service_cmdline(b""));
    }

    #[test]
    fn the_pidfile_round_trips_and_is_removed() {
        let dir = temp_dir("pidfile");
        assert_eq!(pidfile_pid(&dir), None);
        write_pidfile(&dir).unwrap();
        assert_eq!(pidfile_pid(&dir), Some(i64::from(std::process::id())));
        remove_pidfile(&dir);
        assert_eq!(pidfile_pid(&dir), None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_pid_that_is_not_a_service_run_is_never_signalled() {
        let me = i64::from(std::process::id());
        assert!(!is_service_process(me), "el binario de pruebas no es un service run");
        let dir = temp_dir("not-service");
        fs::write(dir.join(PID_FILE), format!("{me}\n")).unwrap();
        assert_eq!(pidfile_pid(&dir).filter(|pid| is_service_process(*pid)), None);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_a_leftover_pidfile_of_a_dead_service_proves_a_crash() {
        let dir = temp_dir("crash");
        assert!(!previous_run_crashed(&dir), "sin pidfile no hubo caída (primer arranque o cierre limpio)");
        fs::write(dir.join(PID_FILE), "4000000\n").unwrap();
        assert!(previous_run_crashed(&dir), "pidfile de un proceso que ya no existe");
        let me = i64::from(std::process::id());
        fs::write(dir.join(PID_FILE), format!("{me}\n")).unwrap();
        assert!(previous_run_crashed(&dir), "ese pid existe pero no es un service run");
        remove_pidfile(&dir);
        assert!(!previous_run_crashed(&dir));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn terminate_ends_a_cooperative_process_with_sigterm_only() {
        let mut child = Command::new("sleep").arg("60").stdout(Stdio::null()).spawn().unwrap();
        let pid = i64::from(child.id());
        let reaper = std::thread::spawn(move || child.wait());
        assert!(!terminate(pid, Duration::from_secs(5), Duration::from_secs(2)).unwrap(), "no hizo falta SIGKILL");
        reaper.join().unwrap().unwrap();
    }

    #[test]
    fn terminate_escalates_to_sigkill_when_sigterm_is_ignored() {
        let mut child = Command::new("sh").args(["-c", "trap '' TERM; while :; do sleep 1; done"]).stdout(Stdio::null()).spawn().unwrap();
        let pid = i64::from(child.id());
        let reaper = std::thread::spawn(move || child.wait());
        std::thread::sleep(Duration::from_millis(300));
        assert!(terminate(pid, Duration::from_millis(600), Duration::from_secs(3)).unwrap(), "con SIGTERM ignorado se escala a SIGKILL");
        reaper.join().unwrap().unwrap();
    }
}
