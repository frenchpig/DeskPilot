//! SDK Rust del contrato WIT v1. El guest no recibe WASI ni acceso al sistema.
pub mod bindings {
    wit_bindgen::generate!({
        path: "../plugin-api/wit",
        world: "plugin",
        pub_export_macro: true,
    });
}
pub use bindings::{Guest, agent_team, export};

/// Construye una actualización visual con el contrato que valida el host.
pub fn view(title: &str, text: &str, progress: f32) -> String {
    serde_json::json!({"title":title,"text":text,"progress":progress.clamp(0.0, 1.0)}).to_string()
}

/// Propone un mensaje; el host comprueba capacidad y sesión seleccionada.
pub fn send_message(text: &str) -> Result<(), String> {
    agent_team::plugin::host::request_action(&serde_json::json!({"type":"send_message","text":text}).to_string())
}
