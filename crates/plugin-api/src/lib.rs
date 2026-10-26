//! Contrato de paquetes y capacidades; no depende de Slint ni Wasmtime.
use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

pub const API_VERSION: u32 = 1;
pub const MAX_MESSAGE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Capability { ReadSession, SendMessage, Storage }

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Slot { SidePanel, MainView, Settings, Menu }

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Manifest {
    pub api_version: u32,
    pub id: String,
    pub name: String,
    pub version: String,
    pub wasm: String,
    pub visual: String,
    pub component: String,
    pub slot: Slot,
    #[serde(default)]
    pub capabilities: Vec<Capability>,
    #[serde(default)]
    pub resources: Vec<String>,
    #[serde(default)]
    pub limits: Limits,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Limits {
    pub memory_mib: usize,
    pub callback_ms: u64,
    pub message_bytes: usize,
    pub storage_bytes: usize,
}

impl Default for Limits {
    fn default() -> Self {
        Self { memory_mib: 64, callback_ms: 100, message_bytes: MAX_MESSAGE_BYTES, storage_bytes: 1024 * 1024 }
    }
}

impl Manifest {
    /// Lee y valida manifiesto y rutas canónicas; no ejecuta código del paquete.
    pub fn load(directory: &Path) -> Result<Self, String> {
        let path = directory.join("plugin.json");
        if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > 16_384 {
            return Err("manifiesto demasiado grande".into());
        }
        let manifest: Self = serde_json::from_slice(&std::fs::read(path).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
        manifest.validate()?;
        for resource in [&manifest.wasm, &manifest.visual].into_iter().chain(manifest.resources.iter()) {
            let path = contained_file(directory, resource)?;
            if std::fs::metadata(path).map_err(|e| e.to_string())?.len() > 64 * 1024 * 1024 {
                return Err("recurso supera 64 MiB".into());
            }
        }
        Ok(manifest)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.api_version != API_VERSION { return Err("versión de API incompatible".into()); }
        if !safe_id(&self.id) || self.name.trim().is_empty() || self.name.len() > 128
            || self.version.is_empty() || self.version.len() > 64 || self.resources.len() > 128 {
            return Err("identidad o recursos de plugin inválidos".into());
        }
        if self.component.is_empty() || self.component.len() > 64
            || !self.component.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
            || !self.component.as_bytes()[0].is_ascii_alphabetic() {
            return Err("nombre de componente Slint inválido".into());
        }
        if !(1..=256).contains(&self.limits.memory_mib) || !(1..=1000).contains(&self.limits.callback_ms)
            || self.limits.message_bytes == 0 || self.limits.message_bytes > MAX_MESSAGE_BYTES
            || self.limits.storage_bytes > 16 * 1024 * 1024 {
            return Err("límites del plugin fuera de rango".into());
        }
        for path in [&self.wasm, &self.visual].into_iter().chain(self.resources.iter()) { relative(path)?; }
        Ok(())
    }
}

pub fn safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
}

fn relative(value: &str) -> Result<(), String> {
    if value.is_empty() || value.len() > 4096 || value.contains('\\') || value.contains('\0')
        || Path::new(value).components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("el recurso debe usar una ruta relativa dentro del paquete".into());
    }
    Ok(())
}

/// Impide escapes por `..`, rutas absolutas o enlaces simbólicos externos.
pub fn contained_file(directory: &Path, resource: &str) -> Result<PathBuf, String> {
    relative(resource)?;
    let root = directory.canonicalize().map_err(|e| e.to_string())?;
    let path = root.join(resource).canonicalize().map_err(|e| e.to_string())?;
    if !path.starts_with(&root) || !path.is_file() { return Err("recurso fuera del paquete".into()); }
    Ok(path)
}

/// Salida declarativa del guest. Las acciones se arbitran siempre en el host.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct View {
    pub title: String,
    pub text: String,
    #[serde(default)]
    pub progress: f32,
}

impl View {
    pub fn decode(text: &str, limit: usize) -> Result<Self, String> {
        if text.len() > limit { return Err("vista del plugin demasiado grande".into()); }
        let view: Self = serde_json::from_str(text).map_err(|e| e.to_string())?;
        if !view.progress.is_finite() || !(0.0..=1.0).contains(&view.progress) {
            return Err("progreso de plugin inválido".into());
        }
        Ok(view)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_path_escapes_and_invalid_limits() {
        for path in ["../secret", "/etc/passwd", "assets/../../secret", r"assets\secret", ""] {
            assert!(relative(path).is_err());
        }
        assert!(relative("assets/icon.svg").is_ok());
        assert!(!safe_id("../../config"));
        assert!(safe_id("animated-metrics"));
        assert!(View::decode(r#"{"title":"a","text":"b","progress":2}"#, 1000).is_err());
        assert!(View::decode(r#"{"title":"a","text":"b","progress":0.4}"#, 1000).is_ok());
    }
}
