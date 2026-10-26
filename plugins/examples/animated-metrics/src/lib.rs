use agent_team_plugin_sdk::{Guest, view};
struct Metrics;
impl Guest for Metrics {
    fn initialize() -> Result<String, String> { Ok(view("Actividad", "Esperando actividad de la sesión", 0.0)) }
    fn on_event(event: String) -> Result<String, String> {
        let event: serde_json::Value = serde_json::from_str(&event).map_err(|e| e.to_string())?;
        let used = event["context_tokens"].as_u64().unwrap_or(0);
        let total = event["context_window"].as_u64().unwrap_or(1).max(1);
        Ok(view("Contexto", &format!("{used} / {total} tokens"), (used as f32 / total as f32).clamp(0.0, 1.0)))
    }
    fn on_action(_: String) -> Result<String, String> { Self::initialize() }
}
agent_team_plugin_sdk::export!(Metrics with_types_in agent_team_plugin_sdk::bindings);
