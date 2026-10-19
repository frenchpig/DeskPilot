//! Equipos multi-proyecto: definición, roster para prompts y envoltorio de mensajes.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::backend::BackendKind;
use crate::store::{StoreError, load_toml, save_toml};

const TEAMS_FILE: &str = "teams.toml";
/// Entradas recientes del log A2A en la caja EQUIPO.
pub const TEAM_LOG_MAX: usize = 40;

/// Vista de un miembro para la caja `team` del panel.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TeamMemberLine {
    pub label: String,
    pub tab_key: String,
    pub busy: bool,
    /// Texto de la fase en curso del plan local, si hay.
    pub phase: Option<String>,
}

/// Datos del equipo activo para la UI.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TeamPanelView {
    pub team_id: String,
    pub team_name: String,
    pub mission_id: Option<String>,
    pub members: Vec<TeamMemberLine>,
    pub log: Vec<String>,
    /// Línea corta para la cabecera AGENT.
    pub header_hint: String,
}

/// Un miembro del equipo (un proyecto + agente).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TeamMember {
    pub label: String,
    pub path: String,
    /// `claude`, `codex` o `cursor`; vacío = claude.
    #[serde(default)]
    pub backend: String,
    /// Nombre corto para MCP y mensajes A2A; vacío = `label`.
    #[serde(default)]
    pub alias: String,
}

impl TeamMember {
    /// Backend parseado.
    pub fn kind(&self) -> BackendKind {
        BackendKind::parse(if self.backend.is_empty() { "claude" } else { &self.backend })
    }

    /// Alias efectivo.
    pub fn alias(&self) -> &str {
        if self.alias.is_empty() { &self.label } else { &self.alias }
    }
}

/// Equipo nombrado de varios proyectos.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Team {
    pub id: String,
    pub name: String,
    #[serde(default, rename = "member", alias = "members")]
    pub members: Vec<TeamMember>,
}

/// Colección persistida en `teams.toml`.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Teams {
    #[serde(default, rename = "team")]
    pub teams: Vec<Team>,
}

impl Teams {
    /// Carga `teams.toml` desde `dir`; si no existe devuelve vacío.
    pub fn load(dir: &Path) -> Result<Self, StoreError> {
        load_toml(&dir.join(TEAMS_FILE))
    }

    /// Guarda en `teams.toml`.
    pub fn save(&self, dir: &Path) -> Result<(), StoreError> {
        save_toml(&dir.join(TEAMS_FILE), self)
    }

    /// Busca un equipo por id.
    pub fn find(&self, id: &str) -> Option<&Team> {
        self.teams.iter().find(|t| t.id == id)
    }
}

/// Clave estable de pestaña para MCP (`tab:0`).
pub fn session_key(index: usize) -> String {
    format!("tab:{index}")
}

/// Parsea `tab:N`.
pub fn parse_session_key(key: &str) -> Option<usize> {
    key.strip_prefix("tab:")?.parse().ok()
}

/// Texto de roster para el prompt de equipo.
pub fn roster_markdown(team: &Team, session_keys: &[(usize, &str)]) -> String {
    let mut lines = vec![format!("## Equipo «{}» ({})", team.name, team.id)];
    for m in &team.members {
        let key = session_keys.iter().find(|(_, cwd)| *cwd == m.path).map(|(i, _)| session_key(*i)).unwrap_or_else(|| "(sin pestaña)".to_string());
        lines.push(format!("- **{}** (`{}`) · {} · pestaña `{}`", m.label, m.alias(), m.path, key));
    }
    lines.push(String::new());
    lines.push("Sos dueño de tu proyecto. Coordiná con los pares: `ask_agent` para leer otro repo; `send_to_session` para pedir trabajo en la pestaña del par (con permisos normales allí). No encadenes `ask_agent` en bucle.".into());
    lines.join("\n")
}

const TEAM_PREFIX: &str = "<!-- agent-team";

/// Genera un id de misión corto (segundos + pid).
pub fn new_mission_id() -> String {
    format!("m{}-{}", crate::store::now_secs(), std::process::id())
}

/// Envuelve el mensaje del usuario para un envío de equipo.
pub fn wrap_team_message(mission_id: &str, from_key: &str, roster: &str, user_text: &str) -> String {
    format!(
        "{TEAM_PREFIX} mission_id={mission_id} from={from_key} -->\n{roster}\n\n---\n\n{user_text}"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::MODULES;
    #[test]
    fn accepts_documented_members_and_legacy_member() {
        for spelling in ["member", "members"] {
            let input = format!("[[team]]\nid='x'\nname='X'\n[[team.{spelling}]]\nlabel='A'\npath='/tmp'\nbackend='codex'\n");
            let teams: Teams = toml::from_str(&input).unwrap();
            assert_eq!(teams.teams[0].members.len(), 1);
            assert_eq!(teams.teams[0].members[0].kind(), BackendKind::Codex);
        }
    }

    #[test]
    fn parsea_session_key() {
        assert_eq!(parse_session_key("tab:3"), Some(3));
        assert_eq!(parse_session_key("x"), None);
    }

    #[test]
    fn modules_incluye_team() {
        assert!(MODULES.contains(&"team"));
    }
}
