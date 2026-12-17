//! Cursor Agent como agente principal, con `cursor-agent -p --output-format stream-json`.
//!
//! No hay protocolo bidireccional: cada mensaje lanza un proceso que termina con el `result`
//! y la conversación sigue con `--resume <session_id>`. Tampoco hay aprobaciones por turno:
//! el modo (`ask`, `plan`, `default`, `force`) se elige al lanzar. Ver `docs/backends.md`.

use std::collections::{HashMap, HashSet};
use std::io::{self, BufReader, Write};
use agent_team_platform::console::HideWindow;
use std::process::{Child, Command, Output};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread;

use serde_json::{Value, json};

use std::path::{Path, PathBuf};

use crate::attach::Attachment;
use crate::backend::{emit, forward_stderr, spawn_piped, write_images};
use crate::bridge::{MAX_PROVIDER_LINE_BYTES, for_each_bounded_line};
use crate::event::{Event, ToolUse, Usage};
use crate::host::{HostConfig, HostMsg};
use crate::insights::{PlanItem, PlanStatus};
use crate::plans::plan_items_from_file;
use crate::plans::plan_items_from_markdown;

/// Nombre que muestra Cursor cuando no se eligió modelo.
const AUTO_MODEL: &str = "auto";
/// Ventana típica si el id/etiqueta no traen pista (Composer / Auto / GPT sin «1M»).
pub const DEFAULT_CURSOR_WINDOW: u64 = 200_000;

fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

fn first_text(v: &Value, keys: &[&str]) -> Option<String> {
    keys.iter().find_map(|k| v.get(*k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string))
}

fn num(v: &Value, key: &str) -> u64 {
    v.get(key).and_then(Value::as_u64).unwrap_or(0)
}

/// Ventana de contexto inferida del id (`[context=1m]`) o de la etiqueta («… 1M …»).
///
/// El stream headless no manda `contextWindow`; el catálogo sí etiqueta muchos modelos con `1M`
/// y los parametrizados aceptan `[context=…]`. Sin pista → [`DEFAULT_CURSOR_WINDOW`].
///
/// @param model_id id pasado a `--model` (puede ir vacío).
/// @param label nombre que trae el `init` del stream (p. ej. «Claude Opus 5 1M»).
pub fn infer_context_window(model_id: &str, label: &str) -> u64 {
    parse_context_hint(model_id).or_else(|| parse_context_hint(label)).unwrap_or(DEFAULT_CURSOR_WINDOW)
}

/// Busca `context=1m` / `context=200k` o un token tipo `1M` / `200k` en el texto.
fn parse_context_hint(s: &str) -> Option<u64> {
    let lower = s.to_ascii_lowercase();
    if let Some(w) = parse_context_equals(&lower) {
        return Some(w);
    }
    parse_size_token(&lower)
}

fn parse_context_equals(s: &str) -> Option<u64> {
    let key = "context=";
    let i = s.find(key)?;
    let rest = &s[i + key.len()..];
    let end = rest.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(rest.len());
    parse_size_token(&rest[..end])
}

/// Un número seguido de `k`/`m` (p. ej. `1m`, `200k`) como token suelto o valor completo.
fn parse_size_token(s: &str) -> Option<u64> {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if !bytes[i].is_ascii_digit() {
            i += 1;
            continue;
        }
        let start = i;
        while i < bytes.len() && bytes[i].is_ascii_digit() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        let unit = bytes[i];
        let prev_ok = start == 0 || !bytes[start - 1].is_ascii_alphanumeric();
        let next_ok = i + 1 >= bytes.len() || !bytes[i + 1].is_ascii_alphanumeric();
        if prev_ok && next_ok {
            let n: u64 = s[start..i].parse().ok()?;
            let mult = match unit {
                b'm' => 1_000_000,
                b'k' => 1_000,
                _ => {
                    i += 1;
                    continue;
                }
            };
            return Some(n.saturating_mul(mult));
        }
        i += 1;
    }
    None
}

/// La clave `<nombre>ToolCall` de un `tool_call` y su contenido.
fn tool_entry(v: &Value) -> Option<(&str, &Value)> {
    v["tool_call"].as_object()?.iter().find(|(k, _)| k.ends_with("ToolCall")).map(|(k, body)| (k.as_str(), body))
}

/// Tope del resumen de un subagente (el modelo vuelve a recortar al aplicar `TaskDone`).
const TASK_SUMMARY_MAX: usize = 4_000;
/// Intervalo con el que el lector sondea la salida del proceso de Cursor tras cerrar su stdout.
const CHILD_POLL: std::time::Duration = std::time::Duration::from_millis(50);

/// Nombre de herramienta de Claude equivalente, para reutilizar iconos y etiquetas.
fn tool_name(key: &str, args: &Value) -> String {
    if is_task_tool(key, args) {
        return "Task".into();
    }
    match key {
        "shellToolCall" => "Bash".into(),
        "readToolCall" => "Read".into(),
        "editToolCall" => "Edit".into(),
        "globToolCall" => "Glob".into(),
        "grepToolCall" => "Grep".into(),
        "createPlanToolCall" => "CreatePlan".into(),
        "writeToolCall" => "Write".into(),
        "deleteToolCall" => "Delete".into(),
        "switchModeToolCall" => "SwitchMode".into(),
        "mcpToolCall" => mcp_name(args).unwrap_or_else(|| "MCP".into()),
        "listDirToolCall" => "ListDir".into(),
        other => other.trim_end_matches("ToolCall").to_string(),
    }
}

/// Nombre `mcp__<servidor>__<herramienta>` (el de Claude) de una llamada MCP de Cursor.
///
/// @param args argumentos de `mcpToolCall` (`providerIdentifier`, `toolName`, `name`).
/// @returns `None` si no trae el nombre de la herramienta.
fn mcp_name(args: &Value) -> Option<String> {
    let tool = first_text(args, &["toolName", "tool_name", "tool", "name"])?;
    if tool.starts_with("mcp__") {
        return Some(tool);
    }
    let server = first_text(args, &["providerIdentifier", "serverName", "server"]).unwrap_or_default();
    Some(format!("mcp__{server}__{tool}"))
}

/// Texto de un resultado MCP (`content[].text`); el JSON entero si no hay texto.
fn mcp_text(ok: &Value) -> String {
    let parts: Vec<&str> = ok["content"].as_array().into_iter().flatten().filter_map(|c| c["text"].as_str().or_else(|| c["text"]["text"].as_str())).collect();
    if parts.is_empty() { ok.to_string() } else { parts.join("\n") }
}

/// Claves que suelen llevar el motivo de un fallo, de más a menos específica.
const FAILURE_KEYS: [&str; 6] = ["message", "error", "errorMessage", "reason", "stderr", "details"];

/// Primer texto no vacío de `v`, mirando antes las claves de motivo y bajando como mucho `depth` niveles.
fn first_message(v: &Value, depth: usize) -> Option<String> {
    match v {
        Value::String(s) => Some(s.trim().to_string()).filter(|s| !s.is_empty()),
        Value::Object(map) if depth > 0 => FAILURE_KEYS
            .iter()
            .filter_map(|k| map.get(*k))
            .chain(map.values())
            .find_map(|inner| first_message(inner, depth - 1)),
        _ => None,
    }
}

/// Motivo legible de una herramienta que falló sin `success`, en vez del JSON crudo.
fn failure_text(result: &Value) -> String {
    first_message(result, 4).unwrap_or_else(|| "la herramienta falló sin detalle".to_string())
}

/// `task` / `collabAgent` o un MCP / CallDynamic cuyo nombre es Task.
fn is_task_tool(key: &str, args: &Value) -> bool {
    let stem = key.trim_end_matches("ToolCall");
    if stem.eq_ignore_ascii_case("task") || stem.eq_ignore_ascii_case("collabagent") {
        return true;
    }
    if stem.eq_ignore_ascii_case("mcp") || stem.eq_ignore_ascii_case("dynamic") || stem.eq_ignore_ascii_case("calldynamic") {
        return mcp_named_task(args);
    }
    false
}

fn mcp_named_task(args: &Value) -> bool {
    ["name", "tool", "toolName", "tool_name"].iter().any(|k| args.get(*k).and_then(Value::as_str).is_some_and(tool_stem_is_task))
}

fn tool_stem_is_task(name: &str) -> bool {
    name.rsplit("__").next().unwrap_or(name).rsplit([':', '/', '.']).next().unwrap_or(name).eq_ignore_ascii_case("task")
}

/// Args anidados de MCP (`args` / `arguments`) si vienen como objeto.
fn task_args(args: &Value) -> &Value {
    args.get("args").or_else(|| args.get("arguments")).filter(|v| v.is_object()).unwrap_or(args)
}

fn task_text(args: &Value, keys: &[&str]) -> Option<String> {
    first_text(task_args(args), keys).or_else(|| first_text(args, keys))
}

/// `TaskStarted` solo con id y description del CLI; no inventa nodos.
fn task_started(call_id: &str, args: &Value) -> Option<Event> {
    let task_id = task_text(args, &["task_id", "id"]).unwrap_or_else(|| call_id.to_string());
    let description = task_text(args, &["description"])?;
    if task_id.is_empty() {
        return None;
    }
    let agent_type = task_text(args, &["subagent_type", "subagentType", "agent_type", "agentType"]).unwrap_or_default();
    let tool_use_id = if call_id.is_empty() { task_id.clone() } else { call_id.to_string() };
    Some(Event::TaskStarted { task_id, tool_use_id, description, agent_type })
}

fn clip_summary(s: &str) -> String {
    s.chars().take(TASK_SUMMARY_MAX).collect()
}

fn task_status(result: &Value, is_error: bool) -> String {
    if let Some(ok) = result.get("success") {
        if let Some(status) = first_text(ok, &["status"]) {
            return status;
        }
    }
    first_text(result, &["status"]).unwrap_or_else(|| if is_error { "failed" } else { "completed" }.into())
}

fn task_summary(result: &Value, output: &str) -> String {
    if let Some(ok) = result.get("success") {
        if let Some(s) = ok.as_str().map(str::trim).filter(|s| !s.is_empty()) {
            return clip_summary(s);
        }
        if let Some(s) = first_text(ok, &["summary", "result", "content", "output", "text"]) {
            return clip_summary(&s);
        }
    }
    if let Some(s) = first_text(result, &["summary", "message"]) {
        return clip_summary(&s);
    }
    clip_summary(output)
}

/// Cierra el nodo con el id que mandó el CLI; sin id no emite `TaskDone`.
fn task_done(known_task_id: Option<&str>, call_id: &str, args: &Value, result: &Value, is_error: bool, output: &str) -> Option<Event> {
    let task_id = known_task_id.map(str::to_string).or_else(|| task_text(args, &["task_id", "id"])).unwrap_or_else(|| call_id.to_string());
    if task_id.is_empty() {
        return None;
    }
    Some(Event::TaskDone { task_id, status: task_status(result, is_error), summary: task_summary(result, output) })
}

/// Progreso de un subagente si el evento trae `task_id` o `call_id`.
fn task_progress_event(known_task_id: Option<&str>, call_id: &str, sources: &[&Value]) -> Option<Event> {
    let task_id = known_task_id.map(str::to_string).or_else(|| sources.iter().find_map(|s| first_text(s, &["task_id", "id"]))).or_else(|| {
        let id = call_id.trim();
        if id.is_empty() { None } else { Some(id.to_string()) }
    })?;
    let mut tokens = 0;
    let mut tool_uses = 0;
    let mut last_tool = String::new();
    for s in sources {
        let usage = s.get("usage").unwrap_or(s);
        tokens = tokens.max(num(usage, "tokens")).max(num(usage, "total_tokens"));
        tool_uses = tool_uses.max(num(usage, "tool_uses")).max(num(usage, "toolUses"));
        if last_tool.is_empty() {
            last_tool = first_text(s, &["last_tool", "last_tool_name", "lastTool"]).unwrap_or_default();
        }
    }
    Some(Event::TaskProgress { task_id, tokens, tool_uses, last_tool })
}

fn sub_agent_activity(v: &Value, known_task_id: Option<&str>) -> Vec<Event> {
    let id = text(v, "call_id");
    let body = v.get("subAgentActivity").unwrap_or(v);
    let progress = body.get("progress").unwrap_or(body);
    task_progress_event(known_task_id, &id, &[v, body, progress]).into_iter().collect()
}

fn is_switch_mode_tool(key: &str) -> bool {
    key.eq_ignore_ascii_case("switchModeToolCall")
}

fn is_create_plan_tool(key: &str) -> bool {
    key.eq_ignore_ascii_case("createPlanToolCall") || key.to_ascii_lowercase().contains("createplan")
}

fn is_ask_question_tool(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    k.contains("askquestion") || k.contains("askuserquestion")
}

/// Convierte los args de `askQuestionToolCall` al shape de `AskForm::from_input`.
fn ask_input_from_args(args: &Value) -> Option<Value> {
    if args.get("questions").and_then(Value::as_array).is_some_and(|a| !a.is_empty()) {
        return Some(args.clone());
    }
    let questions = args.get("questions").or_else(|| args.get("question"))?;
    let arr = questions.as_array()?;
    let mapped: Vec<Value> = arr
        .iter()
        .filter_map(|q| {
            let question = q.get("question").or_else(|| q.get("prompt")).and_then(Value::as_str).filter(|s| !s.is_empty())?;
            let options = q
                .get("options")
                .and_then(Value::as_array)
                .map(|opts| {
                    opts.iter()
                        .filter_map(|o| {
                            if let Some(label) = o.as_str() {
                                return Some(json!({ "label": label }));
                            }
                            o.get("label").and_then(Value::as_str).map(|label| json!({ "label": label, "description": o.get("description").and_then(Value::as_str).unwrap_or("") }))
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            Some(json!({
                "id": q.get("id").and_then(Value::as_str).unwrap_or(""),
                "question": question,
                "header": q.get("header").and_then(Value::as_str).unwrap_or(""),
                "multiSelect": q.get("multiSelect").and_then(Value::as_bool).unwrap_or(false),
                "options": options,
            }))
        })
        .collect();
    if mapped.is_empty() {
        return None;
    }
    Some(json!({ "questions": mapped }))
}

/// Ruta del plan en el resultado de CreatePlan (`path`, `planUri`, `uri`).
///
/// En streams recientes `planUri` puede ir al mismo nivel que `success`, no dentro.
fn plan_path_from_result(result: &Value) -> Option<PathBuf> {
    let nested = result.get("success").or_else(|| result.get("result"));
    for root in [Some(result), nested].into_iter().flatten() {
        for key in ["path", "planPath", "planUri", "uri", "filePath"] {
            if let Some(p) = root.get(key).and_then(Value::as_str) {
                let path = p.trim_start_matches("file://");
                if !path.is_empty() {
                    return Some(PathBuf::from(path));
                }
            }
        }
    }
    None
}

/// Fases desde el array `todos` de CreatePlan (`TODO_STATUS_*`).
fn plan_items_from_todos(args: &Value) -> Option<Vec<PlanItem>> {
    let todos = args.get("todos")?.as_array()?;
    let items: Vec<PlanItem> = todos
        .iter()
        .filter_map(|t| {
            let text = t.get("content").and_then(Value::as_str).filter(|s| !s.is_empty())?;
            let status = match t.get("status").and_then(Value::as_str).unwrap_or("") {
                s if s.contains("IN_PROGRESS") || s.contains("INPROGRESS") || s.contains("STARTED") => PlanStatus::InProgress,
                s if s.contains("COMPLETED") || s.contains("DONE") || s.contains("COMPLETE") => PlanStatus::Completed,
                _ => PlanStatus::Pending,
            };
            Some(PlanItem { text: text.to_string(), status })
        })
        .collect();
    (!items.is_empty()).then_some(items)
}

fn plan_items_from_args(args: &Value) -> Option<Vec<PlanItem>> {
    plan_items_from_todos(args).or_else(|| args.get("plan").and_then(Value::as_str).filter(|s| !s.is_empty()).and_then(plan_items_from_markdown))
}

fn plan_items_from_create_plan(args: &Value, result: &Value) -> Option<Vec<PlanItem>> {
    if let Some(path) = plan_path_from_result(result)
        && let Some(items) = plan_items_from_file(&path) {
        return Some(items);
    }
    plan_items_from_args(args)
}

fn plan_draft_from_args(args: &Value) -> Option<Event> {
    let name = args.get("name").and_then(Value::as_str).unwrap_or("plan").to_string();
    let plan = args.get("plan").and_then(Value::as_str).unwrap_or("");
    let overview = args.get("overview").and_then(Value::as_str).unwrap_or("");
    let markdown = if !plan.is_empty() {
        plan.to_string()
    } else if !overview.is_empty() {
        overview.to_string()
    } else {
        return None;
    };
    Some(Event::PlanDraft { markdown, name })
}

/// Entrada con los campos que el TUI sabe describir (`command`, `file_path`, `pattern`).
fn tool_input(key: &str, args: &Value) -> Value {
    if is_task_tool(key, args) {
        return task_args(args).clone();
    }
    match key {
        "readToolCall" | "editToolCall" | "writeToolCall" | "deleteToolCall" => json!({ "file_path": args["path"] }),
        "globToolCall" => json!({ "pattern": args["globPattern"] }),
        "grepToolCall" => json!({ "pattern": args["pattern"] }),
        "shellToolCall" => json!({ "command": args["command"] }),
        "mcpToolCall" => task_args(args).clone(),
        _ => args.clone(),
    }
}

/// Texto y error del resultado de una herramienta.
fn tool_output(key: &str, result: &Value) -> (String, bool) {
    let Some(ok) = result.get("success") else { return (failure_text(result), true) };
    match key {
        "mcpToolCall" => (mcp_text(ok), ok["isError"].as_bool().unwrap_or(false)),
        "shellToolCall" => (format!("{}{}", text(ok, "stdout"), text(ok, "stderr")), ok["exitCode"].as_i64().is_some_and(|c| c != 0)),
        "readToolCall" => (text(ok, "content"), false),
        "editToolCall" => (text(ok, "diffString"), false),
        "globToolCall" => (ok["files"].as_array().map(|f| f.iter().filter_map(Value::as_str).collect::<Vec<_>>().join("\n")).unwrap_or_default(), false),
        "grepToolCall" => {
            let t = text(ok, "content");
            let t = if t.is_empty() { text(ok, "output") } else { t };
            (t, false)
        }
        "writeToolCall" => {
            let t = text(ok, "diffString");
            let t = if t.is_empty() { text(ok, "content") } else { t };
            (t, false)
        }
        _ => (ok.to_string(), false),
    }
}

/// Traductor de un turno (un proceso).
#[derive(Debug)]
pub struct Translator {
    /// Modo con que se lanzó (el `init` siempre dice `default`).
    pub mode: String,
    /// Si llegó el `result`; si no, el proceso se cortó.
    pub finished: bool,
    /// Id de `--model` al lanzar (para inferir ventana).
    pub model_id: String,
    /// Ventana de contexto inferida (se afina con la etiqueta del `init`).
    pub window: u64,
    /// Llamadas al modelo del turno: una inicial más una por cada lote de herramientas.
    model_calls: u64,
    /// Si el último evento fue de herramientas (agrupa llamadas paralelas en un solo lote).
    in_tools: bool,
    /// `call_id` de Ask ya emitidos (started o completed, no ambos).
    asked_ids: HashSet<String>,
    /// Id de tarea registrado al iniciar cada llamada; `completed` puede omitir sus args.
    task_ids: HashMap<String, String>,
    /// Si el turno emitió un `Event::Ask`.
    saw_ask: bool,
    /// Si hubo texto, Ask o plan visible.
    saw_output: bool,
    /// Si el asistente habló de una pregunta en prosa.
    prose_question: bool,
}

impl Default for Translator {
    fn default() -> Self {
        Self {
            mode: String::new(),
            finished: false,
            model_id: String::new(),
            window: DEFAULT_CURSOR_WINDOW,
            model_calls: 1,
            in_tools: false,
            asked_ids: HashSet::new(),
            task_ids: HashMap::new(),
            saw_ask: false,
            saw_output: false,
            prose_question: false,
        }
    }
}

impl Translator {
    /// Traduce una línea del stream.
    ///
    /// @param v evento ya parseado.
    /// @returns eventos del TUI (vacío para los que se ignoran).
    pub fn translate(&mut self, v: &Value) -> Vec<Event> {
        if v["type"] != "tool_call" {
            self.in_tools = false;
        }
        match v["type"].as_str() {
            Some("system") if v["subtype"] == "init" => {
                let model = text(v, "model");
                self.window = infer_context_window(&self.model_id, &model);
                vec![Event::Init { session_id: text(v, "session_id"), model, permission_mode: self.mode.clone() }]
            }
            Some("thinking") => match v["subtype"].as_str() {
                Some("delta") => vec![Event::ThinkingDelta { text: text(v, "text") }],
                Some("completed") => vec![Event::Thinking { text: String::new() }],
                _ => Vec::new(),
            },
            Some("assistant") => {
                let body: String = v["message"]["content"].as_array().into_iter().flatten().filter(|b| b["type"] == "text").map(|b| text(b, "text")).collect();
                if looks_like_question(&body) {
                    self.prose_question = true;
                }
                let has_ts = v.get("timestamp_ms").is_some();
                let has_call = v.get("model_call_id").is_some();
                if has_ts && !has_call {
                    if !body.is_empty() {
                        self.saw_output = true;
                    }
                    vec![Event::TextDelta { parent: None, text: body }]
                } else if !body.is_empty() {
                    self.saw_output = true;
                    vec![Event::AssistantText { parent: None, text: body }]
                } else {
                    Vec::new()
                }
            }
            Some("tool_call") => {
                if v["subtype"] == "started" && !std::mem::replace(&mut self.in_tools, true) {
                    self.model_calls += 1;
                }
                self.tool_call(v)
            }
            Some("subAgentActivity") | Some("sub_agent_activity") => {
                let call_id = text(v, "call_id");
                sub_agent_activity(v, self.task_ids.get(&call_id).map(String::as_str))
            }
            Some("interaction_query") if v["subtype"] == "request" => self.interaction_query(v),
            Some("result") => self.result(v),
            _ => Vec::new(),
        }
    }

    /// Peticiones interactivas del CLI (CreatePlan a aceptar/rechazar, preguntas, …).
    fn interaction_query(&mut self, v: &Value) -> Vec<Event> {
        let qtype = v["query_type"].as_str().unwrap_or("");
        if qtype.eq_ignore_ascii_case("createPlanRequestQuery") {
            let args = &v["query"]["createPlanRequestQuery"]["args"];
            let mut out = Vec::new();
            if let Some(plan) = plan_items_from_args(args) {
                self.saw_output = true;
                out.push(Event::PlanUpdated(plan));
            }
            if let Some(draft) = plan_draft_from_args(args) {
                self.saw_output = true;
                out.push(draft);
            }
            if out.is_empty() {
                out.push(Event::Status("CreatePlan sin fases ni markdown (revisa F8)".into()));
            }
            return out;
        }
        let lower = qtype.to_ascii_lowercase();
        if lower.contains("ask") || lower.contains("question") {
            let args = interaction_query_body(&v["query"]);
            let body = args.get("args").unwrap_or(args);
            let id = text(v, "call_id");
            let id = if id.is_empty() { format!("iq-{}", v["query"]["id"].as_u64().unwrap_or(0)) } else { id };
            if let Some(input) = ask_input_from_args(body) {
                return self.emit_ask(id, input).into_iter().collect();
            }
            return vec![Event::Status(format!("pregunta interactiva no parseada ({qtype})"))];
        }
        if qtype.is_empty() {
            return vec![Event::Status("consulta interactiva desconocida".into())];
        }
        vec![Event::Status(format!("consulta interactiva desconocida ({qtype})"))]
    }

    fn emit_ask(&mut self, id: String, input: Value) -> Option<Event> {
        if !self.asked_ids.insert(id.clone()) {
            return None;
        }
        self.saw_ask = true;
        self.saw_output = true;
        Some(Event::Ask { request_id: id, input })
    }

    fn tool_call(&mut self, v: &Value) -> Vec<Event> {
        let Some((key, body)) = tool_entry(v) else { return Vec::new() };
        let id = text(v, "call_id");
        let args = &body["args"];
        let known_task_id = self.task_ids.get(&id).cloned();
        match v["subtype"].as_str() {
            Some("started") => {
                let mut out = vec![Event::ToolUse { parent: None, tool: ToolUse { id: id.clone(), name: tool_name(key, args), input: tool_input(key, args) } }];
                if is_task_tool(key, args) {
                    if let Some(started) = task_started(&id, args) {
                        if let Event::TaskStarted { task_id, .. } = &started && !id.is_empty() {
                            self.task_ids.insert(id.clone(), task_id.clone());
                        }
                        out.push(started);
                    }
                } else if is_ask_question_tool(key) {
                    match ask_input_from_args(args) {
                        Some(input) => out.extend(self.emit_ask(id, input)),
                        None => out.push(Event::Status("AskQuestion sin preguntas legibles".into())),
                    }
                }
                out
            }
            Some("progress") => {
                if known_task_id.is_none() && !is_task_tool(key, args) {
                    return Vec::new();
                }
                let progress = body.get("progress").unwrap_or(body);
                task_progress_event(known_task_id.as_deref(), &id, &[v, args, task_args(args), progress]).into_iter().collect()
            }
            Some("completed") => {
                let (output, is_error) = tool_output(key, &body["result"]);
                let mut out = vec![Event::ToolResult { parent: None, id: id.clone(), is_error, text: output.clone() }];
                if is_create_plan_tool(key) {
                    let args = &body["args"];
                    if let Some(plan) = plan_items_from_create_plan(args, &body["result"]) {
                        self.saw_output = true;
                        out.push(Event::PlanUpdated(plan));
                    }
                    if let Some(path) = plan_path_from_result(&body["result"]) {
                        self.saw_output = true;
                        out.push(Event::PlanFile { path: path.clone() });
                        out.push(Event::Status(format!("plan guardado: {}", short_plan_path(&path))));
                    } else if let Some(draft) = plan_draft_from_args(args) {
                        self.saw_output = true;
                        out.push(draft);
                    } else if !out.iter().any(|e| matches!(e, Event::PlanUpdated(_))) {
                        out.push(Event::Status("CreatePlan sin fases ni markdown (revisa F8)".into()));
                    }
                } else if is_ask_question_tool(key) {
                    match ask_input_from_args(args) {
                        Some(input) => out.extend(self.emit_ask(id, input)),
                        None if !self.asked_ids.contains(&id) => out.push(Event::Status("AskQuestion sin preguntas legibles".into())),
                        None => {}
                    }
                } else if known_task_id.is_some() || is_task_tool(key, args) {
                    out.extend(task_done(known_task_id.as_deref(), &id, args, &body["result"], is_error, &output));
                    self.task_ids.remove(&id);
                } else if is_switch_mode_tool(key) {
                    let mode = args["target_mode_id"].as_str().or_else(|| args["mode"].as_str()).unwrap_or("?");
                    out.push(Event::Status(format!("Cursor pidió modo {mode} (cámbialo con Shift+Tab antes del siguiente mensaje)")));
                }
                out
            }
            _ => Vec::new(),
        }
    }

    fn result(&mut self, v: &Value) -> Vec<Event> {
        self.finished = true;
        let u = &v["usage"];
        let n = |k: &str| u.get(k).and_then(Value::as_u64).unwrap_or(0);
        // El `usage` suma el prompt de cada llamada del turno; sin uso por llamada se estima el contexto con la media.
        let per_call = |k: &str| n(k) / self.model_calls.max(1);
        let usage = Usage { input: per_call("inputTokens"), cache_read: per_call("cacheReadTokens"), cache_create: per_call("cacheWriteTokens"), output: n("outputTokens") };
        let reason = text(v, "subtype");
        let mut out = Vec::new();
        if self.prose_question && !self.saw_ask {
            out.push(Event::Status("el turno habla de una pregunta, pero no llegó un formulario Ask".into()));
        }
        if !self.saw_output {
            let why = if reason.is_empty() { "sin motivo".to_string() } else { reason.clone() };
            out.push(Event::Status(format!("el turno terminó sin texto (motivo: {why})")));
        }
        out.push(Event::TurnResult {
            cost_usd: 0.0,
            is_error: v["is_error"].as_bool().unwrap_or(false),
            stop_reason: reason,
            duration_ms: v["duration_ms"].as_u64().unwrap_or(0),
            context_window: self.window,
            usage,
        });
        out
    }

    /// Cierre de un proceso que terminó sin `result` (interrumpido, reanudado o caído).
    ///
    /// @param resuming `true` si `respond` corta el turno para reenviar la respuesta.
    pub fn cut_short(&self, resuming: bool) -> Option<Event> {
        (!self.finished).then(|| Event::TurnResult {
            cost_usd: 0.0,
            is_error: !resuming,
            stop_reason: if resuming { "reanudando".into() } else { "interrumpido".into() },
            duration_ms: 0,
            context_window: self.window,
            usage: Usage::default(),
        })
    }
}

/// El objeto de `interaction_query` cuya clave parece una pregunta (`*ask*` / `*question*`).
fn interaction_query_body(query: &Value) -> &Value {
    let Some(obj) = query.as_object() else { return query };
    obj.iter()
        .find(|(k, _)| {
            let k = k.to_ascii_lowercase();
            k.contains("ask") || k.contains("question")
        })
        .map(|(_, v)| v)
        .unwrap_or(query)
}

/// Si el texto del asistente parece una pregunta al usuario.
fn looks_like_question(text: &str) -> bool {
    let t = text.to_ascii_lowercase();
    t.contains('?') || t.contains('¿') || t.contains("pregunta") || t.contains("question")
}

fn short_plan_path(path: &Path) -> String {
    crate::insights::short_path(path.to_string_lossy().as_ref(), std::env::var("HOME").ok().as_deref())
}

/// Parsea la salida de `cursor-agent models` (`id - nombre`).
pub fn parse_models_list(text: &str) -> Vec<String> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.eq_ignore_ascii_case("available models") {
                return None;
            }
            line.split_once(" - ").map(|(id, _)| id.trim().to_string()).filter(|id| !id.is_empty())
        })
        .collect()
}

/// Lista de ids de modelo de la cuenta (`cursor-agent models`).
pub fn list_models(bin: &str) -> Result<Vec<String>, io::Error> {
    let out: Output = Command::new(bin).arg("models").hide_window().output()?;
    if !out.status.success() {
        return Err(io::Error::other(String::from_utf8_lossy(&out.stderr).trim().to_string()));
    }
    Ok(parse_models_list(&String::from_utf8_lossy(&out.stdout)))
}

/// Modos de permiso que Cursor acepta en el TUI.
const CURSOR_MODES: &[&str] = &["ask", "plan", "default", "force"];
/// Banderas de `extra_args` que no se reenvían al CLI (MCP, force, saltos de permiso).
const DANGEROUS_EXTRA: &[&str] = &["--approve-mcps", "--force", "-f", "--dangerously-skip-permissions", "--allow-dangerously-skip-permissions", "--yolo"];

/// Si `mode` es uno de los cuatro modos de Cursor.
fn is_cursor_mode(mode: &str) -> bool {
    CURSOR_MODES.contains(&mode)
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

/// Quita de `extra_args` las banderas que aprueban MCP o saltan protecciones.
fn filter_extra_args(args: &[String]) -> Vec<String> {
    args.iter()
        .filter(|a| {
            let name = a.split('=').next().unwrap_or(a.as_str());
            !DANGEROUS_EXTRA.contains(&name)
        })
        .cloned()
        .collect()
}

/// Argumentos de `cursor-agent` para un turno.
///
/// @param cfg modelo, modo, carpeta y argumentos extra.
/// @param resume conversación a continuar, si hay.
/// @param image_dir carpeta de las imágenes adjuntas, que se le permite leer.
/// @returns la línea de argumentos completa (sin el binario).
pub(crate) fn launch_args(cfg: &HostConfig, resume: Option<&str>, image_dir: Option<&str>) -> Vec<String> {
    let mut args: Vec<String> = ["-p", "--output-format", "stream-json", "--stream-partial-output", "--trust"].map(String::from).to_vec();
    if cfg.permission_mode == "force" {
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
    args.extend(filter_extra_args(&cfg.extra_args));
    args
}

/// Cursor Agent de una pestaña: lanza un proceso por mensaje.
pub struct CursorHost {
    cfg: HostConfig,
    session: Arc<Mutex<Option<String>>>,
    child: Arc<Mutex<Option<(u64, Child)>>>,
    tx: Sender<HostMsg>,
    next_control: u64,
    /// El muro de sesión (`system_prompt`) va solo en el primer `send_user` de este host.
    system_prompt_sent: bool,
    /// Generación del hijo en el slot: el lector solo reaps el que lanzó.
    turn_gen: u64,
    /// Última generación lanzada, compartida con los lectores para que uno viejo no cierre el turno nuevo.
    latest_gen: Arc<AtomicU64>,
    /// `respond` corta el turno para reenviar; el lector cierra con `reanudando`.
    resuming: Arc<AtomicBool>,
}

/// Generación de un turno frente a la última lanzada, para que un lector viejo sepa que ya fue reemplazado.
struct TurnGen {
    mine: u64,
    latest: Arc<AtomicU64>,
}

impl TurnGen {
    /// Ya se lanzó un turno posterior a este.
    fn superseded(&self) -> bool {
        self.latest.load(Ordering::SeqCst) != self.mine
    }
}

/// Hilo lector de un turno: traduce, recuerda la sesión y cierra el turno si se cortó.
///
/// Solo espera el hijo de su generación. Si `respond` ya puso otro proceso, lo deja. Un lector cuyo turno
/// ya fue reemplazado por otro no emite nada: cerraría el turno nuevo.
fn read_turn(
    stdout: impl io::Read,
    mut t: Translator,
    session: Arc<Mutex<Option<String>>>,
    child: Arc<Mutex<Option<(u64, Child)>>>,
    turn: TurnGen,
    resuming: Arc<AtomicBool>,
    tx: Sender<HostMsg>,
) {
    for_each_bounded_line(
        &mut BufReader::new(stdout),
        MAX_PROVIDER_LINE_BYTES,
        |line| {
            let Ok(v) = serde_json::from_slice::<Value>(line) else { return true };
            let events = t.translate(&v);
            if let Some(Event::Init { session_id, .. }) = events.first()
                && let Ok(mut s) = session.lock()
            {
                *s = Some(session_id.clone());
            }
            if !events.is_empty() {
                emit(&tx, events);
            }
            true
        },
        || {
            let _ = tx.send(HostMsg::Stderr(format!("línea de Cursor descartada: supera {MAX_PROVIDER_LINE_BYTES} bytes")));
        },
    );
    let status = wait_own_child(&child, turn.mine);
    let resume = resuming.swap(false, Ordering::SeqCst);
    if turn.superseded() {
        return;
    }
    let cut = t.cut_short(resume);
    if cut.is_some()
        && let Some(note) = status.and_then(exit_note)
    {
        let _ = tx.send(HostMsg::Stderr(note));
    }
    emit(&tx, cut.into_iter().collect());
}

/// Espera a que termine el hijo de la generación `my_gen` y lo saca del slot al recogerlo.
///
/// Sondea con `try_wait` soltando el `lock` entre intentos: no bloquea `busy`, `interrupt` ni `send_user`, y el
/// hijo sigue en el slot mientras vive para que `interrupt` y `Drop` puedan matarlo (y a su grupo) aunque ya
/// haya cerrado stdout.
///
/// @returns el estado de salida, o `None` si el slot quedó vacío o pasó a otra generación.
fn wait_own_child(child: &Mutex<Option<(u64, Child)>>, my_gen: u64) -> Option<std::process::ExitStatus> {
    loop {
        {
            let mut slot = child.lock().ok()?;
            let (g, c) = slot.as_mut()?;
            if *g != my_gen { return None; }
            if let Some(status) = c.try_wait().ok()? {
                slot.take();
                return Some(status);
            }
        }
        std::thread::sleep(CHILD_POLL);
    }
}

/// Aviso legible cuando un proceso de Cursor terminó por su cuenta con error o por una señal.
fn exit_note(status: std::process::ExitStatus) -> Option<String> {
    match (status.code(), crate::backend::exit_signal(status)) {
        (Some(0), _) => None,
        (Some(code), _) => Some(format!("Cursor terminó con código {code}")),
        (None, Some(signal)) => Some(format!("Cursor terminó por la señal {signal}")),
        (None, None) => None,
    }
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
        let host = CursorHost {
            cfg: cfg.clone(),
            session: Arc::new(Mutex::new(cfg.resume.clone())),
            child: Arc::new(Mutex::new(None)),
            tx,
            next_control: 0,
            system_prompt_sent: false,
            turn_gen: 0,
            latest_gen: Arc::new(AtomicU64::new(0)),
            resuming: Arc::new(AtomicBool::new(false)),
        };
        (host, rx)
    }

    fn busy(&self) -> bool {
        self.child.lock().map(|c| c.is_some()).unwrap_or(true)
    }

    /// Lanza el proceso del turno con el prompt por stdin; las imágenes van como rutas para que las lea.
    pub fn send_user(&mut self, text: &str, images: &[Attachment]) -> io::Result<()> {
        if !is_cursor_mode(&self.cfg.permission_mode) {
            return Err(io::Error::other(format!("modo de Cursor desconocido: {} (usa ask, plan, default o force)", self.cfg.permission_mode)));
        }
        if self.busy() {
            return Err(io::Error::other("Cursor sigue con el mensaje anterior (interrúmpelo o espera)"));
        }
        let paths = write_images(images)?;
        let mut prompt = text.to_string();
        if !self.system_prompt_sent {
            if !self.cfg.system_prompt.is_empty() {
                prompt = format!("{}\n\n{}", self.cfg.system_prompt, prompt);
            }
            self.system_prompt_sent = true;
        }
        if !paths.is_empty() {
            let list = paths.iter().map(|p| format!("- {}", p.display())).collect::<Vec<_>>().join("\n");
            prompt.push_str(&format!("\n\nArchivos adjuntos, imágenes o PDF (ábrelos con tu herramienta de lectura):\n{list}"));
        }
        let resume = self.session.lock().ok().and_then(|s| s.clone()).filter(|s| !s.is_empty());
        let image_dir = paths.first().and_then(|p| p.parent()).map(|d| d.to_string_lossy().into_owned());
        let mut command = Command::new(&self.cfg.bin);
        command.hide_window();
        crate::host::configure_mission_env(&mut command, &self.cfg);
        command.args(launch_args(&self.cfg, resume.as_deref(), image_dir.as_deref()));
        if let Some(dir) = &self.cfg.cwd {
            command.current_dir(dir);
        }
        let (child, mut stdin, stdout, stderr) = spawn_piped(&mut command)?;
        stdin.write_all(prompt.as_bytes())?;
        drop(stdin);
        forward_stderr(stderr, self.tx.clone());
        self.turn_gen = self.turn_gen.wrapping_add(1);
        let my_gen = self.turn_gen;
        self.latest_gen.store(my_gen, Ordering::SeqCst);
        *self.child.lock().map_err(|_| io::Error::other("estado de Cursor envenenado"))? = Some((my_gen, child));
        let model_id = if self.cfg.model.is_empty() { AUTO_MODEL.to_string() } else { self.cfg.model.clone() };
        let window = infer_context_window(&model_id, "");
        let t = Translator { mode: self.cfg.permission_mode.clone(), model_id, window, ..Translator::default() };
        let (session, slot, tx, resuming) = (Arc::clone(&self.session), Arc::clone(&self.child), self.tx.clone(), Arc::clone(&self.resuming));
        let turn = TurnGen { mine: my_gen, latest: Arc::clone(&self.latest_gen) };
        thread::spawn(move || read_turn(stdout, t, session, slot, turn, resuming, tx));
        Ok(())
    }

    /// Corta el turno: mata el proceso, espera a que termine y libera el slot
    /// para que el siguiente `send_user` no vea un ocupado residual.
    /// La conversación queda guardada hasta el último paso.
    pub fn interrupt(&mut self) -> io::Result<()> {
        let Some((_, mut c)) = self.child.lock().map_err(|_| io::Error::other("estado de Cursor envenenado"))?.take() else {
            return Ok(());
        };
        if self.cfg.managed_mission.is_some() || self.cfg.service_owned { crate::backend::kill_mission_group(c.id()); }
        // Si ya terminó por su cuenta, `kill` falla con InvalidInput: no es un error para el usuario.
        match c.kill() {
            Err(e) if e.kind() != io::ErrorKind::InvalidInput => return Err(e),
            _ => {}
        }
        let _ = c.wait();
        Ok(())
    }

    /// Cambia el modo desde el próximo mensaje.
    pub fn set_permission_mode(&mut self, mode: &str) -> io::Result<()> {
        if !is_cursor_mode(mode) {
            return Err(io::Error::other(format!("modo de Cursor desconocido: {mode} (usa ask, plan, default o force)")));
        }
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

    /// Cursor no responde por stdin: interrumpe el turno y reanuda con las respuestas en un mensaje.
    pub fn respond(&mut self, _request_id: &str, response: Value) -> io::Result<()> {
        let text = crate::ask::cursor_follow_up_text(&response)?;
        self.resuming.store(true, Ordering::SeqCst);
        self.interrupt()?;
        self.send_user(&text, &[])
    }

    /// Olvida el `--resume` (equivalente local a `/clear`; el CLI no emite `conversation_reset`).
    pub fn clear_session(&mut self) -> io::Result<()> {
        self.interrupt()?;
        if let Ok(mut s) = self.session.lock() {
            *s = None;
        }
        Ok(())
    }
}

impl Drop for CursorHost {
    /// Al cerrar la pestaña mata y recoge el turno en curso para no dejar procesos huérfanos.
    fn drop(&mut self) {
        if let Ok(mut slot) = self.child.lock()
            && let Some((_, mut c)) = slot.take()
        {
            if self.cfg.managed_mission.is_some() || self.cfg.service_owned { crate::backend::kill_mission_group(c.id()); }
            let _ = c.kill();
            let _ = c.wait();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn instrucciones_de_sesion_llegan_a_cursor_en_todos_los_modos() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("cursor-orchestrator-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("capture.sh");
        std::fs::write(&script, "#!/bin/sh\ncat > prompt.txt\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        for mode in ["ask", "plan", "default", "force"] {
            let mut cfg = HostConfig::from_agent(crate::config::Config::default().cursor(), Some(dir.to_string_lossy().into()), Some("retomada".into()));
            cfg.bin = script.to_string_lossy().into();
            cfg.permission_mode = mode.into();
            cfg.system_prompt = crate::orchestration::prompt(None).unwrap();
            let (mut host, rx) = CursorHost::spawn(&cfg);
            let esperar = |host: &CursorHost| {
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
                while host.busy() {
                    assert!(std::time::Instant::now() < deadline, "el proceso falso no terminó");
                    let _ = rx.recv_timeout(std::time::Duration::from_millis(20));
                }
            };
            host.send_user("tarea concreta", &[]).unwrap();
            esperar(&host);
            let prompt = std::fs::read_to_string(dir.join("prompt.txt")).unwrap();
            assert!(prompt.contains("ORQUESTADOR DE SESIÓN"), "{mode}");
            assert!(prompt.ends_with("tarea concreta"));
            host.send_user("segundo turno", &[]).unwrap();
            esperar(&host);
            let prompt = std::fs::read_to_string(dir.join("prompt.txt")).unwrap();
            assert!(!prompt.contains("ORQUESTADOR DE SESIÓN"), "{mode}");
            assert_eq!(prompt, "segundo turno", "{mode}");
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    fn replay(path: &str) -> (Vec<Event>, Translator) {
        let mut t = Translator { mode: "ask".into(), model_id: "auto".into(), ..Translator::default() };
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
        assert!(matches!(
            ev.last(),
            Some(Event::TurnResult { is_error: false, context_window, usage, .. })
                if *context_window == DEFAULT_CURSOR_WINDOW && usage.context() == (10_441 + 17_920) / 2
        ));
        assert!(t.cut_short(false).is_none());
    }

    fn tool_call_events(subtype: &str, key: &str, body: Value) -> Vec<Event> {
        let mut t = Translator::default();
        t.translate(&json!({ "type": "tool_call", "subtype": subtype, "call_id": "c1", "tool_call": { key: body } }))
    }

    #[test]
    fn mcp_se_nombra_como_en_claude_y_lleva_sus_argumentos() {
        let started = tool_call_events("started", "mcpToolCall", json!({ "args": { "providerIdentifier": "github", "toolName": "create_issue", "name": "github-create_issue", "args": { "title": "Falla" } } }));
        let Some(Event::ToolUse { tool, .. }) = started.first() else { panic!("{started:?}") };
        assert_eq!(tool.name, "mcp__github__create_issue");
        assert_eq!(tool.input, json!({ "title": "Falla" }));
        let sin_nombre = tool_call_events("started", "mcpToolCall", json!({ "args": {} }));
        assert!(matches!(&sin_nombre[0], Event::ToolUse { tool, .. } if tool.name == "MCP"));
    }

    #[test]
    fn mcp_devuelve_su_texto_y_listdir_y_delete_tienen_nombre_y_entrada() {
        let done = tool_call_events("completed", "mcpToolCall", json!({ "args": { "toolName": "ping" }, "result": { "success": { "content": [{ "text": { "text": "pong" } }, { "text": "ok" }] } } }));
        assert!(matches!(&done[0], Event::ToolResult { text, is_error: false, .. } if text == "pong\nok"), "{done:?}");
        let list = tool_call_events("started", "listDirToolCall", json!({ "args": { "path": "/p/src" } }));
        assert!(matches!(&list[0], Event::ToolUse { tool, .. } if tool.name == "ListDir" && tool.input["path"] == "/p/src"));
        let del = tool_call_events("started", "deleteToolCall", json!({ "args": { "path": "/p/a.rs" } }));
        assert!(matches!(&del[0], Event::ToolUse { tool, .. } if tool.name == "Delete" && tool.input["file_path"] == "/p/a.rs"));
    }

    #[test]
    fn un_error_sin_success_se_lee_sin_json_crudo() {
        let rejected = tool_call_events("completed", "shellToolCall", json!({ "args": {}, "result": { "rejected": { "command": "rm -rf /", "reason": "denegado por el usuario" } } }));
        assert!(matches!(&rejected[0], Event::ToolResult { text, is_error: true, .. } if text == "denegado por el usuario"), "{rejected:?}");
        let failed = tool_call_events("completed", "readToolCall", json!({ "args": {}, "result": { "error": { "errorMessage": "no existe" } } }));
        assert!(matches!(&failed[0], Event::ToolResult { text, is_error: true, .. } if text == "no existe"));
        let vacio = tool_call_events("completed", "readToolCall", json!({ "args": {}, "result": {} }));
        assert!(matches!(&vacio[0], Event::ToolResult { text, is_error: true, .. } if text == "la herramienta falló sin detalle"));
    }

    #[test]
    fn el_razonamiento_de_cursor_se_cierra_al_completarse() {
        let mut t = Translator::default();
        assert_eq!(t.translate(&json!({ "type": "thinking", "subtype": "delta", "text": "hmm" })), vec![Event::ThinkingDelta { text: "hmm".into() }]);
        assert_eq!(t.translate(&json!({ "type": "thinking", "subtype": "completed" })), vec![Event::Thinking { text: String::new() }]);
    }

    #[test]
    fn el_contexto_promedia_el_uso_acumulado_por_llamada() {
        let (ev, t) = replay("tests/fixtures/cursor/turn-edit.jsonl");
        assert_eq!(t.model_calls, 3, "dos lotes de herramientas = tres llamadas");
        let usage = ev.iter().find_map(|e| match e { Event::TurnResult { usage, .. } => Some(*usage), _ => None }).expect("result");
        assert_eq!(usage.context(), 10_480 / 3 + 32_128 / 3);
        assert_eq!(usage.output, 174);
    }

    #[test]
    fn infiere_ventana_desde_id_y_etiqueta() {
        assert_eq!(infer_context_window("claude-opus-5-high", "Claude Opus 5 1M"), 1_000_000);
        assert_eq!(infer_context_window("claude-opus-4-8[context=1m,effort=high]", ""), 1_000_000);
        assert_eq!(infer_context_window("x[context=200k]", ""), 200_000);
        assert_eq!(infer_context_window("composer-2.5", "Composer 2.5"), DEFAULT_CURSOR_WINDOW);
        assert_eq!(infer_context_window("auto", "Auto"), DEFAULT_CURSOR_WINDOW);
    }

    #[test]
    fn linea_sobredimensionada_se_descarta_con_aviso_y_el_flujo_sigue() {
        let big = "x".repeat(MAX_PROVIDER_LINE_BYTES + 1);
        let stream = format!("{{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"s-1\",\"pad\":\"{big}\"}}\n{{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"s-2\",\"model\":\"auto\"}}\n");
        let (tx, rx) = mpsc::channel();
        let session = Arc::new(Mutex::new(None));
        read_turn(io::Cursor::new(stream.into_bytes()), Translator::default(), Arc::clone(&session), Arc::new(Mutex::new(None)), TurnGen { mine: 1, latest: Arc::new(AtomicU64::new(1)) }, Arc::new(AtomicBool::new(false)), tx);
        let msgs: Vec<HostMsg> = rx.try_iter().collect();
        assert!(msgs.iter().any(|m| matches!(m, HostMsg::Stderr(s) if s.contains("descartada"))), "{msgs:?}");
        assert_eq!(session.lock().unwrap().as_deref(), Some("s-2"));
    }

    #[test]
    fn un_lector_de_un_turno_reemplazado_no_cierra_el_turno_nuevo() {
        let run = |latest: u64| {
            let (tx, rx) = mpsc::channel();
            read_turn(io::Cursor::new(Vec::new()), Translator::default(), Arc::new(Mutex::new(None)), Arc::new(Mutex::new(None)), TurnGen { mine: 1, latest: Arc::new(AtomicU64::new(latest)) }, Arc::new(AtomicBool::new(false)), tx);
            rx.try_iter().count()
        };
        assert_eq!(run(2), 0, "con otro turno ya lanzado no emite nada");
        assert_eq!(run(1), 1, "si sigue siendo el último, cierra su turno cortado");
    }

    #[cfg(unix)]
    #[test]
    fn el_fin_de_un_proceso_no_cuelga_el_slot_mientras_se_espera() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("cursor-slot-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("close.sh");
        std::fs::write(&script, "#!/bin/sh\ncat >/dev/null\nexec 1>&-\nexec sleep 2\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        let mut cfg = HostConfig::from_agent(crate::config::Config::default().cursor(), Some(dir.to_string_lossy().into()), None);
        cfg.bin = script.to_string_lossy().into();
        let (mut host, _rx) = CursorHost::spawn(&cfg);
        host.send_user("hola", &[]).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(300));
        let started = std::time::Instant::now();
        let busy = host.busy();
        host.interrupt().unwrap();
        assert!(started.elapsed() < std::time::Duration::from_millis(100), "el lector espera al hijo sin tener el lock: {:?}", started.elapsed());
        assert!(busy, "con stdout cerrado el proceso sigue vivo en el slot, así que interrupt aún puede matarlo");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(1);
        while host.busy() && std::time::Instant::now() < deadline { std::thread::sleep(std::time::Duration::from_millis(20)); }
        assert!(!host.busy(), "tras interrumpir no queda proceso huérfano en el slot");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn un_proceso_que_sale_con_error_deja_una_nota() {
        use std::os::unix::process::ExitStatusExt;
        assert_eq!(exit_note(std::process::ExitStatus::from_raw(3 << 8)).as_deref(), Some("Cursor terminó con código 3"));
        assert_eq!(exit_note(std::process::ExitStatus::from_raw(9)).as_deref(), Some("Cursor terminó por la señal 9"));
        assert_eq!(exit_note(std::process::ExitStatus::from_raw(0)), None);
    }

    #[test]
    fn la_edicion_trae_su_diff_y_un_corte_cierra_el_turno() {
        let (ev, _) = replay("tests/fixtures/cursor/turn-edit.jsonl");
        assert!(ev.iter().any(|e| matches!(e, Event::ToolResult { text, .. } if text.contains("---"))));
        let t = Translator::default();
        match t.cut_short(false) {
            Some(Event::TurnResult { is_error: true, stop_reason, .. }) => assert_eq!(stop_reason, "interrumpido"),
            other => panic!("{other:?}"),
        }
        match t.cut_short(true) {
            Some(Event::TurnResult { is_error: false, stop_reason, .. }) => assert_eq!(stop_reason, "reanudando"),
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn modos_a_banderas() {
        assert_eq!(mode_args("ask"), ["--mode", "ask"]);
        assert_eq!(mode_args("force"), ["--force"]);
        assert!(mode_args("default").is_empty());
    }

    #[test]
    fn parsea_lista_de_modelos() {
        let ids = parse_models_list(&std::fs::read_to_string("tests/fixtures/cursor/models.txt").expect("fixture"));
        assert!(ids.contains(&"auto".to_string()));
        assert!(ids.contains(&"composer-2.5".to_string()));
    }

    #[test]
    fn create_plan_emite_fases_y_no_duplica_texto_final() {
        let (ev, _) = replay("tests/fixtures/cursor/turn1.jsonl");
        let assistant_full: Vec<_> = ev.iter().filter(|e| matches!(e, Event::AssistantText { text, .. } if text.contains("a.txt"))).collect();
        assert_eq!(assistant_full.len(), 2, "un segmento por ronda del modelo, sin repetir cada delta");
        let (plan_ev, _) = replay("tests/fixtures/cursor/turn-create-plan.jsonl");
        assert!(plan_ev.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "CreatePlan")));
        assert!(plan_ev.iter().any(|e| matches!(e, Event::PlanUpdated(items) if items.len() == 2)));
        assert!(plan_ev.iter().any(|e| matches!(e, Event::PlanFile { path } if path.ends_with("spike.plan.md"))));
    }

    #[test]
    fn create_plan_sin_path_usa_plan_o_overview() {
        assert!(matches!(
            plan_draft_from_args(&json!({ "plan": "# Plan\n- [ ] A", "name": "p" })),
            Some(Event::PlanDraft { markdown, name }) if markdown.contains("# Plan") && name == "p"
        ));
        assert!(matches!(
            plan_draft_from_args(&json!({ "overview": "Resumen del plan" })),
            Some(Event::PlanDraft { markdown, .. }) if markdown == "Resumen del plan"
        ));
        assert!(plan_draft_from_args(&json!({ "name": "vacío" })).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn responder_libera_el_hijo_antes_de_reenviar() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("cursor-respond-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("hold.sh");
        std::fs::write(&script, "#!/bin/sh\ncat >> prompts.txt\nexec sleep 30\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        let mut cfg = HostConfig::from_agent(crate::config::Config::default().cursor(), Some(dir.to_string_lossy().into()), None);
        cfg.bin = script.to_string_lossy().into();
        let (mut host, _rx) = CursorHost::spawn(&cfg);
        host.send_user("primera", &[]).unwrap();
        assert!(host.busy(), "el proceso de espera sigue vivo");
        let ocupado = host.send_user("segunda", &[]).unwrap_err();
        assert!(ocupado.to_string().contains("sigue con el mensaje anterior"), "{ocupado}");
        host.respond("ask-1", json!({ "behavior": "allow", "updatedInput": { "answers": { "c": "Claro" } } })).unwrap();
        assert!(host.busy(), "el reenvío lanzó otro proceso");
        std::thread::sleep(std::time::Duration::from_millis(80));
        assert!(host.busy(), "el lector viejo no debe reapear el hijo nuevo");
        let prompts = dir.join("prompts.txt");
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        loop {
            let text = std::fs::read_to_string(&prompts).unwrap_or_default();
            if text.contains("Mis respuestas") && text.contains("Claro") {
                break;
            }
            assert!(std::time::Instant::now() < deadline, "no llegó el follow-up: {text}");
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        host.interrupt().unwrap();
        assert!(!host.busy(), "interrupt deja el slot libre");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn ask_question_en_started_emite_formulario() {
        let v = json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "ask-1",
            "tool_call": {
                "askQuestionToolCall": {
                    "args": {
                        "questions": [{
                            "id": "c",
                            "prompt": "¿Color?",
                            "options": [{ "label": "Claro" }, { "label": "Oscuro" }]
                        }]
                    }
                }
            }
        });
        let mut t = Translator::default();
        let ev = t.translate(&v);
        assert!(ev.iter().any(|e| matches!(e, Event::Ask { request_id, input } if request_id == "ask-1" && input["questions"].as_array().is_some_and(|a| !a.is_empty()))));
    }

    #[test]
    fn create_plan_live_emite_draft_y_fases_sin_ruta() {
        let (ev, _) = replay("tests/fixtures/cursor/turn-create-plan-live.jsonl");
        assert!(ev.iter().any(|e| matches!(e, Event::PlanUpdated(items) if !items.is_empty())), "todos/markdown → fases");
        assert!(ev.iter().any(|e| matches!(e, Event::PlanDraft { markdown, .. } if markdown.contains("Primera"))), "sin planUri → borrador");
    }

    #[test]
    fn un_ask_por_call_id_aunque_llegue_started_y_completed() {
        let started = json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "ask-1",
            "tool_call": { "askQuestionToolCall": { "args": { "questions": [{ "id": "c", "prompt": "¿Color?", "options": [{ "label": "Claro" }] }] } } }
        });
        let completed = json!({
            "type": "tool_call",
            "subtype": "completed",
            "call_id": "ask-1",
            "tool_call": { "askQuestionToolCall": { "args": { "questions": [{ "id": "c", "prompt": "¿Color?", "options": [{ "label": "Claro" }] }] }, "result": { "success": {} } } }
        });
        let mut t = Translator::default();
        let first = t.translate(&started);
        let second = t.translate(&completed);
        let asks = first.iter().chain(second.iter()).filter(|e| matches!(e, Event::Ask { request_id, .. } if request_id == "ask-1")).count();
        assert_eq!(asks, 1);
    }

    #[test]
    fn interaction_query_elige_la_clave_ask_no_el_id() {
        let v = json!({
            "type": "interaction_query",
            "subtype": "request",
            "call_id": "iq-9",
            "query_type": "askQuestionQuery",
            "query": {
                "id": 99,
                "askQuestionQuery": {
                    "args": { "questions": [{ "id": "c", "prompt": "¿Listo?", "options": [{ "label": "Sí" }] }] }
                }
            }
        });
        let mut t = Translator::default();
        let ev = t.translate(&v);
        assert!(ev.iter().any(|e| matches!(e, Event::Ask { request_id, input } if request_id == "iq-9" && input["questions"].as_array().is_some_and(|a| !a.is_empty()))));
    }

    #[test]
    fn nota_si_el_turno_pregunta_en_prosa_sin_ask() {
        let mut t = Translator::default();
        t.translate(&json!({"type": "assistant", "message": {"content": [{"type": "text", "text": "¿Qué color prefieres?"}]}}));
        let ev = t.translate(&json!({"type": "result", "subtype": "success", "is_error": false, "usage": {}}));
        assert!(ev.iter().any(|e| matches!(e, Event::Status(s) if s.contains("formulario Ask"))));
    }

    #[test]
    fn turno_vacio_y_query_desconocida_avisan() {
        let mut t = Translator::default();
        let unknown = t.translate(&json!({"type": "interaction_query", "subtype": "request", "query_type": "mysteryQuery", "query": {}}));
        assert!(unknown.iter().any(|e| matches!(e, Event::Status(s) if s.contains("desconocida"))));
        let ev = t.translate(&json!({"type": "result", "subtype": "success", "is_error": false, "usage": {}}));
        assert!(ev.iter().any(|e| matches!(e, Event::Status(s) if s.contains("sin texto"))));
    }

    #[test]
    fn launch_args_approve_mcps_solo_en_force_y_filtra_extra() {
        let base = || {
            let mut cfg = HostConfig::from_agent(crate::config::Config::default().cursor(), Some("/tmp".into()), None);
            cfg.extra_args = vec!["--approve-mcps".into(), "--safe".into()];
            cfg
        };
        for mode in ["ask", "plan", "default"] {
            let mut cfg = base();
            cfg.permission_mode = mode.into();
            let args = launch_args(&cfg, None, None);
            assert!(!args.iter().any(|a| a == "--approve-mcps"), "{mode}: {args:?}");
            assert!(args.iter().any(|a| a == "--safe"), "{mode}");
        }
        let mut force = base();
        force.permission_mode = "force".into();
        let args = launch_args(&force, None, Some("/tmp/adj-turno"));
        assert_eq!(args.iter().filter(|a| *a == "--approve-mcps").count(), 1, "{args:?}");
        assert!(args.windows(2).any(|w| w[0] == "--add-dir" && w[1] == "/tmp/adj-turno"));
    }

    #[test]
    fn rechaza_modo_desconocido() {
        let cfg = HostConfig::from_agent(crate::config::Config::default().cursor(), Some("/tmp".into()), None);
        let (mut host, _rx) = CursorHost::spawn(&cfg);
        let err = host.set_permission_mode("yolo").unwrap_err();
        assert!(err.to_string().contains("desconocido"), "{err}");
    }

    #[test]
    fn ask_question_en_completed_tambien_emite() {
        let v = json!({
            "type": "tool_call",
            "subtype": "completed",
            "call_id": "ask-2",
            "tool_call": {
                "askQuestionToolCall": {
                    "args": { "questions": [{ "id": "c", "prompt": "¿Ok?", "options": [{ "label": "Sí" }] }] },
                    "result": { "success": {} }
                }
            }
        });
        let mut t = Translator::default();
        let ev = t.translate(&v);
        assert!(ev.iter().any(|e| matches!(e, Event::Ask { request_id, .. } if request_id == "ask-2")));
    }

    fn apply_all(events: Vec<Event>) -> crate::model::State {
        let mut s = crate::model::State::default();
        for e in events {
            s.apply(e);
        }
        s
    }

    #[test]
    fn task_started_y_completed_aparecen_en_el_swarm() {
        let started = json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "task-1",
            "tool_call": {
                "taskToolCall": {
                    "args": { "description": "explorar el repo", "subagent_type": "explore" }
                }
            }
        });
        let completed = json!({
            "type": "tool_call",
            "subtype": "completed",
            "call_id": "task-1",
            "tool_call": {
                "taskToolCall": {
                    "args": { "description": "explorar el repo", "subagent_type": "explore" },
                    "result": { "success": { "status": "completed", "summary": "hallé el módulo" } }
                }
            }
        });
        let mut t = Translator::default();
        let start_ev = t.translate(&started);
        assert!(start_ev.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Task")));
        assert!(start_ev.iter().any(|e| matches!(e, Event::TaskStarted { task_id, description, agent_type, .. } if task_id == "task-1" && description == "explorar el repo" && agent_type == "explore")));
        let after_start = apply_all(start_ev);
        assert_eq!(after_start.agents.len(), 1);
        assert_eq!(after_start.agents[0].label, "explorar el repo");
        assert_eq!(after_start.swarm_rounds(), 1);

        let done_ev = t.translate(&completed);
        assert!(done_ev.iter().any(|e| matches!(e, Event::TaskDone { task_id, status, summary } if task_id == "task-1" && status == "completed" && summary == "hallé el módulo")));

        let mut replay = Translator::default();
        let mut state = crate::model::State::default();
        for e in replay.translate(&started).into_iter().chain(replay.translate(&completed)) {
            state.apply(e);
        }
        assert!(state.agents.is_empty(), "terminados se archivan");
        assert_eq!(state.swarm_rounds(), 1);
        assert_eq!(state.past_rounds[0][0].label, "explorar el repo");
        assert_eq!(state.past_rounds[0][0].done.as_deref(), Some("completed"));
        assert_eq!(state.past_rounds[0][0].summary, "hallé el módulo");
    }

    #[test]
    fn collab_agent_y_mcp_task_se_llaman_task() {
        let mut t = Translator::default();
        let collab = t.translate(&json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "c-1",
            "tool_call": { "collabAgentToolCall": { "args": { "description": "delegar", "subagent_type": "generalPurpose" } } }
        }));
        assert!(collab.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Task")));
        assert!(collab.iter().any(|e| matches!(e, Event::TaskStarted { task_id, .. } if task_id == "c-1")));

        let mcp = t.translate(&json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "m-1",
            "tool_call": { "mcpToolCall": { "args": { "name": "Task", "args": { "description": "vía MCP", "subagent_type": "explore" } } } }
        }));
        assert!(mcp.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Task" && tool.input["description"] == "vía MCP")));
        assert!(mcp.iter().any(|e| matches!(e, Event::TaskStarted { description, .. } if description == "vía MCP")));

        let dynamic = t.translate(&json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "d-1",
            "tool_call": { "dynamicToolCall": { "args": { "name": "Task", "args": { "description": "dinámico" } } } }
        }));
        assert!(dynamic.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Task")));
        assert!(dynamic.iter().any(|e| matches!(e, Event::TaskStarted { description, .. } if description == "dinámico")));
    }

    #[test]
    fn sin_id_ni_descripcion_no_inventa_nodo() {
        let mut t = Translator::default();
        let no_desc = t.translate(&json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "task-x",
            "tool_call": { "taskToolCall": { "args": { "subagent_type": "explore" } } }
        }));
        assert!(no_desc.iter().any(|e| matches!(e, Event::ToolUse { tool, .. } if tool.name == "Task")));
        assert!(!no_desc.iter().any(|e| matches!(e, Event::TaskStarted { .. })));
        assert!(apply_all(no_desc).agents.is_empty());

        let no_id = t.translate(&json!({
            "type": "tool_call",
            "subtype": "started",
            "tool_call": { "taskToolCall": { "args": { "description": "sin id" } } }
        }));
        assert!(!no_id.iter().any(|e| matches!(e, Event::TaskStarted { .. })));
        assert!(apply_all(no_id).agents.is_empty());
    }

    #[test]
    fn subagent_activity_actualiza_progreso() {
        let mut t = Translator::default();
        let mut state = crate::model::State::default();
        for e in t.translate(&json!({
            "type": "tool_call",
            "subtype": "started",
            "call_id": "task-1",
            "tool_call": { "taskToolCall": { "args": { "description": "explorar", "subagent_type": "explore" } } }
        })) {
            state.apply(e);
        }
        for e in t.translate(&json!({
            "type": "subAgentActivity",
            "call_id": "task-1",
            "tokens": 12,
            "tool_uses": 3,
            "last_tool": "Read"
        })) {
            state.apply(e);
        }
        assert_eq!(state.agents[0].tokens, 12);
        assert_eq!(state.agents[0].tools, 3);
        assert_eq!(state.agents[0].last_tool, "Read");
    }

    #[test]
    fn task_completed_sin_args_cierra_el_task_id_del_inicio() {
        let mut translator = Translator::default();
        let mut state = crate::model::State::default();
        let started = json!({
            "type": "tool_call", "subtype": "started", "call_id": "call-1",
            "tool_call": { "taskToolCall": { "args": { "task_id": "agent-1", "description": "investigar" } } }
        });
        let completed = json!({
            "type": "tool_call", "subtype": "completed", "call_id": "call-1",
            "tool_call": { "taskToolCall": { "result": { "success": { "summary": "listo" } } } }
        });
        for event in translator.translate(&started).into_iter().chain(translator.translate(&completed)) {
            state.apply(event);
        }
        assert_eq!(state.working_agents(), 0);
        assert_eq!(state.past_rounds[0][0].task_id, "agent-1");
        assert_eq!(state.past_rounds[0][0].summary, "listo");
    }

    #[test]
    fn task_completions_desordenadas_conservan_la_identidad_de_cada_llamada() {
        let mut translator = Translator::default();
        let mut state = crate::model::State::default();
        for (call, task, key) in [("call-a", "agent-a", "taskToolCall"), ("call-b", "agent-b", "mcpToolCall")] {
            let started = if key == "mcpToolCall" {
                json!({
                    "type": "tool_call", "subtype": "started", "call_id": call,
                    "tool_call": { "mcpToolCall": { "args": { "name": "Task", "args": { "task_id": task, "description": task } } } }
                })
            } else {
                json!({
                    "type": "tool_call", "subtype": "started", "call_id": call,
                    "tool_call": { "taskToolCall": { "args": { "task_id": task, "description": task } } }
                })
            };
            for event in translator.translate(&started) {
                state.apply(event);
            }
        }
        let progress = json!({
            "type": "tool_call", "subtype": "progress", "call_id": "call-b",
            "tool_call": { "mcpToolCall": { "progress": { "tool_uses": 1, "last_tool": "Read" } } }
        });
        for event in translator.translate(&progress) {
            state.apply(event);
        }
        assert_eq!(state.agents.iter().find(|agent| agent.task_id == "agent-b").unwrap().last_tool, "Read");
        for (call, key, summary) in [("call-b", "mcpToolCall", "segundo"), ("call-a", "taskToolCall", "primero")] {
            let completed = if key == "mcpToolCall" {
                json!({
                    "type": "tool_call", "subtype": "completed", "call_id": call,
                    "tool_call": { "mcpToolCall": { "result": { "success": { "summary": summary } } } }
                })
            } else {
                json!({
                    "type": "tool_call", "subtype": "completed", "call_id": call,
                    "tool_call": { "taskToolCall": { "result": { "success": { "summary": summary } } } }
                })
            };
            for event in translator.translate(&completed) {
                state.apply(event);
            }
        }
        assert_eq!(state.working_agents(), 0);
        assert_eq!(state.past_rounds[0].iter().map(|agent| (agent.task_id.as_str(), agent.summary.as_str())).collect::<Vec<_>>(), [("agent-a", "primero"), ("agent-b", "segundo")]);
    }
}
