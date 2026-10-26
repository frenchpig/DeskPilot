//! Comandos de sesiones: lista, instantánea, historial, búsqueda, órdenes, paneles y adjuntos.

use agent_team_protocol::{Command, HistoryPage, SessionSummary};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use super::{CmdResult, CoreState, inner, poll_ready, require, typed};
use crate::attachments::{self, Attachment};
use crate::error::CallError;
use crate::sync::{SnapshotDelta, normalize_snapshot};

/// Sesión anterior reanudable de una carpeta.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PreviousSession {
    pub id: String,
    pub label: String,
    pub provider: String,
}

/// Resúmenes de todas las sesiones compartidas.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sessions_list(core: CoreState<'_>) -> CmdResult<Vec<SessionSummary>> {
    typed(core.session_rpc("sessions_list", json!({})).await?)
}

/// Sesiones anteriores de `cwd` (Claude y Cursor), esperando la lectura de fondo del servicio.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sessions_previous(core: CoreState<'_>, cwd: String) -> CmdResult<Vec<PreviousSession>> {
    require(&cwd, "cwd", 4096)?;
    let ready = poll_ready(inner(&core), "sessions_previous", json!({"cwd": cwd}), true).await?;
    typed(ready["entries"].clone())
}

/// Instantánea de una sesión. Sin parámetros incrementales es la carga completa; con `after_rev`,
/// `history_instance` y `panels_rev` es el delta del servicio. Con un servicio sin `snapshot_delta_v1`
/// el núcleo sintetiza `history_rev`, `history_instance` (`legacy`) y `panels_rev`.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sessions_snapshot(
    core: CoreState<'_>,
    session: String,
    after_rev: Option<u64>,
    history_instance: Option<String>,
    panels_rev: Option<String>,
) -> CmdResult<SnapshotDelta> {
    require(&session, "session", 512)?;
    let mut params = json!({"session": session});
    if let Some(rev) = after_rev {
        params["after_rev"] = json!(rev);
    }
    if let Some(instance) = history_instance {
        params["history_instance"] = json!(instance);
    }
    if let Some(panels) = panels_rev {
        params["panels_rev"] = json!(panels);
    }
    normalize_snapshot(core.session_rpc("sessions_snapshot", params).await?)
}

/// Estado de la sesión tal como lo proyecta el servicio (paneles, resumen e interacciones).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_state(core: CoreState<'_>, session: String) -> CmdResult<Value> {
    require(&session, "session", 512)?;
    core.session_rpc("sessions_state", json!({"session": session})).await
}

/// Página de historial anterior a `before` (por secuencia).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sessions_history(core: CoreState<'_>, session: String, before: Option<u64>, limit: Option<u64>) -> CmdResult<HistoryPage> {
    require(&session, "session", 512)?;
    let mut params = json!({"session": session});
    if let Some(before) = before {
        params["before"] = json!(before);
    }
    if let Some(limit) = limit {
        params["limit"] = json!(limit);
    }
    typed(core.session_rpc("sessions_history", params).await?)
}

/// Busca texto en el chat visible de la sesión (hasta 200 coincidencias).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_search(core: CoreState<'_>, session: String, query: String) -> CmdResult<HistoryPage> {
    require(&session, "session", 512)?;
    if query.len() > 512 {
        return Err(CallError::invalid("la búsqueda es demasiado larga"));
    }
    typed(core.session_rpc("sessions_search", json!({"session": session, "query": query})).await?)
}

/// Envía una orden tipada (`Create`, `Send`, `Resolve`, `SetModel`...). Se valida con
/// `Request::decode` antes de enviar y se reintenta con el mismo `request_id` si se corta el enlace.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_command(core: CoreState<'_>, command: Command, request_id: Option<String>) -> CmdResult<Value> {
    core.session_command(command, request_id).await
}

/// Contenido de un panel de disco (`worktrees`, `flows`, `file_index`, `documentation`).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_panel(core: CoreState<'_>, session: String, panel: String) -> CmdResult<Value> {
    require(&session, "session", 512)?;
    if !["worktrees", "flows", "file_index", "documentation"].contains(&panel.as_str()) {
        return Err(CallError::invalid("panel desconocido"));
    }
    let ready = poll_ready(inner(&core), "sessions_panel", json!({"session": session, "panel": panel}), true).await?;
    Ok(ready["content"].clone())
}

/// Adjunta un archivo local (ruta de Windows o de Linux, hasta 16 MiB).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn attachment_add_path(core: CoreState<'_>, path: String) -> CmdResult<Attachment> {
    require(&path, "path", 4096)?;
    attachments::add_path(inner(&core), std::path::Path::new(&path)).await
}

/// Adjunta bytes recibidos por IPC binario: la UI envía el cuerpo crudo y el nombre en la cabecera
/// `x-name` (codificado con `encodeURIComponent`).
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn attachment_add_bytes(core: CoreState<'_>, request: tauri::ipc::Request<'_>) -> CmdResult<Attachment> {
    let tauri::ipc::InvokeBody::Raw(data) = request.body() else {
        return Err(CallError::invalid("se esperaba un cuerpo binario"));
    };
    let raw_name = request.headers().get("x-name").and_then(|v| v.to_str().ok()).unwrap_or("adjunto");
    attachments::add_bytes(inner(&core), &decode_header_name(raw_name), data).await
}

/// Decodifica `%XX` de la cabecera `x-name`; cualquier secuencia inválida se conserva tal cual.
pub fn decode_header_name(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes.get(i + 1..i + 3).and_then(|pair| std::str::from_utf8(pair).ok()).and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match (bytes[i], hex) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Quita un adjunto del servicio.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn attachment_remove(core: CoreState<'_>, id: String) -> CmdResult<()> {
    require(&id, "id", 256)?;
    attachments::remove(inner(&core), &id).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_nombre_de_la_cabecera_se_decodifica() {
        assert_eq!(decode_header_name("foto%20de%20verano.png"), "foto de verano.png");
        assert_eq!(decode_header_name("%C3%A1rbol.txt"), "árbol.txt");
        assert_eq!(decode_header_name("100%"), "100%");
        assert_eq!(decode_header_name("%zz"), "%zz");
    }
}
