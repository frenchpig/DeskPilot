//! Codex como agente principal, por `codex app-server` (JSON-RPC por stdio, una línea por mensaje).
//!
//! El traductor es puro y se prueba con los fixtures de `tests/fixtures/codex`; el host
//! comparte stdin entre la app (mensajes, permisos) y el hilo lector (arranque y rechazos).
//! Protocolo documentado en `docs/backends.md`.

use std::collections::{HashMap, HashSet};
use std::io::{self, BufReader, Write};
use std::process::ChildStdin;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{Value, json};

use crate::attach::Attachment;
use crate::backend::{ChildProc, emit, exit_reporter, forward_stderr_then, spawn_owned, write_images};
use crate::bridge::{MAX_PROVIDER_LINE_BYTES, for_each_bounded_line};
use crate::event::{Event, ToolUse, Usage};
use crate::host::{HostConfig, HostMsg};
use crate::model::PermissionReply;
use crate::usage::{RateLimit, Window};

/// Minutos de la ventana semanal y de la de 5 h en `account/rateLimits/updated`.
const WEEK_MINS: u64 = 10_080;
const FIVE_HOURS_MINS: u64 = 300;
/// Error JSON-RPC «método no soportado» para peticiones del servidor que el TUI no atiende.
const UNSUPPORTED: i64 = -32_601;
/// Tiempo máximo para que EOF libere el escritor del thread antes de matar el proceso.
const SHUTDOWN_GRACE: std::time::Duration = std::time::Duration::from_secs(2);

/// Lo que el hilo lector debe hacer además de entregar eventos.
#[derive(Debug, Default, PartialEq)]
pub struct Effects {
    pub events: Vec<Event>,
    pub initialized: bool,
    pub resolved_effort: Option<String>,
    pub models_cursor: Option<String>,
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
    pub initialize_request: Option<u64>,
    /// Solicitudes de preguntas pendientes; conserva su forma para validar la respuesta.
    pub questions: HashMap<String, Value>,
    model_requests: HashSet<u64>,
    models: Vec<String>,
    /// Ids de nuestras peticiones `thread/start` o `thread/resume`.
    pub thread_requests: HashSet<u64>,
    /// Thread principal: los eventos de subagentes no pertenecen al chat de esta sesión.
    root_thread_id: Option<String>,
    /// Hijos que aún trabajan; permite abrir otra ronda al reanudar uno terminado.
    active_agents: HashSet<String>,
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
            let paths: Vec<String> = item["changes"].as_array().into_iter().flatten().map(|c| text(c, "path")).filter(|p| !p.is_empty()).collect();
            let first = paths.first().cloned().unwrap_or_default();
            ("Edit".to_string(), json!({ "file_path": first, "paths": paths, "changes": item["changes"] }))
        }
        "mcpToolCall" => (format!("mcp__{}__{}", text(item, "server"), text(item, "tool")), item["arguments"].clone()),
        "collabAgentToolCall" => {
            let name = if item["tool"] == "spawnAgent" { "Task".into() } else { format!("Agent {}", text(item, "tool")) };
            (name, json!({ "description": item["prompt"], "model": item["model"], "receiver_thread_ids": item["receiverThreadIds"] }))
        }
        "webSearch" => ("WebSearch".to_string(), json!({ "query": item["query"] })),
        _ => return None,
    };
    Some(ToolUse { id, name, input })
}

/// Salida de una herramienta terminada: la agregada del comando, el resultado o error de MCP o los cambios de archivo.
fn tool_output(item: &Value) -> String {
    match item["type"].as_str() {
        Some("mcpToolCall") => mcp_output(item),
        Some("fileChange") => item["changes"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|c| format!("{} {}", c["kind"]["type"].as_str().or_else(|| c["kind"].as_str()).unwrap_or("cambio"), text(c, "path")))
            .collect::<Vec<_>>()
            .join("\n"),
        _ => text(item, "aggregatedOutput"),
    }
}

/// Texto de una llamada MCP terminada: su error si falló o los textos de `result.content`.
fn mcp_output(item: &Value) -> String {
    if let Some(message) = item["error"]["message"].as_str().filter(|m| !m.is_empty()) {
        return message.to_string();
    }
    let parts: Vec<&str> = item["result"]["content"].as_array().into_iter().flatten().filter_map(|c| c["text"].as_str()).collect();
    if !parts.is_empty() {
        return parts.join("\n");
    }
    if item["result"]["structuredContent"].is_null() { String::new() } else { item["result"]["structuredContent"].to_string() }
}

/// Resultado de una herramienta terminada.
fn tool_result(item: &Value) -> Option<Event> {
    tool_of(item)?;
    let status = text(item, "status");
    let failed = matches!(status.as_str(), "failed" | "declined" | "interrupted") || item["exitCode"].as_i64().is_some_and(|c| c != 0) || !item["error"].is_null();
    Some(Event::ToolResult { parent: None, id: text(item, "id"), is_error: failed, text: tool_output(item) })
}

/// Razonamiento de un item `reasoning` terminado: su resumen o, si no lo hay, su contenido.
fn reasoning_text(item: &Value) -> String {
    let join = |key: &str| item[key].as_array().into_iter().flatten().filter_map(Value::as_str).collect::<Vec<_>>().join("\n\n");
    let summary = join("summary");
    if summary.trim().is_empty() { join("content") } else { summary }
}

/// Traduce IDs y estados de la llamada de colaboración del thread principal al panel de agentes.
///
/// @param item `collabAgentToolCall` completo del app-server.
/// @param active hijos actualmente activos de este thread.
/// @returns inicios de hijos creados o reanudados y cierres confirmados por `agentsStates`.
fn collab_agent_events(item: &Value, active: &mut HashSet<String>) -> Vec<Event> {
    let mut events = Vec::new();
    if item["status"] == "completed" {
        for child in item["receiverThreadIds"].as_array().into_iter().flatten().filter_map(Value::as_str).filter(|id| !id.is_empty()) {
            let starts = matches!(item["tool"].as_str(), Some("spawnAgent" | "resumeAgent" | "followupTask" | "sendInput"))
                || matches!(item["agentsStates"][child]["status"].as_str(), Some("running" | "pendingInit"));
            if starts && active.insert(child.into()) {
                events.push(Event::TaskStarted {
                    task_id: child.into(), tool_use_id: text(item, "id"),
                    description: text(item, "prompt"), agent_type: text(item, "model"),
                });
            }
        }
    }
    if let Some(states) = item["agentsStates"].as_object() {
        for (child, state) in states {
            let status = text(state, "status");
            if matches!(status.as_str(), "completed" | "errored" | "interrupted" | "shutdown" | "notFound") && active.remove(child) {
                events.push(Event::TaskDone { task_id: child.clone(), status, summary: text(state, "message") });
            }
        }
    }
    events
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
        if self.model_requests.remove(&id) {
            if let Some(error) = v.get("error") {
                fx.events.push(Event::ControlError { request_id: id.to_string(), message: format!("no se pudo obtener el catálogo de modelos: {}", text(error, "message")) });
                return;
            }
            for model in v["result"]["data"].as_array().into_iter().flatten() {
                let name = text(model, "model");
                if model["hidden"] != true && !name.is_empty() && !self.models.contains(&name) {
                    self.models.push(name);
                }
            }
            fx.models_cursor = v["result"]["nextCursor"].as_str().map(str::to_string);
            fx.events.push(Event::ModelCatalog(self.models.clone()));
            return;
        }
        let turn_request = self.turn_requests.remove(&id);
        if let Some(err) = v.get("error") {
            let starting = self.thread_requests.remove(&id) || self.initialize_request == Some(id);
            self.control_requests.remove(&id);
            if turn_request || starting {
                fx.turn = Some(None);
                fx.events.push(Event::TurnResult { cost_usd: 0.0, is_error: true, stop_reason: text(err, "message"), duration_ms: 0, context_window: 0, usage: Usage::default() });
            }
            fx.events.push(Event::ControlError { request_id: id.to_string(), message: text(err, "message") });
            return;
        }
        let r = &v["result"];
        if self.initialize_request == Some(id) {
            self.initialize_request = None;
            fx.initialized = true;
            return;
        }
        if turn_request {
            if let Some(id) = r["turn"]["id"].as_str() {
                fx.turn = Some(Some(id.into()));
            }
        } else if self.thread_requests.remove(&id) {
            fx.resolved_effort = r["reasoningEffort"].as_str().map(str::to_string);
            let thread = text(&r["thread"], "id");
            self.root_thread_id = Some(thread.clone());
            let mode = r["approvalPolicy"].as_str().map(str::to_string).unwrap_or_else(|| r["approvalPolicy"].to_string());
            fx.events.push(Event::Init { session_id: thread.clone(), model: text(r, "model"), permission_mode: mode });
            fx.thread_id = Some(thread);
        } else if self.control_requests.remove(&id) {
            fx.events.push(Event::ControlOk { request_id: id.to_string() });
        }
    }

    fn server_request(&mut self, method: &str, id: &Value, p: &Value, fx: &mut Effects) {
        if method == "item/tool/requestUserInput" {
            let request_id = id.to_string();
            let questions = p["questions"].as_array();
            let valid = questions.is_some_and(|qs| {
                let mut ids = HashSet::new();
                !qs.is_empty() && qs.iter().all(|q| !text(q, "id").is_empty() && !text(q, "question").is_empty() && ids.insert(text(q, "id")))
            });
            if valid {
                self.questions.insert(request_id.clone(), p.clone());
                fx.events.push(Event::Ask { request_id, input: p.clone() });
            } else {
                fx.reject = Some(id.clone());
            }
            return;
        }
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
        let suggestions = if available.iter().any(|d| d == "acceptForSession") { vec![json!({ "destination": "session" })] } else { Vec::new() };
        self.decisions.insert(request_id.clone(), available);
        fx.events.push(Event::Permission { request_id, tool: tool.into(), input, suggestions, description: text(p, "reason") });
    }

    fn notification(&mut self, method: &str, p: &Value, fx: &mut Effects) {
        if let (Some(root), Some(thread)) = (self.root_thread_id.as_deref(), p["threadId"].as_str())
            && thread != root {
            return;
        }
        if p["item"]["type"] == "collabAgentToolCall"
            && self.root_thread_id.as_deref().is_some_and(|root| p["item"]["senderThreadId"].as_str().is_some_and(|sender| sender != root)) {
            return;
        }
        match method {
            "serverRequest/resolved" => {
                let id = p["requestId"].to_string();
                self.questions.remove(&id);
                self.decisions.remove(&id);
                fx.events.push(Event::ControlCancel { request_id: id });
            }
            "turn/plan/updated" => {
                use crate::insights::{PlanItem, PlanStatus};
                let plan = p["plan"].as_array().into_iter().flatten().filter_map(|step| {
                    let title = text(step, "step");
                    let status = match step["status"].as_str()? {
                        "pending" => PlanStatus::Pending,
                        "inProgress" => PlanStatus::InProgress,
                        "completed" => PlanStatus::Completed,
                        _ => return None,
                    };
                    (!title.is_empty()).then_some(PlanItem { text: title, status })
                }).collect();
                fx.events.push(Event::PlanUpdated(plan));
            }
            "item/plan/delta" => fx.events.push(Event::TextDelta { parent: None, text: text(p, "delta") }),
            "item/agentMessage/delta" => fx.events.push(Event::TextDelta { parent: None, text: text(p, "delta") }),
            "item/reasoning/summaryTextDelta" | "item/reasoning/textDelta" => fx.events.push(Event::ThinkingDelta { text: text(p, "delta") }),
            "item/reasoning/summaryPartAdded" => fx.events.push(Event::ThinkingDelta { text: "\n\n".into() }),
            "item/completed" if p["item"]["type"] == "reasoning" => fx.events.push(Event::Thinking { text: reasoning_text(&p["item"]) }),
            "item/started" => {
                let tool = tool_of(&p["item"]);
                if let Some(t) = tool.as_ref().filter(|t| t.name == "Edit") {
                    self.file_paths.insert(t.id.clone(), text(&t.input, "file_path"));
                }
                fx.events.extend(tool.map(|tool| Event::ToolUse { parent: None, tool }));
            }
            "item/completed" if matches!(p["item"]["type"].as_str(), Some("agentMessage" | "plan")) => fx.events.push(Event::AssistantText { parent: None, text: text(&p["item"], "text") }),
            "item/completed" => {
                fx.events.extend(tool_result(&p["item"]));
                if p["item"]["type"] == "collabAgentToolCall" {
                    fx.events.extend(collab_agent_events(&p["item"], &mut self.active_agents));
                }
            }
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
                for (request_id, _) in self.questions.drain() {
                    fx.events.push(Event::ControlCancel { request_id });
                }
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
    collaboration: String,
    effort: Option<String>,
    developer_instructions: Option<String>,
}

/// Estado compartido entre la app y el hilo lector. Nunca se escribe al proceso con el candado tomado:
/// los mensajes van a un hilo escritor por canal, así un stdout lleno no bloquea a nadie.
struct Inner {
    startup: Option<HostConfig>,
    failure: Option<String>,
    out: Sender<Option<String>>,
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
        self.out.send(Some(msg.to_string())).map_err(|_| io::Error::other("Codex ya no recibe mensajes"))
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
        if let Some(error) = &self.failure {
            return Err(io::Error::other(format!("Codex no pudo iniciar la conversación: {error}")));
        }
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
        let dev = self.settings.developer_instructions.as_deref().filter(|s| !s.is_empty());
        params["collaborationMode"] = json!({ "mode": self.settings.collaboration, "settings": {
            "model": self.settings.model, "reasoning_effort": self.settings.effort, "developer_instructions": dev
        } });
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
        if fx.initialized && let Some(cfg) = self.startup.take() {
            start_thread(self, &cfg)?;
        }
        if let Some(cursor) = &fx.models_cursor {
            self.request_models(Some(cursor))?;
        }
        for event in &fx.events {
            if let Event::ControlError { message, .. } = event
                && self.thread_id.is_none() && fx.turn == Some(None) {
                self.failure = Some(message.clone());
            }
            if let Event::Init { model, .. } = event && self.settings.model.is_empty() {
                self.settings.model = model.clone();
            }
        }
        if self.settings.effort.is_none() {
            self.settings.effort = fx.resolved_effort.clone();
        }
        if let Some(id) = &fx.reject {
            self.write(&json!({ "id": id, "error": { "code": UNSUPPORTED, "message": "agent-team no atiende esta petición" } }))?;
        }
        match &fx.turn {
            Some(Some(id)) => self.turn_id = Some(id.clone()),
            Some(None) => {
                self.turn_id = None;
                self.turn_active = false;
                self.queued = None;
            }
            None => {}
        }
        if let Some(thread) = &fx.thread_id {
            self.thread_id = Some(thread.clone());
            self.request_models(None)?;
            if let Some(input) = self.queued.take() {
                self.turn_active = false;
                self.start_turn(input)?;
            }
        }
        Ok(())
    }

    /// Pide una página del catálogo; los ids se registran para separarla de los turnos.
    fn request_models(&mut self, cursor: Option<&str>) -> io::Result<()> {
        let id = self.request("model/list", json!({ "cursor": cursor, "limit": 100 }))?;
        self.translator.model_requests.insert(id);
        Ok(())
    }
}

/// Hilo escritor: una línea por mensaje hasta que el host se suelta o el proceso cierra stdin.
fn write_loop(mut stdin: ChildStdin, rx: Receiver<Option<String>>) {
    for line in rx {
        let Some(line) = line else { return };
        if writeln!(stdin, "{line}").and_then(|()| stdin.flush()).is_err() {
            return;
        }
    }
}

/// `codex app-server` vivo de una pestaña.
pub struct CodexHost {
    /// Se conserva para matarlo y recogerlo al cerrar la pestaña.
    _child: ChildProc,
    inner: Arc<Mutex<Inner>>,
    tx: Sender<HostMsg>,
    next_control: u64,
}

impl CodexHost {
    /// Estado de salida si el proceso ya terminó, sin esperar.
    pub fn poll_exit(&self) -> Option<std::process::ExitStatus> {
        self._child.poll_exit()
    }
}

impl Drop for CodexHost {
    fn drop(&mut self) {
        if let Ok(inner) = self.inner.lock() {
            let _ = inner.out.send(None);
        }
        self._child.wait_gracefully(SHUTDOWN_GRACE);
    }
}

fn lock(inner: &Arc<Mutex<Inner>>) -> io::Result<std::sync::MutexGuard<'_, Inner>> {
    inner.lock().map_err(|_| io::Error::other("estado de Codex envenenado"))
}

/// Hilo lector: traduce cada línea, aplica efectos y entrega eventos.
///
/// Las líneas mayores que `MAX_PROVIDER_LINE_BYTES` se descartan con un aviso por stderr.
///
/// @param finish produce el `HostMsg::Exited` una vez cerrado el stdout (ver `exit_reporter`).
fn read_loop(stdout: impl io::Read, inner: Arc<Mutex<Inner>>, tx: Sender<HostMsg>, finish: impl FnOnce() -> HostMsg) {
    let mut receiver_gone = false;
    for_each_bounded_line(
        &mut BufReader::new(stdout),
        MAX_PROVIDER_LINE_BYTES,
        |line| {
            let Ok(v) = serde_json::from_slice::<Value>(line) else { return true };
            let Ok(mut guard) = inner.lock() else { return false };
            let fx = guard.translator.translate(&v);
            if let Err(e) = guard.apply(&fx) {
                let _ = tx.send(HostMsg::Stderr(format!("no se pudo escribir a Codex: {e}")));
            }
            drop(guard);
            receiver_gone = !fx.events.is_empty() && tx.send(HostMsg::Events(fx.events)).is_err();
            !receiver_gone
        },
        || {
            let _ = tx.send(HostMsg::Stderr(format!("línea de Codex descartada: supera {MAX_PROVIDER_LINE_BYTES} bytes")));
        },
    );
    if !receiver_gone {
        let _ = tx.send(finish());
    }
}

impl CodexHost {
    /// Lanza `codex app-server`, hace el saludo y crea (o retoma) el thread.
    ///
    /// @param cfg binario, modelo, política de aprobación (`permission_mode`), sandbox, carpeta y thread a retomar.
    /// @returns el host y el canal de eventos.
    /// @throws `io::Error` si el ejecutable no arranca o no acepta la escritura inicial.
    pub fn spawn(cfg: &HostConfig) -> io::Result<(CodexHost, Receiver<HostMsg>)> {
        if !matches!(cfg.collaboration_mode.as_str(), "" | "default" | "plan") {
            return Err(io::Error::other("collaboration_mode debe ser default o plan"));
        }
        let mut command = crate::cli_resolve::command(&cfg.bin)?;
        crate::host::configure_mission_env(&mut command, cfg);
        command.arg("app-server").args(&cfg.extra_args);
        if let Some(dir) = &cfg.cwd {
            command.current_dir(dir);
        }
        let (child, stdin, stdout, stderr) = spawn_owned(&mut command)?;
        let (tx, rx) = mpsc::channel();
        let (err_done_tx, err_done) = mpsc::channel::<()>();
        let tail = forward_stderr_then(stderr, tx.clone(), Some(err_done_tx));
        let finish = exit_reporter(&child, tail, err_done);
        let developer_instructions = (!cfg.system_prompt.is_empty()).then(|| cfg.system_prompt.clone());
        let settings = Settings {
            model: cfg.model.clone(),
            approval: cfg.permission_mode.clone(),
            collaboration: if cfg.collaboration_mode.is_empty() { "default".into() } else { cfg.collaboration_mode.clone() },
            effort: (!cfg.reasoning_effort.is_empty()).then(|| cfg.reasoning_effort.clone()),
            developer_instructions,
        };
        let (out, out_rx) = mpsc::channel();
        thread::spawn(move || write_loop(stdin, out_rx));
        let inner = Arc::new(Mutex::new(Inner { startup: Some(cfg.clone()), failure: None, out, next_id: 0, thread_id: None, turn_active: false, turn_id: None, queued: None, settings, translator: Translator::default() }));
        handshake(&mut *lock(&inner)?)?;
        let reader = (Arc::clone(&inner), tx.clone());
        thread::spawn(move || read_loop(stdout, reader.0, reader.1, finish));
        Ok((CodexHost { _child: child, inner, tx, next_control: 0 }, rx))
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
        if !matches!(mode, "untrusted" | "on-request" | "never") {
            return Err(io::Error::other("política de aprobación de Codex no válida"));
        }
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
        let available = inner.translator.decisions.get(request_id).ok_or_else(|| io::Error::other("el permiso de Codex ya no está pendiente"))?;
        let id: Value = serde_json::from_str(request_id).map_err(io::Error::other)?;
        inner.write(&json!({ "id": id, "result": { "decision": decision(reply, available) } }))?;
        inner.translator.decisions.remove(request_id);
        Ok(())
    }

    /// Configura la colaboración para el siguiente turno sin alterar aprobaciones ni sandbox.
    /// @param mode `plan` o `default`. @throws modo inválido o canal cerrado.
    pub fn set_collaboration_mode(&mut self, mode: &str) -> io::Result<()> {
        if !matches!(mode, "plan" | "default") {
            return Err(io::Error::other("modo de colaboración inválido"));
        }
        lock(&self.inner)?.settings.collaboration = mode.into();
        emit(&self.tx, vec![Event::CollaborationMode(mode.into())]);
        Ok(())
    }

    /// Compacta un thread libre. @throws si no está listo, hay un turno activo o falla el canal.
    pub fn compact(&mut self) -> io::Result<()> {
        let mut inner = lock(&self.inner)?;
        if inner.turn_active {
            return Err(io::Error::other("espera a que termine el turno para compactar"));
        }
        let thread = inner.thread_id.clone().ok_or_else(|| io::Error::other("Codex aún está arrancando"))?;
        let id = inner.request("thread/compact/start", json!({ "threadId": thread }))?;
        inner.translator.turn_requests.insert(id);
        inner.turn_active = true;
        Ok(())
    }

    /// Traduce el formulario común a respuestas de Codex por id; cancelar devuelve respuestas vacías.
    /// @throws si la pregunta caducó, faltan respuestas o falla el canal; conserva la pregunta para reintentar.
    pub fn respond(&mut self, request_id: &str, response: Value) -> io::Result<()> {
        let mut inner = lock(&self.inner)?;
        let questions = inner.translator.questions.get(request_id).ok_or_else(|| io::Error::other("la pregunta de Codex ya no está pendiente"))?;
        let result = question_response(questions, &response)?;
        let id: Value = serde_json::from_str(request_id).map_err(io::Error::other)?;
        inner.write(&json!({ "id": id, "result": result }))?;
        inner.translator.questions.remove(request_id);
        Ok(())
    }
}

/// Convierte respuestas del formulario al protocolo. @throws si falta una respuesta requerida.
fn question_response(input: &Value, response: &Value) -> io::Result<Value> {
    let mut answers = serde_json::Map::new();
    if response["behavior"] == "allow" {
        for question in input["questions"].as_array().into_iter().flatten() {
            let id = text(question, "id");
            let answer = response["updatedInput"]["answers"][&id].as_str().filter(|s| !s.trim().is_empty()).ok_or_else(|| io::Error::other("faltan respuestas a las preguntas de Codex"))?;
            answers.insert(id, json!({ "answers": [answer] }));
        }
    }
    Ok(json!({ "answers": answers }))
}

/// `initialize`, `initialized` y `thread/start` (o `thread/resume`). El servidor los atiende en orden.
fn handshake(inner: &mut Inner) -> io::Result<()> {
    let version = env!("CARGO_PKG_VERSION");
    let id = inner.request("initialize", json!({ "clientInfo": { "name": "agent-team", "title": "agent-team", "version": version }, "capabilities": { "experimentalApi": true } }))?;
    inner.translator.initialize_request = Some(id);
    Ok(())
}

/// Crea o reanuda el thread únicamente después de confirmar `initialize`.
fn start_thread(inner: &mut Inner, cfg: &HostConfig) -> io::Result<()> {
    inner.write(&json!({ "method": "initialized" }))?;
    let cwd = cfg.cwd.clone().unwrap_or_else(|| ".".into());
    let mut params = json!({ "approvalPolicy": cfg.permission_mode, "sandbox": cfg.sandbox });
    if !cfg.model.is_empty() {
        params["model"] = json!(cfg.model);
    }
    let method = match &cfg.resume {
        Some(thread) => {
            params["threadId"] = json!(thread);
            params["excludeTurns"] = json!(true);
            "thread/resume"
        }
        None => { params["cwd"] = json!(cwd); "thread/start" }
    };
    let id = inner.request(method, params)?;
    inner.translator.thread_requests.insert(id);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn instrucciones_de_sesion_llegan_al_turno_codex_en_ambos_modos() {
        use std::os::unix::fs::PermissionsExt;
        let script = std::env::temp_dir().join(format!("codex-orchestrator-{}.sh", std::process::id()));
        std::fs::write(&script, "#!/bin/sh\nexec cat >/dev/null\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        let mut config = cfg();
        config.bin = script.to_string_lossy().into();
        config.extra_args.clear();
        config.system_prompt = crate::orchestration::prompt(None).unwrap();
        let (host, _) = CodexHost::spawn(&config).unwrap();
        let mut inner = host.inner.lock().unwrap();
        assert_eq!(inner.settings.developer_instructions.as_deref(), Some(config.system_prompt.as_str()));
        let (tx, rx) = mpsc::channel();
        inner.out = tx;
        inner.thread_id = Some("thread-test".into());
        inner.startup = None;
        for mode in ["default", "plan"] {
            inner.settings.collaboration = mode.into();
            inner.turn_active = false;
            inner.start_turn(vec![json!({"type":"text","text":"tarea"})]).unwrap();
            let turn = message(&rx);
            assert_eq!(turn["method"], "turn/start");
            assert_eq!(turn["params"]["collaborationMode"]["settings"]["developer_instructions"], config.system_prompt);
        }
        drop(inner);
        drop(host);
        std::fs::remove_file(script).unwrap();
    }

    #[test]
    fn el_razonamiento_de_codex_se_transmite_y_se_cierra_con_su_resumen() {
        let mut translator = Translator::default();
        let delta = translator.translate(&json!({ "method": "item/reasoning/summaryTextDelta", "params": { "threadId": "t", "delta": "Pienso" } }));
        assert!(matches!(&delta.events[..], [Event::ThinkingDelta { text }] if text == "Pienso"));
        let done = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "t", "item": { "type": "reasoning", "id": "r1", "summary": ["Plan A", "Plan B"], "content": [] } } }));
        assert!(matches!(&done.events[..], [Event::Thinking { text }] if text == "Plan A\n\nPlan B"), "{:?}", done.events);
    }

    #[test]
    fn mcp_y_cambios_de_archivo_de_codex_dejan_salida_legible() {
        let ok = json!({ "type": "mcpToolCall", "id": "m1", "server": "srv", "tool": "buscar", "status": "completed", "arguments": {}, "result": { "content": [{ "type": "text", "text": "hallado" }] } });
        assert!(matches!(tool_result(&ok), Some(Event::ToolResult { is_error: false, text, .. }) if text == "hallado"));
        let bad = json!({ "type": "mcpToolCall", "id": "m2", "server": "srv", "tool": "buscar", "status": "failed", "arguments": {}, "error": { "message": "sin permiso" } });
        assert!(matches!(tool_result(&bad), Some(Event::ToolResult { is_error: true, text, .. }) if text == "sin permiso"));
        let files = json!({ "type": "fileChange", "id": "f1", "status": "completed", "changes": [{ "path": "/a.rs", "kind": { "type": "update" } }, { "path": "/b.rs", "kind": { "type": "add" } }] });
        let tool = tool_of(&files).expect("herramienta");
        assert_eq!(tool.input["paths"], json!(["/a.rs", "/b.rs"]));
        assert!(matches!(tool_result(&files), Some(Event::ToolResult { text, .. }) if text == "update /a.rs\nadd /b.rs"));
    }

    #[test]
    fn eventos_del_thread_hijo_no_cierran_ni_mezclan_la_respuesta_raiz() {
        let mut translator = Translator::default();
        translator.thread_requests.insert(1);
        translator.translate(&json!({ "id": 1, "result": { "thread": { "id": "root" }, "model": "codex", "approvalPolicy": "never" } }));
        let child = translator.translate(&json!({ "method": "item/agentMessage/delta", "params": { "threadId": "child", "delta": "respuesta hija" } }));
        assert!(child.events.is_empty());
        let child = translator.translate(&json!({ "method": "turn/completed", "params": { "threadId": "child", "turn": { "status": "completed" } } }));
        assert!(child.events.is_empty() && child.turn.is_none());
        let root = translator.translate(&json!({ "method": "item/agentMessage/delta", "params": { "threadId": "root", "delta": "respuesta raíz" } }));
        assert!(matches!(&root.events[..], [Event::TextDelta { parent: None, text }] if text == "respuesta raíz"));
    }

    #[test]
    fn llamada_de_colaboracion_anuncia_y_cierra_al_subagente() {
        let mut translator = Translator::default();
        let item = json!({ "type": "collabAgentToolCall", "id": "call-1", "tool": "spawnAgent", "senderThreadId": "root", "receiverThreadIds": ["child"], "prompt": "Investiga el fallo", "model": "codex", "status": "inProgress", "agentsStates": {} });
        let started = translator.translate(&json!({ "method": "item/started", "params": { "threadId": "root", "item": item } }));
        assert!(started.events.iter().any(|event| matches!(event, Event::ToolUse { tool, .. } if tool.name == "Task" && tool.id == "call-1")));
        let completed = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-1", "tool": "spawnAgent", "senderThreadId": "root", "receiverThreadIds": ["child"], "prompt": "Investiga el fallo", "status": "completed", "agentsStates": { "child": { "status": "running", "message": null } } } } }));
        assert!(completed.events.iter().any(|event| matches!(event, Event::TaskStarted { task_id, tool_use_id, .. } if task_id == "child" && tool_use_id == "call-1")));
        let waited = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-2", "tool": "wait", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "completed", "agentsStates": { "child": { "status": "completed", "message": "Informe entregado" } } } } }));
        assert!(waited.events.iter().any(|event| matches!(event, Event::TaskDone { task_id, status, summary } if task_id == "child" && status == "completed" && summary == "Informe entregado")));
        let resumed = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-3", "tool": "followupTask", "senderThreadId": "root", "receiverThreadIds": ["child"], "prompt": "Revisa una segunda causa", "status": "completed", "agentsStates": { "child": { "status": "running", "message": null } } } } }));
        assert!(resumed.events.iter().any(|event| matches!(event, Event::TaskStarted { task_id, tool_use_id, .. } if task_id == "child" && tool_use_id == "call-3")));
        let waited_again = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-4", "tool": "wait", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "completed", "agentsStates": { "child": { "status": "completed", "message": "Segunda respuesta" } } } } }));
        assert!(waited_again.events.iter().any(|event| matches!(event, Event::TaskDone { task_id, summary, .. } if task_id == "child" && summary == "Segunda respuesta")));
        let resumed_again = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-6", "tool": "resumeAgent", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "completed", "agentsStates": { "child": { "status": "running", "message": null } } } } }));
        assert!(resumed_again.events.iter().any(|event| matches!(event, Event::TaskStarted { task_id, tool_use_id, .. } if task_id == "child" && tool_use_id == "call-6")));
        let finished = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-7", "tool": "wait", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "completed", "agentsStates": { "child": { "status": "completed", "message": "Tercera respuesta" } } } } }));
        let sent = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-9", "tool": "sendInput", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "completed", "agentsStates": { "child": { "status": "running", "message": null } } } } }));
        assert!(sent.events.iter().any(|event| matches!(event, Event::TaskStarted { task_id, .. } if task_id == "child")));
        let finished_again = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-10", "tool": "wait", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "completed", "agentsStates": { "child": { "status": "completed", "message": "Cuarta respuesta" } } } } }));
        let mut state = crate::model::State::default();
        for effects in [started, completed, waited, resumed, waited_again, resumed_again, finished, sent, finished_again] {
            for event in effects.events { state.apply(event); }
        }
        assert_eq!(state.past_rounds.len(), 4);
        assert_eq!(state.working_agents(), 0);
        let interrupted = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-5", "tool": "wait", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "interrupted", "agentsStates": {} } } }));
        assert!(interrupted.events.iter().any(|event| matches!(event, Event::ToolResult { id, is_error: true, .. } if id == "call-5")));
        let failed = translator.translate(&json!({ "method": "item/completed", "params": { "threadId": "root", "item": { "type": "collabAgentToolCall", "id": "call-8", "tool": "followupTask", "senderThreadId": "root", "receiverThreadIds": ["child"], "status": "failed", "agentsStates": {} } } }));
        assert!(!failed.events.iter().any(|event| matches!(event, Event::TaskStarted { .. })));
    }

    fn inner(cfg: HostConfig) -> (Inner, Receiver<Option<String>>) {
        let (out, rx) = mpsc::channel();
        (Inner {
            settings: Settings { model: cfg.model.clone(), approval: cfg.permission_mode.clone(), collaboration: cfg.collaboration_mode.clone(), effort: None, developer_instructions: None },
            startup: Some(cfg), failure: None, out, next_id: 0, thread_id: None, turn_active: false, turn_id: None, queued: None, translator: Translator::default(),
        }, rx)
    }

    #[test]
    fn linea_sobredimensionada_se_descarta_con_aviso_y_el_lector_termina() {
        let big = "x".repeat(MAX_PROVIDER_LINE_BYTES + 1);
        let stream = format!("{{\"method\":\"x\",\"pad\":\"{big}\"}}\n{{\"method\":\"y\"}}\n");
        let (tx, rx) = mpsc::channel();
        let (state, _out) = inner(cfg());
        let exited = || HostMsg::Exited { code: Some(0), signal: None, stderr_tail: None };
        read_loop(io::Cursor::new(stream.into_bytes()), Arc::new(Mutex::new(state)), tx, exited);
        let msgs: Vec<HostMsg> = rx.try_iter().collect();
        assert!(msgs.iter().any(|m| matches!(m, HostMsg::Stderr(s) if s.contains("descartada"))), "{msgs:?}");
        assert!(matches!(msgs.last(), Some(HostMsg::Exited { .. })), "{msgs:?}");
    }

    fn message(rx: &Receiver<Option<String>>) -> Value {
        serde_json::from_str(&rx.try_recv().expect("mensaje").expect("petición")).expect("json")
    }

    fn cfg() -> HostConfig {
        HostConfig::from_agent(crate::config::Config::default().codex(), Some("/tmp".into()), None)
    }

    #[test]
    fn espera_initialize_y_usa_modelo_resuelto_en_plan_con_never() {
        let mut config = cfg();
        config.permission_mode = "never".into();
        config.collaboration_mode = "plan".into();
        let (mut inner, rx) = inner(config);
        handshake(&mut inner).unwrap();
        assert_eq!(message(&rx)["method"], "initialize");
        inner.start_turn(vec![json!({ "type": "text", "text": "diseña" })]).unwrap();
        assert!(rx.try_recv().is_err(), "no envía thread ni turno antes del saludo");
        let fx = inner.translator.translate(&json!({ "id": 1, "result": {} }));
        inner.apply(&fx).unwrap();
        assert_eq!(message(&rx)["method"], "initialized");
        let start = message(&rx);
        assert_eq!(start["params"]["approvalPolicy"], "never");
        assert_eq!(start["params"]["sandbox"], "workspace-write");
        let fx = inner.translator.translate(&json!({ "id": 2, "result": { "thread": { "id": "thread" }, "model": "modelo-cuenta", "approvalPolicy": "never", "reasoningEffort": "high" } }));
        inner.apply(&fx).unwrap();
        assert_eq!(message(&rx)["method"], "model/list");
        let turn = message(&rx);
        assert_eq!(turn["method"], "turn/start");
        assert_eq!(turn["params"]["approvalPolicy"], "never");
        assert_eq!(turn["params"]["collaborationMode"], json!({ "mode": "plan", "settings": { "model": "modelo-cuenta", "reasoning_effort": "high", "developer_instructions": null } }));
        inner.apply(&Effects { turn: Some(None), ..Effects::default() }).unwrap();
        inner.settings.collaboration = "default".into();
        inner.start_turn(Vec::new()).unwrap();
        let normal = message(&rx);
        assert_eq!(normal["params"]["collaborationMode"]["mode"], "default");
        assert_eq!(normal["params"]["approvalPolicy"], "never", "salir de plan no cambia permisos");
    }

    #[test]
    fn un_arranque_rechazado_libera_el_turno_y_no_deja_mensajes_atrapados() {
        let (mut inner, _) = inner(cfg());
        inner.translator.initialize_request = Some(1);
        inner.start_turn(Vec::new()).unwrap();
        let fx = inner.translator.translate(&json!({ "id": 1, "error": { "message": "config inválida" } }));
        inner.apply(&fx).unwrap();
        assert!(!inner.turn_active && inner.queued.is_none());
        assert!(inner.start_turn(Vec::new()).unwrap_err().to_string().contains("config inválida"));
        assert!(fx.events.iter().any(|e| matches!(e, Event::TurnResult { is_error: true, .. })));
    }

    #[test]
    fn preguntas_por_id_admiten_textos_repetidos_texto_libre_y_cancelacion() {
        let mut translator = Translator::default();
        let input = json!({ "questions": [
            { "id": "primera", "question": "¿Cuál?", "header": "Uno", "options": [{ "label": "A" }] },
            { "id": "segunda", "question": "¿Cuál?", "header": "Dos", "options": null }
        ] });
        let fx = translator.translate(&json!({ "method": "item/tool/requestUserInput", "id": "007", "params": input }));
        let Event::Ask { request_id, input } = &fx.events[0] else { panic!("pregunta") };
        assert_eq!(serde_json::from_str::<Value>(request_id).unwrap(), json!("007"));
        let mut form = crate::ask::AskForm::from_input(request_id, input).unwrap();
        form.toggle(0, 0);
        form.type_other(1, 'ñ');
        let reply = question_response(input, &json!({ "behavior": "allow", "updatedInput": form.updated_input() })).unwrap();
        assert_eq!(reply, json!({ "answers": { "primera": { "answers": ["A"] }, "segunda": { "answers": ["ñ"] } } }));
        assert_eq!(question_response(input, &crate::ask::cancelled_response()).unwrap(), json!({ "answers": {} }));
        assert!(question_response(input, &json!({ "behavior": "allow" })).is_err());
        let done = translator.translate(&json!({ "method": "serverRequest/resolved", "params": { "requestId": "007" } }));
        assert_eq!(done.events, vec![Event::ControlCancel { request_id: request_id.clone() }]);
        assert!(translator.questions.is_empty());
    }

    #[test]
    fn planes_nativos_actualizan_las_fases_y_el_texto_final() {
        let mut translator = Translator::default();
        let fx = translator.translate(&json!({ "method": "turn/plan/updated", "params": { "plan": [
            { "step": "Investigar", "status": "completed" }, { "step": "Implementar", "status": "inProgress" }
        ] } }));
        let mut state = crate::model::State::default();
        for event in fx.events { state.apply(event); }
        assert_eq!(state.phases.len(), 2);
        assert_eq!(state.phases[1].status, crate::insights::PlanStatus::InProgress);
        let fx = translator.translate(&json!({ "method": "item/completed", "params": { "item": { "type": "plan", "text": "Plan propuesto" } } }));
        assert!(matches!(&fx.events[0], Event::AssistantText { text, .. } if text == "Plan propuesto"));
    }

    #[test]
    fn permisos_de_sesion_se_ofrecen_y_los_ids_de_texto_se_conservan() {
        let mut translator = Translator::default();
        let fx = translator.translate(&json!({ "method": "item/commandExecution/requestApproval", "id": "texto", "params": { "availableDecisions": ["accept", "acceptForSession", "cancel"] } }));
        let Event::Permission { request_id, suggestions, .. } = &fx.events[0] else { panic!("permiso") };
        assert_eq!(serde_json::from_str::<Value>(request_id).unwrap(), "texto");
        assert_eq!(suggestions[0]["destination"], "session");
    }

    #[test]
    fn el_catalogo_pagina_y_excluye_modelos_ocultos_y_duplicados() {
        let mut translator = Translator::default();
        translator.model_requests.insert(7);
        let first = translator.translate(&json!({ "id": 7, "result": { "data": [{ "model": "uno", "hidden": false }, { "model": "oculto", "hidden": true }], "nextCursor": "pagina2" } }));
        assert_eq!(first.models_cursor.as_deref(), Some("pagina2"));
        translator.model_requests.insert(8);
        let second = translator.translate(&json!({ "id": 8, "result": { "data": [{ "model": "uno" }, { "model": "dos" }], "nextCursor": null } }));
        assert_eq!(second.events, vec![Event::ModelCatalog(vec!["uno".into(), "dos".into()])]);
    }

    /// Verifica planificación con preguntas, salida a normal y reanudación usando el Codex instalado.
    #[test]
    #[ignore = "necesita codex con sesión iniciada; ejecuta dos turnos reales"]
    fn codex_plan_y_preguntas_de_verdad() {
        let dir = std::env::temp_dir().join(format!("atc-plan-live-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let mut config = cfg();
        config.cwd = Some(dir.to_string_lossy().into_owned());
        config.sandbox = "read-only".into();
        config.permission_mode = "never".into();
        config.collaboration_mode = "plan".into();
        let (mut host, rx) = CodexHost::spawn(&config).unwrap();
        host.send_user("Planifica una página de saludo. Antes de proponer el plan, usa obligatoriamente request_user_input para preguntarme si prefiero fondo claro u oscuro, con esas dos opciones. Después de mi respuesta entrega un plan breve, sin ejecutar herramientas adicionales ni crear archivos.", &[]).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(120);
        let (mut asked, mut done, mut thread) = (false, false, String::new());
        while std::time::Instant::now() < deadline && !done {
            let Ok(HostMsg::Events(events)) = rx.recv_timeout(std::time::Duration::from_secs(5)) else { continue };
            for event in events {
                match event {
                    Event::Init { session_id, .. } => thread = session_id,
                    Event::Ask { request_id, input } => {
                        let mut form = crate::ask::AskForm::from_input(&request_id, &input).unwrap();
                        for q in 0..form.questions.len() { form.type_other(q, 'A'); }
                        host.respond(&request_id, json!({ "behavior": "allow", "updatedInput": form.updated_input() })).unwrap();
                        asked = true;
                    }
                    Event::Permission { .. } => panic!("never no debe solicitar aprobaciones"),
                    Event::ControlError { message, .. } => panic!("{message}"),
                    Event::TurnResult { is_error, stop_reason, .. } => { assert!(!is_error, "{stop_reason}"); done = true; }
                    _ => {}
                }
            }
        }
        assert!(asked && done && !thread.is_empty(), "la planificación debe preguntar y terminar");
        host.set_collaboration_mode("default").unwrap();
        host.send_user("Responde únicamente hola. No uses herramientas.", &[]).unwrap();
        done = false;
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(90);
        while std::time::Instant::now() < deadline && !done {
            let Ok(HostMsg::Events(events)) = rx.recv_timeout(std::time::Duration::from_secs(5)) else { continue };
            for event in events {
                if let Event::TurnResult { is_error, stop_reason, .. } = event {
                    assert!(!is_error, "{stop_reason}"); done = true;
                }
            }
        }
        assert!(done, "el turno normal termina");
        drop(host);
        config.resume = Some(thread.clone());
        let (_resumed, rx) = CodexHost::spawn(&config).unwrap();
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(20);
        let mut resumed = false;
        while std::time::Instant::now() < deadline && !resumed {
            let Ok(HostMsg::Events(events)) = rx.recv_timeout(std::time::Duration::from_secs(2)) else { continue };
            for event in events {
                match event {
                    Event::Init { session_id, .. } => resumed = session_id == thread,
                    Event::ControlError { message, .. } => panic!("reanudar: {message}"),
                    _ => {}
                }
            }
        }
        assert!(resumed, "se reanuda el mismo thread");
    }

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
        assert!(t.decisions.is_empty(), "las peticiones resueltas se retiran");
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
