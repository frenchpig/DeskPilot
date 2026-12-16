//! Agente principal de una pestaña: Claude Code, Codex o Cursor Agent.
//!
//! Cada backend lanza su CLI y traduce su protocolo al mismo `Event`, así el estado
//! y la interfaz no saben con quién hablan. `Backend` despacha las órdenes de la app.

use std::fs;
use std::io::{self, BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, ExitStatus, Stdio};
use std::sync::mpsc::{Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use base64::Engine;

use crate::attach::Attachment;
use crate::codex::CodexHost;
use crate::cursor::CursorHost;
use crate::event::Event;
use crate::host::{Host, HostConfig, HostMsg};
use crate::model::PermissionReply;

/// Subcarpeta del estado de la app donde se escriben los adjuntos que van por ruta, y cuánto se guardan.
const ATTACH_DIR: &str = "adjuntos";
const ATTACH_MAX_AGE: Duration = Duration::from_secs(24 * 3600);

pub use agent_team_core::agent::BackendKind;

/// Proceso del agente de una pestaña.
pub enum Backend {
    Claude(Host),
    Codex(CodexHost),
    Cursor(Box<CursorHost>),
}

impl Backend {
    /// Envía un mensaje de usuario, con imágenes si las hay.
    pub fn send_user(&mut self, text: &str, images: &[Attachment]) -> io::Result<()> {
        match self {
            Backend::Claude(h) if images.is_empty() => h.send_user(text),
            Backend::Claude(h) => h.send_user_with_images(text, images),
            Backend::Codex(h) => h.send_user(text, images),
            Backend::Cursor(h) => h.send_user(text, images),
        }
    }

    /// Estado de salida si el proceso del agente ya terminó, sin esperar.
    ///
    /// Cursor lanza un proceso por mensaje y no tiene uno permanente que vigilar: siempre `None`.
    pub fn poll_exit(&self) -> Option<ExitStatus> {
        match self {
            Backend::Claude(h) => h.poll_exit(),
            Backend::Codex(h) => h.poll_exit(),
            Backend::Cursor(_) => None,
        }
    }

    /// Interrumpe el turno en curso.
    pub fn interrupt(&mut self) -> io::Result<()> {
        match self {
            Backend::Claude(h) => h.interrupt(),
            Backend::Codex(h) => h.interrupt(),
            Backend::Cursor(h) => h.interrupt(),
        }
    }

    /// Cambia el modo de permisos (cada backend tiene los suyos).
    pub fn set_permission_mode(&mut self, mode: &str) -> io::Result<()> {
        match self {
            Backend::Claude(h) => h.set_permission_mode(mode),
            Backend::Codex(h) => h.set_permission_mode(mode),
            Backend::Cursor(h) => h.set_permission_mode(mode),
        }
    }

    /// Cambia el modelo; devuelve el id de la petición para reconocer su confirmación.
    pub fn set_model(&mut self, model: &str) -> io::Result<String> {
        match self {
            Backend::Claude(h) => h.set_model(model),
            Backend::Codex(h) => h.set_model(model),
            Backend::Cursor(h) => h.set_model(model),
        }
    }

    /// Responde una petición de permiso.
    pub fn answer_permission(&mut self, request_id: &str, reply: &PermissionReply, input: &serde_json::Value) -> io::Result<()> {
        match self {
            Backend::Claude(h) => h.answer_permission(request_id, reply, input),
            Backend::Codex(h) => h.answer_permission(request_id, reply),
            Backend::Cursor(_) => Err(io::Error::other("Cursor no pide permisos por turno")),
        }
    }

    /// Responde una pregunta del modelo.
    pub fn respond(&mut self, request_id: &str, response: serde_json::Value) -> io::Result<()> {
        match self {
            Backend::Claude(h) => h.respond(request_id, response),
            Backend::Codex(h) => h.respond(request_id, response),
            Backend::Cursor(h) => h.respond(request_id, response),
        }
    }

    /// Olvida la conversación del backend (Cursor: sin `--resume`; Claude/Codex: no-op aquí).
    pub fn clear_session(&mut self) -> io::Result<()> {
        match self {
            Backend::Cursor(h) => h.clear_session(),
            Backend::Claude(_) | Backend::Codex(_) => Ok(()),
        }
    }
}

/// Motivo por el que Cursor no se ofrece en Windows nativo (su CLI no tiene versión para Windows).
const CURSOR_UNSUPPORTED: &str = "Cursor no está disponible en Windows nativo: usa Claude o Codex, o el modo WSL";

/// Lanza el backend pedido.
///
/// @param kind CLI con que hablar.
/// @param cfg cómo lanzarlo (binario, modelo, modo, carpeta, sesión a retomar).
/// @returns el backend y el canal por el que llegan sus eventos.
/// @throws `io::Error` si el ejecutable no existe o no arranca, o `Unsupported` si se pide Cursor en Windows.
pub fn spawn(kind: BackendKind, cfg: &HostConfig) -> io::Result<(Backend, std::sync::mpsc::Receiver<HostMsg>)> {
    if cfg!(windows) && kind == BackendKind::Cursor {
        return Err(io::Error::new(io::ErrorKind::Unsupported, CURSOR_UNSUPPORTED));
    }
    Ok(match kind {
        BackendKind::Claude => {
            let (h, rx) = Host::spawn(cfg)?;
            (Backend::Claude(h), rx)
        }
        BackendKind::Codex => {
            let (h, rx) = CodexHost::spawn(cfg)?;
            (Backend::Codex(h), rx)
        }
        BackendKind::Cursor => {
            let (h, rx) = CursorHost::spawn(cfg);
            (Backend::Cursor(Box::new(h)), rx)
        }
    })
}

/// Reenvía cada línea de `stderr` como `HostMsg::Stderr` en un hilo propio.
pub fn forward_stderr(stderr: impl Read + Send + 'static, tx: Sender<HostMsg>) {
    forward_stderr_then(stderr, tx, None);
}

/// Como `forward_stderr`, avisando por `done` cuando el stderr se cierra (para que el motivo llegue antes que `Exited`).
///
/// @returns la última línea de stderr vista, que sigue disponible tras terminar el hilo.
pub fn forward_stderr_then(stderr: impl Read + Send + 'static, tx: Sender<HostMsg>, done: Option<Sender<()>>) -> StderrTail {
    let tail = StderrTail::default();
    let writer = tail.clone();
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            writer.remember(&line);
            if tx.send(HostMsg::Stderr(line)).is_err() {
                return;
            }
        }
        if let Some(done) = done {
            let _ = done.send(());
        }
    });
    tail
}

/// Caracteres que se conservan de la última línea de stderr para explicar un fin.
const STDERR_TAIL_CHARS: usize = 200;

/// Última línea no vacía del stderr de un hijo, compartida entre el hilo lector y quien informa del fin.
#[derive(Clone, Default)]
pub struct StderrTail(Arc<Mutex<String>>);

impl StderrTail {
    /// Recuerda `line` si no está vacía, recortada a `STDERR_TAIL_CHARS`.
    fn remember(&self, line: &str) {
        let line = line.trim();
        if line.is_empty() { return; }
        let mut last = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        *last = line.chars().take(STDERR_TAIL_CHARS).collect();
    }

    /// Última línea no vacía recibida, si hubo alguna.
    pub fn last(&self) -> Option<String> {
        let last = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        (!last.is_empty()).then(|| last.clone())
    }
}

/// Espera, tras el cierre del stdout, a que el hijo se recoja para conocer su código o señal.
const EXIT_STATUS_WAIT: Duration = Duration::from_secs(1);

/// Cuánto se espera el final del stderr tras cerrarse el stdout del hijo.
const STDERR_GRACE: Duration = Duration::from_millis(500);

/// Prepara el aviso de fin que el hilo lector de stdout envía al cerrarse este.
///
/// Espera el stderr para que el motivo llegue antes que el aviso, pero no para siempre: un nieto que
/// herede el stderr lo mantendría abierto. Luego recoge el código o la señal del hijo.
///
/// @param child proceso cuyo fin se informa.
/// @param tail última línea de su stderr (la que devuelve `forward_stderr_then`).
/// @param err_done aviso de que el stderr se cerró.
/// @returns cierre que produce el `HostMsg::Exited` completo.
pub fn exit_reporter(child: &ChildProc, tail: StderrTail, err_done: Receiver<()>) -> impl FnOnce() -> HostMsg + Send + 'static {
    let watch = child.watch();
    move || {
        let _ = err_done.recv_timeout(STDERR_GRACE);
        exit_info(watch.wait_exit(EXIT_STATUS_WAIT), &tail)
    }
}

/// Traduce un estado de salida (si lo hay) a `HostMsg::Exited`.
pub fn exit_info(status: Option<ExitStatus>, tail: &StderrTail) -> HostMsg {
    HostMsg::Exited { code: status.and_then(|s| s.code()), signal: status.and_then(exit_signal), stderr_tail: tail.last() }
}

/// Señal que mató al proceso: solo existe en Unix; en Windows siempre `None`.
#[cfg(unix)]
pub fn exit_signal(status: ExitStatus) -> Option<i32> {
    use std::os::unix::process::ExitStatusExt;
    status.signal()
}

/// Señal que mató al proceso: solo existe en Unix; en Windows siempre `None`.
#[cfg(not(unix))]
pub fn exit_signal(_status: ExitStatus) -> Option<i32> {
    None
}

/// Acceso compartido al proceso hijo para que el hilo lector pueda conocer cómo terminó.
#[derive(Clone)]
pub struct ChildWatch(Arc<Mutex<Child>>);

impl ChildWatch {
    /// Estado de salida si el proceso ya terminó, sin esperar.
    pub fn poll_exit(&self) -> Option<ExitStatus> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).try_wait().ok().flatten()
    }

    /// Espera hasta `timeout` a que el proceso termine; `None` si sigue vivo o no se pudo recoger.
    pub fn wait_exit(&self, timeout: Duration) -> Option<ExitStatus> {
        let deadline = Instant::now() + timeout;
        loop {
            if let Some(status) = self.poll_exit() { return Some(status); }
            if Instant::now() >= deadline { return None; }
            thread::sleep(Duration::from_millis(10));
        }
    }
}

/// Proceso hijo de una sesión; al soltarlo se mata y se recoge para no dejar huérfanos.
pub struct ChildProc {
    child: Arc<Mutex<Child>>,
    /// El hijo lidera su propio grupo de procesos y este se mata entero.
    #[cfg(unix)]
    group: bool,
    /// Job Object que contiene al hijo y a sus descendientes; al soltarlo mueren todos.
    #[cfg(windows)]
    job: Option<agent_team_platform::job::Job>,
    /// Sesión del servicio a la que sirve, solo para el registro de ciclo de vida.
    session: Option<String>,
}

impl ChildProc {
    /// Vigilante que comparte el proceso con el hilo lector.
    pub fn watch(&self) -> ChildWatch {
        ChildWatch(Arc::clone(&self.child))
    }

    /// Estado de salida si el proceso ya terminó, sin esperar.
    pub fn poll_exit(&self) -> Option<ExitStatus> {
        self.watch().poll_exit()
    }

    /// Da al proceso tiempo para cerrar y liberar su sesión después de recibir EOF.
    /// @param timeout espera máxima; Drop mata y recoge el hijo si no termina.
    pub fn wait_gracefully(&mut self, timeout: Duration) {
        self.watch().wait_exit(timeout);
    }
}

impl Drop for ChildProc {
    fn drop(&mut self) {
        let mut child = self.child.lock().unwrap_or_else(PoisonError::into_inner);
        if self.session.is_some() && child.try_wait().ok().flatten().is_none() {
            crate::lifecycle::log(self.session.as_deref(), "killed_by_drop", format_args!("pid={}", child.id()));
        }
        #[cfg(unix)]
        if self.group { kill_mission_group(child.id()); }
        #[cfg(windows)]
        if let Some(job) = &self.job { job.terminate(); }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Lanza `command` con stdin, stdout y stderr por tubería.
///
/// @returns el hijo y sus tres extremos.
/// @throws `io::Error` si no arranca o falta alguna tubería.
pub fn spawn_piped(command: &mut Command) -> io::Result<(Child, ChildStdin, ChildStdout, ChildStderr)> {
    let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    let stdin = child.stdin.take().ok_or_else(|| io::Error::other("sin stdin"))?;
    let stdout = child.stdout.take().ok_or_else(|| io::Error::other("sin stdout"))?;
    let stderr = child.stderr.take().ok_or_else(|| io::Error::other("sin stderr"))?;
    Ok((child, stdin, stdout, stderr))
}

/// `spawn_piped` envuelto en `ChildProc` (para hijos que viven lo que la sesión).
pub fn spawn_owned(command: &mut Command) -> io::Result<(ChildProc, ChildStdin, ChildStdout, ChildStderr)> {
    let managed = command.get_envs().any(|(k, v)| (k == "AGENT_TEAM_MANAGED_MISSION" || k == "AGENT_TEAM_SERVICE_OWNED") && v.is_some());
    let session = command.get_envs().find(|(k, _)| *k == crate::host::ENV_SESSION_ID).and_then(|(_, v)| v)
        .map(|v| v.to_string_lossy().into_owned());
    let (child, stdin, stdout, stderr) = spawn_piped(command)?;
    if session.is_some() {
        crate::lifecycle::log(session.as_deref(), "spawn", format_args!("pid={} bin={}", child.id(), command.get_program().to_string_lossy()));
    }
    #[cfg(windows)]
    let job = managed.then(|| group_job(&child)).flatten();
    Ok((
        ChildProc {
            child: Arc::new(Mutex::new(child)),
            #[cfg(unix)]
            group: managed,
            #[cfg(windows)]
            job,
            session,
        },
        stdin,
        stdout,
        stderr,
    ))
}

/// Mete al hijo en un Job Object propio para poder matar su árbol sin tocar las demás sesiones.
///
/// @returns el job, o `None` si Windows no deja crearlo o asignarlo (se mata solo al hijo).
#[cfg(windows)]
fn group_job(child: &Child) -> Option<agent_team_platform::job::Job> {
    let job = agent_team_platform::job::Job::new_kill_on_close().ok()?;
    job.assign(child).ok()?;
    Some(job)
}

/// Interrumpe el grupo privado creado para una sesión administrada, incluidos sus comandos hijos.
#[cfg(unix)]
pub fn kill_mission_group(pid: u32) {
    if let Ok(pid) = i32::try_from(pid) {
        // SAFETY: solo se invoca con el pid del hijo que creó su propio grupo.
        unsafe { libc::kill(-pid, libc::SIGKILL); }
    }
}

/// Mata el árbol de procesos de `pid` con `taskkill /T /F` (sin ventana), para los hijos que no viven en un Job.
#[cfg(windows)]
pub fn kill_mission_group(pid: u32) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
}

/// Manda eventos generados por la app (no por el CLI) al canal de la sesión.
pub fn emit(tx: &Sender<HostMsg>, events: Vec<Event>) {
    let _ = tx.send(HostMsg::Events(events));
}

/// Carpeta privada (0700) de los adjuntos que se pasan por ruta: bajo el estado de la app, o en el temporal si no hay HOME.
fn attachments_dir() -> io::Result<PathBuf> {
    let dir = crate::store::state_dir().unwrap_or_else(std::env::temp_dir).join(ATTACH_DIR);
    agent_team_platform::fsx::create_private_dir_all(&dir)?;
    // Si ya existía con otros permisos, se cierran.
    agent_team_platform::fsx::restrict_dir(&dir)?;
    Ok(dir)
}

/// Borra los adjuntos escritos hace más de `ATTACH_MAX_AGE` (los CLIs ya los leyeron).
///
/// @returns cuántos archivos se borraron.
pub fn clean_attachments() -> usize {
    let Ok(dir) = attachments_dir() else { return 0 };
    let Ok(entries) = fs::read_dir(dir) else { return 0 };
    entries
        .flatten()
        .filter(|e| e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.elapsed().ok()).is_some_and(|age| age > ATTACH_MAX_AGE))
        .filter(|e| {
            let path = e.path();
            if path.is_dir() { fs::remove_dir_all(&path).is_ok() } else { fs::remove_file(&path).is_ok() }
        })
        .count()
}

/// Escribe los adjuntos en la carpeta privada, para los CLIs que los reciben por ruta.
///
/// Nombres imposibles de adivinar y creación exclusiva: no se pisa ni se sigue un enlace ajeno.
///
/// @param images adjuntos en base64.
/// @returns las rutas escritas, en el mismo orden.
/// @throws `io::Error` si no se puede crear la carpeta o escribir un archivo.
pub fn write_images(images: &[Attachment]) -> io::Result<Vec<PathBuf>> {
    use std::io::Write;
    use agent_team_platform::fsx::PrivateOpen;
    if images.is_empty() {
        return Ok(Vec::new());
    }
    let root = attachments_dir()?;
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default();
    let dir = root.join(format!("{}-{nanos:x}", std::process::id()));
    agent_team_platform::fsx::create_private_dir(&dir)?;
    images
        .iter()
        .enumerate()
        .map(|(i, img)| {
            let raw = base64::engine::general_purpose::STANDARD.decode(&img.data).map_err(io::Error::other)?;
            let ext = if img.is_pdf() { "pdf" } else { img.media_type.rsplit('/').next().unwrap_or("png") };
            let path = dir.join(format!("{i}.{ext}"));
            fs::OpenOptions::new().write(true).create_new(true).private().open(&path)?.write_all(&raw)?;
            Ok(path)
        })
        .collect()
}

/// Resultado de un turno completo lanzado con `run_turn`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TurnOutcome {
    /// Texto del asistente (sin el de subagentes), párrafos separados por línea en blanco.
    pub text: String,
    /// Sesión que se puede retomar con `HostConfig::resume`, si el backend informó una.
    pub session_id: Option<String>,
    /// `true` si el turno terminó sin error ni timeout.
    pub ok: bool,
}

/// Acumula lo que importa de los eventos de un turno.
#[derive(Default)]
struct TurnCollector {
    parts: Vec<String>,
    stream: String,
    session_id: Option<String>,
    finished: Option<bool>,
}

impl TurnCollector {
    /// Absorbe un evento; deniega permisos y preguntas porque nadie puede contestarlas.
    ///
    /// Si la denegación no llega al agente, el turno se da por fallido: de lo contrario quedaría esperando hasta el timeout.
    ///
    /// @param backend backend vivo, para responder.
    /// @param event evento recibido.
    fn absorb(&mut self, backend: &mut Backend, event: Event) {
        let denied = match event {
            Event::Init { session_id, .. } if !session_id.is_empty() => {
                self.session_id = Some(session_id);
                Ok(())
            }
            Event::TextDelta { parent: None, text } => {
                self.stream.push_str(&text);
                Ok(())
            }
            Event::AssistantText { parent: None, text } if !text.trim().is_empty() => {
                if self.stream.is_empty() || !(text == self.stream || text.starts_with(&self.stream)) {
                    self.parts.push(text);
                }
                self.stream.clear();
                Ok(())
            }
            Event::Permission { request_id, input, .. } => {
                let reply = PermissionReply::Deny("Modo solo lectura sin interacción: petición denegada".into());
                backend.answer_permission(&request_id, &reply, &input)
            }
            Event::Ask { request_id, .. } => backend.respond(&request_id, serde_json::json!({ "behavior": "deny", "message": "No hay nadie para responder preguntas" })),
            Event::TurnResult { is_error, .. } => {
                self.finished = Some(!is_error);
                Ok(())
            }
            _ => Ok(()),
        };
        if let Err(e) = denied {
            self.parts.push(format!("turno abortado: no se pudo denegar una petición del agente ({e})"));
            self.finished = Some(false);
        }
    }

    fn into_outcome(self, ok: bool) -> TurnOutcome {
        TurnOutcome { text: self.parts.join("\n\n"), session_id: self.session_id, ok }
    }
}

/// Lanza el backend, le envía `prompt` y espera a que termine el turno.
///
/// Toda petición de permiso se deniega. Si se agota `timeout` interrumpe y mata el proceso.
///
/// @param kind CLI con que hablar.
/// @param cfg cómo lanzarlo (el llamador decide el modo de permisos y la sesión a retomar).
/// @param prompt mensaje de usuario.
/// @param timeout tiempo máximo del turno completo.
/// @returns texto final, sesión y si acabó bien (`ok` es `false` por error del turno, salida del proceso o timeout).
/// @throws `String` si el backend no arranca o no acepta el prompt.
pub fn run_turn(kind: BackendKind, cfg: &HostConfig, prompt: &str, timeout: Duration) -> Result<TurnOutcome, String> {
    let (mut backend, rx) = spawn(kind, cfg).map_err(|e| format!("no se pudo lanzar {}: {e}", cfg.bin))?;
    backend.send_user(prompt, &[]).map_err(|e| format!("no se pudo enviar el mensaje: {e}"))?;
    let deadline = Instant::now() + timeout;
    let mut turn = TurnCollector::default();
    let mut stderr_tail = String::new();
    while turn.finished.is_none() {
        let Some(left) = deadline.checked_duration_since(Instant::now()) else {
            let _ = backend.interrupt();
            return Ok(turn.into_outcome(false));
        };
        match rx.recv_timeout(left) {
            Ok(HostMsg::Events(batch)) => batch.into_iter().for_each(|e| turn.absorb(&mut backend, e)),
            Ok(HostMsg::Stderr(line)) => stderr_tail = line,
            Ok(HostMsg::Exited { .. }) | Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => continue,
        }
    }
    let ok = turn.finished == Some(true);
    if !ok && turn.parts.is_empty() && !stderr_tail.is_empty() {
        turn.parts.push(stderr_tail);
    }
    Ok(turn.into_outcome(ok))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_nombre_guardado_ida_y_vuelta() {
        for kind in BackendKind::ALL {
            assert_eq!(BackendKind::parse(kind.as_str()), kind);
        }
        assert_eq!(BackendKind::parse(""), BackendKind::Claude, "sesiones antiguas sin campo");
    }

    /// Conversa de verdad con el CLI hasta el final del turno.
    ///
    /// @returns el resultado del turno (`run_turn`).
    fn live_turn(kind: BackendKind, bin: &str, mode: &str, sandbox: &str) -> TurnOutcome {
        let dir = std::env::temp_dir().join(format!("atc-live-{}-{}", kind.as_str(), std::process::id()));
        fs::create_dir_all(&dir).expect("dir");
        let cfg = HostConfig { service_owned: false, session_id: None, managed_mission: None, bin: bin.into(), model: String::new(), permission_mode: mode.into(), resume: None, cwd: Some(dir.to_string_lossy().into_owned()), extra_args: Vec::new(), plugin_dirs: Vec::new(), system_prompt: String::new(), sandbox: sandbox.into(), collaboration_mode: "default".into(), reasoning_effort: String::new() };
        run_turn(kind, &cfg, "Responde solo con la palabra: hola", Duration::from_secs(180)).expect("turno")
    }

    fn assert_live(outcome: &TurnOutcome) {
        assert!(outcome.session_id.as_deref().is_some_and(|s| !s.is_empty()), "{outcome:?}");
        assert!(outcome.text.to_lowercase().contains("hola"), "{outcome:?}");
        assert!(outcome.ok, "{outcome:?}");
    }

    /// `cargo test codex_de_verdad -- --ignored` (usa la cuenta de Codex del usuario).
    #[test]
    #[ignore = "necesita codex con sesión iniciada"]
    fn codex_de_verdad() {
        assert_live(&live_turn(BackendKind::Codex, "codex", "never", "read-only"));
    }

    /// `cargo test codex_aprobacion_de_verdad -- --ignored`: pide aprobación para `ls`, se concede y el turno termina bien.
    #[test]
    #[ignore = "necesita codex con sesión iniciada"]
    fn codex_aprobacion_de_verdad() {
        let dir = std::env::temp_dir().join(format!("atc-live-aprobacion-{}", std::process::id()));
        fs::create_dir_all(&dir).expect("dir");
        let cfg = HostConfig { service_owned: false, session_id: None, managed_mission: None, bin: "codex".into(), model: String::new(), permission_mode: "untrusted".into(), resume: None, cwd: Some(dir.to_string_lossy().into_owned()), extra_args: Vec::new(), plugin_dirs: Vec::new(), system_prompt: String::new(), sandbox: "read-only".into(), collaboration_mode: "default".into(), reasoning_effort: String::new() };
        let (mut backend, rx) = spawn(BackendKind::Codex, &cfg).expect("arranca");
        backend.send_user("Ejecuta `ls -la` con tu herramienta de shell y dime cuántas entradas hay. Sé breve.", &[]).expect("envía");
        let (mut asked, mut done) = (false, None);
        while let Ok(msg) = rx.recv_timeout(std::time::Duration::from_secs(180)) {
            let HostMsg::Events(batch) = msg else { continue };
            for e in batch {
                match e {
                    Event::Permission { request_id, input, .. } => {
                        asked = true;
                        backend.answer_permission(&request_id, &PermissionReply::Allow(Vec::new()), &input).expect("responde");
                    }
                    Event::TurnResult { is_error, .. } => done = Some(is_error),
                    _ => {}
                }
            }
            if done.is_some() {
                break;
            }
        }
        assert!(asked, "Codex debía pedir aprobación");
        assert_eq!(done, Some(false));
    }

    /// `cargo test cursor_de_verdad -- --ignored` (usa la cuenta de Cursor del usuario).
    #[test]
    #[ignore = "necesita cursor-agent con sesión iniciada"]
    fn cursor_de_verdad() {
        assert_live(&live_turn(BackendKind::Cursor, "cursor-agent", "ask", ""));
    }

    #[cfg(unix)]
    #[test]
    fn las_imagenes_se_escriben_con_su_extension() {
        let png = Attachment::from_bytes("a.png", b"\x89PNG\r\n\x1a\nresto").expect("png");
        let paths = write_images(&[png]).expect("escribe");
        assert!(paths[0].extension().is_some_and(|e| e == "png"));
        assert_eq!(fs::read(&paths[0]).expect("lee"), b"\x89PNG\r\n\x1a\nresto");
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(&paths[0]).expect("meta").permissions().mode() & 0o777, 0o600, "solo el usuario la lee");
        let dir = paths[0].parent().expect("carpeta");
        assert_eq!(fs::metadata(dir).expect("meta").permissions().mode() & 0o777, 0o700);
        fs::remove_file(&paths[0]).expect("borra");
    }
}
