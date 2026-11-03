//! Comandos de sistema: estado del enlace, métricas, rutas WSL y control de la sincronización.

use serde_json::json;

use super::{CmdResult, CoreState, require, typed};
use crate::error::CallError;
use crate::perf::PerfDump;
use crate::sync::{ConnectionStatus, Resume, Sink, Tuning};
use agent_team_protocol::bridge::METHOD_WSLPATH;

/// Longitud máxima (bytes) de `history_instance` y `panels_rev` en `set_visible_session`.
const MAX_RESUME_FIELD: usize = 256;

/// Estado actual del enlace (los cambios llegan además como `SyncMsg::Status`).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn link_status(core: CoreState<'_>) -> CmdResult<ConnectionStatus> {
    Ok(ConnectionStatus::from_link(&core.link.current_state(), &core.link.label(), None))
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
/// `to` es `linux` (por defecto) o `windows`.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn bridge_wslpath(core: CoreState<'_>, path: String, to: Option<String>) -> CmdResult<WslPathResult> {
    require(&path, "path", 4096)?;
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
/// @throws `InvalidRequest` si `session`, `history_instance` o `panels_rev` superan su longitud máxima.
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
    for (value, name) in [(&history_instance, "history_instance"), (&panels_rev, "panels_rev")] {
        if let Some(value) = value.as_deref() {
            require(value, name, MAX_RESUME_FIELD)?;
        }
    }
    core.sync.select_session_resuming(session, Some(Resume { after_rev, history_instance, panels_rev }));
    Ok(())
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

/// Arranque de la sincronización con un destino arbitrario (pruebas y puentes distintos de Tauri).
pub fn start_sync(core: &crate::core::Core, sink: Sink) {
    core.sync.start(core.link.clone(), core.perf.clone(), sink, Tuning::default(), &core.runtime);
}
