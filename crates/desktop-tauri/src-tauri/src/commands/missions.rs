//! Comandos de misiones y equipos. El servicio responde texto de error (`Remote`) y valida el
//! estado; aquí solo se comprueban las entradas obligatorias antes de enviar.
//!
//! Ninguna orden de misión se reintenta sola: un `OutcomeUnknown` llega a la UI, que decide
//! (`mission_start` y `mission_answer` pueden repetirse a mano con el mismo `request_id`).

use serde_json::{Value, json};

use super::{CmdResult, CoreState, require};
use crate::sync::MissionBoard;

const ID_MAX: usize = 256;

fn mission_call_params(mission_id: &str) -> CmdResult<Value> {
    require(mission_id, "mission_id", ID_MAX)?;
    Ok(json!({"mission_id": mission_id}))
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn team_list(core: CoreState<'_>) -> CmdResult<Value> {
    core.rpc("team_list", json!({})).await
}

/// Crea o actualiza un equipo (`id`, `name`, `members[]`); el servicio lo valida.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn team_put(core: CoreState<'_>, team: Value) -> CmdResult<Value> {
    if !team.is_object() {
        return Err(crate::error::CallError::invalid("team debe ser un objeto"));
    }
    core.rpc("team_put", json!({"team": team})).await
}

/// Inicia una misión. `coordinator` es `{backend, model}`; `request_id` evita duplicados al repetir.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_start(core: CoreState<'_>, team_id: String, coordinator: Value, objective: String, request_id: Option<String>) -> CmdResult<Value> {
    require(&team_id, "team_id", ID_MAX)?;
    require(&objective, "objective", 64 * 1024)?;
    let request_id = request_id.unwrap_or_else(|| core.new_request_id());
    core.rpc("mission_start", json!({"request_id": request_id, "team_id": team_id, "coordinator": coordinator, "objective": objective})).await
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_list(core: CoreState<'_>) -> CmdResult<Value> {
    core.rpc("mission_list", json!({})).await
}

/// Misión completa con sus pendientes.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_get(core: CoreState<'_>, mission_id: String) -> CmdResult<Value> {
    core.rpc("mission_get", mission_call_params(&mission_id)?).await
}

/// Tablero puntual (el flujo continuo llega por el canal de sincronización). Con `mission_id`
/// incluye además el detalle de esa misión.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_board(core: CoreState<'_>, mission_id: Option<String>) -> CmdResult<MissionBoard> {
    let params = match mission_id {
        Some(id) => mission_call_params(&id)?,
        None => json!({}),
    };
    Ok(MissionBoard::from_service(&core.rpc("mission_board", params).await?))
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_artifact(core: CoreState<'_>, mission_id: String, artifact_id: String) -> CmdResult<Value> {
    require(&artifact_id, "artifact_id", ID_MAX)?;
    let mut params = mission_call_params(&mission_id)?;
    params["artifact_id"] = json!(artifact_id);
    core.rpc("mission_artifact", params).await
}

/// Revisión del coordinador: mensaje del usuario a la misión.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_message(core: CoreState<'_>, mission_id: String, text: String) -> CmdResult<Value> {
    require(&text, "text", 64 * 1024)?;
    let mut params = mission_call_params(&mission_id)?;
    params["text"] = json!(text);
    core.rpc("mission_message", params).await
}

/// Acepta el informe de una revisión pausada y cierra la misión (capacidad `followup` del servicio).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_accept(core: CoreState<'_>, mission_id: String) -> CmdResult<Value> {
    core.rpc("mission_accept", mission_call_params(&mission_id)?).await
}

/// Indica algo al coordinador durante la revisión sin replanificar (capacidad `followup` del servicio).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_followup(core: CoreState<'_>, mission_id: String, text: String) -> CmdResult<Value> {
    require(&text, "text", 64 * 1024)?;
    let mut params = mission_call_params(&mission_id)?;
    params["text"] = json!(text);
    core.rpc("mission_followup", params).await
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_pause(core: CoreState<'_>, mission_id: String) -> CmdResult<Value> {
    core.rpc("mission_pause", mission_call_params(&mission_id)?).await
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_resume(core: CoreState<'_>, mission_id: String) -> CmdResult<Value> {
    core.rpc("mission_resume", mission_call_params(&mission_id)?).await
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_cancel(core: CoreState<'_>, mission_id: String) -> CmdResult<Value> {
    core.rpc("mission_cancel", mission_call_params(&mission_id)?).await
}

/// Aprueba el plan: `version` y `fingerprint` son los de la misión que la persona revisó.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_approve(core: CoreState<'_>, mission_id: String, version: u64, fingerprint: String) -> CmdResult<Value> {
    require(&fingerprint, "fingerprint", ID_MAX)?;
    let mut params = mission_call_params(&mission_id)?;
    params["version"] = json!(version);
    params["fingerprint"] = json!(fingerprint);
    core.rpc("mission_approve", params).await
}

/// Reintenta una tarea tras conciliar sus efectos (`reconciled` debe ser `true`).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_retry(
    core: CoreState<'_>,
    mission_id: String,
    task_id: String,
    reconciled: bool,
    text: Option<String>,
    fresh: Option<bool>,
    agent: Option<Value>,
) -> CmdResult<Value> {
    require(&task_id, "task_id", ID_MAX)?;
    let mut params = mission_call_params(&mission_id)?;
    params["task_id"] = json!(task_id);
    params["reconciled"] = json!(reconciled);
    params["text"] = json!(text);
    params["fresh"] = json!(fresh.unwrap_or(false));
    params["agent"] = json!(agent);
    core.rpc("mission_retry", params).await
}

/// Cierre manual de una tarea (`completed` o `skipped`); `confirm` debe ser el id de la tarea.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_resolve(core: CoreState<'_>, mission_id: String, task_id: String, outcome: String, summary: String, confirm: String) -> CmdResult<Value> {
    require(&task_id, "task_id", ID_MAX)?;
    require(&summary, "summary", 16 * 1024)?;
    if !["completed", "skipped"].contains(&outcome.as_str()) {
        return Err(crate::error::CallError::invalid("outcome debe ser completed o skipped"));
    }
    let mut params = mission_call_params(&mission_id)?;
    params["task_id"] = json!(task_id);
    params["outcome"] = json!(outcome);
    params["summary"] = json!(summary);
    params["confirm"] = json!(confirm);
    core.rpc("mission_resolve", params).await
}

/// Responde una pregunta o permiso pendiente de una tarea.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn mission_answer(
    core: CoreState<'_>,
    mission_id: String,
    task_id: String,
    request_id: String,
    allow: bool,
    reason: Option<String>,
    answer: Value,
) -> CmdResult<Value> {
    require(&task_id, "task_id", ID_MAX)?;
    require(&request_id, "request_id", 128)?;
    let mut params = mission_call_params(&mission_id)?;
    params["task_id"] = json!(task_id);
    params["request_id"] = json!(request_id);
    params["allow"] = json!(allow);
    params["reason"] = json!(reason);
    params["answer"] = answer;
    core.rpc("mission_answer", params).await
}
