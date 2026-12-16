//! Auto-actualización del escritorio en Windows nativo con `tauri-plugin-updater`.
//!
//! La UI pregunta con `update_check` (al arrancar y cada `update_check_minutes`) y, si hay versión nueva,
//! ofrece «Actualizar y reiniciar», que llama a `update_install`: descarga y verifica la firma, para el
//! servicio (el instalador no puede reemplazar `agent-team-claude.exe` mientras corre) y lanza el
//! instalador NSIS, que cierra la aplicación y la vuelve a abrir. Fuera de Windows nativo (Linux, macOS,
//! modo WSL, desarrollo) ambos comandos son inertes: `update_check` responde `null` y `update_install` falla.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::config::LocalConfig;
use crate::error::CallError;

/// Plazo de la consulta del manifiesto `latest.json`.
pub const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// Plazo de la descarga del instalador.
pub const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(600);
/// Plazo de la orden `service stop` previa a la instalación.
pub const STOP_SERVICE_TIMEOUT: Duration = Duration::from_secs(30);
/// Largo máximo (en caracteres) de las notas de la versión que viajan a la UI.
const MAX_NOTES_CHARS: usize = 4000;
/// Argumentos del servicio para pararlo de forma ordenada.
const STOP_SERVICE_ARGS: [&str; 2] = ["service", "stop"];

/// Versión nueva disponible, tal como la ve la UI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct UpdateInfo {
    pub version: String,
    /// Notas de la versión (`notes` de `latest.json`), recortadas.
    pub notes: Option<String>,
}

impl UpdateInfo {
    /// Arma la ficha recortando las notas vacías o demasiado largas.
    pub fn new(version: impl Into<String>, notes: Option<String>) -> Self {
        let notes = notes.map(|text| text.trim().chars().take(MAX_NOTES_CHARS).collect::<String>()).filter(|text| !text.is_empty());
        Self { version: version.into(), notes }
    }
}

/// El plugin se registra solo en Windows y con una clave pública configurada.
pub fn plugin_enabled(is_windows: bool, pubkey: &str) -> bool {
    is_windows && !pubkey.trim().is_empty()
}

/// La actualización automática aplica con el plugin registrado y el servicio nativo (no el de WSL).
pub fn applies(plugin_registered: bool, config: &LocalConfig) -> bool {
    plugin_registered && !config.wsl_mode
}

/// Para el servicio nativo con `agent-team-claude.exe service stop`.
///
/// @throws `Unavailable` si no se encuentra el servicio, no se lanza, falla o excede el plazo.
pub async fn stop_service() -> Result<(), CallError> {
    run_stop(&crate::transport::native::sidecar_path()?).await
}

/// Ejecuta `<binary> service stop` sin consola ni entrada y exige que termine con éxito.
///
/// @throws `Unavailable` si no se lanza, falla o excede el plazo.
async fn run_stop(binary: &std::path::Path) -> Result<(), CallError> {
    let mut command = tokio::process::Command::new(binary);
    command.args(STOP_SERVICE_ARGS).kill_on_drop(true).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    match tokio::time::timeout(STOP_SERVICE_TIMEOUT, command.status()).await {
        Err(_) => Err(CallError::unavailable("parar el servicio antes de actualizar excedió el plazo")),
        Ok(Err(e)) => Err(CallError::unavailable(format!("no se pudo parar el servicio antes de actualizar: {e}"))),
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(Ok(status)) => Err(CallError::unavailable(format!("parar el servicio antes de actualizar falló ({status})"))),
    }
}

/// Parte que necesita Tauri y el plugin: estado compartido y comandos.
#[cfg(feature = "webview")]
pub mod host {
    use std::sync::Mutex;

    use tauri_plugin_updater::{Update, UpdaterExt};

    use super::{CHECK_TIMEOUT, DOWNLOAD_TIMEOUT, UpdateInfo, applies, stop_service};
    use crate::commands::{CmdResult, CoreState};
    use crate::error::CallError;

    /// Estado del updater: si el plugin quedó registrado y la última versión nueva encontrada.
    pub struct PendingUpdate {
        registered: bool,
        found: Mutex<Option<Update>>,
    }

    impl PendingUpdate {
        pub fn new(registered: bool) -> Self {
            Self { registered, found: Mutex::new(None) }
        }

        fn remember(&self, update: Option<Update>) {
            *self.found.lock().unwrap_or_else(|e| e.into_inner()) = update;
        }

        fn current(&self) -> Option<Update> {
            self.found.lock().unwrap_or_else(|e| e.into_inner()).clone()
        }
    }

    fn failure(context: &str, error: impl std::fmt::Display) -> CallError {
        CallError::unavailable(format!("{context}: {error}"))
    }

    /// Consulta el manifiesto de versiones.
    ///
    /// @returns la versión nueva, o `None` si ya está al día o la actualización automática no aplica aquí.
    /// @throws `Unavailable` si la consulta falla o excede el plazo.
    #[tauri::command(rename_all = "snake_case")]
    pub async fn update_check(app: tauri::AppHandle, core: CoreState<'_>, state: tauri::State<'_, PendingUpdate>) -> CmdResult<Option<UpdateInfo>> {
        if !applies(state.registered, &core.config.lock().unwrap_or_else(|e| e.into_inner())) {
            return Ok(None);
        }
        let updater = app.updater().map_err(|e| failure("no se pudo preparar la búsqueda de versiones", e))?;
        let found = tokio::time::timeout(CHECK_TIMEOUT, updater.check())
            .await
            .map_err(|_| CallError::unavailable("la búsqueda de versiones excedió el plazo"))?
            .map_err(|e| failure("no se pudo buscar una versión nueva", e))?;
        let info = found.as_ref().map(|update| UpdateInfo::new(update.version.clone(), update.body.clone()));
        state.remember(found);
        Ok(info)
    }

    /// Descarga la versión encontrada por `update_check`, para el servicio y lanza el instalador, que cierra y
    /// reabre la aplicación (en Windows `install` termina el proceso al lanzarlo, por lo que no vuelve).
    ///
    /// @throws `InvalidRequest` si no hay una versión pendiente; `Unavailable` si falla la descarga, la firma,
    /// parar el servicio o el instalador.
    #[tauri::command(rename_all = "snake_case")]
    pub async fn update_install(core: CoreState<'_>, state: tauri::State<'_, PendingUpdate>) -> CmdResult<()> {
        if !applies(state.registered, &core.config.lock().unwrap_or_else(|e| e.into_inner())) {
            return Err(CallError::unavailable("la actualización automática solo funciona en Windows con el servicio nativo"));
        }
        let update = state.current().ok_or_else(|| CallError::invalid("no hay una versión pendiente: busca actualizaciones primero"))?;
        let bytes = tokio::time::timeout(DOWNLOAD_TIMEOUT, update.download(|_, _| {}, || {}))
            .await
            .map_err(|_| CallError::unavailable("la descarga de la actualización excedió el plazo"))?
            .map_err(|e| failure("no se pudo descargar la actualización", e))?;
        stop_service().await?;
        update.install(bytes).map_err(|e| failure("no se pudo instalar la actualización", e))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_plugin_exige_windows_y_clave() {
        assert!(plugin_enabled(true, "dW50cnVzdGVk"));
        assert!(!plugin_enabled(true, ""));
        assert!(!plugin_enabled(true, "  \n"));
        assert!(!plugin_enabled(false, "dW50cnVzdGVk"));
    }

    #[test]
    fn el_modo_wsl_y_el_plugin_ausente_desactivan_la_actualizacion() {
        let nativo = LocalConfig::default();
        let wsl = LocalConfig { wsl_mode: true, ..LocalConfig::default() };
        assert!(applies(true, &nativo));
        assert!(!applies(true, &wsl));
        assert!(!applies(false, &nativo));
    }

    #[test]
    fn las_notas_se_recortan_y_las_vacias_desaparecen() {
        assert_eq!(UpdateInfo::new("0.2.0", Some("  mejoras  ".into())).notes.as_deref(), Some("mejoras"));
        assert_eq!(UpdateInfo::new("0.2.0", Some("   ".into())).notes, None);
        assert_eq!(UpdateInfo::new("0.2.0", None).notes, None);
        let largas = UpdateInfo::new("0.2.0", Some("é".repeat(MAX_NOTES_CHARS + 10))).notes.unwrap();
        assert_eq!(largas.chars().count(), MAX_NOTES_CHARS);
    }

    #[tokio::test]
    async fn parar_el_servicio_sin_sidecar_explica_el_motivo() {
        let error = run_stop(std::path::Path::new("/no/existe/agent-team-claude")).await.unwrap_err();
        assert!(error.to_string().contains("no se pudo parar el servicio"), "{error}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn parar_el_servicio_exige_salida_exitosa() {
        run_stop(std::path::Path::new("true")).await.unwrap();
        let error = run_stop(std::path::Path::new("false")).await.unwrap_err();
        assert!(error.to_string().contains("falló"), "{error}");
    }
}
