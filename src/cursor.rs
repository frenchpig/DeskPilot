//! Cursor Agent como agente principal, con `cursor-agent -p --output-format stream-json`.
//!
//! No hay protocolo bidireccional: cada mensaje lanza un proceso que termina con el `result`
//! y la conversación sigue con `--resume <session_id>`. Tampoco hay aprobaciones por turno:
//! el modo (`ask`, `plan`, `default`, `force`) se elige al lanzar. Ver `docs/backends.md`.

use std::io::{self, BufRead, BufReader, Write};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{Value, json};

use crate::attach::Attachment;
use crate::backend::{emit, forward_stderr, write_images};
use crate::event::{Event, ToolUse, Usage};
use crate::host::{HostConfig, HostMsg};

/// Nombre que muestra Cursor cuando no se eligió modelo.
const AUTO_MODEL: &str = "auto";

fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

/// La clave `<nombre>ToolCall` de un `tool_call` y su contenido.
fn tool_entry(v: &Value) -> Option<(&str, &Value)> {
    v["tool_call"].as_object()?.iter().find(|(k, _)| k.ends_with("ToolCall")).map(|(k, body)| (k.as_str(), body))
}

/// Nombre de herramienta de Claude equivalente, para reutilizar iconos y etiquetas.
fn tool_name(key: &str) -> String {
    match key {
        "shellToolCall" => "Bash".into(),
        "readToolCall" => "Read".into(),
        "editToolCall" => "Edit".into(),
        "globToolCall" => "Glob".into(),
        "grepToolCall" => "Grep".into(),
        other => other.trim_end_matches("ToolCall").to_string(),
    }
}

/// Entrada con los campos que el TUI sabe describir (`command`, `file_path`, `pattern`).
fn tool_input(key: &str, args: &Value) -> Value {
    match key {
        "readToolCall" | "editToolCall" => json!({ "file_path": args["path"] }),
        "globToolCall" => json!({ "pattern": args["globPattern"] }),
        _ => args.clone(),
    }
}

/// Texto y error del resultado de una herramienta.
fn tool_output(key: &str, result: &Value) -> (String, bool) {
    let Some(ok) = result.get("success") else { return (result.to_string(), true) };
    match key {
        "shellToolCall" => (format!("{}{}", text(ok, "stdout"), text(ok, "stderr")), ok["exitCode"].as_i64().is_some_and(|c| c != 0)),
        "readToolCall" => (text(ok, "content"), false),
        "editToolCall" => (text(ok, "diffString"), false),
        "globToolCall" => (ok["files"].as_array().map(|f| f.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n")).unwrap_or_default(), false),
        _ => (ok.to_string(), false),
    }
}

/// Traductor de un turno (un proceso).
#[derive(Debug, Default)]
pub struct Translator {
    /// Modo con que se lanzó (el `init` siempre dice `default`).
    pub mode: String,
    /// Si llegó el `result`; si no, el proceso se cortó.
    pub finished: bool,
}

impl Translator {
    /// Traduce una línea del stream.
    ///
    /// @param v evento ya parseado.
    /// @returns eventos del TUI (vacío para los que se ignoran).
    pub fn translate(&mut self, v: &Value) -> Vec<Event> {
        match v["type"].as_str() {
            Some("system") if v["subtype"] == "init" => vec![Event::Init { session_id: text(v, "session_id"), model: text(v, "model"), permission_mode: self.mode.clone() }],
            Some("assistant") => {
                let body: String = v["message"]["content"].as_array().into_iter().flatten().filter(|b| b["type"] == "text").map(|b| text(b, "text")).collect();
                let delta = v.get("timestamp_ms").is_some() && v.get("model_call_id").is_none();
                vec![if delta { Event::TextDelta { parent: None, text: body } } else { Event::AssistantText { parent: None, text: body } }]
            }
            Some("tool_call") => self.tool_call(v).into_iter().collect(),
            Some("result") => self.result(v),
            _ => Vec::new(),
        }
    }

    fn tool_call(&self, v: &Value) -> Option<Event> {
        let (key, body) = tool_entry(v)?;
        let id = text(v, "call_id");
        match v["subtype"].as_str()? {
            "started" => Some(Event::ToolUse { parent: None, tool: ToolUse { id, name: tool_name(key), input: tool_input(key, &body["args"]) } }),
            "completed" => {
                let (text, is_error) = tool_output(key, &body["result"]);
                Some(Event::ToolResult { parent: None, id, is_error, text })
            }
            _ => None,
        }
    }

    fn result(&mut self, v: &Value) -> Vec<Event> {
        self.finished = true;
        let u = &v["usage"];
        let n = |k: &str| u.get(k).and_then(Value::as_u64).unwrap_or(0);
        let usage = Usage { input: n("inputTokens"), cache_read: n("cacheReadTokens"), cache_create: n("cacheWriteTokens"), output: n("outputTokens") };
        vec![
            Event::AssistantUsage { parent: None, usage },
            Event::TurnResult { cost_usd: 0.0, is_error: v["is_error"].as_bool().unwrap_or(false), stop_reason: text(v, "subtype"), duration_ms: v["duration_ms"].as_u64().unwrap_or(0), context_window: 0, usage },
        ]
    }

    /// Cierre de un proceso que terminó sin `result` (interrumpido o caído).
    pub fn cut_short(&self) -> Option<Event> {
        (!self.finished).then(|| Event::TurnResult { cost_usd: 0.0, is_error: true, stop_reason: "interrumpido".into(), duration_ms: 0, context_window: 0, usage: Usage::default() })
    }
}

/// Banderas de `cursor-agent` para un modo del TUI.
fn mode_args(mode: &str) -> &'static [&'static str] {
    match mode {
        "ask" => &["--mode", "ask"],
        "plan" => &["--mode", "plan"],
        "force" => &["--force"],
        _ => &[],
    }
}

/// Modos en los que Cursor no debe escribir: ahí no se aprueban MCP de antemano (podrían escribir por su cuenta).
fn is_readonly_mode(mode: &str) -> bool {
    matches!(mode, "ask" | "plan")
}

/// Argumentos de `cursor-agent` para un turno.
///
/// @param cfg modelo, modo, carpeta y argumentos extra.
/// @param resume conversación a continuar, si hay.
/// @param image_dir carpeta de las imágenes adjuntas, que se le permite leer.
/// @returns la línea de argumentos completa (sin el binario).
pub(crate) fn launch_args(cfg: &HostConfig, resume: Option<&str>, image_dir: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = ["-p", "--output-format", "stream-json", "--stream-partial-output", "--trust"].map(String::from).to_vec();
    if !is_readonly_mode(&cfg.permission_mode) {
        args.push("--approve-mcps".into());
    }
    args.extend(mode_args(&cfg.permission_mode).iter().map(|s| s.to_string()));
    if let Some(dir) = &cfg.cwd {
        args.extend(["--workspace".into(), dir.clone()]);
    }
    if let Some(dir) = image_dir {
        args.extend(["--add-dir".into(), dir.to_string()]);
    }
    if !cfg.model.is_empty() {
        args.extend(["--model".into(), cfg.model.clone()]);
    }
    if let Some(id) = resume {
        args.extend(["--resume".into(), id.to_string()]);
    }
    args.extend(cfg.extra_args.iter().cloned());
    args
}

/// Cursor Agent de una pestaña: lanza un proceso por mensaje.
pub struct CursorHost {
    cfg: HostConfig,
    session: Arc<Mutex<Option<String>>>,
    child: Arc<Mutex<Option<Child>>>,
    tx: Sender<HostMsg>,
    next_control: u64,
}

/// Hilo lector de un turno: traduce, recuerda la sesión y cierra el turno si se cortó.
fn read_turn(stdout: impl io::Read, mut t: Translator, session: Arc<Mutex<Option<String>>>, child: Arc<Mutex<Option<Child>>>, tx: Sender<HostMsg>) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        let events = t.translate(&v);
        if let Some(Event::Init { session_id, .. }) = events.first()
            && let Ok(mut s) = session.lock()
        {
            *s = Some(session_id.clone());
        }
        if !events.is_empty() {
            emit(&tx, events);
        }
    }
    if let Ok(mut slot) = child.lock()
        && let Some(mut c) = slot.take()
    {
        let _ = c.wait();
    }
    emit(&tx, t.cut_short().into_iter().collect());
}

impl CursorHost {
    /// Prepara la pestaña; no lanza nada hasta el primer mensaje.
    ///
    /// @param cfg binario, modelo, modo (`permission_mode`), carpeta y sesión a retomar.
    /// @returns el host y el canal de eventos (llega un `Init` con lo elegido).
    pub fn spawn(cfg: &HostConfig) -> (CursorHost, Receiver<HostMsg>) {
        let (tx, rx) = mpsc::channel();
        let model = if cfg.model.is_empty() { AUTO_MODEL.to_string() } else { cfg.model.clone() };
        emit(&tx, vec![Event::Init { session_id: cfg.resume.clone().unwrap_or_default(), model, permission_mode: cfg.permission_mode.clone() }]);
        let host = CursorHost { cfg: cfg.clone(), session: Arc::new(Mutex::new(cfg.resume.clone())), child: Arc::new(Mutex::new(None)), tx, next_control: 0 };
        (host, rx)
    }

    fn busy(&self) -> bool {
        self.child.lock().map(|c| c.is_some()).unwrap_or(true)
    }

    /// Lanza el proceso del turno con el prompt por stdin; las imágenes van como rutas para que las lea.
    pub fn send_user(&mut self, text: &str, images: &[Attachment]) -> io::Result<()> {
        if self.busy() {
            return Err(io::Error::other("Cursor sigue con el mensaje anterior (interrúmpelo o espera)"));
        }
        let paths = write_images(images)?;
        let mut prompt = text.to_string();
        if !paths.is_empty() {
            let list = paths.iter().map(|p| format!("- {}", p.display())).collect::<Vec<_>>().join("\n");
            prompt.push_str(&format!("\n\nArchivos adjuntos, imágenes o PDF (ábrelos con tu herramienta de lectura):\n{list}"));
        }
        let resume = self.session.lock().ok().and_then(|s| s.clone()).filter(|s| !s.is_empty());
        let image_dir = paths.first().and_then(|p| p.parent()).map(|d| d.to_string_lossy().into_owned());
        let mut command = Command::new(&self.cfg.bin);
        command.args(launch_args(&self.cfg, resume.as_deref(), image_dir.as_deref()));
        if let Some(dir) = &self.cfg.cwd {
            command.current_dir(dir);
        }
        command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = command.spawn()?;
        let mut stdin = child.stdin.take().ok_or_else(|| io::Error::other("sin stdin"))?;
        let stdout = child.stdout.take().ok_or_else(|| io::Error::other("sin stdout"))?;
        let stderr = child.stderr.take().ok_or_else(|| io::Error::other("sin stderr"))?;
        stdin.write_all(prompt.as_bytes())?;
        drop(stdin);
        forward_stderr(stderr, self.tx.clone());
        *self.child.lock().map_err(|_| io::Error::other("estado de Cursor envenenado"))? = Some(child);
        let t = Translator { mode: self.cfg.permission_mode.clone(), finished: false };
        let (session, slot, tx) = (Arc::clone(&self.session), Arc::clone(&self.child), self.tx.clone());
        thread::spawn(move || read_turn(stdout, t, session, slot, tx));
        Ok(())
    }

    /// Corta el turno matando su proceso (el hilo lector lo recoge al cerrarse su salida);
    /// la conversación queda guardada hasta el último paso.
    pub fn interrupt(&mut self) -> io::Result<()> {
        if let Some(c) = self.child.lock().map_err(|_| io::Error::other("estado de Cursor envenenado"))?.as_mut() {
            // Si ya terminó por su cuenta, `kill` falla con InvalidInput: no es un error para el usuario.
            match c.kill() {
                Err(e) if e.kind() != io::ErrorKind::InvalidInput => return Err(e),
                _ => {}
            }
        }
        Ok(())
    }

    /// Cambia el modo desde el próximo mensaje.
    pub fn set_permission_mode(&mut self, mode: &str) -> io::Result<()> {
        self.cfg.permission_mode = mode.to_string();
        emit(&self.tx, vec![Event::PermissionMode(mode.to_string())]);
        Ok(())
    }

    /// Cambia el modelo desde el próximo mensaje.
    pub fn set_model(&mut self, model: &str) -> io::Result<String> {
        self.cfg.model = model.to_string();
        self.next_control += 1;
        let request_id = format!("cursor-model-{}", self.next_control);
        emit(&self.tx, vec![Event::ControlOk { request_id: request_id.clone() }]);
        Ok(request_id)
    }
}

impl Drop for CursorHost {
    /// Al cerrar la pestaña mata y recoge el turno en curso para no dejar procesos huérfanos.
    fn drop(&mut self) {
        if let Ok(mut slot) = self.child.lock()
            && let Some(mut c) = slot.take()
        {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn replay(path: &str) -> (Vec<Event>, Translator) {
        let mut t = Translator { mode: "ask".into(), finished: false };
        let events = std::fs::read_to_string(path).expect("fixture").lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()).flat_map(|v| t.translate(&v)).collect();
        (events, t)
    }

    #[test]
    fn un_turno_con_herramientas_se_traduce() {
        let (ev, t) = replay("tests/fixtures/cursor/turn1.jsonl");
        assert!(matches!(&ev[0], Event::Init { permission_mode, .. } if permission_mode == "ask"), "el modo es el lanzado, no el del init");
        assert!(ev.iter().any(|e| matches!(e, Event::TextDelta { .. })));
        assert!(ev.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Bash" && tool.input["command"].as_str().is_some_and(|c| c.starts_with("ls")))));
        assert!(ev.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Read" && tool.input["file_path"].as_str().is_some_and(|p| p.ends_with("a.txt")))));
        assert!(ev.iter().any(|e| matches!(e, Event::ToolResult { text, is_error: false, .. } if text.contains("contenido de prueba"))));
        assert!(ev.iter().any(|e| matches!(e, Event::AssistantText { text, .. } if text.contains("a.txt"))));
        assert!(matches!(ev.last(), Some(Event::TurnResult { is_error: false, .. })));
        assert!(t.cut_short().is_none());
    }

    #[test]
    fn la_edicion_trae_su_diff_y_un_corte_cierra_el_turno() {
        let (ev, _) = replay("tests/fixtures/cursor/turn-edit.jsonl");
        assert!(ev.iter().any(|e| matches!(e, Event::ToolResult { text, .. } if text.contains("---"))));
        let t = Translator::default();
        assert!(matches!(t.cut_short(), Some(Event::TurnResult { is_error: true, .. })));
    }

    #[test]
    fn modos_a_banderas() {
        assert_eq!(mode_args("ask"), ["--mode", "ask"]);
        assert_eq!(mode_args("force"), ["--force"]);
        assert!(mode_args("default").is_empty());
    }
}
