//! Espejos de tipos de `agent-team-core` con la misma forma serde, solo para generar TypeScript.
//!
//! `agent-team-core` no depende de ts-rs; estos tipos replican su representación JSON y los
//! tests comprueban que sigue coincidiendo, de modo que un cambio en core rompa aquí y no en la UI.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Espejo de `agent_team_core::agent::BackendKind` (alias `AgentKind`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(rename = "AgentKind")]
pub enum AgentKind {
    Claude,
    Codex,
    Cursor,
}

/// Espejo de `agent_team_core::model::Kind`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(rename = "ToolKind")]
pub enum Kind {
    Search,
    Edit,
    Shell,
    Spawn,
    Web,
    Other,
}

/// Espejo de `agent_team_core::model::ToolStatus`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub enum ToolStatus {
    Running,
    Done,
    Failed,
}

/// Espejo de `agent_team_core::model::ChatItem`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub enum ChatItem {
    User(String),
    Assistant(String),
    Tool { id: String, name: String, label: String, kind: Kind, status: ToolStatus, detail: String },
    Note(String),
    Error(String),
    Thinking(String),
}

/// Espejo de `agent_team_core::tool_detail::ToolDetail`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ToolDetail {
    pub id: String,
    pub name: String,
    pub input: String,
    pub output: String,
    pub input_bytes: u64,
    pub output_bytes: u64,
    pub truncated: bool,
}

/// Espejo de `agent_team_core::agent::AgentCfg`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize, TS)]
#[serde(default)]
pub struct AgentCfg {
    pub bin: String,
    pub model: String,
    pub permission_mode: String,
    pub mode_cycle: Vec<String>,
    pub model_cycle: Vec<String>,
    pub sandbox: String,
    pub collaboration_mode: String,
    pub reasoning_effort: String,
    pub plan_prompt: bool,
    pub extra_args: Vec<String>,
    pub relay_at_tokens: Option<u64>,
    pub relay_max_chain: Option<u32>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_team_core::agent::{AgentCfg as Core, BackendKind};
    use agent_team_core::model::{ChatItem as CoreItem, Kind as CoreKind, ToolStatus as CoreStatus};

    fn same<A: Serialize, B: Serialize + for<'de> Deserialize<'de>>(core: &A) -> B {
        let json = serde_json::to_value(core).unwrap();
        let mirror: B = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(serde_json::to_value(&mirror).unwrap(), json, "el espejo no reproduce el JSON de core");
        mirror
    }

    #[test]
    fn los_espejos_reproducen_el_json_de_core() {
        for kind in BackendKind::ALL {
            same::<_, AgentKind>(&kind);
        }
        for item in [
            CoreItem::User("hola".into()),
            CoreItem::Assistant("respuesta".into()),
            CoreItem::Note("nota".into()),
            CoreItem::Error("fallo".into()),
            CoreItem::Thinking("razono".into()),
            CoreItem::Tool {
                id: "t1".into(), name: "Bash".into(), label: "ls".into(), kind: CoreKind::Shell,
                status: CoreStatus::Failed, detail: "salida".into(),
            },
        ] {
            same::<_, ChatItem>(&item);
        }
        let detail = agent_team_core::tool_detail::ToolDetail {
            id: "t1".into(), name: "Bash".into(), input: "{}".into(), output: "ok".into(),
            input_bytes: 2, output_bytes: 2, truncated: true,
        };
        same::<_, ToolDetail>(&detail);
        same::<_, AgentCfg>(&Core::cursor());
    }
}
