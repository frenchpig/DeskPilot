//! Estado de una sesión: se alimenta solo con `Event` y no sabe nada de la terminal.

use std::collections::{HashMap, VecDeque};
use std::time::{Duration, Instant};

use crate::ask::AskForm;
use crate::event::{Event, ToolUse};
use crate::insights::{DiffPreview, PlanItem, PlanStatus, alert_percent, classify_notification, context_alert, diff_preview, parse_plan, strip_plan_block};
use crate::robots::{Pose, RobotStatus};
use crate::tool_detail::{ToolDetails, keep_end};

pub const MAX_CHAT: usize = 500;
const MAX_LOG: usize = 200;
const MAX_RECAP: usize = 12;
/// Rondas del swarm que se guardan y largo máximo del resumen de un subagente.
const MAX_ROUNDS: usize = 20;
const SUMMARY_MAX_CHARS: usize = 4_000;
const LABEL_MAX: usize = 90;
/// Largo de la parte variable de las etiquetas de herramienta (comando, pregunta, argumentos).
const BASH_CLIP: usize = 80;
const QUESTION_CLIP: usize = 70;
const ARGS_CLIP: usize = 60;
/// Razonamiento: tope del bloque cerrado y del que sigue llegando en vivo.
const THINKING_MAX: usize = 8 * 1024;
const THINKING_LIVE_MAX: usize = 4 * 1024;
/// Salida con la que se cierra una herramienta que el turno dejó sin resultado.
const STRANDED_OUTPUT: &str = "sin resultado (turno terminado)";
const MAX_AGENT_STEPS: usize = 80;
const AGENT_TEXT_MAX: usize = 400;
const SAID_MAX_CHARS: usize = 20_000;
const ASKED_MAX_CHARS: usize = 1_000;
const TYPING_MAX_CHARS: usize = 2_000;
const LONG_TURN: Duration = Duration::from_secs(120);
const NOTICE_TTL: Duration = Duration::from_secs(8);
const SHIP_CONFIRM: Duration = Duration::from_secs(5);
/// Líneas y caracteres de la salida de una herramienta fallida que se guardan.
const DETAIL_LINES: usize = 6;
const DETAIL_MAX_CHARS: usize = 500;
/// Un evento del log se destaca este tiempo.
pub const FRESH: Duration = Duration::from_millis(2500);

/// Clase de acción de una herramienta, para iconos y estadísticas.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
pub enum Kind {
    Search,
    Edit,
    Shell,
    Spawn,
    Web,
    Other,
}

impl Kind {
    /// Pose del robot para esta acción.
    pub fn pose(self) -> Pose {
        match self {
            Kind::Search => Pose::Search,
            Kind::Edit => Pose::Edit,
            Kind::Shell => Pose::Shell,
            Kind::Spawn => Pose::Spawn,
            Kind::Web => Pose::Web,
            Kind::Other => Pose::Edit,
        }
    }
}

/// Línea del chat.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub enum ChatItem {
    User(String),
    Assistant(String),
    /// `detail`: extracto de la salida si la herramienta falló (vacío si no).
    Tool { id: String, name: String, label: String, kind: Kind, status: ToolStatus, detail: String },
    Note(String),
    /// Error que el usuario debe ver (turno fallido, orden rechazada).
    Error(String),
    /// Bloque de razonamiento cerrado (nunca vacío; hasta 8 KiB, recortado por el principio).
    Thinking(String),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum ToolStatus {
    Running,
    Done,
    Failed,
}

/// Un paso del subagente: herramienta o texto que dijo.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentStep {
    Tool { id: String, label: String, kind: Kind, status: ToolStatus, detail: String },
    Text { text: String },
}

/// Subagente lanzado con la herramienta Agent.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Agent {
    pub task_id: String,
    pub tool_use_id: String,
    pub label: String,
    pub kind: String,
    pub done: Option<String>,
    pub tools: u64,
    pub tokens: u64,
    pub last_tool: String,
    pub last_kind: Option<Kind>,
    pub summary: String,
    #[serde(default)]
    pub trace: VecDeque<AgentStep>,
    #[serde(default)]
    pub streaming: String,
    #[serde(with = "crate::wire_time")]
    pub started: Instant,
    #[serde(with = "crate::wire_time::optional")]
    pub ended: Option<Instant>,
}

impl Agent {
    /// Recorta la cola de actividad.
    fn trim_trace(&mut self) {
        while self.trace.len() > MAX_AGENT_STEPS {
            self.trace.pop_front();
        }
    }

    /// Añade o sustituye el último texto en curso.
    fn push_text(&mut self, text: &str) {
        let text = clip(text, AGENT_TEXT_MAX);
        if text.is_empty() {
            return;
        }
        if let Some(AgentStep::Text { text: last }) = self.trace.back_mut() {
            *last = text;
        } else {
            self.trace.push_back(AgentStep::Text { text });
        }
        self.trim_trace();
    }

    /// Abre una herramienta en curso.
    fn push_tool(&mut self, id: String, label: String, kind: Kind) {
        self.trace.push_back(AgentStep::Tool { id, label, kind, status: ToolStatus::Running, detail: String::new() });
        self.trim_trace();
    }

    /// Cierra la herramienta `id` si está en el rastro.
    fn finish_tool(&mut self, id: &str, is_error: bool, output: &str) {
        let status = if is_error { ToolStatus::Failed } else { ToolStatus::Done };
        for step in self.trace.iter_mut().rev() {
            if let AgentStep::Tool { id: tid, status: s, detail, .. } = step
                && tid == id
            {
                *s = status;
                if is_error {
                    *detail = tail_excerpt(output, DETAIL_LINES, DETAIL_MAX_CHARS);
                }
                return;
            }
        }
    }

    /// Estado del robot según cómo terminó (o si sigue trabajando).
    pub fn status(&self) -> RobotStatus {
        match self.done.as_deref() {
            None => RobotStatus::Running,
            Some("completed") => RobotStatus::Completed,
            Some("killed" | "stopped") => RobotStatus::Killed,
            Some(_) => RobotStatus::Failed,
        }
    }
}

/// Permiso que Claude pide y espera respuesta.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PermissionRequest {
    pub request_id: String,
    pub tool: String,
    pub input: serde_json::Value,
    /// Reglas que Claude propone para no volver a preguntar (`permission_suggestions`).
    pub suggestions: Vec<serde_json::Value>,
    /// Explicación legible que manda Claude, si la hay.
    pub description: String,
}

impl PermissionRequest {
    /// Si es la aprobación de un plan (`ExitPlanMode`).
    pub fn is_plan(&self) -> bool {
        self.tool == "ExitPlanMode"
    }

    /// Texto del plan propuesto (vacío si no es un plan).
    pub fn plan_text(&self) -> &str {
        self.input["plan"].as_str().unwrap_or_default()
    }

    /// Sugerencias que añaden reglas o carpetas en `destination` (sin los cambios de modo).
    ///
    /// @param session `true` para las de esta sesión, `false` para las que se guardan en disco.
    /// @returns las sugerencias que aplican, tal como llegaron.
    pub fn rules_for(&self, session: bool) -> Vec<serde_json::Value> {
        self.suggestions.iter().filter(|s| s["type"] != "setMode" && (s["destination"] == "session") == session).cloned().collect()
    }
}

/// Respuesta del usuario a una petición de permiso.
#[derive(Debug, Clone, PartialEq)]
pub enum PermissionReply {
    /// Permitir, aplicando además estas actualizaciones de permisos (puede ir vacía).
    Allow(Vec<serde_json::Value>),
    /// Denegar, con el motivo que verá el modelo.
    Deny(String),
}

/// Actualización que cambia el modo de la sesión (al aprobar un plan).
pub fn set_mode_update(mode: &str) -> serde_json::Value {
    serde_json::json!({ "type": "setMode", "mode": mode, "destination": "session" })
}

/// Código que se está "tecleando" en la caja CODE.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Typing {
    pub file: String,
    pub text: String,
    pub start_frame: u64,
}

/// Un turno resumido.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct Recap {
    pub n: u64,
    pub asked: String,
    pub said: String,
    pub tools: u64,
    pub ms: u64,
    pub tokens_in: u64,
    pub tokens_out: u64,
    /// Costo de este turno en USD (0 en agentes que no lo informan).
    pub cost_usd: f64,
    pub failed: bool,
}

/// Entrada del log de eventos.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct LogEntry {
    pub kind: Kind,
    pub label: String,
    pub sub: bool,
    #[serde(with = "crate::wire_time")]
    pub at: Instant,
}

/// Subagente que trabajó dentro de una fase del plan.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PhaseAgent {
    pub tool_use_id: String,
    pub label: String,
    pub model: String,
    pub done: bool,
    pub said: String,
}

/// Una fase del plan con todo el trabajo atribuido a ella.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct PhaseWork {
    pub title: String,
    pub status: PlanStatus,
    #[serde(with = "crate::wire_time::optional")]
    pub started: Option<Instant>,
    #[serde(with = "crate::wire_time::optional")]
    pub ended: Option<Instant>,
    pub tools: u64,
    pub kinds: HashMap<Kind, u64>,
    pub files: HashMap<String, u64>,
    pub added: u64,
    pub removed: u64,
    pub agents: Vec<PhaseAgent>,
}

impl PhaseWork {
    fn new(title: &str) -> PhaseWork {
        PhaseWork { title: title.to_string(), status: PlanStatus::Pending, started: None, ended: None, tools: 0, kinds: HashMap::new(), files: HashMap::new(), added: 0, removed: 0, agents: Vec::new() }
    }
}

/// Todo lo que muestran los módulos.
#[derive(Debug, serde::Serialize, serde::Deserialize)]
pub struct State {
    pub session_id: String,
    pub model: String,
    pub permission_mode: String,
    pub collaboration_mode: String,
    pub available_models: Vec<String>,
    /// Comandos `/` de la sesión (sin la barra), para autocompletar.
    pub slash_commands: Vec<crate::event::SlashCommand>,
    pub cwd: String,
    pub chat: Vec<ChatItem>,
    /// Texto del turno que aún está llegando por streaming.
    pub streaming: String,
    /// Subagentes de la ronda actual; al lanzar uno con todos terminados, la ronda pasa a `past_rounds`.
    pub agents: Vec<Agent>,
    /// Rondas anteriores del swarm en esta conversación, la más antigua primero.
    pub past_rounds: Vec<Vec<Agent>>,
    pub stats: HashMap<Kind, u64>,
    pub files: HashMap<String, u64>,
    pub added: u64,
    pub removed: u64,
    pub log: Vec<LogEntry>,
    pub busy: bool,
    /// Solicitud al modelo en curso: estado efímero, nunca una nota del historial.
    pub requesting: bool,
    #[serde(with = "crate::wire_time::optional")]
    pub turn_started: Option<Instant>,
    pub turns: u64,
    pub turn_tools: u64,
    pub cost_usd: f64,
    pub context_tokens: u64,
    /// Si el turno en curso ya trajo uso por llamada (`AssistantUsage`), más fiable que el acumulado del `result`.
    usage_this_turn: bool,
    pub context_window: u64,
    /// Ventana de contexto inferida del modelo (Cursor), no informada por el CLI.
    pub context_inferred: bool,
    /// Razonamiento en curso (stream `thinking` de Cursor).
    pub thinking: String,
    pub pending: Option<PermissionRequest>,
    /// Pregunta del modelo esperando respuesta.
    pub pending_ask: Option<AskForm>,
    /// Peticiones que llegaron mientras otra esperaba (p. ej. subagentes en paralelo).
    pub queued: VecDeque<PermissionRequest>,
    pub queued_asks: VecDeque<AskForm>,
    pub frame: u64,
    /// Último mensaje real del usuario.
    pub asked: String,
    /// Primer mensaje real de la conversación: la solicitud original.
    pub origin: String,
    /// Último uso de la cuenta recibido y aún no recogido por la app.
    pub rate_limit: Option<crate::usage::RateLimit>,
    /// Ventana de contexto informada por el último turno y aún no recogida por la app.
    pub window_report: Option<u64>,
    /// Respuesta final del último turno.
    pub said: String,
    /// Último comentario visible mientras el turno sigue en curso.
    pub thought: String,
    pub diff: Option<DiffPreview>,
    pub typing: Option<Typing>,
    pub recap: Vec<Recap>,
    pub plan: Vec<PlanItem>,
    #[serde(default)]
    pub plan_path: Option<std::path::PathBuf>,
    #[serde(default)]
    pub plan_markdown: Option<String>,
    /// Hay un plan de CreatePlan esperando aceptar o rechazar en la GUI.
    #[serde(default)]
    pub plan_review: bool,
    pub phases: Vec<PhaseWork>,
    /// Aviso temporal (alertas de contexto y turno largo).
    #[serde(skip)]
    pub notice: Option<(String, Instant)>,
    #[serde(skip)]
    pub ship_armed: Option<Instant>,
    pub ctx_alerted: bool,
    /// Límite efectivo de contexto en tokens para el aviso (0 = la ventana del modelo).
    #[serde(default)]
    pub alert_limit: u64,
    /// No avisar de contexto: la sesión compacta sola (Claude) o tiene relevo automático activo.
    #[serde(default)]
    pub alert_muted: bool,
    pub long_alerted: bool,
    last_text: String,
    /// Motivo del turno fallido que está por cerrar.
    turn_error: Option<String>,
    /// Elementos del chat descartados por el tope `MAX_CHAT`.
    pub trimmed: usize,
    /// Rondas del swarm descartadas por el tope `MAX_ROUNDS` (para numerar bien las que quedan).
    pub rounds_dropped: usize,
    /// Cursor: Ask ilegible es nota, no tarjeta de permiso (`y`/`n` no hablan con el CLI).
    pub ask_illegible_as_note: bool,
    /// Entrada y salida de las herramientas cerradas; no viaja en las vistas.
    #[serde(skip)]
    pub details: ToolDetails,
}

impl Default for State {
    fn default() -> Self {
        State {
            session_id: String::new(),
            model: String::new(),
            permission_mode: String::new(),
            collaboration_mode: String::new(),
            available_models: Vec::new(),
            slash_commands: Vec::new(),
            cwd: String::new(),
            chat: Vec::new(),
            streaming: String::new(),
            agents: Vec::new(),
            past_rounds: Vec::new(),
            stats: HashMap::new(),
            files: HashMap::new(),
            added: 0,
            removed: 0,
            log: Vec::new(),
            busy: false,
            requesting: false,
            turn_started: None,
            turns: 0,
            turn_tools: 0,
            cost_usd: 0.0,
            context_tokens: 0,
            usage_this_turn: false,
            context_window: crate::DEFAULT_CONTEXT_WINDOW,
            context_inferred: false,
            thinking: String::new(),
            pending: None,
            pending_ask: None,
            queued: VecDeque::new(),
            queued_asks: VecDeque::new(),
            frame: 0,
            asked: String::new(),
            origin: String::new(),
            rate_limit: None,
            window_report: None,
            said: String::new(),
            thought: String::new(),
            diff: None,
            typing: None,
            recap: Vec::new(),
            plan: Vec::new(),
            plan_path: None,
            plan_markdown: None,
            plan_review: false,
            phases: Vec::new(),
            notice: None,
            ship_armed: None,
            ctx_alerted: false,
            alert_limit: 0,
            alert_muted: false,
            long_alerted: false,
            last_text: String::new(),
            turn_error: None,
            trimmed: 0,
            rounds_dropped: 0,
            ask_illegible_as_note: false,
            details: ToolDetails::default(),
        }
    }
}

/// Últimas `max_lines` líneas no vacías de un texto, con un tope de caracteres (para explicar un fallo).
///
/// Recorre el texto desde el final y se detiene al juntar las líneas pedidas: no lo recoge entero.
fn tail_excerpt(text: &str, max_lines: usize, max_chars: usize) -> String {
    let mut lines: Vec<&str> = text.lines().rev().map(str::trim_end).filter(|l| !l.trim().is_empty()).take(max_lines).collect();
    lines.reverse();
    let tail = lines.join("\n");
    let total = tail.chars().count();
    if total > max_chars { tail.chars().skip(total - max_chars).collect() } else { tail }
}

/// Extracto de la salida de una herramienta fallida, tal como lo guarda el chat.
pub fn failure_excerpt(output: &str) -> String {
    tail_excerpt(output, DETAIL_LINES, DETAIL_MAX_CHARS)
}

/// Recorta un texto a una línea de `max` caracteres.
fn clip(text: &str, max: usize) -> String {
    let flat: String = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() > max { format!("{}…", flat.chars().take(max.saturating_sub(1)).collect::<String>()) } else { flat }
}

/// Último segmento de una ruta.
fn base(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn field<'a>(input: &'a serde_json::Value, key: &str) -> &'a str {
    input.get(key).and_then(|v| v.as_str()).unwrap_or("")
}

/// Líneas de un texto, 0 si está vacío.
fn lines(text: &str) -> u64 {
    if text.is_empty() { 0 } else { text.lines().count().max(1) as u64 }
}

/// Redirecciones y escrituras en sitio que hacen que un comando de shell cuente como edición.
fn shell_writes(command: &str) -> bool {
    let c = ["2>&1", "&> /dev/null", "&>/dev/null", "> /dev/null", ">/dev/null"].iter().fold(command.to_string(), |acc, noise| acc.replace(noise, ""));
    let redirect = c.contains(" > ") || c.contains(">>") || c.contains(">/") || c.contains("> ");
    redirect || ["sed -i", "tee ", "patch ", "git apply", "perl -pi", "rsync "].iter().any(|m| c.contains(m))
}

/// Clasifica una herramienta y da una etiqueta corta para el chat.
pub fn describe(tool: &ToolUse) -> (Kind, String) {
    let i = &tool.input;
    match tool.name.as_str() {
        "Read" => (Kind::Search, format!("leyendo {}", base(field(i, "file_path")))),
        "Grep" => (Kind::Search, format!("buscando «{}»", clip(field(i, "pattern"), 30))),
        "Glob" => (Kind::Search, format!("listando {}", clip(field(i, "pattern"), 30))),
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => (Kind::Edit, format!("escribiendo {}", base(field(i, "file_path")))),
        "Bash" if shell_writes(field(i, "command")) => (Kind::Edit, format!("escribiendo por shell: {}", clip(field(i, "command"), BASH_CLIP))),
        "Bash" => (Kind::Shell, format!("ejecutando {}", clip(field(i, "command"), BASH_CLIP))),
        "Agent" | "Task" => (Kind::Spawn, format!("agente {}: {}", field(i, "subagent_type"), clip(field(i, "description"), 40))),
        "WebFetch" => (Kind::Web, format!("leyendo {}", clip(field(i, "url"), BASH_CLIP))),
        "WebSearch" => (Kind::Web, format!("buscando en la web «{}»", clip(field(i, "query"), ARGS_CLIP))),
        "Skill" => (Kind::Other, skill_label(i)),
        "AskUserQuestion" => (Kind::Other, ask_label(i)),
        "TodoWrite" => (Kind::Other, todo_label(i)),
        "ExitPlanMode" => (Kind::Other, "proponiendo un plan".to_string()),
        "ToolSearch" => (Kind::Other, format!("buscando herramientas «{}»", clip(field(i, "query"), ARGS_CLIP))),
        "ListDir" => (Kind::Search, format!("listando {}", base(field(i, "path")))),
        "Delete" => (Kind::Edit, format!("borrando {}", base(field(i, "file_path")))),
        other if other.starts_with("mcp__") => (Kind::Other, mcp_label(other, i)),
        other => (Kind::Other, format!("usando {other}")),
    }
}

/// Etiqueta de `Skill`: su nombre y, si hay, el principio de sus argumentos.
fn skill_label(input: &serde_json::Value) -> String {
    let (name, args) = (field(input, "skill"), clip(field(input, "args"), ARGS_CLIP));
    match (name.is_empty(), args.is_empty()) {
        (true, _) => "usando una skill".to_string(),
        (false, true) => format!("skill {name}"),
        (false, false) => format!("skill {name}: {args}"),
    }
}

/// Etiqueta de `AskUserQuestion`: la primera pregunta y cuántas más trae.
fn ask_label(input: &serde_json::Value) -> String {
    let questions = input.get("questions").and_then(|q| q.as_array());
    let first = questions.and_then(|q| q.first()).map_or("", |q| field(q, "question"));
    if first.trim().is_empty() {
        return "preguntando al usuario".to_string();
    }
    let more = questions.map_or(0, |q| q.len().saturating_sub(1));
    let extra = if more > 0 { format!(" (+{more})") } else { String::new() };
    format!("preguntando: {}{extra}", clip(first, QUESTION_CLIP))
}

/// Etiqueta de `TodoWrite`: cuántas tareas hay y cuál está en curso.
fn todo_label(input: &serde_json::Value) -> String {
    let todos = input.get("todos").and_then(|t| t.as_array()).map_or(&[][..], Vec::as_slice);
    let noun = if todos.len() == 1 { "tarea" } else { "tareas" };
    let active = todos.iter().find(|t| field(t, "status") == "in_progress").map(|t| if field(t, "activeForm").is_empty() { field(t, "content") } else { field(t, "activeForm") });
    match active.filter(|a| !a.trim().is_empty()) {
        Some(active) => format!("{} {noun} · en curso: {}", todos.len(), clip(active, 50)),
        None => format!("{} {noun}", todos.len()),
    }
}

/// Etiqueta de una herramienta MCP `mcp__<servidor>__<herramienta>`: «servidor · herramienta» y su primer argumento de texto.
fn mcp_label(name: &str, input: &serde_json::Value) -> String {
    let rest = name.strip_prefix("mcp__").unwrap_or(name);
    let head = match rest.split_once("__") {
        Some((server, tool)) if !server.is_empty() => format!("{server} · {tool}"),
        Some((_, tool)) => tool.to_string(),
        None => rest.to_string(),
    };
    let first = input.as_object().and_then(|o| o.values().find_map(|v| v.as_str().filter(|s| !s.trim().is_empty())));
    match first {
        Some(arg) => format!("{head}: {}", clip(arg, 50)),
        None => head,
    }
}

/// Líneas añadidas y quitadas por una edición de código.
fn code_delta(tool: &ToolUse) -> (u64, u64) {
    let i = &tool.input;
    match tool.name.as_str() {
        "Edit" => (lines(field(i, "new_string")), lines(field(i, "old_string"))),
        "Write" => (lines(field(i, "content")), 0),
        "MultiEdit" => i
            .get("edits")
            .and_then(|e| e.as_array())
            .map(|edits| edits.iter().fold((0, 0), |(a, r), e| (a + lines(field(e, "new_string")), r + lines(field(e, "old_string")))))
            .unwrap_or((0, 0)),
        _ => (0, 0),
    }
}

/// Texto nuevo que una edición escribe, para el simulador de tecleo.
fn typed_text(tool: &ToolUse) -> String {
    let i = &tool.input;
    let text = match tool.name.as_str() {
        "Edit" => field(i, "new_string").to_string(),
        "Write" => field(i, "content").to_string(),
        "MultiEdit" => i.get("edits").and_then(|e| e.as_array()).map(|e| e.iter().map(|x| field(x, "new_string")).collect::<Vec<_>>().join("\n")).unwrap_or_default(),
        _ => String::new(),
    };
    text.chars().take(TYPING_MAX_CHARS).collect()
}

impl State {
    /// Estado vacío de una sesión que trabaja en `cwd`.
    pub fn new(cwd: &str) -> State {
        State { cwd: cwd.to_string(), ..State::default() }
    }

    /// Registra el mensaje del usuario y marca el turno como en curso.
    pub fn user_sent(&mut self, text: &str) {
        self.chat.push(ChatItem::User(text.to_string()));
        self.asked = text.chars().take(ASKED_MAX_CHARS).collect();
        self.set_origin(text);
        self.said.clear();
        self.thought.clear();
        self.last_text.clear();
        self.busy = true;
        self.requesting = false;
        self.turn_started = Some(Instant::now());
        self.turn_tools = 0;
        self.long_alerted = false;
        self.streaming.clear();
        self.trim();
    }

    /// Fija la solicitud original si aún no la hay; las órdenes `/` no cuentan.
    fn set_origin(&mut self, text: &str) {
        if self.origin.is_empty() && !text.trim_start().starts_with('/') && !text.trim().is_empty() {
            self.origin = text.chars().take(ASKED_MAX_CHARS).collect();
        }
    }

    /// Añade un diagnóstico del proveedor respetando el límite de mensajes en memoria.
    pub fn provider_note(&mut self, text: String) {
        self.chat.push(ChatItem::Note(text));
        self.trim();
    }

    fn trim(&mut self) {
        if self.chat.len() > MAX_CHAT {
            let extra = self.chat.len() - MAX_CHAT;
            self.chat.drain(..extra);
            self.trimmed += extra;
        }
        if self.log.len() > MAX_LOG {
            self.log.drain(..self.log.len() - MAX_LOG);
        }
    }

    /// Acción de la herramienta principal en curso, para el robot y la cabecera.
    pub fn current_action(&self) -> Option<(Kind, &str)> {
        self.chat.iter().rev().find_map(|c| match c {
            ChatItem::Tool { status: ToolStatus::Running, kind, label, .. } => Some((*kind, label.as_str())),
            _ => None,
        })
    }

    /// Fase en curso, si hay plan.
    fn current_phase(&mut self) -> Option<&mut PhaseWork> {
        self.phases.iter_mut().find(|p| p.status == PlanStatus::InProgress)
    }

    /// Alinea las fases con el plan publicado, conservando el trabajo por título.
    fn sync_phases(&mut self, plan: Vec<PlanItem>) {
        let now = Instant::now();
        let mut previous = std::mem::take(&mut self.phases);
        self.phases = plan
            .iter()
            .map(|item| {
                let mut phase = previous.iter().position(|p| p.title == item.text).map(|i| previous.swap_remove(i)).unwrap_or_else(|| PhaseWork::new(&item.text));
                if phase.started.is_none() && item.status != PlanStatus::Pending {
                    phase.started = Some(now);
                }
                phase.ended = if item.status == PlanStatus::Completed { phase.ended.or(Some(now)) } else { None };
                phase.status = item.status;
                phase
            })
            .collect();
        self.plan = plan;
    }

    fn agent_by_tool_use(&mut self, tool_use_id: &str) -> Option<&mut Agent> {
        self.agents.iter_mut().find(|a| a.tool_use_id == tool_use_id)
    }

    fn tool_use(&mut self, parent: Option<String>, tool: ToolUse) {
        let (kind, label) = describe(&tool);
        self.details.open(&tool);
        if parent.is_none() {
            self.flush_thinking("");
        }
        *self.stats.entry(kind).or_insert(0) += 1;
        let file = match (kind, tool.input.get("file_path").and_then(|v| v.as_str())) {
            (Kind::Edit, Some(path)) => base(path).to_string(),
            _ => String::new(),
        };
        if !file.is_empty() {
            *self.files.entry(file.clone()).or_insert(0) += 1;
        }
        let (added, removed) = code_delta(&tool);
        self.added += added;
        self.removed += removed;
        if parent.is_none() {
            self.turn_tools += 1;
        }
        let text = typed_text(&tool);
        if !text.is_empty() {
            self.typing = Some(Typing { file: if file.is_empty() { "archivo".into() } else { file.clone() }, text, start_frame: self.frame });
        }
        if tool.name == "Edit" {
            self.diff = Some(diff_preview(&file, field(&tool.input, "old_string"), field(&tool.input, "new_string")));
        }
        if kind != Kind::Search {
            self.log.push(LogEntry { kind, label: label.clone(), sub: parent.is_some(), at: Instant::now() });
        }
        if let Some(phase) = self.current_phase() {
            phase.tools += 1;
            *phase.kinds.entry(kind).or_insert(0) += 1;
            if !file.is_empty() {
                *phase.files.entry(file).or_insert(0) += 1;
            }
            phase.added += added;
            phase.removed += removed;
            if matches!(tool.name.as_str(), "Agent" | "Task") && parent.is_none() {
                let model = field(&tool.input, "model");
                phase.agents.push(PhaseAgent {
                    tool_use_id: tool.id.clone(),
                    label: field(&tool.input, "description").to_string(),
                    model: if model.is_empty() { field(&tool.input, "subagent_type").to_string() } else { model.to_string() },
                    done: false,
                    said: String::new(),
                });
            }
        }
        match parent {
            Some(p) => {
                if let Some(agent) = self.agent_by_tool_use(&p) {
                    agent.tools += 1;
                    agent.last_tool = clip(&label, LABEL_MAX);
                    agent.last_kind = Some(kind);
                    agent.push_tool(tool.id, clip(&label, LABEL_MAX), kind);
                }
            }
            None => self.chat.push(ChatItem::Tool { id: tool.id, name: tool.name, label, kind, status: ToolStatus::Running, detail: String::new() }),
        }
    }

    /// Marca la herramienta como terminada y guarda su detalle; si falló deja en el chat el final de su salida.
    fn tool_result(&mut self, id: &str, is_error: bool, output: &str) {
        let status = if is_error { ToolStatus::Failed } else { ToolStatus::Done };
        self.details.close(id, output);
        for item in self.chat.iter_mut().rev() {
            if let ChatItem::Tool { id: tid, status: s, detail, .. } = item
                && tid == id
            {
                *s = status;
                if is_error {
                    *detail = failure_excerpt(output);
                }
                break;
            }
        }
        for agent in &mut self.agents {
            agent.finish_tool(id, is_error, output);
        }
    }

    /// Cierra como fallidas las herramientas del chat que el turno dejó sin resultado.
    ///
    /// No toca los subagentes en curso (su herramienta `Agent` sigue viva) ni el turno que espera al usuario
    /// (permiso, pregunta o plan pendiente de revisar).
    fn close_stranded_tools(&mut self) {
        if self.plan_review || self.pending.is_some() || self.pending_ask.is_some() {
            return;
        }
        let stranded: Vec<String> = self
            .chat
            .iter()
            .filter_map(|c| match c {
                ChatItem::Tool { id, status: ToolStatus::Running, .. } if !self.agents.iter().any(|a| a.done.is_none() && a.tool_use_id == *id) => Some(id.clone()),
                _ => None,
            })
            .collect();
        for id in stranded {
            self.tool_result(&id, true, STRANDED_OUTPUT);
        }
    }

    /// Suma un fragmento al razonamiento en vivo conservando solo los últimos `THINKING_LIVE_MAX` bytes.
    fn push_thinking_delta(&mut self, text: &str) {
        if self.thinking.is_empty() && text.trim().is_empty() {
            return;
        }
        self.thinking.push_str(text);
        if self.thinking.len() > THINKING_LIVE_MAX {
            let from = self.thinking.ceil_char_boundary(self.thinking.len() - THINKING_LIVE_MAX);
            self.thinking.drain(..from);
        }
    }

    /// Cierra el razonamiento en curso y lo apila en el chat si no está vacío.
    ///
    /// @param block texto completo del bloque si el proveedor lo trajo; si está vacío vale lo recibido por deltas.
    fn flush_thinking(&mut self, block: &str) {
        let live = std::mem::take(&mut self.thinking);
        let body = if block.trim().is_empty() { live } else { block.to_string() };
        let body = body.trim();
        if body.is_empty() || matches!(self.chat.last(), Some(ChatItem::Thinking(last)) if last.trim() == body) {
            return;
        }
        self.chat.push(ChatItem::Thinking(keep_end(body, THINKING_MAX)));
    }

    /// Texto o delta de un subagente (`parent` = `tool_use_id` del spawn).
    fn agent_text(&mut self, parent: &str, text: &str, done: bool) {
        let Some(agent) = self.agent_by_tool_use(parent) else { return };
        if done {
            let mut full = std::mem::take(&mut agent.streaming);
            if !text.is_empty() {
                if !full.is_empty() {
                    full.push_str(text);
                } else {
                    full = text.to_string();
                }
            }
            agent.push_text(&full);
        } else {
            agent.streaming.push_str(text);
            if agent.streaming.len() > SAID_MAX_CHARS {
                agent.streaming = agent.streaming.chars().skip(agent.streaming.len() - SAID_MAX_CHARS).collect();
            }
        }
    }

    /// Quita una petición de permiso o pregunta que Claude retiró (visible o en cola).
    fn cancel_request(&mut self, request_id: &str) {
        if self.pending.as_ref().is_some_and(|r| r.request_id == request_id) {
            self.take_permission();
        }
        self.queued.retain(|r| r.request_id != request_id);
        if self.pending_ask.as_ref().is_some_and(|f| f.request_id == request_id) {
            self.take_ask();
        }
        self.queued_asks.retain(|f| f.request_id != request_id);
    }

    /// Mueve la ronda actual a `past_rounds` si todos los nodos terminaron.
    fn archive_idle_round(&mut self) {
        if self.agents.is_empty() || self.working_agents() > 0 {
            return;
        }
        let round = std::mem::take(&mut self.agents);
        self.past_rounds.push(round);
        if self.past_rounds.len() > MAX_ROUNDS {
            self.past_rounds.remove(0);
            self.rounds_dropped += 1;
        }
    }

    /// Suma un subagente; si todos los de la ronda actual ya terminaron, la archiva y empieza otra.
    fn task_started(&mut self, agent: Agent) {
        self.archive_idle_round();
        self.agents.push(agent);
    }

    /// Número de la ronda actual del swarm (1 la primera), contando las que ya se descartaron.
    pub fn swarm_round(&self) -> usize {
        self.rounds_dropped + self.past_rounds.len() + 1
    }

    /// Rondas del swarm que hubo en la conversación, contando la actual si tiene agentes.
    pub fn swarm_rounds(&self) -> usize {
        self.rounds_dropped + self.past_rounds.len() + usize::from(!self.agents.is_empty())
    }

    fn task_done(&mut self, task_id: &str, status: String, summary: String) {
        let Some(agent) = self.agents.iter_mut().find(|a| a.task_id == task_id && a.done.is_none()) else { return };
        let tool_use_id = agent.tool_use_id.clone();
        if !agent.streaming.is_empty() {
            let leftover = std::mem::take(&mut agent.streaming);
            agent.push_text(&leftover);
        }
        agent.done = Some(status);
        agent.summary = summary.chars().take(SUMMARY_MAX_CHARS).collect();
        agent.ended = Some(Instant::now());
        for phase in &mut self.phases {
            if let Some(a) = phase.agents.iter_mut().find(|a| a.tool_use_id == tool_use_id) {
                a.done = true;
                a.said = summary.chars().take(400).collect();
            }
        }
        self.archive_idle_round();
    }

    /// Cierra un segmento de texto y conserva una sola copia duradera en el chat.
    fn assistant_text_after_stream(&mut self, text: String) {
        self.flush_thinking("");
        if text.trim().is_empty() {
            if !self.streaming.trim().is_empty() {
                let streamed = std::mem::take(&mut self.streaming);
                self.assistant_text(streamed);
            } else {
                self.streaming.clear();
            }
            return;
        }
        self.assistant_text(text);
    }

    fn assistant_text(&mut self, text: String) {
        self.streaming.clear();
        if text.trim().is_empty() {
            return;
        }
        if let Some(plan) = parse_plan(&text) {
            self.sync_phases(plan);
        }
        let text = strip_plan_block(&text);
        if text.is_empty() {
            return;
        }
        self.last_text = text.clone();
        if self.busy {
            self.thought = text.clone();
        }
        self.chat.push(ChatItem::Assistant(text));
    }

    fn turn_result(&mut self, cost_usd: f64, is_error: bool, stop_reason: &str, duration_ms: u64, context_window: u64, usage: crate::event::Usage) {
        self.turns += 1;
        self.cost_usd += cost_usd;
        if context_window > 0 {
            self.context_window = context_window;
            self.window_report = Some(context_window);
        }
        self.flush_thinking("");
        if !self.streaming.trim().is_empty() {
            let streamed = std::mem::take(&mut self.streaming);
            self.assistant_text(streamed);
        }
        // El `usage` del resultado suma todas las llamadas del turno: solo sirve de respaldo si no llegó uso por llamada.
        let per_call = std::mem::take(&mut self.usage_this_turn);
        let used = usage.context();
        if used > 0 && self.context_window > 0 && !per_call {
            self.context_tokens = used;
        }
        if stop_reason != "reanudando" {
            self.close_stranded_tools();
        }
        match (is_error, self.turn_error.take()) {
            (true, Some(why)) => self.chat.push(ChatItem::Error(format!("el turno terminó con error: {why}"))),
            (true, None) => self.chat.push(ChatItem::Note(format!("turno interrumpido ({stop_reason})"))),
            (false, _) if stop_reason == "reanudando" => {}
            (false, _) => {
                let already = self.chat.last().is_some_and(|c| match c {
                    ChatItem::Note(n) | ChatItem::Error(n) => n.contains("sin texto") || n.contains("formulario Ask"),
                    _ => false,
                });
                if !already && self.last_text.trim().is_empty() && self.pending_ask.is_none() {
                    self.chat.push(ChatItem::Note(format!("el turno terminó sin texto (motivo: {stop_reason})")));
                }
            }
        }
        let said: String = self.last_text.chars().take(SAID_MAX_CHARS).collect();
        if !self.asked.is_empty() {
            let n = self.recap.last().map_or(1, |r| r.n + 1);
            self.recap.push(Recap { n, asked: self.asked.clone(), said: said.clone(), tools: self.turn_tools, ms: duration_ms, tokens_in: usage.context(), tokens_out: usage.output, cost_usd, failed: is_error });
            if self.recap.len() > MAX_RECAP {
                self.recap.remove(0);
            }
        }
        if !said.is_empty() {
            self.said = said;
        }
        self.thought.clear();
        self.busy = false;
        self.streaming.clear();
    }

    /// Antepone el historial de una sesión retomada al chat actual y recupera su último plan.
    ///
    /// @param history chat reconstruido desde el transcript.
    pub fn restore(&mut self, history: crate::history::History) {
        if history.chat.is_empty() && history.last_plan.is_none() {
            return;
        }
        if let Some(first) = &history.first_user {
            self.origin.clear();
            self.set_origin(first);
        }
        let mut chat = history.chat;
        chat.push(ChatItem::Note("── historial retomado ──".into()));
        chat.append(&mut self.chat);
        self.chat = chat;
        if self.plan.is_empty()
            && let Some(plan) = history.last_plan.as_deref().and_then(parse_plan)
        {
            self.sync_phases(plan);
        }
        self.trim();
    }

    /// Muestra el permiso o lo encola si ya hay otro esperando.
    fn push_permission(&mut self, req: PermissionRequest) {
        if self.pending.is_some() {
            self.queued.push_back(req);
        } else {
            self.pending = Some(req);
        }
    }

    /// Nota de estado; CreatePlan/Ask vacíos van al banner de error.
    fn push_status(&mut self, msg: String) {
        if msg.contains("CreatePlan sin") || msg.contains("sin preguntas") || msg.contains("pregunta interactiva no parseada") || msg.contains("pregunta ilegible") {
            self.chat.push(ChatItem::Error(msg));
        } else {
            self.chat.push(ChatItem::Note(msg));
        }
    }

    /// Muestra la pregunta o la encola si ya hay otra esperando.
    fn push_ask(&mut self, form: AskForm) {
        if self.pending_ask.is_some() {
            self.queued_asks.push_back(form);
        } else {
            self.pending_ask = Some(form);
        }
    }

    /// Saca el permiso visible y deja a la vista el siguiente de la cola.
    pub fn take_permission(&mut self) -> Option<PermissionRequest> {
        let req = self.pending.take();
        self.pending = self.queued.pop_front();
        req
    }

    /// Saca la pregunta visible y deja a la vista la siguiente de la cola.
    pub fn take_ask(&mut self) -> Option<AskForm> {
        let form = self.pending_ask.take();
        self.pending_ask = self.queued_asks.pop_front();
        form
    }

    /// Peticiones esperando respuesta (visibles y en cola).
    pub fn waiting_count(&self) -> usize {
        usize::from(self.pending.is_some()) + usize::from(self.pending_ask.is_some()) + self.queued.len() + self.queued_asks.len()
    }

    /// Aplica un evento al estado.
    pub fn apply(&mut self, event: Event) {
        if matches!(&event,
            Event::TextDelta { parent: None, .. } | Event::ThinkingDelta { .. } | Event::Thinking { .. }
            | Event::AssistantText { parent: None, .. } | Event::ToolUse { parent: None, .. }
            | Event::TurnResult { .. } | Event::TurnError(_) | Event::Status(_)
        ) {
            self.requesting = false;
        }
        match event {
            Event::Init { session_id, model, permission_mode } => {
                self.session_id = session_id;
                self.model = model;
                self.permission_mode = permission_mode;
            }
            Event::PermissionMode(mode) => self.permission_mode = mode,
            Event::CollaborationMode(mode) => self.collaboration_mode = mode,
            Event::ModelCatalog(models) => self.available_models = models,
            Event::PlanUpdated(plan) => self.sync_phases(plan),
            Event::PlanFile { path } => { self.plan_path = Some(path); self.plan_markdown = None; self.plan_review = true; }
            Event::PlanDraft { markdown, .. } => { self.plan_path = None; self.plan_markdown = Some(markdown); self.plan_review = true; }
            // El `init` solo trae nombres: no pisa la lista con descripciones de `initialize`.
            Event::SlashCommands(commands) => {
                if self.slash_commands.is_empty() || commands.iter().any(|c| !c.description.is_empty()) {
                    self.slash_commands = commands;
                }
            }
            Event::Reset => {
                let mode = std::mem::take(&mut self.permission_mode);
                let commands = std::mem::take(&mut self.slash_commands);
                let ask_note = self.ask_illegible_as_note;
                *self = State { permission_mode: mode, slash_commands: commands, context_window: self.context_window, alert_limit: self.alert_limit, alert_muted: self.alert_muted, ask_illegible_as_note: ask_note, ..State::new(&self.cwd) };
                self.chat.push(ChatItem::Note("conversación nueva (/clear)".into()));
            }
            Event::ControlError { message, .. } => self.chat.push(ChatItem::Error(format!("El agente rechazó la orden: {message}"))),
            Event::TextDelta { parent: Some(parent), text } => self.agent_text(&parent, &text, false),
            Event::TextDelta { parent: None, text } => {
                self.flush_thinking("");
                self.streaming.push_str(&text);
            }
            Event::ThinkingDelta { text } => {
                if self.busy {
                    self.push_thinking_delta(&text);
                }
            }
            Event::Thinking { text } => self.flush_thinking(&text),
            Event::AssistantText { parent: Some(parent), text } => self.agent_text(&parent, &text, true),
            Event::AssistantText { parent: None, text } => self.assistant_text_after_stream(text),
            Event::ToolUse { parent, tool } => self.tool_use(parent, tool),
            Event::AssistantUsage { parent: None, usage } => {
                self.context_tokens = usage.context();
                self.usage_this_turn = true;
            }
            Event::RateLimit(limit) => self.rate_limit = Some(limit),
            Event::ToolResult { parent: Some(_), id, is_error, text } => self.tool_result(&id, is_error, &text),
            Event::ToolResult { parent: None, id, is_error, text } => self.tool_result(&id, is_error, &text),
            Event::TurnError(message) => self.turn_error = Some(message),
            Event::ControlCancel { request_id } => self.cancel_request(&request_id),
            Event::UserText { parent: None, text } => {
                if let Some(summary) = classify_notification(&text) {
                    self.log.push(LogEntry { kind: Kind::Other, label: summary, sub: false, at: Instant::now() });
                }
            }
            Event::TaskStarted { task_id, tool_use_id, description, agent_type } => self.task_started(Agent {
                task_id,
                tool_use_id,
                label: description,
                kind: agent_type,
                done: None,
                tools: 0,
                tokens: 0,
                last_tool: String::new(),
                last_kind: None,
                summary: String::new(),
                trace: VecDeque::new(),
                streaming: String::new(),
                started: Instant::now(),
                ended: None,
            }),
            Event::TaskProgress { task_id, tokens, tool_uses, last_tool } => {
                if let Some(a) = self.agents.iter_mut().find(|a| a.task_id == task_id && a.done.is_none()) {
                    a.tokens = tokens;
                    a.tools = a.tools.max(tool_uses);
                    if !last_tool.is_empty() && a.last_tool != last_tool {
                        a.push_tool(format!("prog-{}", a.tools), last_tool.clone(), Kind::Other);
                        a.last_tool = last_tool;
                    }
                }
            }
            Event::TaskDone { task_id, status, summary } => self.task_done(&task_id, status, summary),
            Event::Permission { request_id, tool, input, suggestions, description } => self.push_permission(PermissionRequest { request_id, tool, input, suggestions, description }),
            Event::Ask { request_id, input } => match AskForm::from_input(&request_id, &input) {
                Some(form) => self.push_ask(form),
                None if self.ask_illegible_as_note => self.chat.push(ChatItem::Note("pregunta ilegible: no se pudo abrir el formulario".into())),
                None => self.push_permission(PermissionRequest { request_id, tool: "AskUserQuestion".into(), input, suggestions: Vec::new(), description: String::new() }),
            },
            Event::TurnResult { cost_usd, is_error, stop_reason, duration_ms, context_window, usage } => self.turn_result(cost_usd, is_error, &stop_reason, duration_ms, context_window, usage),
            Event::Status(msg) if msg == "requesting" => self.requesting = true,
            Event::Status(msg) if !msg.is_empty() => self.push_status(msg),
            Event::Status(_) | Event::ControlOk { .. } | Event::AssistantUsage { .. } | Event::UserText { .. } => {}
        }
        self.trim();
    }

    /// Evalúa las alertas dependientes del tiempo y expira avisos y confirmaciones.
    pub fn tick(&mut self, now: Instant) {
        if let Some((_, at)) = self.notice
            && now.duration_since(at) > NOTICE_TTL
        {
            self.notice = None;
        }
        if let Some(until) = self.ship_armed
            && now > until
        {
            self.ship_armed = None;
        }
        if !self.alert_muted {
            let percent = alert_percent(self.context_tokens, self.context_window, self.alert_limit);
            let (fire, alerted) = context_alert(percent, self.ctx_alerted);
            self.ctx_alerted = alerted;
            if fire {
                self.notice = Some((format!("⚠ contexto al {percent:.0} %: considera compactar"), now));
            }
        }
        if self.busy && !self.long_alerted && self.turn_started.is_some_and(|s| now.duration_since(s) > LONG_TURN) {
            self.long_alerted = true;
            self.notice = Some(("⏱ el turno lleva más de 2 min trabajando".to_string(), now));
        }
    }

    /// Arma la confirmación de "ship it"; true si ya estaba armada (segunda pulsación).
    pub fn press_ship(&mut self, now: Instant) -> bool {
        if self.ship_armed.is_some_and(|until| now <= until) {
            self.ship_armed = None;
            return true;
        }
        self.ship_armed = Some(now + SHIP_CONFIRM);
        false
    }

    /// Ajusta el aviso de contexto según cómo se mantiene el contexto de esta sesión.
    ///
    /// @param compacts_itself el agente compacta solo (Claude con `autoCompactWindow`): no se avisa.
    /// @param relay_at umbral de relevo configurado en tokens (0 = desactivado).
    /// @param relay_active el servicio ejecuta relevos para esta sesión: avisa el relevo, no el contexto.
    pub fn configure_alerts(&mut self, compacts_itself: bool, relay_at: u64, relay_active: bool) {
        self.alert_muted = compacts_itself || (relay_active && relay_at > 0);
        self.alert_limit = if relay_at > 0 { relay_at } else { crate::agent::DEFAULT_RELAY_AT_TOKENS };
    }

    /// Porcentaje de contexto usado, 0-100.
    pub fn context_percent(&self) -> f64 {
        if self.context_window == 0 {
            return 0.0;
        }
        (self.context_tokens as f64 / self.context_window as f64 * 100.0).min(100.0)
    }

    /// Cuántos agentes principales/sub trabajan ahora.
    pub fn working_agents(&self) -> usize {
        self.agents.iter().filter(|a| a.done.is_none()).count()
    }

    /// Hay trabajo en curso: el turno principal o algún subagente sin terminar.
    /// El fin del turno principal no implica que sus tareas de fondo hayan acabado.
    pub fn is_working(&self) -> bool {
        self.busy || self.working_agents() > 0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::event::parse_line;

    fn run(path: &str) -> State {
        let mut state = State::default();
        for event in std::fs::read_to_string(crate::fixture(path)).expect("fixture").lines().flat_map(parse_line) {
            state.apply(event);
        }
        state
    }

    fn text_event(text: &str) -> Event {
        Event::AssistantText { parent: None, text: text.to_string() }
    }

    fn tool(name: &str, input: serde_json::Value) -> ToolUse {
        ToolUse { id: format!("id-{name}"), name: name.into(), input }
    }

    #[test]
    fn el_fixture_deja_un_subagente_terminado_y_costo() {
        let s = run("tests/fixtures/out1.jsonl");
        assert!(s.agents.is_empty(), "terminados no se acumulan en el panel");
        assert_eq!(s.past_rounds.len(), 1);
        let a = &s.past_rounds[0][0];
        assert_eq!(a.done.as_deref(), Some("completed"));
        assert!(a.tools >= 1);
        assert!(s.cost_usd > 0.0 && !s.busy && s.context_tokens > 0);
    }

    #[test]
    fn una_ronda_nueva_archiva_la_anterior_solo_si_toda_termino() {
        let start = |id: &str| Event::TaskStarted { task_id: id.into(), tool_use_id: format!("tu-{id}"), description: id.into(), agent_type: "Explore".into() };
        let done = |id: &str| Event::TaskDone { task_id: id.into(), status: "completed".into(), summary: "ok".into() };
        let mut s = State::default();
        s.apply(start("a"));
        s.apply(start("b"));
        s.apply(done("a"));
        s.apply(start("c"));
        assert_eq!((s.agents.len(), s.past_rounds.len()), (3, 0), "con uno trabajando sigue la misma ronda");
        s.apply(done("b"));
        s.apply(done("c"));
        s.apply(start("d"));
        assert_eq!(s.past_rounds.len(), 1);
        assert_eq!(s.past_rounds[0].len(), 3);
        assert_eq!(s.agents.iter().map(|a| a.task_id.as_str()).collect::<Vec<_>>(), ["d"]);
        assert_eq!(s.swarm_round(), 2);
    }

    #[test]
    fn swarm_archiva_el_nodo_al_completar() {
        let mut s = State::default();
        s.apply(Event::TaskStarted { task_id: "t1".into(), tool_use_id: "tu-t1".into(), description: "explorar".into(), agent_type: "explore".into() });
        assert_eq!(s.agents.len(), 1);
        assert_eq!(s.swarm_rounds(), 1);
        s.apply(Event::TaskDone { task_id: "t1".into(), status: "completed".into(), summary: "ok".into() });
        assert!(s.agents.is_empty());
        assert_eq!(s.swarm_rounds(), 1);
        assert_eq!(s.past_rounds[0][0].done.as_deref(), Some("completed"));
    }

    #[test]
    fn al_terminar_la_ronda_archiva_sin_esperar_otro_spawn() {
        let start = |id: &str| Event::TaskStarted { task_id: id.into(), tool_use_id: format!("tu-{id}"), description: id.into(), agent_type: "Explore".into() };
        let done = |id: &str| Event::TaskDone { task_id: id.into(), status: "completed".into(), summary: "ok".into() };
        let mut s = State::default();
        s.apply(start("a"));
        s.apply(start("b"));
        s.apply(done("a"));
        s.apply(done("b"));
        assert!(s.agents.is_empty(), "el panel no debe acumular terminados");
        assert_eq!(s.past_rounds.len(), 1);
        assert_eq!(s.past_rounds[0].len(), 2);
    }

    #[test]
    fn la_interrupcion_deja_nota_y_cuenta_tres_turnos() {
        let s = run("tests/fixtures/out2.jsonl");
        assert_eq!(s.turns, 3);
        assert!(s.chat.iter().any(|c| matches!(c, ChatItem::Note(_))));
    }

    #[test]
    fn el_shell_que_escribe_cuenta_como_edicion() {
        let t = |c: &str| tool("Bash", serde_json::json!({ "command": c }));
        assert_eq!(describe(&t("cat > a.ts <<EOF")).0, Kind::Edit);
        assert_eq!(describe(&t("sed -i s/a/b/ x")).0, Kind::Edit);
        assert_eq!(describe(&t("cargo test 2>&1")).0, Kind::Shell);
        assert_eq!(describe(&t("ls > /dev/null")).0, Kind::Shell);
    }

    #[test]
    fn edit_actualiza_diff_codigo_tecleo_y_log() {
        let mut s = State::default();
        s.apply(Event::ToolUse { parent: None, tool: tool("Edit", serde_json::json!({ "file_path": "/a/b.rs", "old_string": "a", "new_string": "a\nb" })) });
        assert_eq!((s.added, s.removed), (2, 1));
        assert_eq!(s.diff.as_ref().map(|d| d.file.as_str()), Some("b.rs"));
        assert_eq!(s.typing.as_ref().map(|t| t.text.as_str()), Some("a\nb"));
        assert_eq!(s.log.len(), 1);
        assert_eq!(s.files.get("b.rs"), Some(&1));
    }

    #[test]
    fn el_plan_crea_fases_y_atribuye_trabajo() {
        let mut s = State::default();
        s.apply(text_event("```plan\n- [~] Construir\n- [ ] Probar\n```"));
        assert_eq!(s.phases.len(), 2);
        assert!(s.chat.is_empty(), "el bloque plan no ensucia el chat");
        s.apply(Event::ToolUse { parent: None, tool: tool("Edit", serde_json::json!({ "file_path": "/x/a.rs", "old_string": "", "new_string": "x" })) });
        s.apply(Event::ToolUse { parent: None, tool: tool("Agent", serde_json::json!({ "description": "revisar", "subagent_type": "Explore", "model": "haiku" })) });
        assert_eq!(s.phases[0].tools, 2);
        assert_eq!(s.phases[0].agents[0].model, "haiku");
        assert_eq!(s.phases[1].tools, 0);
        s.apply(text_event("```plan\n- [x] Construir\n- [~] Probar\n```"));
        assert_eq!(s.phases[0].status, PlanStatus::Completed);
        assert_eq!(s.phases[0].tools, 2, "el trabajo se conserva por título");
        assert_eq!(s.phases[1].status, PlanStatus::InProgress);
    }

    #[test]
    fn una_pregunta_valida_abre_el_formulario_y_una_invalida_cae_a_permiso() {
        let mut s = State::default();
        s.apply(Event::Ask { request_id: "r".into(), input: serde_json::json!({"questions": [{"question": "¿Q?", "options": [{"label": "A"}]}]}) });
        assert!(s.pending_ask.is_some() && s.pending.is_none());
        let mut t = State::default();
        t.apply(Event::Ask { request_id: "r".into(), input: serde_json::json!({}) });
        assert!(t.pending_ask.is_none() && t.pending.is_some());
        let mut c = State::default();
        c.ask_illegible_as_note = true;
        c.apply(Event::Ask { request_id: "r".into(), input: serde_json::json!({}) });
        assert!(c.pending_ask.is_none() && c.pending.is_none());
        assert!(matches!(c.chat.last(), Some(ChatItem::Note(n)) if n.contains("ilegible")));
    }

    #[test]
    fn turno_ok_vacio_deja_nota_y_reanudando_no() {
        let mut s = State::default();
        s.user_sent("hola");
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "success".into(), duration_ms: 1, context_window: 0, usage: crate::event::Usage::default() });
        assert!(matches!(s.chat.last(), Some(ChatItem::Note(n)) if n.contains("sin texto")), "{:?}", s.chat.last());
        let mut r = State::default();
        r.user_sent("hola");
        r.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "reanudando".into(), duration_ms: 1, context_window: 0, usage: crate::event::Usage::default() });
        assert!(!r.chat.iter().any(|c| matches!(c, ChatItem::Note(n) if n.contains("sin texto") || n.contains("interrumpido"))));
    }

    #[test]
    fn create_plan_vacio_es_banner_de_error() {
        let mut s = State::default();
        s.apply(Event::Status("CreatePlan sin fases ni markdown (revisa F8)".into()));
        assert!(matches!(s.chat.last(), Some(ChatItem::Error(n)) if n.contains("CreatePlan") && n.contains("F8")));
    }

    fn permission(id: &str) -> Event {
        Event::Permission { request_id: id.into(), tool: "Bash".into(), input: serde_json::json!({}), suggestions: Vec::new(), description: String::new() }
    }

    #[test]
    fn la_solicitud_original_es_el_primer_mensaje_real() {
        let mut s = State::new("/p");
        s.user_sent("/model opus");
        s.user_sent("haz la feature");
        s.user_sent("ahora los tests");
        assert_eq!((s.origin.as_str(), s.asked.as_str()), ("haz la feature", "ahora los tests"));
        s.context_window = 1_000_000;
        s.apply(Event::Reset);
        assert!(s.origin.is_empty());
        assert_eq!(s.context_window, 1_000_000, "/clear no vuelve a la ventana por defecto");
    }

    #[test]
    fn clear_vacia_el_estado_pero_conserva_carpeta_y_modo() {
        let mut s = State::new("/proyecto");
        s.apply(Event::Init { session_id: "viejo".into(), model: "opus".into(), permission_mode: "auto".into() });
        s.user_sent("hola");
        s.apply(text_event("```plan\n- [~] Construir\n```"));
        s.apply(Event::Reset);
        assert!(s.plan.is_empty() && s.session_id.is_empty() && s.asked.is_empty());
        assert_eq!((s.cwd.as_str(), s.permission_mode.as_str()), ("/proyecto", "auto"));
        assert_eq!(s.chat.len(), 1, "solo queda el aviso");
    }

    #[test]
    fn el_historial_va_antes_del_chat_y_recupera_el_plan() {
        let mut s = State::default();
        s.chat.push(ChatItem::Note("nuevo".into()));
        let history = crate::history::History { chat: vec![ChatItem::User("antes".into())], last_plan: Some("```plan\n- [x] A\n- [~] B\n```".into()), first_user: Some("antes".into()) };
        s.restore(history);
        assert_eq!(s.chat.first(), Some(&ChatItem::User("antes".into())));
        assert_eq!(s.chat.last(), Some(&ChatItem::Note("nuevo".into())));
        assert_eq!(s.origin, "antes");
        assert_eq!(s.plan.len(), 2);
        assert_eq!(s.phases[1].status, PlanStatus::InProgress);
    }

    #[test]
    fn los_permisos_simultaneos_se_encolan_en_orden() {
        let mut s = State::default();
        s.apply(permission("r1"));
        s.apply(permission("r2"));
        s.apply(permission("r3"));
        assert_eq!(s.waiting_count(), 3);
        assert_eq!(s.take_permission().map(|r| r.request_id).as_deref(), Some("r1"));
        assert_eq!(s.pending.as_ref().map(|r| r.request_id.as_str()), Some("r2"), "el siguiente queda a la vista");
        s.take_permission();
        s.take_permission();
        assert!(s.pending.is_none() && s.take_permission().is_none());
        assert_eq!(s.waiting_count(), 0);
    }

    #[test]
    fn las_reglas_se_separan_por_destino_y_sin_cambios_de_modo() {
        let req = PermissionRequest {
            request_id: "r".into(),
            tool: "Bash".into(),
            input: serde_json::json!({}),
            suggestions: vec![
                serde_json::json!({"type": "addRules", "destination": "localSettings"}),
                serde_json::json!({"type": "addDirectories", "destination": "session"}),
                serde_json::json!({"type": "setMode", "mode": "acceptEdits", "destination": "session"}),
            ],
            description: String::new(),
        };
        assert_eq!(req.rules_for(true), vec![serde_json::json!({"type": "addDirectories", "destination": "session"})]);
        assert_eq!(req.rules_for(false), vec![serde_json::json!({"type": "addRules", "destination": "localSettings"})]);
        assert!(!req.is_plan());
    }

    #[test]
    fn text_delta_y_turn_result_persisten_el_chat_sin_duplicarlo() {
        let mut s = State::default();
        s.user_sent("hola");
        s.apply(Event::TextDelta { parent: None, text: "```plan\n- [ ] A\n```\nrespuesta por stream".into() });
        assert!(s.said.is_empty());
        assert!(s.streaming.contains("respuesta por stream"));
        assert!(!s.chat.iter().any(|c| matches!(c, ChatItem::Assistant(_))));
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "success".into(), duration_ms: 10, context_window: 0, usage: Default::default() });
        assert_eq!(s.said, "respuesta por stream");
        assert!(s.streaming.is_empty());
        assert_eq!(s.chat.iter().filter(|c| matches!(c, ChatItem::Assistant(_))).count(), 1);
        assert!(s.chat.iter().any(|c| matches!(c, ChatItem::Assistant(text) if text == "respuesta por stream")));
        assert!(!s.chat.iter().any(|c| matches!(c, ChatItem::Note(n) if n.contains("sin texto"))));
    }

    #[test]
    fn varios_mensajes_con_delta_y_final_quedan_una_vez_en_el_historial() {
        let mut s = State::default();
        s.user_sent("hola");
        for text in ["avance", "respuesta final"] {
            s.apply(Event::TextDelta { parent: None, text: text.into() });
            s.apply(text_event(text));
        }
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "completed".into(), duration_ms: 1, context_window: 0, usage: Default::default() });
        let answers: Vec<_> = s.chat.iter().filter_map(|c| match c { ChatItem::Assistant(text) => Some(text.as_str()), _ => None }).collect();
        assert_eq!(answers, ["avance", "respuesta final"]);
    }

    #[test]
    fn final_vacio_y_turno_interrumpido_o_fallido_conservan_texto_parcial() {
        for reason in ["interrupted", "failed"] {
            let mut s = State::default();
            s.user_sent("hola");
            s.apply(Event::TextDelta { parent: None, text: "avance".into() });
            s.apply(text_event(""));
            s.apply(Event::TextDelta { parent: None, text: "respuesta parcial".into() });
            s.apply(Event::TurnResult { cost_usd: 0.0, is_error: true, stop_reason: reason.into(), duration_ms: 1, context_window: 0, usage: Default::default() });
            let answers: Vec<_> = s.chat.iter().filter_map(|c| match c { ChatItem::Assistant(text) => Some(text.as_str()), _ => None }).collect();
            assert_eq!(answers, ["avance", "respuesta parcial"]);
        }
    }

    #[test]
    fn reanudacion_de_un_hijo_con_hermano_activo_cierra_la_instancia_correcta() {
        let start = |id: &str, tool: &str| Event::TaskStarted { task_id: id.into(), tool_use_id: tool.into(), description: id.into(), agent_type: "Codex".into() };
        let done = |id: &str| Event::TaskDone { task_id: id.into(), status: "completed".into(), summary: "listo".into() };
        let mut s = State::default();
        s.apply(start("A", "first-A"));
        s.apply(start("B", "first-B"));
        s.apply(done("A"));
        s.apply(start("A", "second-A"));
        s.apply(Event::TaskProgress { task_id: "A".into(), tokens: 4, tool_uses: 1, last_tool: "Read".into() });
        assert_eq!(s.agents.iter().find(|agent| agent.tool_use_id == "second-A").unwrap().tools, 1);
        s.apply(done("A"));
        assert_eq!(s.working_agents(), 1);
        assert!(s.agents.iter().filter(|agent| agent.task_id == "A").all(|agent| agent.done.is_some()));
        s.apply(done("B"));
        assert_eq!(s.working_agents(), 0);
        assert_eq!(s.past_rounds.len(), 1);
    }

    #[test]
    fn el_turno_arma_recap_said_y_limpia_thought() {
        let mut s = State::default();
        s.user_sent("hola");
        s.apply(text_event("trabajando"));
        assert_eq!(s.thought, "trabajando");
        s.apply(Event::TurnResult { cost_usd: 0.01, is_error: false, stop_reason: "end_turn".into(), duration_ms: 500, context_window: 0, usage: Default::default() });
        assert_eq!((s.said.as_str(), s.thought.as_str()), ("trabajando", ""));
        assert_eq!(s.recap.len(), 1);
        assert_eq!(s.recap[0].asked, "hola");
        s.user_sent("otra");
        assert!(s.said.is_empty(), "la respuesta se borra al empezar otro turno");
    }

    #[test]
    fn las_notificaciones_van_al_log_no_al_chat() {
        let mut s = State::default();
        s.apply(Event::UserText { parent: None, text: "<task-notification><summary>Agente listo</summary></task-notification>".into() });
        assert_eq!(s.log[0].label, "Agente listo");
        assert!(s.chat.is_empty());
    }

    #[test]
    fn el_uso_acumulado_del_resultado_no_pisa_el_de_la_ultima_llamada() {
        use crate::event::Usage;
        let mut s = State { context_window: 200_000, ..State::default() };
        s.apply(Event::AssistantUsage { parent: None, usage: Usage { input: 10, cache_read: 120_000, ..Usage::default() } });
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: String::new(), duration_ms: 0, context_window: 200_000, usage: Usage { input: 50, cache_read: 900_000, ..Usage::default() } });
        assert_eq!(s.context_tokens, 120_010);
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: String::new(), duration_ms: 0, context_window: 200_000, usage: Usage { input: 5, cache_read: 80_000, ..Usage::default() } });
        assert_eq!(s.context_tokens, 80_005, "sin uso por llamada, el resultado sirve de respaldo");
    }

    #[test]
    fn el_aviso_de_contexto_se_calla_con_relevo_o_compactado_nativo_y_usa_el_limite_efectivo() {
        let now = Instant::now();
        let mut muted = State { context_tokens: 190_000, context_window: 200_000, alert_muted: true, ..State::default() };
        muted.tick(now);
        assert!(muted.notice.is_none(), "con relevo activo o Claude no avisa");
        let mut limited = State { context_tokens: 180_000, context_window: 1_000_000, alert_limit: 200_000, ..State::default() };
        limited.tick(now);
        assert!(limited.notice.is_some(), "avisa al 85 % del límite efectivo aunque la ventana sea de 1M");
        let mut wide = State { context_tokens: 180_000, context_window: 1_000_000, ..State::default() };
        wide.tick(now);
        assert!(wide.notice.is_none(), "sin límite efectivo manda la ventana");
    }

    #[test]
    fn configure_alerts_deja_el_limite_efectivo_y_calla_claude_o_el_relevo_activo() {
        let mut s = State::default();
        s.configure_alerts(true, 0, false);
        assert!(s.alert_muted, "Claude compacta solo");
        s.configure_alerts(false, 150_000, false);
        assert_eq!((s.alert_muted, s.alert_limit), (false, 150_000), "relevo configurado pero sin motor: avisa");
        s.configure_alerts(false, 150_000, true);
        assert!(s.alert_muted, "relevo activo: avisa el relevo, no el contexto");
        s.configure_alerts(false, 0, true);
        assert_eq!((s.alert_muted, s.alert_limit), (false, crate::agent::DEFAULT_RELAY_AT_TOKENS), "relevo desactivado: límite efectivo por defecto");
    }

    #[test]
    fn alertas_de_contexto_y_ship_con_confirmacion() {
        let mut s = State { context_tokens: 190_000, context_window: 200_000, ..State::default() };
        let now = Instant::now();
        s.tick(now);
        assert!(s.notice.is_some());
        s.notice = None;
        s.tick(now);
        assert!(s.notice.is_none(), "histéresis: no repite el aviso");
        assert!(!s.press_ship(now));
        assert!(s.press_ship(now + Duration::from_secs(1)));
        assert!(!s.press_ship(now + Duration::from_secs(2)));
        s.tick(now + Duration::from_secs(10));
        assert!(s.ship_armed.is_none());
    }

    #[test]
    fn el_error_de_turno_muestra_el_motivo_y_la_herramienta_fallida_su_salida() {
        let mut s = State::default();
        s.user_sent("hola");
        s.apply(Event::ToolUse { parent: None, tool: ToolUse { id: "t1".into(), name: "Bash".into(), input: serde_json::json!({"command": "cargo test"}) } });
        let output = (1..=10).map(|i| format!("línea {i}")).collect::<Vec<_>>().join("\n");
        s.apply(Event::ToolResult { parent: None, id: "t1".into(), is_error: true, text: output });
        let detail = s.chat.iter().find_map(|c| match c { ChatItem::Tool { detail, .. } => Some(detail.clone()), _ => None }).expect("tool");
        assert!(detail.starts_with("línea 5") && detail.ends_with("línea 10"), "{detail}");
        for e in parse_line(r#"{"type":"result","is_error":true,"result":"Prompt is too long","total_cost_usd":0.02}"#) {
            s.apply(e);
        }
        assert!(matches!(s.chat.last(), Some(ChatItem::Error(m)) if m.contains("Prompt is too long")), "{:?}", s.chat.last());
        assert!(s.recap.last().is_some_and(|r| r.failed && (r.cost_usd - 0.02).abs() < 1e-9));
    }

    #[test]
    fn claude_puede_retirar_un_permiso_pendiente_o_en_cola() {
        let mut s = State::default();
        let req = |id: &str| Event::Permission { request_id: id.into(), tool: "Bash".into(), input: serde_json::json!({}), suggestions: Vec::new(), description: String::new() };
        s.apply(req("a"));
        s.apply(req("b"));
        s.apply(req("c"));
        s.apply(Event::ControlCancel { request_id: "b".into() });
        assert_eq!(s.queued.len(), 1, "la de la cola se quita");
        s.apply(Event::ControlCancel { request_id: "a".into() });
        assert_eq!(s.pending.as_ref().map(|r| r.request_id.as_str()), Some("c"), "la visible deja paso a la siguiente");
        s.apply(Event::ControlCancel { request_id: "zzz".into() });
        assert!(s.pending.is_some());
    }

    #[test]
    fn el_recorte_del_chat_se_cuenta() {
        let mut s = State::default();
        for i in 0..(MAX_CHAT + 7) {
            s.chat.push(ChatItem::Note(format!("{i}")));
        }
        s.apply(Event::Status(String::new()));
        assert_eq!(s.trimmed, 7);
    }

    #[test]
    fn el_subagente_acumula_herramientas_y_texto() {
        let mut s = State::default();
        s.apply(Event::TaskStarted { task_id: "t1".into(), tool_use_id: "tu-t1".into(), description: "explorar".into(), agent_type: "explore".into() });
        s.apply(Event::ToolUse { parent: Some("tu-t1".into()), tool: tool("Read", serde_json::json!({"file_path": "/a.rs"})) });
        s.apply(Event::ToolResult { parent: Some("tu-t1".into()), id: "id-Read".into(), is_error: false, text: "ok".into() });
        s.apply(Event::AssistantText { parent: Some("tu-t1".into()), text: "encontré el módulo".into() });
        s.apply(Event::PlanDraft { markdown: "# Plan\n- [ ] A".into(), name: "p".into() });
        let a = &s.agents[0];
        assert_eq!(a.trace.len(), 2);
        assert!(matches!(&a.trace[0], AgentStep::Tool { label, status: ToolStatus::Done, .. } if label.contains("a.rs") || label.contains("Read")));
        assert!(matches!(&a.trace[1], AgentStep::Text { text } if text.contains("módulo")));
        assert!(s.plan_review);
        assert_eq!(s.plan_markdown.as_deref(), Some("# Plan\n- [ ] A"));
    }

    fn label(name: &str, input: serde_json::Value) -> String {
        describe(&tool(name, input)).1
    }

    #[test]
    fn describe_nombra_skill_pregunta_tareas_y_mcp() {
        assert_eq!(label("Skill", serde_json::json!({"skill": "feature-aislada", "args": "añadir   filtros"})), "skill feature-aislada: añadir filtros");
        assert_eq!(label("Skill", serde_json::json!({"skill": "commit"})), "skill commit");
        let ask = serde_json::json!({"questions": [{"question": "¿Qué rama uso?", "header": "Rama"}, {"question": "¿Y la otra?"}, {"question": "¿Y esa?"}]});
        assert_eq!(label("AskUserQuestion", ask), "preguntando: ¿Qué rama uso? (+2)");
        let todos = serde_json::json!({"todos": [
            {"content": "Leer", "status": "completed", "activeForm": "Leyendo"},
            {"content": "Editar", "status": "in_progress", "activeForm": "Editando el modelo"},
            {"content": "Probar", "status": "pending", "activeForm": "Probando"}]});
        assert_eq!(label("TodoWrite", todos), "3 tareas · en curso: Editando el modelo");
        assert_eq!(label("TodoWrite", serde_json::json!({"todos": []})), "0 tareas");
        assert_eq!(label("mcp__github__create_issue", serde_json::json!({"title": "Falla el login", "n": 3})), "github · create_issue: Falla el login");
        assert_eq!(label("mcp__srv__ping", serde_json::json!({})), "srv · ping");
    }

    #[test]
    fn describe_cubre_web_plan_busqueda_y_cursor() {
        assert_eq!(label("WebFetch", serde_json::json!({"url": "https://a.dev/x"})), "leyendo https://a.dev/x");
        assert_eq!(label("WebSearch", serde_json::json!({"query": "rust let chains"})), "buscando en la web «rust let chains»");
        assert_eq!(label("ExitPlanMode", serde_json::json!({"plan": "..."})), "proponiendo un plan");
        assert_eq!(label("ToolSearch", serde_json::json!({"query": "select:Read"})), "buscando herramientas «select:Read»");
        assert_eq!(label("ListDir", serde_json::json!({"path": "/p/src"})), "listando src");
        let (kind, text) = describe(&tool("Delete", serde_json::json!({"file_path": "/p/viejo.rs"})));
        assert_eq!((kind, text.as_str()), (Kind::Edit, "borrando viejo.rs"));
        assert_eq!(label("Otra", serde_json::json!({})), "usando Otra");
    }

    #[test]
    fn describe_recorta_bash_a_80() {
        let label = label("Bash", serde_json::json!({"command": "echo ".to_string() + &"x".repeat(200)}));
        assert_eq!(label.chars().count(), "ejecutando ".chars().count() + BASH_CLIP);
        assert!(label.ends_with('…'));
    }

    #[test]
    fn tail_excerpt_toma_las_ultimas_lineas_no_vacias() {
        assert_eq!(tail_excerpt("a\n\nb\nc\n\n", 2, 500), "b\nc");
        assert_eq!(tail_excerpt("", 6, 500), "");
        assert_eq!(tail_excerpt(&"x".repeat(900), 6, 500).len(), 500);
    }

    #[test]
    fn cerrar_una_herramienta_guarda_su_detalle_aunque_haya_ido_bien() {
        let mut s = State::default();
        s.apply(Event::ToolUse { parent: None, tool: tool("Bash", serde_json::json!({"command": "ls"})) });
        s.apply(Event::ToolResult { parent: None, id: "id-Bash".into(), is_error: false, text: "a\nb\n".into() });
        assert!(matches!(&s.chat[0], ChatItem::Tool { status: ToolStatus::Done, detail, .. } if detail.is_empty()), "detail del chat sigue solo para fallos");
        let d = s.details.get("id-Bash").expect("detalle");
        assert_eq!((d.name.as_str(), d.output.as_str()), ("Bash", "a\nb"));
        assert!(d.input.contains("ls"));
        assert!(!serde_json::to_string(&s).unwrap().contains("\"output\""), "el detalle no viaja en la vista");
    }

    #[test]
    fn el_detalle_de_una_herramienta_de_subagente_tambien_se_guarda() {
        let mut s = State::default();
        s.apply(Event::TaskStarted { task_id: "t1".into(), tool_use_id: "tu".into(), description: "x".into(), agent_type: "e".into() });
        s.apply(Event::ToolUse { parent: Some("tu".into()), tool: tool("Read", serde_json::json!({"file_path": "/a.rs"})) });
        s.apply(Event::ToolResult { parent: Some("tu".into()), id: "id-Read".into(), is_error: false, text: "contenido".into() });
        assert_eq!(s.details.get("id-Read").map(|d| d.output.as_str()), Some("contenido"));
    }

    #[test]
    fn el_turno_cierra_como_fallidas_las_herramientas_sin_resultado() {
        let mut s = State { busy: true, ..State::default() };
        s.apply(Event::ToolUse { parent: None, tool: tool("Bash", serde_json::json!({"command": "sleep 9"})) });
        s.apply(Event::TaskStarted { task_id: "t1".into(), tool_use_id: "id-Agent".into(), description: "x".into(), agent_type: "e".into() });
        s.apply(Event::ToolUse { parent: None, tool: tool("Agent", serde_json::json!({"description": "x"})) });
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "end_turn".into(), duration_ms: 1, context_window: 0, usage: crate::event::Usage::default() });
        assert!(matches!(&s.chat[0], ChatItem::Tool { status: ToolStatus::Failed, detail, .. } if detail == "sin resultado (turno terminado)"), "{:?}", s.chat[0]);
        assert!(matches!(&s.chat[1], ChatItem::Tool { status: ToolStatus::Running, .. }), "el subagente en curso sigue vivo");
    }

    #[test]
    fn un_turno_que_espera_al_usuario_no_cierra_sus_herramientas() {
        let mut s = State::default();
        s.apply(Event::ToolUse { parent: None, tool: tool("CreatePlan", serde_json::json!({})) });
        s.apply(Event::PlanDraft { markdown: "# Plan".into(), name: "p".into() });
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: true, stop_reason: "interrumpido".into(), duration_ms: 0, context_window: 0, usage: crate::event::Usage::default() });
        assert!(matches!(&s.chat[0], ChatItem::Tool { status: ToolStatus::Running, .. }));
        let mut resumed = State::default();
        resumed.apply(Event::ToolUse { parent: None, tool: tool("Bash", serde_json::json!({})) });
        resumed.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "reanudando".into(), duration_ms: 0, context_window: 0, usage: crate::event::Usage::default() });
        assert!(matches!(&resumed.chat[0], ChatItem::Tool { status: ToolStatus::Running, .. }), "reanudar no corta herramientas");
    }

    #[test]
    fn el_razonamiento_se_apila_al_cerrar_el_bloque_y_se_ignora_si_esta_vacio() {
        let mut s = State { busy: true, ..State::default() };
        s.apply(Event::ThinkingDelta { text: "pienso ".into() });
        s.apply(Event::ThinkingDelta { text: "en voz alta".into() });
        assert_eq!(s.thinking, "pienso en voz alta");
        s.apply(Event::Thinking { text: String::new() });
        assert_eq!(s.chat, vec![ChatItem::Thinking("pienso en voz alta".into())]);
        assert!(s.thinking.is_empty());
        s.apply(Event::Thinking { text: "   ".into() });
        assert_eq!(s.chat.len(), 1, "un bloque vacío no se apila");
        s.apply(Event::ThinkingDelta { text: "otro".into() });
        s.apply(Event::TextDelta { parent: None, text: "hola".into() });
        assert_eq!(s.chat.last(), Some(&ChatItem::Thinking("otro".into())), "el texto cierra el razonamiento en vivo");
    }

    #[test]
    fn el_bloque_completo_gana_a_los_deltas_y_no_se_duplica() {
        let mut s = State { busy: true, ..State::default() };
        s.apply(Event::ThinkingDelta { text: "parcial".into() });
        s.apply(Event::Thinking { text: "razonamiento completo".into() });
        s.apply(Event::Thinking { text: "razonamiento completo".into() });
        assert_eq!(s.chat, vec![ChatItem::Thinking("razonamiento completo".into())]);
    }

    #[test]
    fn el_razonamiento_en_vivo_conserva_el_final_con_tope_de_4_kib() {
        let mut s = State { busy: true, ..State::default() };
        for i in 0..2000 {
            s.apply(Event::ThinkingDelta { text: format!("paso {i} ") });
        }
        assert!(s.thinking.len() <= THINKING_LIVE_MAX && s.thinking.ends_with("paso 1999 "));
        s.apply(Event::Thinking { text: "z".repeat(20_000) });
        let Some(ChatItem::Thinking(text)) = s.chat.last() else { panic!("{:?}", s.chat) };
        assert!(text.len() <= THINKING_MAX + 4 && text.starts_with('…'));
    }

    #[test]
    fn el_turno_apila_el_razonamiento_pendiente_antes_de_cerrar() {
        let mut s = State { busy: true, ..State::default() };
        s.apply(Event::ThinkingDelta { text: "sin texto después".into() });
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "end_turn".into(), duration_ms: 1, context_window: 0, usage: crate::event::Usage::default() });
        assert!(s.chat.contains(&ChatItem::Thinking("sin texto después".into())));
    }
}
