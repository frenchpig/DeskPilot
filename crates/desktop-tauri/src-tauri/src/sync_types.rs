//! Mensajes del canal único de sincronización. La forma coincide con el contrato de la UI
//! (`ui/src/lib/ipc/types.ts`): etiqueta adyacente `{type, data}` en `snake_case`.

use agent_team_protocol::{HistoryPage, Interaction, SessionSummary};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::service_notice::{ServiceHealth, ServiceNotice};
use crate::transport::LinkState;

/// Estado de la conexión tal como lo muestra la barra de estado.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ConnState {
    Connecting,
    Connected,
    /// Conectado a un servicio sin alguna de las `FEATURES` que el escritorio aprovecha.
    Degraded,
    Reconnecting,
    Offline,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ConnectionStatus {
    pub state: ConnState,
    /// `unix` (socket local) o `wsl` (puente por stdio).
    pub transport: String,
    /// `FEATURES` anunciadas por el servicio.
    pub features: Vec<String>,
    pub latency_ms: Option<u64>,
    /// Reintento en curso (0 si no hay).
    pub attempt: u32,
    pub message: Option<String>,
}

/// `unix` para etiquetas `unix:...`, `native` para el sidecar de Windows (`native:...`); cualquier
/// otro medio es un puente por WSL (`wsl`).
pub fn transport_kind(label: &str) -> &'static str {
    if label.starts_with("unix:") {
        "unix"
    } else if label.starts_with("native:") {
        "native"
    } else {
        "wsl"
    }
}

impl ConnectionStatus {
    /// Traduce el estado del supervisor al contrato de la UI.
    ///
    /// @param label etiqueta del transporte actual.
    /// @param latency_ms p50 reciente de las lecturas, si hay muestras.
    pub fn from_link(link: &LinkState, label: &str, latency_ms: Option<u64>) -> Self {
        let transport = transport_kind(label).to_owned();
        match link {
            LinkState::Connected { info, missing } => Self {
                state: if missing.is_empty() { ConnState::Connected } else { ConnState::Degraded },
                transport,
                features: info.features.clone(),
                latency_ms,
                attempt: 0,
                message: (!missing.is_empty()).then(|| format!("servicio sin: {}", missing.join(", "))),
            },
            LinkState::Reconnecting { attempt, reason, .. } => Self {
                state: if *attempt == 0 { ConnState::Connecting } else { ConnState::Reconnecting },
                transport,
                features: Vec::new(),
                latency_ms: None,
                attempt: *attempt,
                message: Some(reason.clone()),
            },
            LinkState::Down { attempt, reason } => Self {
                state: ConnState::Offline,
                transport,
                features: Vec::new(),
                latency_ms: None,
                attempt: *attempt,
                message: Some(reason.clone()),
            },
        }
    }
}

/// Respuesta de `sessions_snapshot` (incremental o completa). Con un servicio sin `snapshot_delta_v1`
/// el núcleo sintetiza `history_rev`, `history_instance` (`legacy`) y `panels_rev`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct SnapshotDelta {
    /// `false`: el cliente reemplaza su copia del historial.
    pub delta: bool,
    pub history_rev: u64,
    /// Primer índice visible del transcript; cambia con `/clear`.
    pub history_epoch: u64,
    /// Identifica la ejecución del servicio.
    pub history_instance: String,
    pub summary: SessionSummary,
    pub history: HistoryPage,
    pub interactions: Vec<Interaction>,
    pub model: String,
    pub permission_mode: String,
    pub collaboration_mode: String,
    pub streaming: String,
    pub thinking: String,
    pub panels_rev: String,
    /// Solo viaja si cambió respecto del `panels_rev` conocido.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub panels: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct DeltaMsg {
    pub session: String,
    pub snapshot: SnapshotDelta,
}

/// Paneles de una sesión; el núcleo los entrega dentro de `SnapshotDelta.panels`, este mensaje queda
/// disponible para actualizaciones solo de paneles.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct PanelsMsg {
    pub session: String,
    pub panels: Value,
    pub panels_rev: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct ResyncMsg {
    /// `None`: toda la caché.
    pub session: Option<String>,
    pub reason: String,
}

/// Estado de error persistente de la sesión visible: el servicio la rechaza una y otra vez.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct SessionErrorMsg {
    pub session: String,
    /// Motivo breve; `None` indica que la sesión se recuperó y el error ya no aplica.
    pub message: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct MissionSummary {
    pub id: String,
    pub title: String,
    /// `planning`, `executing`, `paused`, `done` o `failed`.
    pub state: String,
    pub updated_at: u64,
}

/// Tablero de misiones. `missions` es el contrato mínimo de la UI; el resto es el detalle del
/// servicio para la vista de misiones.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
pub struct MissionBoard {
    pub revision: u64,
    pub missions: Vec<MissionSummary>,
    pub activity: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub overview: Option<Vec<Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub mission: Option<Value>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub mission_unchanged: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub pending: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub active: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub live: Option<Value>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// Estado de misión del contrato de la UI a partir de la etapa del servicio.
pub fn mission_state(stage: &str, paused: bool, canceled: bool) -> &'static str {
    if canceled {
        "failed"
    } else if paused {
        "paused"
    } else {
        match stage {
            "done" => "done",
            "executing" | "reviewing" => "executing",
            _ => "planning",
        }
    }
}

impl MissionBoard {
    /// Convierte la respuesta de `mission_board` del servicio.
    pub fn from_service(value: &Value) -> Self {
        let overview: Vec<Value> = value["overview"].as_array().cloned().unwrap_or_default();
        let missions = overview
            .iter()
            .map(|m| MissionSummary {
                id: m["id"].as_str().unwrap_or_default().to_owned(),
                title: m["objective"].as_str().unwrap_or_default().to_owned(),
                state: mission_state(m["stage"].as_str().unwrap_or_default(), m["paused"] == true, m["canceled"] == true).to_owned(),
                updated_at: m["updated_at"].as_u64().unwrap_or_default(),
            })
            .collect();
        let optional = |key: &str| value.get(key).filter(|v| !v.is_null()).cloned();
        Self {
            revision: value["revision"].as_u64().unwrap_or_default(),
            activity: value["activity"].as_u64().unwrap_or_default(),
            missions,
            overview: Some(overview),
            mission: optional("mission"),
            mission_unchanged: value["mission_unchanged"] == true,
            pending: optional("pending"),
            active: optional("active"),
            live: optional("live"),
        }
    }
}

/// Mensaje del único canal hacia Svelte.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "type", content = "data", rename_all = "snake_case")]
pub enum SyncMsg {
    Status(ConnectionStatus),
    /// Lista completa de sesiones (la UI reemplaza la suya).
    Sessions(Vec<SessionSummary>),
    Delta(DeltaMsg),
    Panels(PanelsMsg),
    Missions(MissionBoard),
    Resync(ResyncMsg),
    /// La sesión visible falla de forma persistente (o se recuperó, con `message: None`).
    SessionError(SessionErrorMsg),
    /// Fase del reinicio gracioso del servicio; solo se emite con un servicio que anuncia `drain_v1`.
    Service(ServiceNotice),
    /// Salud del servicio (modo seguro, degradado o fallo persistente); solo se emite cuando cambia.
    Health(ServiceHealth),
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transport::LinkInfo;
    use serde_json::json;

    fn info(features: &[&str]) -> LinkInfo {
        LinkInfo { max_inflight: 16, features: features.iter().map(|f| (*f).to_owned()).collect(), started: false, transport: "x".into(), local: vec![], max_request: 1 }
    }

    #[test]
    fn el_estado_del_enlace_se_traduce_al_contrato_de_la_ui() {
        let full = LinkState::Connected { info: info(&["a"]), missing: vec![] };
        let status = ConnectionStatus::from_link(&full, "unix:/s", Some(3));
        assert_eq!((status.state, status.transport.as_str(), status.latency_ms), (ConnState::Connected, "unix", Some(3)));
        let degraded = LinkState::Connected { info: info(&[]), missing: vec!["snapshot_delta_v1".into()] };
        let status = ConnectionStatus::from_link(&degraded, "wsl:Ubuntu", None);
        assert_eq!((status.state, status.transport.as_str()), (ConnState::Degraded, "wsl"));
        assert!(status.message.unwrap().contains("snapshot_delta_v1"));
        let starting = LinkState::Reconnecting { attempt: 0, retry_in_ms: 0, reason: "iniciando".into() };
        assert_eq!(ConnectionStatus::from_link(&starting, "wsl:x", None).state, ConnState::Connecting);
        assert_eq!(transport_kind(r"native:C:\DeskPilot\agent-team-claude.exe"), "native");
        let retry = LinkState::Reconnecting { attempt: 2, retry_in_ms: 500, reason: "x".into() };
        assert_eq!(ConnectionStatus::from_link(&retry, "wsl:x", None).attempt, 2);
        assert_eq!(ConnectionStatus::from_link(&LinkState::Down { attempt: 6, reason: "x".into() }, "bridge:x", None).state, ConnState::Offline);
    }

    #[test]
    fn el_tablero_se_proyecta_al_resumen_de_la_ui() {
        let board = MissionBoard::from_service(&json!({
            "revision": 4, "activity": 9,
            "overview": [
                {"id": "a", "objective": "Hacer", "stage": "executing", "paused": false, "canceled": false, "updated_at": 7},
                {"id": "b", "objective": "Pausa", "stage": "planning", "paused": true, "canceled": false, "updated_at": 8},
                {"id": "c", "objective": "Fin", "stage": "done", "paused": false, "canceled": false, "updated_at": 9},
                {"id": "d", "objective": "Cancelada", "stage": "approval", "paused": false, "canceled": true, "updated_at": 1},
                {"id": "e", "objective": "Plan", "stage": "routing", "paused": false, "canceled": false, "updated_at": 2},
            ],
            "mission_unchanged": true, "pending": [1],
        }));
        let states: Vec<_> = board.missions.iter().map(|m| m.state.as_str()).collect();
        assert_eq!(states, ["executing", "paused", "done", "failed", "planning"]);
        assert_eq!((board.revision, board.activity, board.missions[0].title.as_str(), board.missions[0].updated_at), (4, 9, "Hacer", 7));
        assert!(board.mission_unchanged && board.pending.is_some() && board.mission.is_none());
        let json = serde_json::to_value(&board).unwrap();
        assert!(json.get("mission").is_none() && json.get("live").is_none(), "los opcionales se omiten");
    }

    #[test]
    fn la_etiqueta_es_adyacente_y_snake_case() {
        let msg = SyncMsg::Resync(ResyncMsg { session: None, reason: "x".into() });
        let json = serde_json::to_value(&msg).unwrap();
        assert_eq!(json, json!({"type": "resync", "data": {"session": null, "reason": "x"}}));
        assert_eq!(serde_json::from_value::<SyncMsg>(json).unwrap(), msg);
        let status = serde_json::to_value(SyncMsg::Status(ConnectionStatus::from_link(&LinkState::Down { attempt: 6, reason: "x".into() }, "unix:/s", None))).unwrap();
        assert_eq!((status["type"].as_str(), status["data"]["state"].as_str()), (Some("status"), Some("offline")));
        assert_eq!(serde_json::to_value(SyncMsg::Sessions(vec![])).unwrap(), json!({"type": "sessions", "data": []}));
    }
}
