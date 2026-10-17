//! Codex como agente principal, por `codex app-server` (JSON-RPC por stdio, una línea por mensaje).
//!
//! El traductor es puro y se prueba con los fixtures de `tests/fixtures/codex`; el host
//! comparte stdin entre la app (mensajes, permisos) y el hilo lector (arranque y rechazos).
//! Protocolo documentado en `docs/backends.md`.

use std::collections::{HashMap, HashSet};
use std::io::{self, BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{Value, json};

use crate::attach::Attachment;
use crate::backend::{emit, forward_stderr, write_images};
use crate::event::{Event, ToolUse, Usage};
use crate::host::{HostConfig, HostMsg};
use crate::model::PermissionReply;
use crate::usage::{RateLimit, Window};

/// Minutos de la ventana semanal y de la de 5 h en `account/rateLimits/updated`.
const WEEK_MINS: u64 = 10_080;
const FIVE_HOURS_MINS: u64 = 300;
/// Error JSON-RPC «método no soportado» para peticiones del servidor que el TUI no atiende.
const UNSUPPORTED: i64 = -32_601;

/// Lo que el hilo lector debe hacer además de entregar eventos.
#[derive(Debug, Default, PartialEq)]
pub struct Effects {
    pub events: Vec<Event>,
    /// Thread creado o retomado: ya se pueden enviar turnos.
    pub thread_id: Option<String>,
    /// Turno en curso (`Some(id)`) o terminado (`Some(None)`).
    pub turn: Option<Option<String>>,
    /// Petición del servidor que no atendemos: responder con error a este id.
    pub reject: Option<Value>,
}

/// Estado del traductor entre mensajes.
#[derive(Debug, Default)]
pub struct Translator {
    /// Ids de nuestras peticiones `thread/start` o `thread/resume`.
    pub thread_requests: HashSet<u64>,
    /// Ids de peticiones cuya respuesta confirma un cambio (`ControlOk`).
    pub control_requests: HashSet<u64>,
    /// Ids de nuestras peticiones `turn/start` (su respuesta trae el id del turno).
    pub turn_requests: HashSet<u64>,
    /// Decisiones que admite cada aprobación pendiente, por id de petición.
    pub decisions: HashMap<String, Vec<String>>,
    /// Ruta del primer archivo de cada `fileChange` visto, por id de item (la aprobación no la trae).
    file_paths: HashMap<String, String>,
    window: u64,
    last: Usage,
}

/// Decisiones de un cambio de archivo (su petición no trae `availableDecisions`).
const FILE_DECISIONS: [&str; 4] = ["accept", "acceptForSession", "decline", "cancel"];

/// Elige la decisión a enviar entre las que admite la petición.
///
/// @param reply lo que respondió el usuario.
/// @param available decisiones admitidas (solo las de texto).
/// @returns la decisión; denegar cae a `cancel` (que además corta el turno) si no se admite `decline`.
pub fn decision(reply: &PermissionReply, available: &[String]) -> &'static str {
    let has = |d: &str| available.iter().any(|a| a == d);
    match reply {
        PermissionReply::Allow(updates) if !updates.is_empty() && has("acceptForSession") => "acceptForSession",
        PermissionReply::Allow(_) => "accept",
        PermissionReply::Deny(_) if has("decline") => "decline",
        PermissionReply::Deny(_) => "cancel",
    }
}

fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

/// Tokens de un bloque `tokenUsage.last`: en Codex `inputTokens` ya incluye lo cacheado.
fn usage_of(v: &Value) -> Usage {
    let n = |k: &str| v.get(k).and_then(Value::as_u64).unwrap_or(0);
    let (cached, written) = (n("cachedInputTokens"), n("cacheWriteInputTokens"));
    Usage { input: n("inputTokens").saturating_sub(cached + written), cache_read: cached, cache_create: written, output: n("outputTokens") }
}

/// Herramienta equivalente de Claude para un item de Codex, para reutilizar iconos y etiquetas.
fn tool_of(item: &Value) -> Option<ToolUse> {
    let id = text(item, "id");
    let (name, input) = match item["type"].as_str()? {
        "commandExecution" => ("Bash".to_string(), json!({ "command": item["command"], "cwd": item["cwd"] })),
        "fileChange" => {
            let path = item["changes"].as_array().and_then(|c| c.first()).map(|c| text(c, "path")).unwrap_or_default();
            ("Edit".to_string(), json!({ "file_path": path, "changes": item["changes"] }))
        }
        "mcpToolCall" => (format!("mcp__{}__{}", text(item, "server"), text(item, "tool")), item["arguments"].clone()),
        "webSearch" => ("WebSearch".to_string(), json!({ "query": item["query"] })),
        _ => return None,
    };
    Some(ToolUse { id, name, input })
}

/// Resultado de una herramienta terminada.
fn tool_result(item: &Value) -> Option<Event> {
    tool_of(item)?;
    let status = text(item, "status");
    let failed = matches!(status.as_str(), "failed" | "declined") || item["exitCode"].as_i64().is_some_and(|c| c != 0);
    Some(Event::ToolResult { parent: None, id: text(item, "id"), is_error: failed, text: text(item, "aggregatedOutput") })
}

/// Ventanas de `rateLimits` (primaria y secundaria) según su duración.
fn rate_limit(limits: &Value) -> Option<Event> {
    let mut out = RateLimit::default();
    for w in [&limits["primary"], &limits["secondary"]] {
        let Some(used) = w["usedPercent"].as_f64() else { continue };
        let window = Window { utilization: used / 100.0, resets_at: w["resetsAt"].as_u64().unwrap_or(0) };
        match w["windowDurationMins"].as_u64() {
            Some(WEEK_MINS) => out.seven_day = Some(window),
            Some(FIVE_HOURS_MINS) => out.five_hour = Some(window),
            _ => {}
        }
    }
    (out.five_hour.is_some() || out.seven_day.is_some()).then_some(Event::RateLimit(out))
}

impl Translator {
    /// Traduce un mensaje del servidor.
    ///
    /// @param v mensaje JSON-RPC ya parseado.
    /// @returns eventos y efectos para el host.
    pub fn translate(&mut self, v: &Value) -> Effects {
        let mut fx = Effects::default();
        match (v.get("method").and_then(Value::as_str), v.get("id")) {
            (Some(method), Some(id)) => self.server_request(method, id, &v["params"], &mut fx),
            (Some(method), None) => self.notification(method, &v["params"], &mut fx),
            (None, Some(id)) => self.response(id.as_u64().unwrap_or(u64::MAX), v, &mut fx),
            (None, None) => {}
        }
        fx
    }

    fn response(&mut self, id: u64, v: &Value, fx: &mut Effects) {
        let turn_request = self.turn_requests.remove(&id);
        if let Some(err) = v.get("error") {
            self.thread_requests.remove(&id);
            self.control_requests.remove(&id);
            if turn_request {
                fx.turn = Some(None);
            }
            fx.events.push(Event::ControlError { request_id: id.to_string(), message: text(err, "message") });
            return;
        }
        let r = &v["result"];
        if turn_request {
            fx.turn = Some(Some(text(&r["turn"], "id")));
        } else if self.thread_requests.remove(&id) {
            let thread = text(&r["thread"], "id");
            let mode = r["approvalPolicy"].as_str().map(str::to_string).unwrap_or_else(|| r["approvalPolicy"].to_string());
            fx.events.push(Event::Init { session_id: thread.clone(), model: text(r, "model"), permission_mode: mode });
            fx.thread_id = Some(thread);
        } else if self.control_requests.remove(&id) {
            fx.events.push(Event::ControlOk { request_id: id.to_string() });
        }
    }

    fn server_request(&mut self, method: &str, id: &Value, p: &Value, fx: &mut Effects) {
        let tool = match method {
            "item/commandExecution/requestApproval" => "Bash",
            "item/fileChange/requestApproval" => "Edit",
            _ => {
                fx.reject = Some(id.clone());
                return;
            }
        };
        let request_id = id.as_u64().map(|n| n.to_string()).unwrap_or_else(|| id.to_string());
        let (input, available) = if tool == "Bash" {
            let available = p["availableDecisions"].as_array().into_iter().flatten().filter_map(Value::as_str).map(str::to_string).collect();
            (json!({ "command": p["command"], "cwd": p["cwd"] }), available)
        } else {
            let path = self.file_paths.get(&text(p, "itemId")).cloned().unwrap_or_else(|| text(p, "grantRoot"));
            (json!({ "file_path": path }), FILE_DECISIONS.map(String::from).to_vec())
        };
        self.decisions.insert(request_id.clone(), available);
        fx.events.push(Event::Permission { request_id, tool: tool.into(), input, suggestions: Vec::new(), description: text(p, "reason") });
    }

    fn notification(&mut self, method: &str, p: &Value, fx: &mut Effects) {
        match method {
            "item/agentMessage/delta" => fx.events.push(Event::TextDelta { parent: None, text: text(p, "delta") }),
            "item/started" => {
                let tool = tool_of(&p["item"]);
                if let Some(t) = tool.as_ref().filter(|t| t.name == "Edit") {
                    self.file_paths.insert(t.id.clone(), text(&t.input, "file_path"));
                }
                fx.events.extend(tool.map(|tool| Event::ToolUse { parent: None, tool }));
            }
            "item/completed" if p["item"]["type"] == "agentMessage" => fx.events.push(Event::AssistantText { parent: None, text: text(&p["item"], "text") }),
            "item/completed" => fx.events.extend(tool_result(&p["item"])),
            "thread/tokenUsage/updated" => {
                let usage = &p["tokenUsage"];
                self.window = usage["modelContextWindow"].as_u64().unwrap_or(self.window);
                self.last = usage_of(&usage["last"]);
                fx.events.push(Event::AssistantUsage { parent: None, usage: self.last });
            }
            "account/rateLimits/updated" => fx.events.extend(rate_limit(&p["rateLimits"])),
            "thread/status/changed" => fx.events.push(Event::Status(text(&p["status"], "type"))),
            "thread/settings/updated" => fx.events.extend(p["threadSettings"]["approvalPolicy"].as_str().map(|m| Event::PermissionMode(m.to_string()))),
            "turn/started" => fx.turn = Some(Some(text(&p["turn"], "id"))),
            "turn/completed" => {
                let turn = &p["turn"];
                let status = text(turn, "status");
                let error = text(&turn["error"], "message");
                fx.turn = Some(None);
                fx.events.push(Event::TurnResult {
                    cost_usd: 0.0,
                    is_error: status != "completed",
                    stop_reason: if error.is_empty() { status } else { format!("{status}: {error}") },
                    duration_ms: turn["durationMs"].as_u64().unwrap_or(0),
                    context_window: self.window,
                    usage: self.last,
                });
            }
            _ => {}
        }
    }
}

/// Ajustes que viajan en cada `turn/start`.
#[derive(Debug, Default)]
struct Settings {
    model: String,
    approval: String,
}

/// Estado compartido entre la app y el hilo lector. Nunca se escribe al proceso con el candado tomado:
/// los mensajes van a un hilo escritor por canal, así un stdout lleno no bloquea a nadie.
struct Inner {
    out: Sender<String>,
    next_id: u64,
    thread_id: Option<String>,
    /// Hay un turno enviado y sin terminar (aunque aún no se sepa su id).
    turn_active: bool,
    turn_id: Option<String>,
    /// Entrada del primer turno, escrita antes de que exista el thread.
    queued: Option<Vec<Value>>,
    settings: Settings,
    translator: Translator,
}

impl Inner {
    fn write(&self, msg: &Value) -> io::Result<()> {
        self.out.send(msg.to_string()).map_err(|_| io::Error::other("Codex ya no recibe mensajes"))
    }

    fn request(&mut self, method: &str, params: Value) -> io::Result<u64> {
        self.next_id += 1;
        let id = self.next_id;
        self.write(&json!({ "id": id, "method": method, "params": params }))?;
        Ok(id)
    }

    /// Empieza un turno; si el thread aún no existe lo deja en espera.
    ///
    /// @throws `io::Error` si ya hay un turno en curso o el proceso no recibe.
    fn start_turn(&mut self, input: Vec<Value>) -> io::Result<()> {
        if self.turn_active {
            return Err(io::Error::other("Codex sigue con el turno anterior (interrúmpelo o espera)"));
        }
        self.turn_active = true;
        let Some(thread) = self.thread_id.clone() else {
            self.queued = Some(input);
            return Ok(());
        };
        let mut params = json!({ "threadId": thread, "input": input, "approvalPolicy": self.settings.approval });
        if !self.settings.model.is_empty() {
            params["model"] = json!(self.settings.model);
        }
        match self.request("turn/start", params) {
            Ok(id) => {
                self.translator.turn_requests.insert(id);
                Ok(())
            }
            Err(e) => {
                self.turn_active = false;
                Err(e)
            }
        }
    }

    /// Aplica los efectos de un mensaje del servidor.
    fn apply(&mut self, fx: &Effects) -> io::Result<()> {
        if let Some(id) = &fx.reject {
            self.write(&json!({ "id": id, "error": { "code": UNSUPPORTED, "message": "agent-team no atiende esta petición" } }))?;
        }
        match &fx.turn {
            Some(Some(id)) => self.turn_id = Some(id.clone()),
            Some(None) => {
                self.turn_id = None;
                self.turn_active = false;
            }
            None => {}
        }
        if let Some(thread) = &fx.thread_id {
            self.thread_id = Some(thread.clone());
            if let Some(input) = self.queued.take() {
                self.turn_active = false;
                self.start_turn(input)?;
            }
        }
        Ok(())
    }
}

/// Hilo escritor: una línea por mensaje hasta que el host se suelta o el proceso cierra stdin.
fn write_loop(mut stdin: ChildStdin, rx: Receiver<String>) {
    for line in rx {
        if writeln!(stdin, "{line}").and_then(|()| stdin.flush()).is_err() {
            return;
        }
    }
}

/// `codex app-server` vivo de una pestaña.
pub struct CodexHost {
    child: Child,
    inner: Arc<Mutex<Inner>>,
    tx: Sender<HostMsg>,
    next_control: u64,
}

fn lock(inner: &Arc<Mutex<Inner>>) -> io::Result<std::sync::MutexGuard<'_, Inner>> {
    inner.lock().map_err(|_| io::Error::other("estado de Codex envenenado"))
}

/// Hilo lector: traduce cada línea, aplica efectos y entrega eventos.
fn read_loop(stdout: impl io::Read, inner: Arc<Mutex<Inner>>, tx: Sender<HostMsg>) {
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        let Ok(mut guard) = inner.lock() else { break };
        let fx = guard.translator.translate(&v);
        if let Err(e) = guard.apply(&fx) {
            let _ = tx.send(HostMsg::Stderr(format!("no se pudo escribir a Codex: {e}")));
        }
        drop(guard);
        if !fx.events.is_empty() && tx.send(HostMsg::Events(fx.events)).is_err() {
            return;
        }
    }
    let _ = tx.send(HostMsg::Exited);
}

impl CodexHost {
    /// Lanza `codex app-server`, hace el saludo y crea (o retoma) el thread.
    ///
    /// @param cfg binario, modelo, política de aprobación (`permission_mode`), sandbox, carpeta y thread a retomar.
    /// @returns el host y el canal de eventos.
    /// @throws `io::Error` si el ejecutable no arranca o no acepta la escritura inicial.
    pub fn spawn(cfg: &HostConfig) -> io::Result<(CodexHost, Receiver<HostMsg>)> {
        let mut command = Command::new(&cfg.bin);
        command.arg("app-server").args(&cfg.extra_args).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        if let Some(dir) = &cfg.cwd {
            command.current_dir(dir);
        }
        let mut child = command.spawn()?;
        let stdin = child.stdin.take().ok_or_else(|| io::Error::other("sin stdin"))?;
        let stdout = child.stdout.take().ok_or_else(|| io::Error::other("sin stdout"))?;
        let stderr = child.stderr.take().ok_or_else(|| io::Error::other("sin stderr"))?;
        let (tx, rx) = mpsc::channel();
        forward_stderr(stderr, tx.clone());
        let settings = Settings { model: cfg.model.clone(), approval: cfg.permission_mode.clone() };
        let (out, out_rx) = mpsc::channel();
        thread::spawn(move || write_loop(stdin, out_rx));
        let inner = Arc::new(Mutex::new(Inner { out, next_id: 0, thread_id: None, turn_active: false, turn_id: None, queued: None, settings, translator: Translator::default() }));
        handshake(&mut *lock(&inner)?, cfg)?;
        let reader = (Arc::clone(&inner), tx.clone());
        thread::spawn(move || read_loop(stdout, reader.0, reader.1));
        Ok((CodexHost { child, inner, tx, next_control: 0 }, rx))
    }

    /// Envía un mensaje; si el thread aún no existe se manda en cuanto esté.
    pub fn send_user(&mut self, text: &str, images: &[Attachment]) -> io::Result<()> {
        // Las imágenes van como `localImage`; los PDF, por ruta en el texto para que Codex los lea.
        let paths = write_images(images)?;
        let (docs, pics): (Vec<_>, Vec<_>) = images.iter().zip(paths).partition(|(a, _)| a.is_pdf());
        let mut prompt = text.to_string();
        if !docs.is_empty() {
            let list = docs.iter().map(|(_, p)| format!("- {}", p.display())).collect::<Vec<_>>().join("\n");
            prompt.push_str(&format!("\n\nDocumentos adjuntos (léelos desde estas rutas):\n{list}"));
        }
        let mut input = vec![json!({ "type": "text", "text": prompt })];
        input.extend(pics.into_iter().map(|(_, p)| json!({ "type": "localImage", "path": p })));
        lock(&self.inner)?.start_turn(input)
    }

    /// Interrumpe el turno en curso; sin turno no hace nada.
    ///
    /// @throws `io::Error` si el turno se envió pero Codex aún no le dio id (reintentar en un momento).
    pub fn interrupt(&mut self) -> io::Result<()> {
        let mut inner = lock(&self.inner)?;
        if !inner.turn_active {
            return Ok(());
        }
        if inner.thread_id.is_none() {
            inner.queued = None;
            inner.turn_active = false;
            emit(&self.tx, vec![Event::TurnResult { cost_usd: 0.0, is_error: true, stop_reason: "interrupted".into(), duration_ms: 0, context_window: 0, usage: Usage::default() }]);
            return Ok(());
        }
        let (Some(thread), Some(turn)) = (inner.thread_id.clone(), inner.turn_id.clone()) else {
            return Err(io::Error::other("el turno de Codex aún está arrancando; vuelve a interrumpir en un momento"));
        };
        inner.request("turn/interrupt", json!({ "threadId": thread, "turnId": turn })).map(drop)
    }

    /// Cambia la política de aprobación desde el próximo turno.
    pub fn set_permission_mode(&mut self, mode: &str) -> io::Result<()> {
        lock(&self.inner)?.settings.approval = mode.to_string();
        emit(&self.tx, vec![Event::PermissionMode(mode.to_string())]);
        Ok(())
    }

    /// Cambia el modelo desde el próximo turno (Codex lo valida al ejecutarlo).
    pub fn set_model(&mut self, model: &str) -> io::Result<String> {
        lock(&self.inner)?.settings.model = model.to_string();
        self.next_control += 1;
        let request_id = format!("codex-model-{}", self.next_control);
        emit(&self.tx, vec![Event::ControlOk { request_id: request_id.clone() }]);
        Ok(request_id)
    }

    /// Responde una aprobación: permitir (para la sesión si trae reglas) o rechazar.
    pub fn answer_permission(&mut self, request_id: &str, reply: &PermissionReply) -> io::Result<()> {
        let mut inner = lock(&self.inner)?;
        let available = inner.translator.decisions.remove(request_id).unwrap_or_default();
        let id: Value = request_id.parse::<u64>().map(Value::from).unwrap_or_else(|_| json!(request_id));
        inner.write(&json!({ "id": id, "result": { "decision": decision(reply, &available) } }))
    }
}

/// `initialize`, `initialized` y `thread/start` (o `thread/resume`). El servidor los atiende en orden.
fn handshake(inner: &mut Inner, cfg: &HostConfig) -> io::Result<()> {
    let version = env!("CARGO_PKG_VERSION");
    inner.request("initialize", json!({ "clientInfo": { "name": "agent-team", "title": "agent-team", "version": version }, "capabilities": { "experimentalApi": true } }))?;
    inner.write(&json!({ "method": "initialized" }))?;
    let cwd = cfg.cwd.clone().unwrap_or_else(|| ".".into());
    let id = match &cfg.resume {
        Some(thread) => inner.request("thread/resume", json!({ "threadId": thread, "approvalPolicy": cfg.permission_mode, "sandbox": cfg.sandbox, "excludeTurns": true }))?,
        None => {
            let mut params = json!({ "cwd": cwd, "approvalPolicy": cfg.permission_mode, "sandbox": cfg.sandbox });
            if !cfg.model.is_empty() {
                params["model"] = json!(cfg.model);
            }
            inner.request("thread/start", params)?
        }
    };
    inner.translator.thread_requests.insert(id);
    Ok(())
}

impl Drop for CodexHost {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Mensajes del servidor de un fixture (`dir == "in"`), traducidos en orden.
    fn replay(path: &str, thread_request: u64) -> Vec<Effects> {
        replay_into(&mut Translator::default(), path, thread_request)
    }

    fn replay_into(t: &mut Translator, path: &str, thread_request: u64) -> Vec<Effects> {
        t.thread_requests.insert(thread_request);
        std::fs::read_to_string(path)
            .expect("fixture")
            .lines()
            .filter_map(|l| serde_json::from_str::<Value>(l).ok())
            .filter(|v| v["dir"] == "in")
            .map(|v| t.translate(&v["msg"]))
            .collect()
    }

    fn events(fx: &[Effects]) -> Vec<Event> {
        fx.iter().flat_map(|f| f.events.clone()).collect()
    }

    #[test]
    fn una_sesion_real_se_traduce_a_eventos_del_tui() {
        let fx = replay("tests/fixtures/codex/session.jsonl", 2);
        let ev = events(&fx);
        assert!(matches!(&ev[0], Event::Init { session_id, model, permission_mode } if !session_id.is_empty() && model == "gpt-6-astra" && permission_mode == "untrusted"), "{:?}", ev[0]);
        assert!(fx.iter().any(|f| f.thread_id.is_some()));
        assert!(ev.iter().any(|e| matches!(e, Event::TextDelta { .. })));
        assert!(ev.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Bash" && tool.input["command"].as_str().is_some_and(|c| c.contains("ls -la")))));
        assert!(ev.iter().any(|e| matches!(e, Event::Permission { request_id, tool, .. } if request_id == "0" && tool == "Bash")));
        assert!(ev.iter().any(|e| matches!(e, Event::ToolResult { is_error: false, .. })));
        assert!(ev.iter().any(|e| matches!(e, Event::RateLimit(l) if l.seven_day.is_some())));
        let turns: Vec<_> = ev.iter().filter_map(|e| match e { Event::TurnResult { is_error, context_window, .. } => Some((*is_error, *context_window)), _ => None }).collect();
        assert_eq!(turns.len(), 2);
        assert!(turns.iter().all(|&(err, window)| !err && window == 258_400), "{turns:?}");
        assert!(fx.iter().any(|f| matches!(&f.turn, Some(Some(_)))) && fx.iter().any(|f| f.turn == Some(None)));
    }

    #[test]
    fn el_uso_resta_lo_cacheado_y_la_interrupcion_es_error() {
        let ev = events(&replay("tests/fixtures/codex/session-extra.jsonl", 4));
        let usage = ev.iter().find_map(|e| match e { Event::AssistantUsage { usage, .. } => Some(*usage), _ => None }).expect("uso");
        assert!(usage.cache_read > 0 && usage.context() > usage.cache_read);
        assert!(ev.iter().any(|e| matches!(e, Event::TurnResult { is_error: true, stop_reason, .. } if stop_reason.starts_with("interrupted"))));
    }

    #[test]
    fn la_decision_respeta_las_que_admite_codex() {
        let fixture: Vec<String> = ["accept", "cancel"].map(String::from).to_vec();
        assert_eq!(decision(&PermissionReply::Deny("no".into()), &fixture), "cancel", "sin decline, denegar corta el turno");
        assert_eq!(decision(&PermissionReply::Allow(vec![json!({})]), &fixture), "accept", "sin acceptForSession se acepta una vez");
        let all = FILE_DECISIONS.map(String::from).to_vec();
        assert_eq!(decision(&PermissionReply::Deny("no".into()), &all), "decline");
        assert_eq!(decision(&PermissionReply::Allow(vec![json!({})]), &all), "acceptForSession");
        let mut t = Translator::default();
        replay_into(&mut t, "tests/fixtures/codex/session.jsonl", 2);
        assert!(t.decisions.get("0").is_some_and(|d| d.contains(&"accept".to_string()) && !d.contains(&"decline".to_string())));
    }

    #[test]
    fn el_id_del_turno_llega_con_la_respuesta_y_un_error_libera_el_turno() {
        let mut t = Translator::default();
        t.turn_requests.insert(5);
        assert_eq!(t.translate(&json!({ "id": 5, "result": { "turn": { "id": "t1" } } })).turn, Some(Some("t1".into())));
        t.turn_requests.insert(6);
        assert_eq!(t.translate(&json!({ "id": 6, "error": { "message": "x" } })).turn, Some(None));
    }

    #[test]
    fn la_aprobacion_de_archivo_usa_la_ruta_del_item() {
        let mut t = Translator::default();
        t.translate(&json!({ "method": "item/started", "params": { "item": { "type": "fileChange", "id": "f1", "changes": [{ "path": "/p/a.rs" }] } } }));
        let fx = t.translate(&json!({ "id": 9, "method": "item/fileChange/requestApproval", "params": { "itemId": "f1", "grantRoot": null } }));
        assert!(matches!(&fx.events[0], Event::Permission { input, tool, .. } if tool == "Edit" && input["file_path"] == "/p/a.rs"));
    }

    #[test]
    fn rechaza_peticiones_que_no_atiende_y_reporta_errores() {
        let mut t = Translator::default();
        let fx = t.translate(&json!({ "id": 7, "method": "item/tool/requestUserInput", "params": {} }));
        assert_eq!(fx.reject, Some(json!(7)));
        let fx = t.translate(&json!({ "id": 3, "error": { "code": 1, "message": "modelo inválido" } }));
        assert_eq!(fx.events, vec![Event::ControlError { request_id: "3".into(), message: "modelo inválido".into() }]);
        assert!(t.translate(&json!({ "method": "hook/started", "params": {} })).events.is_empty());
    }
}
