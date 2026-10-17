//! Agente principal de una pestaña: Claude Code, Codex o Cursor Agent.
//!
//! Cada backend lanza su CLI y traduce su protocolo al mismo `Event`, así el estado
//! y la interfaz no saben con quién hablan. `Backend` despacha las órdenes de la app.

use std::fs;
use std::io::{self, BufRead, BufReader, Read};
use std::path::PathBuf;
use std::sync::mpsc::Sender;
use std::thread;

use base64::Engine;

use crate::attach::Attachment;
use crate::codex::CodexHost;
use crate::cursor::CursorHost;
use crate::event::Event;
use crate::host::{Host, HostConfig, HostMsg};
use crate::model::PermissionReply;

/// Subcarpeta del directorio temporal donde se escriben las imágenes que van por ruta.
const IMAGE_DIR: &str = "agent-team-imagenes";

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

    /// Nombre guardado en `sessions.toml`; vacío o desconocido = Claude (sesiones antiguas).
    pub fn parse(name: &str) -> BackendKind {
        match name {
            "codex" => BackendKind::Codex,
            "cursor" => BackendKind::Cursor,
            _ => BackendKind::Claude,
        }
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
    Cursor(CursorHost),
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

    /// Responde una pregunta del modelo (solo Claude las hace).
    pub fn respond(&mut self, request_id: &str, response: serde_json::Value) -> io::Result<()> {
        match self {
            Backend::Claude(h) => h.respond(request_id, response),
            _ => Err(io::Error::other("este agente no hace preguntas")),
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
            (Backend::Cursor(h), rx)
        }
    })
}

/// Reenvía cada línea de `stderr` como `HostMsg::Stderr` en un hilo propio.
pub fn forward_stderr(stderr: impl Read + Send + 'static, tx: Sender<HostMsg>) {
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if tx.send(HostMsg::Stderr(line)).is_err() {
                return;
            }
        }
    });
}

/// Manda eventos generados por la app (no por el CLI) al canal de la sesión.
pub fn emit(tx: &Sender<HostMsg>, events: Vec<Event>) {
    let _ = tx.send(HostMsg::Events(events));
}

/// Escribe las imágenes adjuntas en el directorio temporal, para los CLIs que las reciben por ruta.
///
/// @param images adjuntos en base64.
/// @returns las rutas escritas, en el mismo orden.
/// @throws `io::Error` si no se puede crear la carpeta o escribir un archivo.
pub fn write_images(images: &[Attachment]) -> io::Result<Vec<PathBuf>> {
    let dir = std::env::temp_dir().join(IMAGE_DIR);
    fs::create_dir_all(&dir)?;
    let stamp = crate::store::now_secs();
    images
        .iter()
        .enumerate()
        .map(|(i, img)| {
            let raw = base64::engine::general_purpose::STANDARD.decode(&img.data).map_err(io::Error::other)?;
            let ext = img.media_type.rsplit('/').next().unwrap_or("png");
            let path = dir.join(format!("{}-{stamp}-{i}.{ext}", std::process::id()));
            fs::write(&path, raw)?;
            Ok(path)
        })
        .collect()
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
    /// @returns los eventos recibidos.
    fn live_turn(kind: BackendKind, bin: &str, mode: &str, sandbox: &str) -> Vec<Event> {
        let dir = std::env::temp_dir().join(format!("atc-live-{}-{}", kind.as_str(), std::process::id()));
        fs::create_dir_all(&dir).expect("dir");
        let cfg = HostConfig { bin: bin.into(), model: String::new(), permission_mode: mode.into(), resume: None, cwd: Some(dir.to_string_lossy().into_owned()), extra_args: Vec::new(), plugin_dirs: Vec::new(), system_prompt: String::new(), sandbox: sandbox.into() };
        let (mut backend, rx) = spawn(kind, &cfg).expect("arranca");
        backend.send_user("Responde solo con la palabra: hola", &[]).expect("envía");
        let mut events = Vec::new();
        while let Ok(msg) = rx.recv_timeout(std::time::Duration::from_secs(180)) {
            let HostMsg::Events(batch) = msg else { continue };
            let done = batch.iter().any(|e| matches!(e, Event::TurnResult { .. }));
            events.extend(batch);
            if done {
                break;
            }
        }
        events
    }

    fn assert_live(events: &[Event]) {
        assert!(events.iter().any(|e| matches!(e, Event::Init { session_id, .. } if !session_id.is_empty())), "{events:?}");
        assert!(events.iter().any(|e| matches!(e, Event::AssistantText { text, .. } if text.to_lowercase().contains("hola"))), "{events:?}");
        assert!(events.iter().any(|e| matches!(e, Event::TurnResult { is_error: false, .. })), "{events:?}");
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
        let cfg = HostConfig { bin: "codex".into(), model: String::new(), permission_mode: "untrusted".into(), resume: None, cwd: Some(dir.to_string_lossy().into_owned()), extra_args: Vec::new(), plugin_dirs: Vec::new(), system_prompt: String::new(), sandbox: "read-only".into() };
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
        fs::remove_file(&paths[0]).expect("borra");
    }
}
