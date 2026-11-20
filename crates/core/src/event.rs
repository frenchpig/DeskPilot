//! Parser de líneas `stream-json` de `claude -p` a eventos tipados.
//!
//! Se lee con `serde_json::Value` y no con structs rígidos: así un campo nuevo o
//! desconocido del CLI no rompe la app, solo se ignora.

use std::path::PathBuf;

use serde_json::Value;

use crate::usage::{RateLimit, Window};

/// Una herramienta que el modelo (principal o subagente) pide ejecutar.
#[derive(Debug, Clone, PartialEq)]
pub struct ToolUse {
    pub id: String,
    pub name: String,
    pub input: Value,
}

/// Tokens de una respuesta del modelo.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Usage {
    pub input: u64,
    pub cache_read: u64,
    pub cache_create: u64,
    pub output: u64,
}

impl Usage {
    /// Tokens que ocupan el contexto en esa petición.
    pub fn context(&self) -> u64 {
        self.input + self.cache_read + self.cache_create
    }
}

/// Un comando `/` (skill, comando de plugin o integrado).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct SlashCommand {
    pub name: String,
    pub description: String,
}

/// Evento normalizado. `parent` es `Some(tool_use_id)` si lo emite un subagente.
#[derive(Debug, Clone, PartialEq)]
pub enum Event {
    Init { session_id: String, model: String, permission_mode: String },
    TextDelta { parent: Option<String>, text: String },
    /// Razonamiento parcial (`thinking` de Claude y Cursor, `reasoning` de Codex): solo se ve en vivo.
    ThinkingDelta { text: String },
    /// Un bloque de razonamiento terminó. `text` es el bloque completo si el proveedor lo trae (en los
    /// transcripts de Claude llega vacío); vacío cierra lo recibido por deltas.
    Thinking { text: String },
    AssistantText { parent: Option<String>, text: String },
    ToolUse { parent: Option<String>, tool: ToolUse },
    AssistantUsage { parent: Option<String>, usage: Usage },
    ToolResult { parent: Option<String>, id: String, is_error: bool, text: String },
    TaskStarted { task_id: String, tool_use_id: String, description: String, agent_type: String },
    TaskProgress { task_id: String, tokens: u64, tool_uses: u64, last_tool: String },
    TaskDone { task_id: String, status: String, summary: String },
    Status(String),
    /// Comandos `/` disponibles en la sesión (respuesta a `initialize`, o solo nombres con el `init`).
    SlashCommands(Vec<SlashCommand>),
    /// Modo de permisos vigente (llega en `system/status` tras `set_permission_mode`).
    PermissionMode(String),
    /// Colaboración de Codex, independiente de la política de aprobaciones.
    CollaborationMode(String),
    ModelCatalog(Vec<String>),
    /// Fases nativas del agente, normalizadas al seguimiento existente.
    PlanUpdated(Vec<crate::insights::PlanItem>),
    /// Cursor guardó un plan en disco (`createPlanToolCall`); la sesión lo enlaza sin buscar el más reciente global.
    PlanFile { path: PathBuf },
    /// Plan ofrecido en el stream (p. ej. `interaction_query` CreatePlan) sin ruta en disco aún.
    PlanDraft { markdown: String, name: String },
    /// Una petición de control nuestra que Claude aceptó.
    ControlOk { request_id: String },
    /// Una petición de control nuestra que Claude rechazó.
    ControlError { request_id: String, message: String },
    /// `/clear`: Claude empezó una conversación nueva (luego llega otro `init`).
    Reset,
    Permission { request_id: String, tool: String, input: Value, suggestions: Vec<Value>, description: String },
    /// Pregunta del modelo con la herramienta AskUserQuestion.
    Ask { request_id: String, input: Value },
    TurnResult { cost_usd: f64, is_error: bool, stop_reason: String, duration_ms: u64, context_window: u64, usage: Usage },
    /// Motivo legible de un turno fallido (API caída, sin créditos, prompt demasiado largo…); llega justo antes de su `TurnResult`.
    TurnError(String),
    /// Claude retiró una petición de permiso o pregunta que seguía sin responder.
    ControlCancel { request_id: String },
    /// Mensaje de usuario que Claude reemite (`--replay-user-messages`): sirve para reconocer notificaciones del sistema.
    UserText { parent: Option<String>, text: String },
    /// Uso de los límites de la cuenta (5 h y semanal).
    RateLimit(RateLimit),
}

/// Texto de un campo de un objeto JSON, o `""` si no existe o no es texto.
fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

/// Número entero sin signo de un campo, o 0.
fn num(v: &Value, key: &str) -> u64 {
    v.get(key).and_then(Value::as_u64).unwrap_or(0)
}

/// `parent_tool_use_id` del evento: `None` para el agente principal.
fn parent(v: &Value) -> Option<String> {
    v.get("parent_tool_use_id").and_then(Value::as_str).map(str::to_string)
}

/// Tokens de un bloque `usage`.
fn usage_of(u: &Value) -> Usage {
    Usage {
        input: num(u, "input_tokens"),
        cache_read: num(u, "cache_read_input_tokens"),
        cache_create: num(u, "cache_creation_input_tokens"),
        output: num(u, "output_tokens"),
    }
}

/// Aplana el contenido de un `tool_result` (texto o lista de bloques de texto).
fn flatten(content: &Value) -> String {
    match content {
        Value::String(s) => s.clone(),
        Value::Array(items) => items.iter().filter_map(|b| b.get("text").and_then(Value::as_str)).collect::<Vec<_>>().join("\n"),
        _ => String::new(),
    }
}

/// Eventos de un mensaje `assistant`: texto, herramientas y uso.
fn assistant(v: &Value) -> Vec<Event> {
    let p = parent(v);
    let message = &v["message"];
    let mut out = Vec::new();
    for block in message["content"].as_array().into_iter().flatten() {
        match block["type"].as_str() {
            Some("text") => out.push(Event::AssistantText { parent: p.clone(), text: text(block, "text") }),
            Some("thinking") if p.is_none() => out.push(Event::Thinking { text: text(block, "thinking") }),
            Some("tool_use") => out.push(Event::ToolUse {
                parent: p.clone(),
                tool: ToolUse { id: text(block, "id"), name: text(block, "name"), input: block["input"].clone() },
            }),
            _ => {}
        }
    }
    if message.get("usage").is_some() {
        out.push(Event::AssistantUsage { parent: p, usage: usage_of(&message["usage"]) });
    }
    out
}

/// Resultados de herramientas dentro de un mensaje `user`.
fn user(v: &Value) -> Vec<Event> {
    let p = parent(v);
    let content = &v["message"]["content"];
    if let Some(s) = content.as_str() {
        return vec![Event::UserText { parent: p, text: s.to_string() }];
    }
    content
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|b| match b["type"].as_str() {
            Some("tool_result") => Some(Event::ToolResult {
                parent: p.clone(),
                id: text(b, "tool_use_id"),
                is_error: b["is_error"].as_bool().unwrap_or(false),
                text: flatten(&b["content"]),
            }),
            Some("text") => Some(Event::UserText { parent: p.clone(), text: text(b, "text") }),
            _ => None,
        })
        .collect()
}

/// Solo los resultados de herramientas de un mensaje `user` ya parseado (para reconstruir un transcript).
///
/// @param v línea del transcript o del stream.
/// @returns un `ToolResult` por bloque `tool_result`; vacío si no es un mensaje de usuario.
pub fn tool_results(v: &Value) -> Vec<Event> {
    if v["type"] != "user" {
        return Vec::new();
    }
    user(v).into_iter().filter(|e| matches!(e, Event::ToolResult { .. })).collect()
}

/// Tipos de tarea (`task_type`) que son procesos en segundo plano y no subagentes: un comando lanzado en
/// segundo plano (p. ej. un servidor de desarrollo) o un monitor pueden vivir indefinidamente tras el turno.
const BACKGROUND_PROCESS_TASKS: [&str; 2] = ["local_bash", "monitor_mcp"];

/// Eventos `system/*`: init, estado y tareas de subagentes.
///
/// Las tareas de procesos en segundo plano se descartan: no son trabajo del agente y, si contaran como
/// subagentes, la sesión aparecería trabajando mientras el proceso siga vivo.
fn system(v: &Value) -> Vec<Event> {
    if v["task_type"].as_str().is_some_and(|t| BACKGROUND_PROCESS_TASKS.contains(&t)) {
        return Vec::new();
    }
    match v["subtype"].as_str() {
        Some("init") => {
            let commands = v["slash_commands"]
                .as_array()
                .map(|a| a.iter().filter_map(Value::as_str).map(|name| SlashCommand { name: name.to_string(), description: String::new() }).collect())
                .unwrap_or_default();
            vec![Event::Init { session_id: text(v, "session_id"), model: text(v, "model"), permission_mode: text(v, "permissionMode") }, Event::SlashCommands(commands)]
        }
        Some("status") => {
            let mut events = vec![Event::Status(text(v, "status"))];
            if let Some(mode) = v["permissionMode"].as_str() {
                events.push(Event::PermissionMode(mode.to_string()));
            }
            events
        }
        Some("task_started") => vec![Event::TaskStarted {
            task_id: text(v, "task_id"),
            tool_use_id: text(v, "tool_use_id"),
            description: text(v, "description"),
            agent_type: text(v, "subagent_type"),
        }],
        Some("task_progress") => vec![Event::TaskProgress {
            task_id: text(v, "task_id"),
            tokens: num(&v["usage"], "total_tokens"),
            tool_uses: num(&v["usage"], "tool_uses"),
            last_tool: text(v, "last_tool_name"),
        }],
        Some("task_notification") => vec![Event::TaskDone { task_id: text(v, "task_id"), status: text(v, "status"), summary: text(v, "summary") }],
        _ => Vec::new(),
    }
}

/// Máximo de caracteres del motivo de error que se muestra.
const ERROR_MAX_CHARS: usize = 600;

/// Motivo de un `result` con error: el texto del resultado, la lista `errors` o el subtipo, en ese orden.
///
/// Una interrupción (`terminal_reason` abortado) no tiene motivo: devuelve vacío. Los diagnósticos internos `[ede_…]` se omiten.
fn error_message(v: &Value) -> String {
    if v["terminal_reason"].as_str().is_some_and(|r| r.starts_with("aborted")) {
        return String::new();
    }
    let errors = v["errors"].as_array().map(|e| e.iter().filter_map(Value::as_str).filter(|m| !m.starts_with("[ede_")).collect::<Vec<_>>().join(" · ")).unwrap_or_default();
    let message = [text(v, "result"), errors, text(v, "subtype")].into_iter().find(|m| !m.trim().is_empty()).unwrap_or_default();
    message.trim().chars().take(ERROR_MAX_CHARS).collect()
}

/// Resultado final del turno, con costo real y ventana de contexto (precedido de su motivo si falló).
fn result(v: &Value) -> Vec<Event> {
    let window = v["modelUsage"].as_object().and_then(|m| m.values().filter_map(|u| u["contextWindow"].as_u64()).max()).unwrap_or(0);
    let is_error = v["is_error"].as_bool().unwrap_or(false);
    let mut events = Vec::with_capacity(2);
    if is_error {
        let message = error_message(v);
        if !message.is_empty() {
            events.push(Event::TurnError(message));
        }
    }
    events.push(Event::TurnResult {
        cost_usd: v["total_cost_usd"].as_f64().unwrap_or(0.0),
        usage: usage_of(&v["usage"]),
        is_error,
        // Una interrupción no trae stop_reason; su terminal_reason explica por qué terminó.
        stop_reason: [text(v, "stop_reason"), text(v, "terminal_reason")].into_iter().find(|r| !r.is_empty()).unwrap_or_default(),
        duration_ms: num(v, "duration_ms"),
        context_window: window,
    });
    events
}

/// Una ventana de `unifiedWindows`, si trae utilización.
fn window_of(v: &Value) -> Option<Window> {
    Some(Window { utilization: v.get("utilization")?.as_f64()?, resets_at: num(v, "resetsAt") })
}

/// `rate_limit_event`: utilización de las ventanas de 5 h y semanal de la cuenta.
fn rate_limit(v: &Value) -> Vec<Event> {
    let windows = &v["rate_limit_info"]["unifiedWindows"];
    let limit = RateLimit { five_hour: window_of(&windows["five_hour"]), seven_day: window_of(&windows["seven_day"]) };
    if limit.five_hour.is_none() && limit.seven_day.is_none() {
        return Vec::new();
    }
    vec![Event::RateLimit(limit)]
}

/// Texto que va llegando por streaming: `text_delta` y, del agente principal, `thinking_delta`.
fn stream(v: &Value) -> Vec<Event> {
    let delta = &v["event"]["delta"];
    if v["event"]["type"] != "content_block_delta" {
        return Vec::new();
    }
    match delta["type"].as_str() {
        Some("text_delta") => vec![Event::TextDelta { parent: parent(v), text: text(delta, "text") }],
        Some("thinking_delta") if parent(v).is_none() => vec![Event::ThinkingDelta { text: text(delta, "thinking") }],
        _ => Vec::new(),
    }
}

/// Petición de permiso que el CLI manda por stdout (`--permission-prompt-tool stdio`).
fn control(v: &Value) -> Vec<Event> {
    let req = &v["request"];
    if req["subtype"] != "can_use_tool" {
        return Vec::new();
    }
    let (request_id, tool, input) = (text(v, "request_id"), text(req, "tool_name"), req["input"].clone());
    if tool == "AskUserQuestion" {
        return vec![Event::Ask { request_id, input }];
    }
    let suggestions = req["permission_suggestions"].as_array().cloned().unwrap_or_default();
    vec![Event::Permission { request_id, tool, input, suggestions, description: text(req, "description") }]
}

/// Respuesta correcta a una petición nuestra; la de `initialize` trae además los comandos y el modo vigente.
fn control_ok(v: &Value) -> Vec<Event> {
    let mut events = vec![Event::ControlOk { request_id: text(&v["response"], "request_id") }];
    let response = &v["response"]["response"];
    if let Some(commands) = response["commands"].as_array() {
        let list = commands
            .iter()
            .filter_map(|c| Some(SlashCommand { name: c["name"].as_str()?.to_string(), description: text(c, "description") }))
            .collect();
        events.push(Event::SlashCommands(list));
    }
    if let Some(mode) = response["current_permission_mode"].as_str() {
        events.push(Event::PermissionMode(mode.to_string()));
    }
    events
}

/// Convierte una línea NDJSON en cero o más eventos; una línea inválida da `[]`.
///
/// @param line línea tal como la escribe `claude`.
/// @returns eventos en el orden en que deben aplicarse.
pub fn parse_line(line: &str) -> Vec<Event> {
    let Ok(v) = serde_json::from_str::<Value>(line) else { return Vec::new() };
    match v["type"].as_str() {
        Some("system") => system(&v),
        Some("assistant") => assistant(&v),
        Some("user") => user(&v),
        Some("stream_event") => stream(&v),
        Some("result") => result(&v),
        Some("control_request") => control(&v),
        Some("control_cancel_request") => vec![Event::ControlCancel { request_id: text(&v, "request_id") }],
        Some("conversation_reset") => vec![Event::Reset],
        Some("rate_limit_event") => rate_limit(&v),
        Some("control_response") if v["response"]["subtype"] == "error" => {
            vec![Event::ControlError { request_id: text(&v["response"], "request_id"), message: text(&v["response"], "error") }]
        }
        Some("control_response") => control_ok(&v),
        _ => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(path: &str) -> Vec<Event> {
        std::fs::read_to_string(crate::fixture(path)).expect("fixture").lines().flat_map(parse_line).collect()
    }

    #[test]
    fn lee_el_uso_semanal_y_de_5h() {
        let limit = all("tests/fixtures/out1.jsonl").into_iter().find_map(|e| match e { Event::RateLimit(l) => Some(l), _ => None }).expect("rate_limit_event");
        assert_eq!(limit.five_hour, Some(Window { utilization: 0.29, resets_at: 1_792_189_200 }));
        assert_eq!(limit.seven_day, Some(Window { utilization: 0.73, resets_at: 1_792_299_600 }));
        assert!(parse_line(r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}"#).is_empty());
    }

    #[test]
    fn un_turno_fallido_trae_su_motivo_y_la_cancelacion_se_reconoce() {
        let ev = parse_line(r#"{"type":"result","subtype":"error_during_execution","is_error":true,"result":"Credit balance is too low","total_cost_usd":0}"#);
        assert_eq!(ev[0], Event::TurnError("Credit balance is too low".into()));
        assert!(matches!(ev[1], Event::TurnResult { is_error: true, .. }));
        let ev = parse_line(r#"{"type":"result","subtype":"error_max_turns","is_error":true}"#);
        assert_eq!(ev[0], Event::TurnError("error_max_turns".into()), "sin texto, el subtipo");
        let ok = parse_line(r#"{"type":"result","subtype":"success","is_error":false,"result":"Listo."}"#);
        assert_eq!(ok.len(), 1, "un turno correcto no trae motivo");
        let cut = parse_line(r#"{"type":"result","subtype":"error_during_execution","is_error":true,"terminal_reason":"aborted_streaming","errors":["[ede_diagnostic] x"]}"#);
        assert_eq!(cut.len(), 1, "una interrupción no es un error con motivo");
        assert_eq!(parse_line(r#"{"type":"control_cancel_request","request_id":"r9"}"#), vec![Event::ControlCancel { request_id: "r9".into() }]);
    }

    #[test]
    fn ignora_lineas_invalidas_y_desconocidas() {
        assert!(parse_line("no es json").is_empty());
        assert!(parse_line(r#"{"type":"algo_nuevo"}"#).is_empty());
        assert!(parse_line("").is_empty());
    }

    #[test]
    fn los_procesos_en_segundo_plano_no_son_subagentes() {
        let line = |task_type: &str, subtype: &str| format!(r#"{{"type":"system","subtype":"{subtype}","task_id":"b1","tool_use_id":"tu-1","description":"Levantar servidor de desarrollo","task_type":"{task_type}","status":"completed"}}"#);
        for task_type in ["local_bash", "monitor_mcp"] {
            for subtype in ["task_started", "task_progress", "task_notification"] {
                assert!(parse_line(&line(task_type, subtype)).is_empty(), "{task_type} {subtype}");
            }
        }
        assert!(matches!(parse_line(&line("local_agent", "task_started")).as_slice(), [Event::TaskStarted { .. }]));
        let sin_tipo = r#"{"type":"system","subtype":"task_started","task_id":"a1","description":"explorar","subagent_type":"Explore"}"#;
        assert!(matches!(parse_line(sin_tipo).as_slice(), [Event::TaskStarted { .. }]));
    }

    #[test]
    fn fixture_con_subagente() {
        let events = all("tests/fixtures/out1.jsonl");
        assert!(matches!(events.first(), Some(Event::Init { .. }) | Some(Event::Status(_))));
        let started = events.iter().find_map(|e| match e { Event::TaskStarted { agent_type, .. } => Some(agent_type.clone()), _ => None });
        assert_eq!(started.as_deref(), Some("Explore"));
        assert!(events.iter().any(|e| matches!(e, Event::TaskProgress { tool_uses, .. } if *tool_uses >= 1)));
        assert!(events.iter().any(|e| matches!(e, Event::TaskDone { status, .. } if status == "completed")));
        let sub_tool = events.iter().any(|e| matches!(e, Event::ToolUse { parent: Some(_), tool } if tool.name == "Bash"));
        assert!(sub_tool, "las herramientas del subagente llevan su parent");
        let result = events.iter().find_map(|e| match e { Event::TurnResult { cost_usd, context_window, .. } => Some((*cost_usd, *context_window)), _ => None });
        let (cost, window) = result.expect("resultado");
        assert!(cost > 0.0 && window > 0);
    }

    #[test]
    fn fixture_con_permisos_e_interrupcion() {
        let events = all("tests/fixtures/out2.jsonl");
        assert!(events.iter().any(|e| matches!(e, Event::Permission { tool, .. } if tool == "Bash")));
        let errors = events.iter().filter(|e| matches!(e, Event::TurnResult { is_error: true, .. })).count();
        assert_eq!(errors, 1, "la interrupción cierra el turno 1 con error");
        let turns = events.iter().filter(|e| matches!(e, Event::TurnResult { .. })).count();
        assert_eq!(turns, 3);
    }

    #[test]
    fn askuserquestion_llega_como_pregunta_no_como_permiso() {
        let line = r#"{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","input":{"questions":[{"question":"¿Color?","options":[{"label":"Rojo"}]}]}}}"#;
        let events = parse_line(line);
        assert!(matches!(&events[0], Event::Ask { request_id, input } if request_id == "r1" && input["questions"].is_array()));
    }

    #[test]
    fn el_razonamiento_llega_como_delta_y_como_bloque_pero_no_como_texto() {
        let delta = r#"{"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"pienso"}}}"#;
        assert_eq!(parse_line(delta), vec![Event::ThinkingDelta { text: "pienso".into() }]);
        let sub = r#"{"type":"stream_event","parent_tool_use_id":"t","event":{"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"de un subagente"}}}"#;
        assert!(parse_line(sub).is_empty(), "el razonamiento de subagentes no se muestra");
        let block = r#"{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"","signature":"x"},{"type":"text","text":"hola"}]}}"#;
        assert_eq!(parse_line(block), vec![Event::Thinking { text: String::new() }, Event::AssistantText { parent: None, text: "hola".into() }]);
    }

    #[test]
    fn los_resultados_de_herramientas_salen_de_un_mensaje_de_usuario() {
        let line: Value = serde_json::from_str(r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","is_error":true,"content":[{"type":"text","text":"boom"}]}]}}"#).unwrap();
        assert_eq!(tool_results(&line), vec![Event::ToolResult { parent: None, id: "t1".into(), is_error: true, text: "boom".into() }]);
    }

    #[test]
    fn status_con_modo_y_errores_de_control() {
        let status = r#"{"type":"system","subtype":"status","status":null,"permissionMode":"plan"}"#;
        assert_eq!(parse_line(status), vec![Event::Status(String::new()), Event::PermissionMode("plan".into())]);
        assert_eq!(parse_line(r#"{"type":"system","subtype":"status","status":"compacting"}"#), vec![Event::Status("compacting".into())]);
        let err = r#"{"type":"control_response","response":{"subtype":"error","request_id":"m4","error":"modo inválido"}}"#;
        assert_eq!(parse_line(err), vec![Event::ControlError { request_id: "m4".into(), message: "modo inválido".into() }]);
        assert_eq!(parse_line(r#"{"type":"conversation_reset"}"#), vec![Event::Reset]);
        let init = parse_line(r#"{"type":"system","subtype":"init","session_id":"s","slash_commands":["compact",3]}"#);
        assert_eq!(init.get(1), Some(&Event::SlashCommands(vec![SlashCommand { name: "compact".into(), description: String::new() }])));
        let ready = parse_line(r#"{"type":"control_response","response":{"subtype":"success","request_id":"i","response":{"commands":[{"name":"commit","description":"Commitea"},{"x":1}],"current_permission_mode":"auto"}}}"#);
        assert_eq!(
            ready,
            vec![
                Event::ControlOk { request_id: "i".into() },
                Event::SlashCommands(vec![SlashCommand { name: "commit".into(), description: "Commitea".into() }]),
                Event::PermissionMode("auto".into())
            ]
        );
        assert_eq!(parse_line(r#"{"type":"control_response","response":{"subtype":"success","request_id":"m1","response":{"mode":"plan"}}}"#), vec![Event::ControlOk { request_id: "m1".into() }]);
    }
}
