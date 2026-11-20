//! Estado y eventos de agentes compartidos por los clientes, sin dependencias gráficas.

pub mod agent;
pub mod ask;
pub mod diff;
pub mod event;
pub mod history;
pub mod insights;
pub mod model;
pub mod robots;
pub mod tool_detail;
pub mod usage;
pub mod wire_time;

/// Ventana inicial hasta que el proveedor informa su capacidad real.
pub const DEFAULT_CONTEXT_WINDOW: u64 = 1_000_000;

#[cfg(test)]
pub(crate) fn fixture(path: &str) -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..").join(path)
}
