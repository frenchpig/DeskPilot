//! Contrato de sesiones compartidas. No contiene estado de ventanas ni tipos de UI.

pub mod bridge;
pub mod journal;
/// Recibos durables del servicio (permisos Unix 0600): el cliente de escritorio en Windows no los usa.
#[cfg(unix)]
pub mod receipts;
/// Espejos de los tipos de `agent-team-core` solo para generar TypeScript (feature `ts`).
#[cfg(feature = "ts")]
pub mod ts_mirror;

use agent_team_core::model::ChatItem;
use serde::{Deserialize, Serialize};

pub const VERSION: u32 = 1;
pub const FEATURE: &str = "shared_sessions_v1";
pub const MAX_MESSAGE_BYTES: usize = 1024 * 1024;
pub const MAX_PAGE_SIZE: usize = 200;

/// Identificador opaco estable; no contiene índices de pestañas ni rutas.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(transparent)]
pub struct SessionId(pub String);

pub use agent_team_core::agent::BackendKind as AgentKind;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct AgentCapabilities {
    pub compact: bool,
    pub permissions: bool,
    pub questions: bool,
    pub images: bool,
    pub model_selection: bool,
    pub collaboration_mode: bool,
    pub accepts_while_busy: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum SessionStatus {
    Starting,
    Idle,
    Busy,
    Waiting,
    Interrupted,
    Ended,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SessionSummary {
    pub id: SessionId,
    pub label: String,
    pub project: String,
    pub cwd: String,
    #[cfg_attr(feature = "ts", ts(as = "ts_mirror::AgentKind"))]
    pub agent: AgentKind,
    pub status: SessionStatus,
    // Subagentes que siguen trabajando; el turno principal puede haber terminado ya.
    #[serde(default)]
    pub active_agents: u32,
    pub revision: u64,
    pub capabilities: AgentCapabilities,
    /// Por qué terminó el proceso del agente; solo con `Interrupted` o `Ended`.
    #[serde(default)]
    pub end_reason: Option<EndReason>,
    /// Detalle legible del fin: código o señal y la última línea de stderr.
    #[serde(default)]
    pub end_detail: Option<String>,
    /// Epoch en ms desde el que una sesión `Busy` no da señales; `None` si responde.
    #[serde(default)]
    pub silent_since: Option<u64>,
    /// Relevo automático de sesión; `None` si el agente no lo usa (p. ej. Claude, que compacta solo).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub relay: Option<RelayInfo>,
}

/// Fase del relevo automático de una sesión.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum RelayState {
    /// Vigilando el contexto; todavía no se alcanzó el umbral.
    Idle,
    /// Umbral alcanzado: en gracia hasta `deadline`, cancelable.
    Armed,
    /// El agente redacta el traspaso o arranca la sesión nueva.
    Handoff,
    /// El relevo se completó: la sesión nueva está en `to`.
    Done,
    /// El relevo falló; la sesión sigue intacta y sin relevo automático.
    Failed,
}

/// Estado del relevo de una sesión y su enlace con las sesiones que la preceden o suceden.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RelayInfo {
    pub state: RelayState,
    /// Umbral configurado en tokens de contexto.
    pub at_tokens: u64,
    /// Epoch en ms en que acaba la gracia y empieza el traspaso; solo con `Armed`.
    #[serde(default)]
    pub deadline: Option<u64>,
    /// Relevos encadenados hasta esta sesión (0 = sesión original).
    #[serde(default)]
    pub chain: u32,
    /// Sesión de la que viene esta.
    #[serde(default)]
    pub from: Option<SessionId>,
    /// Sesión que la sucedió.
    #[serde(default)]
    pub to: Option<SessionId>,
    /// Motivo legible del fallo; solo con `Failed`.
    #[serde(default)]
    pub reason: Option<String>,
}

/// Causa del fin del proceso del agente. Solo `AgentCrash` y `ResumeFailed` son fallos reales.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum EndReason {
    /// El agente salió con código 0.
    AgentExitOk,
    /// El agente salió con código distinto de 0 o por una señal que no envió el servicio.
    AgentCrash,
    /// El servicio se apagó de forma ordenada (cierre de la app, SIGTERM/SIGHUP, apagado del equipo).
    ServiceShutdown,
    /// El servicio se reinició por actualización (drenaje).
    ServiceRestart,
    /// El equipo se suspendió y el agente no sobrevivió.
    SystemSuspend,
    /// El usuario interrumpió el turno.
    UserInterrupt,
    /// El usuario terminó la sesión.
    UserClosed,
    /// La reanudación automática falló.
    ResumeFailed,
    /// El servicio durmió la sesión tras un rato ociosa para liberar memoria; se reanuda sola al escribirle.
    /// No es un fin ni un fallo.
    Hibernated,
    /// El servicio murió sin dejar constancia (caída, kill -9) o el dato es de una versión anterior.
    /// También recoge los motivos que este cliente aún no conoce (variantes futuras).
    #[serde(other)]
    Unknown,
}

impl EndReason {
    /// Indica si el fin es un fallo que merece aviso de error.
    pub fn is_failure(self) -> bool {
        matches!(self, Self::AgentCrash | Self::ResumeFailed)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ChatEntry {
    pub sequence: u64,
    #[cfg_attr(feature = "ts", ts(as = "ts_mirror::ChatItem"))]
    pub item: ChatItem,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct HistoryPage {
    pub entries: Vec<ChatEntry>,
    pub next_before: Option<u64>,
}

/// La pregunta o permiso se resuelve por ID y revisión, nunca por posición visual.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Interaction {
    pub id: String,
    pub revision: u64,
    pub kind: InteractionKind,
    pub payload: serde_json::Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum InteractionKind {
    Permission,
    Question,
    Plan,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct SessionSnapshot {
    pub summary: SessionSummary,
    pub history: HistoryPage,
    pub interactions: Vec<Interaction>,
    pub model: String,
    pub permission_mode: String,
    pub collaboration_mode: String,
    #[serde(default)]
    pub streaming: String,
    #[serde(default)]
    pub thinking: String,
    /// Datos de paneles; el cliente decide disposición, desplazamiento y selección.
    #[serde(default)]
    pub panels: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Cursor {
    /// Cambia al reiniciar el servicio: evita aceptar secuencias de otra ejecución.
    pub instance: String,
    pub sequence: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", content = "data", rename_all = "snake_case")]
pub enum SessionEvent {
    Upsert(SessionSummary),
    Chat { session: SessionId, revision: u64, entry: ChatEntry },
    Interaction { session: SessionId, interaction: Interaction },
    Resolved { session: SessionId, interaction_id: String, revision: u64 },
    Removed { session: SessionId },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct EventEnvelope {
    pub cursor: Cursor,
    pub event: SessionEvent,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", content = "data", rename_all = "snake_case")]
pub enum InteractionReply {
    Allow { updates: Vec<serde_json::Value> },
    Deny { reason: String },
    Answers { answers: serde_json::Value },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(tag = "type", content = "data", rename_all = "snake_case")]
pub enum Command {
    Create {
        #[cfg_attr(feature = "ts", ts(as = "ts_mirror::AgentKind"))]
        agent: AgentKind, cwd: String, config: Option<String>, resume: Option<String>,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(as = "Option<ts_mirror::AgentCfg>"))]
        options: Option<agent_team_core::agent::AgentCfg>,
    },
    Rename { session: SessionId, label: String },
    Send { session: SessionId, text: String, attachments: Vec<String> },
    Interrupt { session: SessionId },
    Restart { session: SessionId },
    Finish { session: SessionId },
    Delete { session: SessionId, confirmation: String },
    Resolve { session: SessionId, interaction_id: String, expected_revision: u64, reply: InteractionReply },
    SetModel { session: SessionId, model: String },
    SetPermissionMode { session: SessionId, mode: String },
    SetCollaborationMode { session: SessionId, mode: String },
    /// Compacta el contexto. `instructions` orienta el resumen (Claude las pasa a `/compact`; Codex las ignora).
    Compact {
        session: SessionId,
        #[serde(default)]
        #[cfg_attr(feature = "ts", ts(optional))]
        instructions: Option<String>,
    },
    /// Releva la sesión ahora, sin esperar al umbral: traspaso a una sesión nueva con el mismo agente.
    Relay { session: SessionId },
    /// Cancela el relevo armado (en gracia) de la sesión.
    RelayCancel { session: SessionId },
    LoadPlan { session: SessionId, path: String },
    ImplementPlan { session: SessionId, expected_revision: u64 },
    PauseQueue { session: SessionId },
    ResumeQueue { session: SessionId },
    DiscardQueued { session: SessionId, entry: String },
    EditQueued { session: SessionId, entry: String, text: String },
    MoveQueued { session: SessionId, entry: String, before: Option<String> },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Request {
    pub version: u32,
    /// Se conserva al reintentar; identifica el resultado aun tras desconexión.
    pub request_id: String,
    pub command: Command,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    InvalidRequest,
    IncompatibleVersion,
    NotFound,
    Conflict,
    Unsupported,
    Unavailable,
    OutcomeUnknown,
    /// La respuesta serializada supera el tope del servicio; no es reintentable.
    TooLarge,
    /// Hay demasiado trabajo en curso de este tipo; reintentar más tarde (no es un conflicto de estado).
    Busy,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct ProtocolError {
    pub code: ErrorCode,
    pub message: String,
    /// Espera sugerida antes de reintentar (servicio saturado o en modo degradado).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub retry_after_ms: Option<u64>,
}

impl ProtocolError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self { code, message: message.into(), retry_after_ms: None }
    }

    /// Añade la espera sugerida antes de reintentar.
    pub fn with_retry_after(mut self, retry_after_ms: u64) -> Self {
        self.retry_after_ms = Some(retry_after_ms);
        self
    }
}

impl std::fmt::Display for ProtocolError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ProtocolError {}

impl Request {
    /// Decodifica una petición acotada y valida campos antes de cualquier efecto.
    ///
    /// Devuelve `InvalidRequest` para JSON/campos inválidos e `IncompatibleVersion`
    /// si el emisor usa otra versión. No accede al sistema de archivos.
    pub fn decode(bytes: &[u8]) -> Result<Self, ProtocolError> {
        if bytes.len() > MAX_MESSAGE_BYTES {
            return Err(invalid("petición demasiado grande"));
        }
        let request: Self = serde_json::from_slice(bytes).map_err(|e| invalid(e.to_string()))?;
        if request.version != VERSION {
            return Err(ProtocolError::new(ErrorCode::IncompatibleVersion, "protocolo de sesiones incompatible"));
        }
        required(&request.request_id, "request_id", 128)?;
        request.command.validate()?;
        Ok(request)
    }
}

impl Command {
    /// Valida datos de entrada; las capacidades y revisiones se comprueban en el servicio.
    pub fn validate(&self) -> Result<(), ProtocolError> {
        match self {
            Self::Create { cwd, config, resume, .. } => {
                required(cwd, "cwd", 4096)?;
                if let Some(path) = config { required(path, "config", 4096)?; }
                if let Some(id) = resume { required(id, "resume", 512)?; }
            }
            Self::Rename { session, label } => {
                session.validate()?;
                required(label, "label", 256)?;
            }
            Self::LoadPlan { session, path } => {
                session.validate()?;
                required(path, "path", 4096)?;
            }
            Self::DiscardQueued { session, entry } | Self::MoveQueued { session, entry, .. } => {
                session.validate()?;
                required(entry, "entry", 128)?;
                if let Self::MoveQueued { before: Some(before), .. } = self { required(before, "before", 128)?; }
            }
            Self::EditQueued { session, entry, text } => {
                session.validate()?;
                required(entry, "entry", 128)?;
                if text.len() > MAX_MESSAGE_BYTES || text.contains('\0') { return Err(invalid("mensaje fuera de límites")); }
            }
            Self::Delete { session, confirmation } => {
                session.validate()?;
                if confirmation != &session.0 { return Err(invalid("confirma el identificador de la conversación que quieres eliminar")); }
            }
            Self::Send { session, text, attachments } => {
                session.validate()?;
                if text.trim().is_empty() && attachments.is_empty() {
                    return Err(invalid("el mensaje está vacío"));
                }
                if text.len() > MAX_MESSAGE_BYTES || text.contains('\0') || attachments.len() > 32 {
                    return Err(invalid("mensaje o adjuntos fuera de límites"));
                }
                for id in attachments { required(id, "attachment", 128)?; }
            }
            Self::Resolve { session, interaction_id, .. } => {
                session.validate()?;
                required(interaction_id, "interaction_id", 512)?;
            }
            Self::SetModel { session, model } => {
                session.validate()?;
                required(model, "model", 256)?;
            }
            Self::SetPermissionMode { session, mode } | Self::SetCollaborationMode { session, mode } => {
                session.validate()?;
                required(mode, "mode", 128)?;
            }
            Self::Compact { session, instructions } => {
                session.validate()?;
                if instructions.as_deref().is_some_and(|text| text.len() > MAX_COMPACT_INSTRUCTIONS_BYTES || text.contains('\0')) {
                    return Err(invalid("instructions demasiado largas o inválidas"));
                }
            }
            Self::Interrupt { session } | Self::Restart { session } |
            Self::Finish { session } |
            Self::PauseQueue { session } | Self::ResumeQueue { session } |
            Self::Relay { session } | Self::RelayCancel { session } |
            Self::ImplementPlan { session, .. } => session.validate()?,
        }
        Ok(())
    }
}

impl SessionId {
    fn validate(&self) -> Result<(), ProtocolError> {
        required(&self.0, "session_id", 128)
    }
}

fn invalid(message: impl Into<String>) -> ProtocolError {
    ProtocolError::new(ErrorCode::InvalidRequest, message)
}

/// Bytes máximos de las instrucciones de `Compact` que acepta el protocolo.
pub const MAX_COMPACT_INSTRUCTIONS_BYTES: usize = 2000;
/// Caracteres máximos de las instrucciones tras sanearlas.
pub const COMPACT_INSTRUCTIONS_CHARS: usize = 500;

/// Sanea las instrucciones de compactación para incrustarlas en `/compact`.
///
/// Los caracteres de control (saltos de línea incluidos) y los espacios repetidos pasan a un solo
/// espacio, se recorta a `COMPACT_INSTRUCTIONS_CHARS` caracteres y lo vacío da `None`.
///
/// @param raw instrucciones tal como llegan.
/// @returns el texto en una línea, o `None` si no queda nada.
pub fn sanitize_compact_instructions(raw: Option<&str>) -> Option<String> {
    let cleaned: String = raw?.chars().map(|c| if c.is_control() { ' ' } else { c }).collect::<String>()
        .split_whitespace().collect::<Vec<_>>().join(" ");
    let text: String = cleaned.chars().take(COMPACT_INSTRUCTIONS_CHARS).collect();
    let text = text.trim_end().to_string();
    (!text.is_empty()).then_some(text)
}

/// Mensaje que pide a Claude compactar el contexto, con las instrucciones saneadas si las hay.
///
/// @param raw instrucciones tal como llegan.
/// @returns `/compact` o `/compact <instrucciones en una línea>`.
pub fn compact_prompt(raw: Option<&str>) -> String {
    match sanitize_compact_instructions(raw) {
        Some(text) => format!("/compact {text}"),
        None => "/compact".into(),
    }
}

fn required(value: &str, field: &str, limit: usize) -> Result<(), ProtocolError> {
    if value.trim().is_empty() || value.len() > limit || value.contains('\0') {
        return Err(invalid(format!("{field} vacío, inválido o demasiado largo")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(command: Command) -> Request {
        Request { version: VERSION, request_id: "unique-request".into(), command }
    }

    #[test]
    fn codifica_un_mensaje_y_rechaza_entradas_invalidas() {
        let good = request(Command::Send { session: SessionId("session".into()), text: "hola 👋".into(), attachments: vec![] });
        assert_eq!(Request::decode(&serde_json::to_vec(&good).unwrap()).unwrap(), good);
        let empty = request(Command::Send { session: SessionId("session".into()), text: " ".into(), attachments: vec![] });
        assert_eq!(Request::decode(&serde_json::to_vec(&empty).unwrap()).unwrap_err().code, ErrorCode::InvalidRequest);
        assert!(Request::decode(&vec![b' '; MAX_MESSAGE_BYTES + 1]).is_err());
        assert!(Request::decode(b"{").is_err());
    }

    #[test]
    fn no_acepta_version_incompatible_ni_identificador_vacio() {
        let mut r = request(Command::Finish { session: SessionId("session".into()) });
        r.version += 1;
        assert_eq!(Request::decode(&serde_json::to_vec(&r).unwrap()).unwrap_err().code, ErrorCode::IncompatibleVersion);
        r.version = VERSION;
        r.request_id.clear();
        assert_eq!(Request::decode(&serde_json::to_vec(&r).unwrap()).unwrap_err().code, ErrorCode::InvalidRequest);
    }

    #[test]
    fn compact_acepta_instrucciones_opcionales_y_las_valida() {
        let session = SessionId("session".into());
        let old = br#"{"version":1,"request_id":"unique-request","command":{"type":"compact","data":{"session":"session"}}}"#;
        let decoded = Request::decode(old).unwrap();
        assert_eq!(decoded.command, Command::Compact { session: session.clone(), instructions: None }, "un cliente anterior no las envía");
        let with = request(Command::Compact { session: session.clone(), instructions: Some("centrate en los tests".into()) });
        assert_eq!(Request::decode(&serde_json::to_vec(&with).unwrap()).unwrap(), with);
        let long = request(Command::Compact { session, instructions: Some("x".repeat(MAX_COMPACT_INSTRUCTIONS_BYTES + 1)) });
        assert_eq!(Request::decode(&serde_json::to_vec(&long).unwrap()).unwrap_err().code, ErrorCode::InvalidRequest);
    }

    #[test]
    fn relay_y_relay_cancel_se_codifican_y_validan_la_sesion() {
        let session = SessionId("session".into());
        for command in [Command::Relay { session: session.clone() }, Command::RelayCancel { session: session.clone() }] {
            let req = request(command);
            assert_eq!(Request::decode(&serde_json::to_vec(&req).unwrap()).unwrap(), req);
        }
        let wire = br#"{"version":1,"request_id":"unique-request","command":{"type":"relay_cancel","data":{"session":"session"}}}"#;
        assert_eq!(Request::decode(wire).unwrap().command, Command::RelayCancel { session });
        let empty = request(Command::Relay { session: SessionId(" ".into()) });
        assert_eq!(Request::decode(&serde_json::to_vec(&empty).unwrap()).unwrap_err().code, ErrorCode::InvalidRequest);
    }

    #[test]
    fn el_resumen_sin_relevo_se_lee_y_no_lo_serializa() {
        let old = r#"{"id":"s","label":"l","project":"p","cwd":"/","agent":"codex","status":"idle","revision":1,
            "capabilities":{"compact":false,"permissions":false,"questions":false,"images":false,"model_selection":false,"collaboration_mode":false,"accepts_while_busy":false}}"#;
        let summary: SessionSummary = serde_json::from_str(old).unwrap();
        assert_eq!(summary.relay, None);
        assert!(!serde_json::to_string(&summary).unwrap().contains("relay"));
        let with = SessionSummary { relay: Some(RelayInfo { state: RelayState::Armed, at_tokens: 200_000, deadline: Some(5), chain: 1, from: None, to: Some(SessionId("n".into())), reason: None }), ..summary };
        let json = serde_json::to_string(&with).unwrap();
        assert!(json.contains(r#""state":"armed""#));
        assert_eq!(serde_json::from_str::<SessionSummary>(&json).unwrap(), with);
    }

    #[test]
    fn sanea_las_instrucciones_de_compactacion() {
        assert_eq!(sanitize_compact_instructions(None), None);
        assert_eq!(sanitize_compact_instructions(Some(" \n\t ")), None);
        assert_eq!(sanitize_compact_instructions(Some("conserva\nlos\r\ntests\u{7}  clave\0")).as_deref(), Some("conserva los tests clave"));
        let cut = sanitize_compact_instructions(Some(&"ñ".repeat(COMPACT_INSTRUCTIONS_CHARS + 50))).unwrap();
        assert_eq!(cut.chars().count(), COMPACT_INSTRUCTIONS_CHARS);
        assert_eq!(compact_prompt(None), "/compact");
        assert_eq!(compact_prompt(Some("  ")), "/compact");
        assert_eq!(compact_prompt(Some("solo\nlo esencial")), "/compact solo lo esencial");
    }

    #[test]
    fn un_motivo_de_fin_futuro_se_lee_como_desconocido() {
        assert_eq!(serde_json::from_str::<EndReason>("\"hibernated\"").unwrap(), EndReason::Hibernated);
        assert_eq!(serde_json::from_str::<EndReason>("\"motivo_del_futuro\"").unwrap(), EndReason::Unknown);
    }
}
