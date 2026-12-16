//! Terminal de la persona: ejecuta un comando en la carpeta del proyecto, sin pasar por el agente.
//!
//! En Linux corre `bash -lc` en `cwd`. En Windows nativo usa PowerShell (`pwsh` o `powershell.exe`);
//! con el modo WSL lo lanza dentro de la distro configurada.
//! No es un PTY: un disparo, salida acotada, cancelable. Así se puede correr lo que el modo de
//! permisos del agente no deja pasar.

use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::sync::oneshot;
use ts_rs::TS;

use super::{CmdResult, CoreState, require};
use crate::error::CallError;
use crate::transport::wsl::WslConfig;

const COMMAND_MAX: usize = 32_768;
const OUTPUT_MAX: usize = 512 * 1024;
const JOB_MAX: usize = 128;
const PATH_MAX: usize = 4096;
const RUN_TIMEOUT: Duration = Duration::from_secs(300);
/// Evita que Windows abra una consola al lanzar un proceso hijo.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Intérpretes de Windows nativo, por orden de preferencia.
#[cfg(windows)]
const POWERSHELL_CANDIDATES: [&str; 2] = ["pwsh.exe", "powershell.exe"];

/// Resultado de un disparo (también si se canceló o se agotó el plazo).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ShellResult {
    pub job: String,
    pub cwd: String,
    pub command: String,
    pub stdout: String,
    pub stderr: String,
    pub exit_code: Option<i32>,
    pub canceled: bool,
    pub timed_out: bool,
    pub truncated: bool,
    pub duration_ms: u64,
}

/// Un comando en curso: cancelarlo envía al receptor y mata el proceso.
struct Running {
    job: String,
    tx: oneshot::Sender<()>,
}

/// Como mucho un comando a la vez: el siguiente cancela al anterior.
#[derive(Default)]
pub struct ShellHub {
    current: Mutex<Option<Running>>,
}

impl ShellHub {
    /// Registra `job` y devuelve el receptor que se dispara al cancelar.
    ///
    /// Si ya había otro, lo cancela.
    fn register(&self, job: String) -> oneshot::Receiver<()> {
        let (tx, rx) = oneshot::channel();
        if let Some(prev) = self.current.lock().unwrap_or_else(|e| e.into_inner()).replace(Running { job, tx }) {
            let _ = prev.tx.send(());
        }
        rx
    }

    /// Pide cancelar `job` si es el que está corriendo.
    ///
    /// @returns `true` si se envió la señal.
    pub fn cancel(&self, job: &str) -> bool {
        let mut slot = self.current.lock().unwrap_or_else(|e| e.into_inner());
        if slot.as_ref().is_some_and(|r| r.job == job) {
            if let Some(prev) = slot.take() {
                return prev.tx.send(()).is_ok();
            }
        }
        false
    }

    /// Olvida `job` al terminar (no mata: el proceso ya acabó).
    fn finish(&self, job: &str) {
        let mut slot = self.current.lock().unwrap_or_else(|e| e.into_inner());
        if slot.as_ref().is_some_and(|r| r.job == job) {
            slot.take();
        }
    }
}

/// Ejecuta `command` en `cwd` (carpeta del proyecto). `job` identifica el disparo para cancelarlo.
///
/// @throws `InvalidRequest` si faltan datos; `Unavailable` si no se pudo lanzar el proceso.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn shell_run(core: CoreState<'_>, cwd: String, command: String, job: Option<String>) -> CmdResult<ShellResult> {
    require(&cwd, "cwd", PATH_MAX)?;
    require(&command, "command", COMMAND_MAX)?;
    if cwd.contains('\0') || command.contains('\0') {
        return Err(CallError::invalid("cwd o command contienen NUL"));
    }
    let job = match job {
        Some(id) => {
            require(&id, "job", JOB_MAX)?;
            id
        }
        None => core.new_request_id(),
    };
    let wsl = {
        let config = core.config.lock().unwrap_or_else(|e| e.into_inner());
        config.wsl_mode.then(|| config.wsl.clone())
    };
    let cancel = core.shell.register(job.clone());
    let started = Instant::now();
    let outcome = run_command(&cwd, &command, wsl.as_ref(), cancel).await;
    core.shell.finish(&job);
    let duration_ms = started.elapsed().as_millis() as u64;
    match outcome {
        Ok(mut result) => {
            result.job = job;
            result.cwd = cwd;
            result.command = command;
            result.duration_ms = duration_ms;
            Ok(result)
        }
        Err(error) => Err(error),
    }
}

/// Cancela el disparo `job` si sigue en curso.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn shell_cancel(core: CoreState<'_>, job: String) -> CmdResult<bool> {
    require(&job, "job", JOB_MAX)?;
    Ok(core.shell.cancel(&job))
}

/// Lanza el proceso y espera salida, cancelación o plazo.
async fn run_command(cwd: &str, command: &str, wsl: Option<&WslConfig>, cancel: oneshot::Receiver<()>) -> CmdResult<ShellResult> {
    let mut child = spawn(cwd, command, wsl)?;
    let stdout = child.stdout.take().ok_or_else(|| CallError::unavailable("sin stdout"))?;
    let stderr = child.stderr.take().ok_or_else(|| CallError::unavailable("sin stderr"))?;
    let out_task = tokio::spawn(read_capped(stdout, OUTPUT_MAX));
    let err_task = tokio::spawn(read_capped(stderr, OUTPUT_MAX));
    tokio::pin!(cancel);
    let (canceled, timed_out) = tokio::select! {
        status = child.wait() => {
            let code = status.ok().and_then(|s| s.code());
            let (stdout, out_cut) = out_task.await.unwrap_or_else(|_| (String::new(), false));
            let (stderr, err_cut) = err_task.await.unwrap_or_else(|_| (String::new(), false));
            return Ok(empty_result().with_output(stdout, stderr, code, false, false, out_cut || err_cut));
        }
        Ok(()) = &mut cancel => (true, false),
        _ = tokio::time::sleep(RUN_TIMEOUT) => (false, true),
    };
    kill_tree(&mut child).await;
    let (stdout, out_cut) = out_task.await.unwrap_or_else(|_| (String::new(), false));
    let (stderr, err_cut) = err_task.await.unwrap_or_else(|_| (String::new(), false));
    Ok(empty_result().with_output(stdout, stderr, None, canceled, timed_out, out_cut || err_cut))
}

/// Lanza el comando según la plataforma: `bash -lc` en Linux, PowerShell en Windows nativo y la
/// distro de WSL en Windows con modo WSL (`wsl` es `Some`).
fn spawn(cwd: &str, command: &str, wsl: Option<&WslConfig>) -> Result<tokio::process::Child, CallError> {
    #[cfg(windows)]
    {
        match wsl {
            Some(wsl) => spawn_wsl(cwd, command, wsl),
            None => spawn_powershell(cwd, command),
        }
    }
    #[cfg(not(windows))]
    {
        let _ = wsl;
        spawn_local(cwd, command)
    }
}

/// Termina el proceso; en Windows también a sus descendientes (`taskkill /T`), porque matar solo
/// a PowerShell dejaría vivo lo que lanzó.
async fn kill_tree(child: &mut tokio::process::Child) {
    #[cfg(windows)]
    if let Some(pid) = child.id() {
        let mut taskkill = tokio::process::Command::new("taskkill.exe");
        taskkill.args(["/PID", &pid.to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(CREATE_NO_WINDOW);
        let _ = taskkill.status().await;
    }
    let _ = child.start_kill();
    let _ = child.wait().await;
}

/// Windows nativo: `pwsh` si existe y, si no, el PowerShell de Windows.
#[cfg(windows)]
fn spawn_powershell(cwd: &str, command: &str) -> Result<tokio::process::Child, CallError> {
    let path = std::path::Path::new(cwd);
    if !path.is_dir() {
        return Err(CallError::invalid(format!("cwd no es una carpeta: {cwd}")));
    }
    let mut last_error = None;
    for shell in POWERSHELL_CANDIDATES {
        let mut cmd = tokio::process::Command::new(shell);
        cmd.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command])
            .current_dir(path)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .creation_flags(CREATE_NO_WINDOW);
        match cmd.spawn() {
            Ok(child) => return Ok(child),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => last_error = Some(error),
            Err(error) => return Err(CallError::unavailable(format!("no se pudo lanzar {shell}: {error}"))),
        }
    }
    Err(CallError::unavailable(format!("no se encontró PowerShell: {}", last_error.map(|e| e.to_string()).unwrap_or_default())))
}

#[cfg(not(windows))]
fn spawn_local(cwd: &str, command: &str) -> Result<tokio::process::Child, CallError> {
    let path = std::path::Path::new(cwd);
    if !path.is_dir() {
        return Err(CallError::invalid(format!("cwd no es una carpeta: {cwd}")));
    }
    let mut cmd = tokio::process::Command::new("bash");
    cmd.arg("-lc")
        .arg(command)
        .current_dir(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(unix)]
    cmd.process_group(0);
    cmd.spawn().map_err(|e| CallError::unavailable(format!("no se pudo lanzar bash: {e}")))
}

#[cfg(windows)]
fn spawn_wsl(cwd: &str, command: &str, wsl: &WslConfig) -> Result<tokio::process::Child, CallError> {
    if !cwd.starts_with('/') {
        return Err(CallError::invalid("cwd debe ser una ruta absoluta de Linux"));
    }
    let mut cmd = tokio::process::Command::new("wsl.exe");
    if let Some(distro) = wsl.distro.as_deref().filter(|d| !d.is_empty()) {
        if distro.starts_with('-') || distro.contains('\0') {
            return Err(CallError::invalid("nombre de distro inválido"));
        }
        cmd.args(["-d", distro]);
    }
    let script = format!("cd -- {} && {}", bash_single_quote(cwd), command);
    cmd.args(["--exec", "/bin/bash", "-lc", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(CREATE_NO_WINDOW);
    cmd.spawn().map_err(|e| CallError::unavailable(format!("no se pudo lanzar wsl.exe: {e}")))
}

/// Entrecomillado seguro para `bash` (ruta con espacios o comillas).
pub(crate) fn bash_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn empty_result() -> ShellResult {
    ShellResult {
        job: String::new(),
        cwd: String::new(),
        command: String::new(),
        stdout: String::new(),
        stderr: String::new(),
        exit_code: None,
        canceled: false,
        timed_out: false,
        truncated: false,
        duration_ms: 0,
    }
}

impl ShellResult {
    fn with_output(mut self, stdout: String, stderr: String, exit_code: Option<i32>, canceled: bool, timed_out: bool, truncated: bool) -> Self {
        self.stdout = stdout;
        self.stderr = stderr;
        self.exit_code = exit_code;
        self.canceled = canceled;
        self.timed_out = timed_out;
        self.truncated = truncated;
        self
    }
}

/// Lee hasta `limit` bytes y sigue drenando el resto para no bloquear al hijo.
pub(crate) async fn read_capped(mut reader: impl AsyncRead + Unpin, limit: usize) -> (String, bool) {
    let mut kept = Vec::new();
    let mut buf = [0u8; 8192];
    let mut truncated = false;
    loop {
        let n = match reader.read(&mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(n) => n,
        };
        if kept.len() < limit {
            let room = limit - kept.len();
            kept.extend_from_slice(&buf[..n.min(room)]);
            if n > room {
                truncated = true;
            }
        } else {
            truncated = true;
        }
    }
    (String::from_utf8_lossy(&kept).into_owned(), truncated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entrecomilla_rutas_con_espacios_y_comillas() {
        assert_eq!(bash_single_quote("/home/u/proj"), "'/home/u/proj'");
        assert_eq!(bash_single_quote("/tmp/a b"), "'/tmp/a b'");
        assert_eq!(bash_single_quote("/tmp/o's"), "'/tmp/o'\\''s'");
    }

    #[test]
    fn cancelar_un_job_ajeno_no_toca_el_actual() {
        let hub = ShellHub::default();
        let _rx = hub.register("a".into());
        assert!(!hub.cancel("b"));
        assert!(hub.cancel("a"));
        assert!(!hub.cancel("a"));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn echo_en_carpeta_temporal() {
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().to_str().unwrap().to_owned();
        let (_keep, rx) = oneshot::channel();
        let result = run_command(&cwd, "printf 'hola\\n'", None, rx).await.unwrap();
        assert_eq!(result.stdout, "hola\n");
        assert_eq!(result.exit_code, Some(0));
        assert!(!result.canceled && !result.timed_out && !result.truncated);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn comando_fallido_conserva_codigo_y_stderr() {
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().to_str().unwrap().to_owned();
        let (_keep, rx) = oneshot::channel();
        let result = run_command(&cwd, "printf 'boom' >&2; exit 7", None, rx).await.unwrap();
        assert_eq!(result.exit_code, Some(7));
        assert!(result.stderr.contains("boom"), "{}", result.stderr);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn cwd_inexistente_se_rechaza() {
        let (_keep, rx) = oneshot::channel();
        let err = run_command("/no/existe/esta/carpeta", "true", None, rx).await.unwrap_err();
        assert!(matches!(err, CallError::InvalidRequest { .. }), "{err}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn cancelar_mata_el_proceso() {
        let dir = tempfile::tempdir().unwrap();
        let cwd = dir.path().to_str().unwrap().to_owned();
        let (tx, rx) = oneshot::channel();
        let run = run_command(&cwd, "sleep 20", None, rx);
        tokio::pin!(run);
        tokio::time::sleep(Duration::from_millis(80)).await;
        let _ = tx.send(());
        let result = run.await.unwrap();
        assert!(result.canceled, "{result:?}");
        assert!(result.exit_code.is_none());
        assert!(result.duration_ms < 5_000, "{}", result.duration_ms);
    }
}
