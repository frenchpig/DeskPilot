//! Agente principal de una pestaña: Claude Code, Codex o Cursor Agent.
//!
//! Cada backend lanza su CLI y traduce su protocolo al mismo `Event`, así el estado
//! y la interfaz no saben con quién hablan. `Backend` despacha las órdenes de la app.

use std::fs;
use std::io::{self, BufRead, BufReader, Read};
use std::path::PathBuf;
use std::process::{Child, ChildStderr, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::mpsc::{RecvTimeoutError, Sender};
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

/// Con qué CLI habla una pestaña.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum BackendKind {
    #[default]
    Claude,
    Codex,
    Cursor,
}

impl BackendKind {
    pub const ALL: [BackendKind; 3] = [BackendKind::Claude, BackendKind::Codex, BackendKind::Cursor];

    /// Agente por su nombre exacto (`claude`, `codex`, `cursor`).
    pub fn from_name(name: &str) -> Option<BackendKind> {
        BackendKind::ALL.into_iter().find(|k| k.as_str() == name)
    }

    /// Nombre guardado en `sessions.toml`; vacío o desconocido = Claude (sesiones antiguas).
    pub fn parse(name: &str) -> BackendKind {
        BackendKind::from_name(name).unwrap_or_default()
    }

    /// Modo de permisos y sandbox con los que el agente solo puede leer: Claude `plan`,
    /// Codex aprobación `never` con sandbox `read-only`, Cursor `ask`.
    pub fn readonly_mode(self) -> (&'static str, &'static str) {
        match self {
            BackendKind::Claude => ("plan", ""),
            BackendKind::Codex => ("never", "read-only"),
            BackendKind::Cursor => ("ask", ""),
        }
    }

    /// Si acepta un mensaje con el turno en marcha (Claude lo encola él; Codex y Cursor no).
    pub fn accepts_while_busy(self) -> bool {
        self == BackendKind::Claude
    }

    /// Si el agente sabe compactar su contexto con `/compact`.
    pub fn can_compact(self) -> bool {
        matches!(self, BackendKind::Claude | BackendKind::Codex)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            BackendKind::Claude => "claude",
            BackendKind::Codex => "codex",
            BackendKind::Cursor => "cursor",
        }
    }

    /// Nombre visible.
    pub fn label(self) -> &'static str {
        match self {
            BackendKind::Claude => "Claude",
            BackendKind::Codex => "Codex",
            BackendKind::Cursor => "Cursor",
        }
    }
}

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

/// Lanza el backend pedido.
///
/// @param kind CLI con que hablar.
/// @param cfg cómo lanzarlo (binario, modelo, modo, carpeta, sesión a retomar).
/// @returns el backend y el canal por el que llegan sus eventos.
/// @throws `io::Error` si el ejecutable no existe o no arranca.
pub fn spawn(kind: BackendKind, cfg: &HostConfig) -> io::Result<(Backend, std::sync::mpsc::Receiver<HostMsg>)> {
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
pub fn forward_stderr_then(stderr: impl Read + Send + 'static, tx: Sender<HostMsg>, done: Option<Sender<()>>) {
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if tx.send(HostMsg::Stderr(line)).is_err() {
                return;
            }
        }
        if let Some(done) = done {
            let _ = done.send(());
        }
    });
}

/// Proceso hijo de una sesión; al soltarlo se mata y se recoge para no dejar huérfanos.
pub struct ChildProc(Child, bool);

impl ChildProc {
    /// Da al proceso tiempo para cerrar y liberar su sesión después de recibir EOF.
    /// @param timeout espera máxima; Drop mata y recoge el hijo si no termina.
    pub fn wait_gracefully(&mut self, timeout: Duration) {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            match self.0.try_wait() {
                Ok(None) => thread::sleep(Duration::from_millis(10)),
                _ => return,
            }
        }
    }
}

impl Drop for ChildProc {
    fn drop(&mut self) {
        if self.1 { kill_mission_group(self.0.id()); }
        let _ = self.0.kill();
        let _ = self.0.wait();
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
    let managed = command.get_envs().any(|(k, v)| k == "AGENT_TEAM_MANAGED_MISSION" && v.is_some());
    let (child, stdin, stdout, stderr) = spawn_piped(command)?;
    Ok((ChildProc(child, managed), stdin, stdout, stderr))
}

/// Interrumpe el grupo privado creado para una sesión administrada, incluidos sus comandos hijos.
pub fn kill_mission_group(pid: u32) {
    if let Ok(pid) = i32::try_from(pid) {
        // SAFETY: solo se invoca con el pid del hijo que creó su propio grupo.
        unsafe { libc::kill(-pid, libc::SIGKILL); }
    }
}

/// Manda eventos generados por la app (no por el CLI) al canal de la sesión.
pub fn emit(tx: &Sender<HostMsg>, events: Vec<Event>) {
    let _ = tx.send(HostMsg::Events(events));
}

/// Carpeta privada (0700) de los adjuntos que se pasan por ruta: bajo el estado de la app, o en el temporal si no hay HOME.
fn attachments_dir() -> io::Result<PathBuf> {
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    let dir = crate::store::state_dir().unwrap_or_else(std::env::temp_dir).join(ATTACH_DIR);
    fs::DirBuilder::new().recursive(true).mode(0o700).create(&dir)?;
    // Si ya existía con otros permisos, se cierran.
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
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
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
    if images.is_empty() {
        return Ok(Vec::new());
    }
    let root = attachments_dir()?;
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or_default();
    let dir = root.join(format!("{}-{nanos:x}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&dir)?;
    images
        .iter()
        .enumerate()
        .map(|(i, img)| {
            let raw = base64::engine::general_purpose::STANDARD.decode(&img.data).map_err(io::Error::other)?;
            let ext = if img.is_pdf() { "pdf" } else { img.media_type.rsplit('/').next().unwrap_or("png") };
            let path = dir.join(format!("{i}.{ext}"));
            fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&path)?.write_all(&raw)?;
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
            Ok(HostMsg::Exited) | Err(RecvTimeoutError::Disconnected) => break,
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
        let cfg = HostConfig { managed_mission: None, bin: bin.into(), model: String::new(), permission_mode: mode.into(), resume: None, cwd: Some(dir.to_string_lossy().into_owned()), extra_args: Vec::new(), plugin_dirs: Vec::new(), system_prompt: String::new(), sandbox: sandbox.into(), collaboration_mode: "default".into(), reasoning_effort: String::new() };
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
        let cfg = HostConfig { managed_mission: None, bin: "codex".into(), model: String::new(), permission_mode: "untrusted".into(), resume: None, cwd: Some(dir.to_string_lossy().into_owned()), extra_args: Vec::new(), plugin_dirs: Vec::new(), system_prompt: String::new(), sandbox: "read-only".into(), collaboration_mode: "default".into(), reasoning_effort: String::new() };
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
