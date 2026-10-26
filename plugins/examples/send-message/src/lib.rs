use agent_team_plugin_sdk::{Guest, view};
struct MessageAction;
impl Guest for MessageAction {
    fn initialize() -> Result<String, String> { Ok(view("Revisar cambios", "Solicita una revisión en la sesión seleccionada.", 0.0)) }
    fn on_event(_: String) -> Result<String, String> { Self::initialize() }
    fn on_action(_: String) -> Result<String, String> {
        agent_team_plugin_sdk::send_message("Revisa los cambios actuales y señala errores o riesgos con evidencia.")?;
        Ok(view("Revisión preparada", "La interfaz tramitará el mensaje y mostrará cualquier error de envío.", 1.0))
    }
}
agent_team_plugin_sdk::export!(MessageAction with_types_in agent_team_plugin_sdk::bindings);
