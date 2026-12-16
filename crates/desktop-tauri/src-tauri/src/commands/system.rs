//! Comandos de sistema: estado del enlace, métricas, rutas WSL y control de la sincronización.

use serde_json::json;

use super::{CmdResult, CoreState, require, typed};
use crate::error::CallError;
use crate::perf::PerfDump;
use crate::service_control::{RestartOutcome, drain_secs, restart_service};
use crate::sync::{ConnectionStatus, Resume, Sink, Tuning};
use agent_team_protocol::bridge::METHOD_WSLPATH;

/// Longitud máxima (bytes) de `history_instance` y `panels_rev` en `set_visible_session`.
const MAX_RESUME_FIELD: usize = 256;

/// Estado actual del enlace (los cambios llegan además como `SyncMsg::Status`).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn link_status(core: CoreState<'_>) -> CmdResult<ConnectionStatus> {
    Ok(ConnectionStatus::from_link(&core.link.current_state(), &core.link.label(), None))
}

/// Reinicia el servicio: primero con cierre ordenado (los turnos en curso terminan y las sesiones se reanudan
/// solas) y, si no responde, por la fuerza (corta los turnos). Tarda hasta `drain_s` más un margen.
///
/// @param drain_s plazo en segundos para los turnos en curso (por defecto 60, máximo 600).
/// @throws `InvalidRequest` si el plazo es inválido; `Unavailable` si tampoco la fuerza funciona.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn service_restart(core: CoreState<'_>, drain_s: Option<u64>) -> CmdResult<RestartOutcome> {
    let secs = drain_secs(drain_s)?;
    restart_service(&core.link, secs).await
}

/// Memoria propia, latencias del puente y contadores de sincronización.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn perf_dump(core: CoreState<'_>) -> CmdResult<PerfDump> {
    let mut dump = core.perf.dump();
    let (hits, misses) = core.markdown.stats();
    dump.counters.insert("markdown_hits".into(), hits);
    dump.counters.insert("markdown_misses".into(), misses);
    Ok(dump)
}

/// Convierte una ruta entre Windows y Linux con `wslpath` (resuelto por el puente, sin shell).
/// `to` es `linux` (por defecto) o `windows`. Fuera del modo WSL (Linux y Windows nativo) las rutas
/// ya son las del sistema y se devuelven sin cambios.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn bridge_wslpath(core: CoreState<'_>, path: String, to: Option<String>) -> CmdResult<WslPathResult> {
    require(&path, "path", 4096)?;
    if !core.config.lock().unwrap_or_else(|e| e.into_inner()).wsl_mode {
        return Ok(WslPathResult { path });
    }
    if !core.has_local_method(METHOD_WSLPATH) {
        return Err(CallError::unavailable("la conexión actual no convierte rutas WSL"));
    }
    let mut params = json!({"path": path});
    if let Some(to) = to {
        params["to"] = json!(to);
    }
    typed(core.rpc(METHOD_WSLPATH, params).await?)
}

/// Ruta convertida por `wslpath`.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize, ts_rs::TS)]
pub struct WslPathResult {
    pub path: String,
}

/// Sesión cuyo contenido se sincroniza ahora (`None` = ninguna).
///
/// `after_rev`, `history_instance` y `panels_rev` describen la copia que la UI ya tiene de esa sesión: con ellos
/// el primer sondeo pide solo lo nuevo. Sin ellos (o si el servicio no los reconoce) llega el historial completo.
///
/// @throws `InvalidRequest` si `session` es inválida. Una reanudación inválida no falla: se ignora.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn set_visible_session(
    core: CoreState<'_>,
    session: Option<String>,
    after_rev: Option<u64>,
    history_instance: Option<String>,
    panels_rev: Option<String>,
) -> CmdResult<()> {
    if let Some(session) = session.as_deref() {
        require(session, "session", 512)?;
    }
    core.sync.select_session_resuming(session, sanitize_resume(after_rev, history_instance, panels_rev));
    Ok(())
}

/// Arma la reanudación declarada por la UI. Si algún campo es inválido (vacío o demasiado largo) se ignora
/// entera: es solo una optimización y el cambio de chat sigue con el historial completo.
fn sanitize_resume(after_rev: Option<u64>, history_instance: Option<String>, panels_rev: Option<String>) -> Option<Resume> {
    let valid = [&history_instance, &panels_rev].into_iter().flatten().all(|value| require(value, "resume", MAX_RESUME_FIELD).is_ok());
    valid.then_some(Resume { after_rev, history_instance, panels_rev })
}

/// Misión abierta en la vista de misiones (`None` = solo el resumen).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sync_select_mission(core: CoreState<'_>, mission: Option<String>) -> CmdResult<()> {
    if let Some(mission) = mission.as_deref() {
        require(mission, "mission", 256)?;
    }
    core.sync.select_mission(mission);
    Ok(())
}

/// Suspende o reanuda el delta de la sesión visible (ventana oculta o minimizada).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sync_set_paused(core: CoreState<'_>, paused: bool) -> CmdResult<()> {
    core.sync.set_paused(paused);
    Ok(())
}

/// Fuerza un sondeo inmediato de la sesión visible.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sync_kick(core: CoreState<'_>) -> CmdResult<()> {
    core.sync.kick();
    Ok(())
}

/// Descarta el seguimiento de la sesión visible: el siguiente empuje es la última página completa.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sync_reset_follow(core: CoreState<'_>) -> CmdResult<()> {
    core.sync.reset_follow();
    Ok(())
}

/// Detiene la sincronización (el enlace y el servicio siguen).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn sync_stop(core: CoreState<'_>) -> CmdResult<()> {
    core.sync.stop();
    Ok(())
}

/// Arranca la sincronización hacia el único canal de la UI. Llamarlo de nuevo (p. ej. tras
/// recargar la página) sustituye al canal anterior.
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn sync_start(core: CoreState<'_>, channel: tauri::ipc::Channel<crate::sync::SyncMsg>) -> CmdResult<()> {
    let sink: Sink = std::sync::Arc::new(move |msg| channel.send(msg).is_ok());
    core.sync.start(core.link.clone(), core.perf.clone(), sink, Tuning::default(), &core.runtime);
    Ok(())
}

/// Versión de la aplicación.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn app_version() -> CmdResult<String> {
    Ok(env!("CARGO_PKG_VERSION").to_owned())
}

/// ¿Está activo el registro de diálogos? Lo activa el archivo `debug-dialogs` en el directorio de datos locales.
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn diag_dialogs_enabled(app: tauri::AppHandle) -> CmdResult<bool> {
    use tauri::Manager;
    let dir = app.path().app_local_data_dir().map_err(|e| CallError::unavailable(e.to_string()))?;
    Ok(crate::diag::dialog_debug_enabled(&dir))
}

/// Añade a `desktop.log` las líneas de diagnóstico de la interfaz. Sin el marcador no escribe nada.
///
/// @throws `Unavailable` si no se resuelven las rutas o falla la escritura.
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn diag_dialogs_log(app: tauri::AppHandle, lines: Vec<String>) -> CmdResult<()> {
    use tauri::Manager;
    let paths = app.path();
    let data = paths.app_local_data_dir().map_err(|e| CallError::unavailable(e.to_string()))?;
    let log = paths.app_log_dir().map_err(|e| CallError::unavailable(e.to_string()))?.join("desktop.log");
    crate::diag::append_ui_lines(&data, &log, &lines).map_err(|e| CallError::unavailable(e.to_string()))
}

/// Arranque de la sincronización con un destino arbitrario (pruebas y puentes distintos de Tauri).
pub fn start_sync(core: &crate::core::Core, sink: Sink) {
    core.sync.start(core.link.clone(), core.perf.clone(), sink, Tuning::default(), &core.runtime);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn una_reanudacion_valida_se_conserva() {
        let resume = sanitize_resume(Some(4), Some("i1".into()), Some("p1".into()));
        assert_eq!(resume, Some(Resume { after_rev: Some(4), history_instance: Some("i1".into()), panels_rev: Some("p1".into()) }));
        assert_eq!(sanitize_resume(None, None, None), Some(Resume::default()));
    }

    #[test]
    fn un_campo_invalido_ignora_la_reanudacion_sin_fallar() {
        let too_long = "x".repeat(MAX_RESUME_FIELD + 1);
        assert_eq!(sanitize_resume(Some(4), Some(too_long), Some("p1".into())), None);
        assert_eq!(sanitize_resume(Some(4), Some("i1".into()), Some(String::new())), None);
    }
}
