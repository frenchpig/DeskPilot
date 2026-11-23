//! Comandos de sesiones: lista, instantánea, historial, búsqueda, órdenes, paneles y adjuntos.

use agent_team_protocol::ts_mirror::ToolDetail;
use agent_team_protocol::{Command, HistoryPage, SessionSummary};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use super::{CmdResult, CoreState, inner, poll_ready, require, typed};
use crate::attachments::{self, Attachment};
use crate::error::CallError;
use crate::sync::{SnapshotDelta, normalize_session_snapshot};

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
    normalize_session_snapshot(core.session_rpc("sessions_snapshot", params).await?, &session)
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

/// Entrada y salida de una herramienta del chat, recortadas por el servicio.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_tool_detail(core: CoreState<'_>, session: String, tool_id: String) -> CmdResult<ToolDetail> {
    require(&session, "session", 512)?;
    require(&tool_id, "tool_id", 512)?;
    typed(core.session_rpc("session_tool_detail", json!({"session": session, "tool_id": tool_id})).await?)
}

/// Envía una orden tipada (`Create`, `Send`, `Resolve`, `SetModel`...). Se valida con
/// `Request::decode` antes de enviar y se reintenta con el mismo `request_id` si se corta el enlace.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_command(core: CoreState<'_>, command: Command, request_id: Option<String>) -> CmdResult<Value> {
    core.session_command(command, request_id).await
}

/// Contenido de un panel de disco: el texto (o la lista de `file_index`) y, con `panel_items_v1`, los `items`
/// estructurados de `worktrees` y `flows`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct PanelReply {
    pub content: Value,
    /// Solo con un servicio que anuncia `panel_items_v1` y para `worktrees` y `flows`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub items: Option<Value>,
}

/// Contenido de un panel de disco (`worktrees`, `flows`, `file_index`, `documentation`).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn session_panel(core: CoreState<'_>, session: String, panel: String) -> CmdResult<PanelReply> {
    require(&session, "session", 512)?;
    if !["worktrees", "flows", "file_index", "documentation"].contains(&panel.as_str()) {
        return Err(CallError::invalid("panel desconocido"));
    }
    let ready = poll_ready(inner(&core), "sessions_panel", json!({"session": session, "panel": panel}), true).await?;
    Ok(PanelReply { content: ready["content"].clone(), items: ready.get("items").filter(|v| !v.is_null()).cloned() })
}

/// Un worktree evaluado por la limpieza (`worktrees_cleanup_v1`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CleanupItem {
    pub path: String,
    pub label: String,
    /// Rama local; `null` con HEAD separado.
    pub branch: Option<String>,
    pub main: bool,
    pub locked: bool,
    /// Archivos con cambios, contando los sin seguimiento.
    pub dirty: u32,
    /// Su rama está fusionada en la base.
    pub merged: bool,
    /// Se puede retirar sin perder trabajo.
    pub removable: bool,
    /// Por qué no es removible; vacío si lo es.
    pub reason: String,
    pub subject: String,
    pub commit_ts: u64,
}

/// Resultado de retirar un worktree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CleanupResult {
    pub path: String,
    pub ok: bool,
    /// Motivo del rechazo o aviso (p. ej. rama conservada).
    pub error: Option<String>,
    pub branch_deleted: bool,
}

/// Respuesta de `worktrees_cleanup`: en `dry_run` vienen `repo`, `base`, `token` e `items`; en `apply`, `results`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WorktreesCleanup {
    pub mode: String,
    #[serde(default)]
    pub repo: String,
    /// Rama base (`main` o `master`); `null` si no hay.
    #[serde(default)]
    pub base: Option<String>,
    /// Lo exige `apply`; solo en `dry_run`.
    #[serde(default)]
    pub token: Option<String>,
    #[serde(default)]
    pub items: Vec<CleanupItem>,
    #[serde(default)]
    pub results: Vec<CleanupResult>,
}

/// Limpia worktrees del repo de una sesión (`worktrees_cleanup_v1`). `dry_run` clasifica y devuelve un
/// token; `apply` retira `paths` solo con ese token. Nunca fuerza: git rechaza lo sucio y la rama sin
/// fusionar se conserva.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn worktrees_cleanup(core: CoreState<'_>, session: String, mode: String, paths: Option<Vec<String>>, token: Option<String>) -> CmdResult<WorktreesCleanup> {
    require(&session, "session", 512)?;
    let mut params = json!({"session": session});
    match mode.as_str() {
        "dry_run" => params["mode"] = json!("dry_run"),
        "apply" => {
            let paths = paths.filter(|p| !p.is_empty() && p.len() <= 64).ok_or_else(|| CallError::invalid("paths debe tener entre 1 y 64 rutas"))?;
            let token = token.ok_or_else(|| CallError::invalid("apply exige el token de dry_run"))?;
            require(&token, "token", 128)?;
            for path in &paths {
                require(path, "path", 4096)?;
            }
            params["mode"] = json!("apply");
            params["paths"] = json!(paths);
            params["token"] = json!(token);
        }
        _ => return Err(CallError::invalid("mode debe ser dry_run o apply")),
    }
    typed(poll_ready(inner(&core), "worktrees_cleanup", params, true).await?)
}

/// Modelos disponibles de un agente (`models_v1`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ModelsList {
    pub agent: String,
    /// Ordenados y sin repetidos.
    pub models: Vec<String>,
    /// `true` si salen del catálogo que anuncian las sesiones activas; si no, de la configuración.
    pub detected: bool,
    /// Modelo por defecto de la configuración.
    pub default: String,
    /// Modelos en uso por las sesiones activas del agente.
    pub current: Vec<String>,
}

/// Modelos que ofrece un agente (catálogo de sus sesiones activas o, si no hay, la configuración).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn models_list(core: CoreState<'_>, agent: String, config: Option<String>) -> CmdResult<ModelsList> {
    if !["claude", "codex", "cursor"].contains(&agent.as_str()) {
        return Err(CallError::invalid("agent debe ser claude, codex o cursor"));
    }
    let mut params = json!({"agent": agent});
    if let Some(config) = config {
        require(&config, "config", 4096)?;
        params["config"] = json!(config);
    }
    typed(core.session_rpc("models_list", params).await?)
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

/// Tamaño máximo de una exportación (la conversación entera en Markdown).
pub const EXPORT_MAX_BYTES: usize = 64 * 1024 * 1024;

/// Nombre de archivo sugerido al exportar: sin separadores de ruta ni caracteres de control, con extensión `.md`.
pub fn export_file_name(suggested: &str) -> String {
    let base = suggested.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base.chars().map(|c| if c.is_control() || "<>:\"|?*".contains(c) { '_' } else { c }).collect();
    let cleaned = cleaned.trim_matches('.').trim();
    if cleaned.is_empty() { "conversacion.md".to_owned() } else if cleaned.to_lowercase().ends_with(".md") { cleaned.to_owned() } else { format!("{cleaned}.md") }
}

/// Escribe la exportación en la ruta que la persona eligió en el diálogo nativo de guardado.
///
/// @param path ruta absoluta devuelta por el diálogo (el usuario ya confirmó sobrescribir si existía).
/// @param content Markdown de la conversación.
/// @throws `InvalidRequest` si la ruta no es absoluta, el contenido supera `EXPORT_MAX_BYTES` o no se puede escribir.
pub fn write_export(path: &std::path::Path, content: &str) -> CmdResult<()> {
    if !path.is_absolute() {
        return Err(CallError::invalid("la ruta de exportación debe ser absoluta"));
    }
    if content.len() > EXPORT_MAX_BYTES {
        return Err(CallError::invalid(format!("la exportación supera {} MiB", EXPORT_MAX_BYTES / 1024 / 1024)));
    }
    std::fs::write(path, content).map_err(|e| CallError::invalid(format!("no se pudo guardar {}: {e}", path.display())))
}

/// Guarda la conversación en Markdown con el diálogo nativo «Guardar como». La escritura solo ocurre en la
/// ruta que elige la persona (no hace falta un permiso general de archivos).
///
/// @returns la ruta guardada, o `None` si se canceló el diálogo.
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn export_save(app: tauri::AppHandle, suggested_name: String, content: String) -> CmdResult<Option<String>> {
    use tauri_plugin_dialog::DialogExt;
    if content.len() > EXPORT_MAX_BYTES {
        return Err(CallError::invalid(format!("la exportación supera {} MiB", EXPORT_MAX_BYTES / 1024 / 1024)));
    }
    let name = export_file_name(&suggested_name);
    let picked = tauri::async_runtime::spawn_blocking(move || app.dialog().file().set_file_name(&name).add_filter("Markdown", &["md"]).blocking_save_file())
        .await
        .map_err(|e| CallError::unavailable(e.to_string()))?;
    let Some(picked) = picked else { return Ok(None) };
    let path = picked.into_path().map_err(|e| CallError::invalid(e.to_string()))?;
    write_export(&path, &content)?;
    Ok(Some(path.to_string_lossy().into_owned()))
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

    #[test]
    fn el_nombre_sugerido_no_lleva_rutas_ni_caracteres_invalidos() {
        assert_eq!(export_file_name(""), "conversacion.md");
        assert_eq!(export_file_name("notas"), "notas.md");
        assert_eq!(export_file_name("Notas.MD"), "Notas.MD");
        assert_eq!(export_file_name("../../etc/passwd"), "passwd.md");
        assert_eq!(export_file_name("C:\\temp\\a:b.md"), "a_b.md");
        assert_eq!(export_file_name("..oculto"), "oculto.md");
        assert_eq!(export_file_name("a<b>|?.md"), "a_b___.md");
        assert_eq!(export_file_name("..."), "conversacion.md");
    }

    #[test]
    fn la_exportacion_solo_escribe_en_rutas_absolutas_y_con_limite() {
        let dir = std::env::temp_dir().join(format!("atc-export-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("conversacion.md");
        write_export(&target, "# hola\n").unwrap();
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "# hola\n");
        write_export(&target, "# otra\n").expect("sobrescribe: el diálogo ya lo confirmó");
        assert!(matches!(write_export(std::path::Path::new("relativa.md"), "x"), Err(CallError::InvalidRequest { .. })));
        let enorme = "x".repeat(EXPORT_MAX_BYTES + 1);
        assert!(matches!(write_export(&target, &enorme), Err(CallError::InvalidRequest { .. })));
        let missing = dir.join("no/existe/a.md");
        assert!(matches!(write_export(&missing, "x"), Err(CallError::InvalidRequest { .. })));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
