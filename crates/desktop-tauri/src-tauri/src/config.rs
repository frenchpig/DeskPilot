//! Configuración local del escritorio (no es la del servicio): distro de WSL y ruta del binario.
//!
//! Se guarda como `desktop.json` en el directorio de configuración de la aplicación, con
//! escritura atómica. Un archivo ausente o corrupto equivale a la configuración por defecto.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::error::CallError;
use crate::transport::wsl::WslConfig;

/// Nombre del archivo dentro del directorio de configuración.
pub const FILE_NAME: &str = "desktop.json";
/// Tamaño máximo que se acepta leer.
const MAX_BYTES: u64 = 64 * 1024;

/// Cada cuántos minutos se busca una versión nueva si la persona no lo cambia.
pub const DEFAULT_UPDATE_CHECK_MINUTES: u32 = 360;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
pub struct LocalConfig {
    pub wsl: WslConfig,
    /// Windows: usar el servicio dentro de WSL en vez del nativo (que es el modo por defecto).
    pub wsl_mode: bool,
    /// El asistente de primer arranque ya se completó (lo usa la Fase 11).
    pub setup_done: bool,
    /// Minutos entre comprobaciones de versión nueva; `0` solo comprueba al arrancar.
    pub update_check_minutes: u32,
}

impl Default for LocalConfig {
    fn default() -> Self {
        Self { wsl: WslConfig::default(), wsl_mode: false, setup_done: false, update_check_minutes: DEFAULT_UPDATE_CHECK_MINUTES }
    }
}

impl LocalConfig {
    pub fn path(dir: &Path) -> PathBuf {
        dir.join(FILE_NAME)
    }

    /// Lee la configuración; ausente, ilegible, enorme o inválida da la de por defecto.
    pub fn load(dir: &Path) -> Self {
        let path = Self::path(dir);
        let small = std::fs::metadata(&path).is_ok_and(|m| m.len() <= MAX_BYTES);
        if !small {
            return Self::default();
        }
        let Some(bytes) = std::fs::read(&path).ok() else { return Self::default() };
        let Some(mut config) = serde_json::from_slice::<Self>(&bytes).ok() else { return Self::default() };
        // Un archivo anterior al modo nativo no trae `wsl_mode`: si ya tenía WSL configurado, sigue usándolo.
        let has_mode = serde_json::from_slice::<serde_json::Value>(&bytes).ok().is_some_and(|v| v.get("wsl_mode").is_some());
        if !has_mode && (config.wsl.binary.is_some() || config.wsl.distro.is_some()) {
            config.wsl_mode = true;
        }
        config
    }

    /// Guarda de forma atómica (archivo temporal + renombrado).
    ///
    /// @throws `Unavailable` si no se puede escribir.
    pub fn save(&self, dir: &Path) -> Result<(), CallError> {
        let io = |e: std::io::Error| CallError::unavailable(format!("no se pudo guardar la configuración: {e}"));
        std::fs::create_dir_all(dir).map_err(io)?;
        let bytes = serde_json::to_vec_pretty(self).map_err(|e| CallError::invalid(e.to_string()))?;
        let tmp = dir.join(format!("{FILE_NAME}.tmp"));
        std::fs::write(&tmp, bytes).map_err(io)?;
        std::fs::rename(&tmp, Self::path(dir)).map_err(io)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ida_y_vuelta_y_valores_por_defecto() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(LocalConfig::load(dir.path()), LocalConfig::default());
        let config = LocalConfig {
            wsl: WslConfig { distro: Some("Ubuntu".into()), binary: Some("/usr/local/bin/agent-team-claude".into()) },
            wsl_mode: true,
            setup_done: true,
            update_check_minutes: 15,
        };
        config.save(dir.path()).unwrap();
        assert_eq!(LocalConfig::load(dir.path()), config);
        assert!(!dir.path().join("desktop.json.tmp").exists());
    }

    #[test]
    fn archivo_corrupto_o_enorme_se_ignora() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(LocalConfig::path(dir.path()), b"{no json").unwrap();
        assert_eq!(LocalConfig::load(dir.path()), LocalConfig::default());
        std::fs::write(LocalConfig::path(dir.path()), vec![b' '; MAX_BYTES as usize + 1]).unwrap();
        assert_eq!(LocalConfig::load(dir.path()), LocalConfig::default());
        std::fs::write(LocalConfig::path(dir.path()), br#"{"setup_done":true,"campo_nuevo":1}"#).unwrap();
        assert!(LocalConfig::load(dir.path()).setup_done);
    }

    #[test]
    fn un_archivo_previo_con_wsl_sigue_en_modo_wsl() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(LocalConfig::path(dir.path()), br#"{"wsl":{"distro":"Ubuntu","binary":null}}"#).unwrap();
        assert!(LocalConfig::load(dir.path()).wsl_mode);
        std::fs::write(LocalConfig::path(dir.path()), br#"{"wsl":{"distro":"Ubuntu"},"wsl_mode":false}"#).unwrap();
        assert!(!LocalConfig::load(dir.path()).wsl_mode);
    }

    #[test]
    fn un_archivo_sin_intervalo_usa_el_de_por_defecto() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(LocalConfig::path(dir.path()), br#"{"setup_done":true}"#).unwrap();
        assert_eq!(LocalConfig::load(dir.path()).update_check_minutes, DEFAULT_UPDATE_CHECK_MINUTES);
    }
}
