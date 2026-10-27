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

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(default)]
pub struct LocalConfig {
    pub wsl: WslConfig,
    /// El asistente de primer arranque ya se completó (lo usa la Fase 11).
    pub setup_done: bool,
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
        std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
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
            setup_done: true,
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
}
