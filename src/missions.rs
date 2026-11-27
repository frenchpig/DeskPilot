//! Estado persistente de misiones. Un escritor y reemplazo atómico por transacción.
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

pub type Result<T> = std::result::Result<T, String>;

/// Identificador aleatorio persistente; falla si no hay entropía del sistema.
pub fn id() -> Result<String> {
    let mut bytes = [0u8; 16];
    File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Agent {
    pub backend: String,
    pub model: String,
}

impl Agent {
    pub fn validate(&self) -> Result<()> {
        if !["claude", "codex", "cursor"].contains(&self.backend.as_str())
            || self.model.trim().is_empty()
        {
            return Err("elige proveedor (claude/codex/cursor) y modelo explícitos".into());
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Member {
    pub id: String,
    pub label: String,
    pub path: String,
    pub agent: Agent,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Team {
    pub id: String,
    pub name: String,
    pub members: Vec<Member>,
}

impl Team {
    /// Valida identidades, modelos y carpetas; normaliza rutas reales para bloquear escrituras concurrentes.
    pub fn validate(&mut self) -> Result<()> {
        if self.id.trim().is_empty() || self.name.trim().is_empty() || self.members.is_empty() {
            return Err("equipo: id, nombre y al menos un miembro requeridos".into());
        }
        let mut ids = BTreeSet::new();
        for member in &mut self.members {
            member.agent.validate()?;
            if member.id.trim().is_empty()
                || member.id == "coordinator"
                || !ids.insert(member.id.clone())
                || member.label.trim().is_empty()
            {
                return Err("cada miembro necesita id único y nombre".into());
            }
            let expanded =
                crate::store::expand_tilde_with(&member.path, crate::store::home_dir().as_deref());
            if !expanded.is_absolute() {
                return Err("usa una ruta absoluta o ~/ para el proyecto".into());
            }
            let path = fs::canonicalize(&expanded).map_err(|e| format!("{}: {e}", member.path))?;
            if !path.is_dir() {
                return Err("el proyecto debe ser una carpeta".into());
            }
            member.path = path.to_string_lossy().into_owned();
        }
        Ok(())
    }
}

/// Estados de Task definidos por A2A. Las etapas de la misión se guardan aparte.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum State {
    Submitted,
    Working,
    InputRequired,
    AuthRequired,
    Completed,
    Failed,
    Canceled,
    Rejected,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Status {
    pub state: State,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Part {
    Text { text: String },
    Data { data: Value },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Message {
    pub role: String,
    pub parts: Vec<Part>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Artifact {
    pub id: String,
    pub name: String,
    pub parts: Vec<Part>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Routing,
    Planning,
    Consolidating,
    Approval,
    Executing,
    Reviewing,
    Done,
}

impl Stage {
    /// Todas las etapas en orden de avance.
    pub const ALL: [Stage; 7] = [
        Stage::Routing,
        Stage::Planning,
        Stage::Consolidating,
        Stage::Approval,
        Stage::Executing,
        Stage::Reviewing,
        Stage::Done,
    ];

    /// Nombre corto en español para la interfaz.
    pub fn label(&self) -> &'static str {
        match self {
            Stage::Routing => "reparto",
            Stage::Planning => "planes",
            Stage::Consolidating => "consolidar",
            Stage::Approval => "aprobación",
            Stage::Executing => "ejecución",
            Stage::Reviewing => "revisión",
            Stage::Done => "lista",
        }
    }
}

/// Agrupación de estados para contar, ordenar y decidir qué se puede hacer con una tarea.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Class {
    /// En cola, esperando etapa, aprobación o dependencias.
    Queued,
    /// Con un turno del agente en marcha.
    Active,
    /// Detenida hasta que una persona responda, permita o concilie.
    NeedsHuman,
    /// Falló o fue rechazada.
    Failed,
    /// Terminó bien.
    Done,
    /// Cancelada; no volverá a ejecutarse.
    Off,
}

impl State {
    /// La tarea ya no volverá a ejecutarse sin intervención (terminó bien, falló o se canceló).
    pub fn terminal(&self) -> bool {
        matches!(
            self,
            State::Completed | State::Failed | State::Canceled | State::Rejected
        )
    }

    /// Clase del estado; la interfaz y las acciones razonan sobre ella y no sobre cada estado A2A.
    pub fn class(&self) -> Class {
        match self {
            State::Submitted => Class::Queued,
            State::Working => Class::Active,
            State::InputRequired | State::AuthRequired => Class::NeedsHuman,
            State::Failed | State::Rejected => Class::Failed,
            State::Completed => Class::Done,
            State::Canceled => Class::Off,
        }
    }
}

/// Por qué una tarea está detenida. Se guarda tipado para explicar la causa y ofrecer la salida adecuada.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BlockReason {
    /// El turno terminó sin texto final.
    EmptyOutput {
        #[serde(default)]
        stop_reason: Option<String>,
        #[serde(default)]
        last_tool: Option<String>,
    },
    /// El proveedor informó un error en el turno.
    TurnError { text: String },
    /// El agente no declaró `complete:true` con un resumen.
    Incomplete,
    /// El proceso del agente terminó sin entregar resultado.
    Exited {
        #[serde(default)]
        text: Option<String>,
    },
    /// El servicio se reinició con la tarea en curso o detenida por otra causa.
    Restarted {
        #[serde(default)]
        prior: Option<Box<BlockReason>>,
    },
    /// El agente pide permiso para una herramienta.
    Permission { tool: String },
    /// El agente hizo una pregunta.
    Question,
    /// La respuesta del coordinador no se pudo interpretar.
    ReviewInvalid { error: String },
    /// No se pudo arrancar el proceso del agente.
    StartFailed { text: String },
}

impl BlockReason {
    /// Causa legible en una línea, sin contenido de herramientas.
    pub fn describe(&self) -> String {
        match self {
            BlockReason::EmptyOutput { stop_reason, last_tool } => {
                let mut text = "el turno terminó sin texto final".to_string();
                if let Some(r) = stop_reason.as_deref().filter(|r| !r.is_empty()) {
                    text.push_str(&format!(" (motivo: {r})"));
                }
                if let Some(t) = last_tool {
                    text.push_str(&format!("; última herramienta: {}", clip(t, 80)));
                }
                text
            }
            BlockReason::TurnError { text } => format!("error del proveedor: {}", clip(text, 200)),
            BlockReason::Incomplete => "el agente no confirmó que terminó (falta complete:true con resumen)".into(),
            BlockReason::Exited { text: Some(t) } => format!("el proceso terminó sin resultado: {}", clip(t, 200)),
            BlockReason::Exited { text: None } => "el proceso terminó sin resultado".into(),
            BlockReason::Restarted { prior: Some(p) } => format!("servicio reiniciado; antes: {}", p.describe()),
            BlockReason::Restarted { prior: None } => "servicio reiniciado con la tarea en curso".into(),
            BlockReason::Permission { tool } => format!("espera permiso para {tool}"),
            BlockReason::Question => "el agente hizo una pregunta".into(),
            BlockReason::ReviewInvalid { error } => format!("respuesta del coordinador inválida: {}", clip(error, 200)),
            BlockReason::StartFailed { text } => format!("no arrancó: {}", clip(text, 200)),
        }
    }

    /// Siguiente paso recomendado para la persona.
    pub fn hint(&self) -> &'static str {
        match self {
            BlockReason::Permission { .. } | BlockReason::Question => "responde la tarjeta pendiente",
            BlockReason::StartFailed { .. } => "corrige la configuración del agente y reintenta",
            BlockReason::ReviewInvalid { .. } => "reintenta para que el coordinador responda de nuevo",
            _ => "revisa los cambios en la carpeta y reintenta, o márcala como hecha",
        }
    }

    /// Espera una respuesta a una tarjeta (permiso o pregunta), no una conciliación.
    pub fn awaits_card(&self) -> bool {
        matches!(self, BlockReason::Permission { .. } | BlockReason::Question)
    }
}

/// Cómo cerró una persona una tarea sin que la terminara el agente.
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// Se da por hecha con un resumen de la persona.
    Completed,
    /// Se salta; sus dependientes continúan sin su resultado.
    Skipped,
}

/// Cierre manual de una tarea, para que la revisión y el informe lo muestren.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Resolution {
    pub outcome: Outcome,
    pub summary: String,
    pub at: u64,
}

/// Eventos que se conservan por misión (los más antiguos se descartan).
pub const EVENTS_KEPT: usize = 400;
/// Caracteres de un mensaje que se copian a su evento.
const EVENT_TEXT_CHARS: usize = 160;

/// Qué pasó en un evento de misión.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum EventKind {
    Created,
    Stage { stage: Stage },
    TaskState { state: State },
    Message { text: String },
    Tool { label: String },
    Permission { tool: String, question: bool },
    Error { text: String },
    Note { text: String },
    /// Una persona cerró la tarea a mano.
    Resolved { outcome: Outcome, summary: String },
    /// Una persona aceptó el informe de revisión y cerró la misión.
    AcceptedManually { report: String },
}

/// Un hito de la misión con su hora (epoch en segundos) y la tarea a la que pertenece.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct MissionEvent {
    pub seq: u64,
    pub at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub task_id: Option<String>,
    #[serde(flatten)]
    pub kind: EventKind,
}

/// Entrada en una etapa.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct StageMark {
    pub stage: Stage,
    pub at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Task {
    pub id: String,
    pub member_id: String,
    pub status: Status,
    pub stage: Stage,
    pub instruction: String,
    pub dependencies: Vec<String>,
    pub artifacts: Vec<Artifact>,
    pub messages: Vec<Message>,
    pub session_id: String,
    pub provider_session: Option<String>,
    pub error: Option<String>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
    /// Inicio y fin del último intento (epoch en segundos).
    #[serde(default)]
    pub started_at: Option<u64>,
    #[serde(default)]
    pub finished_at: Option<u64>,
    /// Duración acumulada de los turnos que informó el agente.
    #[serde(default)]
    pub duration_ms: u64,
    #[serde(default)]
    pub turns: u32,
    /// Causa tipada de la detención y desde cuándo (epoch en segundos).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub block: Option<BlockReason>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub blocked_at: Option<u64>,
    /// Cierre manual por una persona, si lo hubo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolution: Option<Resolution>,
    /// Relevo de sesión: el contexto de esta tarea superó el umbral del agente, así que la siguiente tarea
    /// del miembro empieza una sesión nueva en vez de retomar la de esta.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub relayed: bool,
}

impl Task {
    pub fn new(
        member: &str,
        stage: Stage,
        instruction: String,
        dependencies: Vec<String>,
    ) -> Result<Self> {
        Ok(Self {
            id: id()?,
            member_id: member.into(),
            status: Status {
                state: State::Submitted,
            },
            stage,
            instruction,
            dependencies,
            artifacts: vec![],
            messages: vec![],
            session_id: id()?,
            provider_session: None,
            error: None,
            input_tokens: None,
            output_tokens: None,
            cost_usd: None,
            started_at: None,
            finished_at: None,
            duration_ms: 0,
            turns: 0,
            block: None,
            blocked_at: None,
            resolution: None,
            relayed: false,
        })
    }

    /// Detiene la tarea con una causa tipada; `error` queda como su texto legible.
    ///
    /// @param why causa de la detención.
    /// @param state estado en el que queda (InputRequired, AuthRequired o Failed).
    pub fn block(&mut self, why: BlockReason, state: State) {
        self.status.state = state;
        self.error = Some(why.describe());
        self.block = Some(why);
        self.blocked_at = Some(crate::store::now_secs());
    }

    /// Estado de una tarea detenida: las de escritura quedan para conciliar, las de lectura fallan.
    pub fn stopped_state(writing: bool) -> State {
        if writing { State::InputRequired } else { State::Failed }
    }

    /// Pasa a `state` y olvida la causa anterior de detención.
    pub fn unblock(&mut self, state: State) {
        self.status.state = state;
        self.error = None;
        self.block = None;
        self.blocked_at = None;
    }

    /// Satisface a sus dependientes: terminó bien o una persona la saltó.
    pub fn satisfied(&self) -> bool {
        self.status.state == State::Completed
            || self.resolution.as_ref().is_some_and(|r| r.outcome == Outcome::Skipped)
    }

    /// Detenida esperando conciliación (no una tarjeta de permiso o pregunta).
    pub fn needs_reconcile(&self) -> bool {
        self.status.state == State::InputRequired
            && !self.block.as_ref().is_some_and(BlockReason::awaits_card)
    }

    /// Suma el uso de un turno terminado a lo acumulado de la tarea.
    ///
    /// Un costo no finito (NaN, infinito) se ignora: con NaN la comparación estructural de
    /// `Task` nunca daría igual y cada transacción reescribiría el estado.
    pub fn add_turn(&mut self, input: u64, output: u64, cost_usd: f64, duration_ms: u64) {
        if input + output > 0 {
            self.input_tokens = Some(self.input_tokens.unwrap_or(0) + input);
            self.output_tokens = Some(self.output_tokens.unwrap_or(0) + output);
        }
        if cost_usd.is_finite() && cost_usd > 0.0 {
            self.cost_usd = Some(self.cost_usd.unwrap_or(0.0) + cost_usd);
        }
        self.duration_ms += duration_ms;
        self.turns += 1;
    }
    pub fn output(&self) -> String {
        self.artifacts
            .last()
            .into_iter()
            .flat_map(|a| &a.parts)
            .filter_map(|p| match p {
                Part::Text { text } => Some(text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Approval {
    pub version: u64,
    pub fingerprint: String,
    pub at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Mission {
    pub id: String,
    pub team: Team,
    pub coordinator: Agent,
    pub objective: String,
    pub stage: Stage,
    pub paused: bool,
    pub canceled: bool,
    pub version: u64,
    pub fingerprint: String,
    pub plan: String,
    pub approval: Option<Approval>,
    pub tasks: Vec<Task>,
    pub messages: Vec<Message>,
    pub report: Option<String>,
    pub created_at: u64,
    /// Hitos recientes, el más nuevo al final (como mucho [`EVENTS_KEPT`]).
    #[serde(default)]
    pub events: Vec<MissionEvent>,
    #[serde(default)]
    pub next_seq: u64,
    /// Entradas en cada etapa, en orden.
    #[serde(default)]
    pub stage_log: Vec<StageMark>,
    /// Revisión de la base en la que cambió por última vez, y su hora.
    #[serde(default)]
    pub revision: u64,
    #[serde(default)]
    pub updated_at: u64,
}

/// Lo que una misión espera de la persona, de más a menos urgente.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Attention {
    Permission,
    Question,
    /// Una tarea se detuvo sin pregunta: hay que revisar sus efectos y decidir cómo seguir.
    Reconcile,
    Approval,
    Failed,
    Paused,
    Running,
    Done,
    Canceled,
}

impl Mission {
    /// Anota un evento y descarta los más antiguos.
    ///
    /// @param task_id tarea a la que pertenece, si alguna.
    /// @param kind qué pasó.
    /// @param at epoch en segundos.
    pub fn log(&mut self, task_id: Option<&str>, kind: EventKind, at: u64) {
        let seq = self.next_seq;
        self.next_seq += 1;
        self.events.push(MissionEvent {
            seq,
            at,
            task_id: task_id.map(str::to_string),
            kind,
        });
        if self.events.len() > EVENTS_KEPT {
            let extra = self.events.len() - EVENTS_KEPT;
            self.events.drain(..extra);
        }
    }

    /// Tareas de la ronda vigente (las de rondas reemplazadas por una revisión quedan en `Done`).
    pub fn current_tasks(&self) -> impl Iterator<Item = &Task> {
        self.tasks.iter().filter(|t| t.stage != Stage::Done)
    }

    /// Tareas completadas y totales de la ronda vigente.
    pub fn progress(&self) -> (usize, usize) {
        let done = self
            .current_tasks()
            .filter(|t| t.satisfied())
            .count();
        (done, self.current_tasks().count())
    }

    /// Costo acumulado de todas las tareas, incluidas las de rondas anteriores.
    pub fn cost_usd(&self) -> f64 {
        self.tasks.iter().filter_map(|t| t.cost_usd).fold(0.0, |a, b| a + b)
    }

    /// Qué necesita de la persona ahora mismo.
    pub fn attention(&self) -> Attention {
        if self.canceled {
            return Attention::Canceled;
        }
        let waiting: Vec<&Task> = self
            .current_tasks()
            .filter(|t| t.status.state.class() == Class::NeedsHuman)
            .collect();
        if waiting.iter().any(|t| t.status.state == State::AuthRequired) {
            Attention::Permission
        } else if waiting.iter().any(|t| !t.needs_reconcile()) {
            Attention::Question
        } else if !waiting.is_empty() {
            Attention::Reconcile
        } else if self.stage == Stage::Approval && !self.paused {
            Attention::Approval
        } else if self.current_tasks().any(|t| t.status.state.class() == Class::Failed) {
            Attention::Failed
        } else if self.stage == Stage::Done {
            Attention::Done
        } else if self.paused {
            Attention::Paused
        } else {
            Attention::Running
        }
    }

    /// Fila resumida para listas: sin conversaciones ni artefactos.
    pub fn overview(&self) -> Value {
        let (done, total) = self.progress();
        serde_json::json!({
            "id": self.id, "team": self.team.name, "objective": self.objective,
            "stage": self.stage, "paused": self.paused, "canceled": self.canceled,
            "version": self.version, "done": done, "total": total, "cost_usd": self.cost_usd(),
            "updated_at": self.updated_at.max(self.created_at), "attention": self.attention(),
        })
    }

    /// Registra horas y eventos de lo que cambió respecto de `prev` y marca la revisión.
    ///
    /// @param prev la misión antes de la transacción (`None` si es nueva).
    /// @param now epoch en segundos.
    /// @param revision revisión de la base que publica el cambio.
    fn track(&mut self, prev: Option<&Mission>, now: u64, revision: u64) {
        let Some(prev) = prev else {
            self.stage_log.push(StageMark { stage: self.stage.clone(), at: now });
            self.log(None, EventKind::Created, now);
            (self.revision, self.updated_at) = (revision, now);
            return;
        };
        if prev.stage != self.stage {
            self.stage_log.push(StageMark { stage: self.stage.clone(), at: now });
            self.log(None, EventKind::Stage { stage: self.stage.clone() }, now);
        }
        if prev.paused != self.paused || prev.canceled != self.canceled {
            let text = match (self.canceled, self.paused) {
                (true, _) => "misión cancelada".to_string(),
                (false, true) => format!("pausada{}", self.report.as_deref().map(|r| format!(": {r}")).unwrap_or_default()),
                (false, false) => "reanudada".to_string(),
            };
            self.log(None, EventKind::Note { text }, now);
        }
        for i in 0..self.tasks.len() {
            let Some(old) = prev.tasks.iter().find(|t| t.id == self.tasks[i].id) else {
                continue;
            };
            self.track_task(i, old, now);
        }
        (self.revision, self.updated_at) = (revision, now);
    }

    /// Horas de inicio y fin, cambios de estado y mensajes nuevos de una tarea.
    fn track_task(&mut self, i: usize, old: &Task, now: u64) {
        let id = self.tasks[i].id.clone();
        let state = self.tasks[i].status.state.clone();
        if old.status.state != state {
            let task = &mut self.tasks[i];
            if state == State::Working && (task.started_at.is_none() || task.finished_at.is_some()) {
                (task.started_at, task.finished_at) = (Some(now), None);
            }
            if state.terminal() {
                task.finished_at = Some(now);
            }
            self.log(Some(&id), EventKind::TaskState { state }, now);
        }
        let fresh: Vec<String> = self.tasks[i].messages[old.messages.len().min(self.tasks[i].messages.len())..]
            .iter()
            .filter(|m| m.role == "agent")
            .flat_map(|m| &m.parts)
            .filter_map(|p| match p {
                Part::Text { text } => Some(clip(text, EVENT_TEXT_CHARS)),
                Part::Data { .. } => None,
            })
            .collect();
        for text in fresh {
            self.log(Some(&id), EventKind::Message { text }, now);
        }
    }
    pub fn plan_fingerprint(&self) -> Result<String> {
        let tasks: Vec<_> = self
            .tasks
            .iter()
            .filter(|t| t.stage == Stage::Executing)
            .map(|t| (&t.id, &t.member_id, &t.instruction, &t.dependencies))
            .collect();
        let bytes =
            serde_json::to_vec(&(&self.plan, self.version, tasks)).map_err(|e| e.to_string())?;
        Ok(format!("{:x}", Sha256::digest(bytes)))
    }
    pub fn approved(&self) -> bool {
        self.approval.as_ref().is_some_and(|a| {
            a.version == self.version
                && a.fingerprint == self.fingerprint
                && self.plan_fingerprint().ok().as_deref() == Some(&self.fingerprint)
        })
    }
    /// Aprueba solo la versión observada por el usuario; rechaza planes sustituidos y misiones canceladas.
    pub fn approve(&mut self, version: u64, fingerprint: &str) -> Result<()> {
        if self.stage != Stage::Approval
            || self.canceled
            || self.paused
            || version != self.version
            || fingerprint != self.fingerprint
            || self.plan_fingerprint()? != fingerprint
        {
            return Err("el plan cambió o la misión no espera aprobación".into());
        }
        self.approval = Some(Approval {
            version,
            fingerprint: fingerprint.into(),
            at: crate::store::now_secs(),
        });
        self.stage = Stage::Executing;
        Ok(())
    }
    pub fn member(&self, member: &str) -> Result<&Member> {
        self.team
            .members
            .iter()
            .find(|m| m.id == member)
            .ok_or_else(|| format!("miembro desconocido: {member}"))
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
pub struct Database {
    pub schema: u32,
    #[serde(default)]
    pub revision: u64,
    pub teams: BTreeMap<String, Team>,
    pub missions: BTreeMap<String, Mission>,
    pub requests: BTreeMap<String, String>,
}

pub struct Store {
    pub data: Database,
    path: PathBuf,
    writes: u64,
}

impl Store {
    /// Abre el estado del único escritor. Datos inválidos bloquean el arranque sin sobrescribirlos.
    pub fn open(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
        let path = dir.join("missions.json");
        let data = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<Database>(&bytes)
                .map_err(|e| format!("estado inválido: {e}"))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Database {
                schema: 1,
                ..Database::default()
            },
            Err(e) => return Err(e.to_string()),
        };
        if data.schema != 1 {
            return Err("versión de estado no compatible".into());
        }
        Ok(Self { data, path, writes: 0 })
    }

    /// Escrituras a disco completadas desde que se abrió el estado.
    #[cfg(test)]
    pub fn writes(&self) -> u64 {
        self.writes
    }

    /// Transacción de estado: escribe y sincroniza antes de publicar; en error restaura memoria.
    ///
    /// Trabaja sobre una copia para poder descartarla si `change` falla, de modo que el estado
    /// publicado nunca queda a medias. Una transacción que no modifica nada no sube la revisión
    /// ni toca el disco; las misiones cambiadas se detectan por comparación estructural, sin
    /// serializarlas, y el estado se serializa una sola vez.
    ///
    /// @param change cambio a aplicar sobre la copia.
    /// @return lo que devuelva `change`.
    /// @throws si `change` falla, la revisión se agota o la escritura no se puede confirmar.
    pub fn transaction<T>(&mut self, change: impl FnOnce(&mut Database) -> Result<T>) -> Result<T> {
        let mut next = self.data.clone();
        let result = change(&mut next)?;
        if next == self.data {
            return Ok(result);
        }
        next.revision = next
            .revision
            .checked_add(1)
            .ok_or("contador de eventos agotado")?;
        let now = crate::store::now_secs();
        for (mid, mission) in &mut next.missions {
            let prev = self.data.missions.get(mid);
            if prev != Some(&*mission) {
                mission.track(prev, now, next.revision);
            }
        }
        let bytes = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("json.tmp");
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|e| e.to_string())?;
        fs::rename(&tmp, &self.path).map_err(|e| e.to_string())?;
        self.data = next;
        self.writes += 1;
        File::open(self.path.parent().ok_or("sin directorio de estado")?)
            .and_then(|f| f.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(result)
    }

    /// Tras un reinicio no ordenado (crash, `service stop`): todas las misiones no terminadas quedan en
    /// pausa y nunca se repite una tarea cuyo envío o ejecución pueda haber ocurrido.
    pub fn recover(&mut self) -> Result<()> {
        self.recover_with(false)
    }

    /// Tras un reinicio ordenado (drenaje): como `recover`, pero una misión sin tareas cortadas conserva
    /// su estado de pausa y sigue sola; solo las que tenían tareas en marcha quedan en pausa, con esas
    /// tareas detenidas por reinicio (`Restarted`) para la recuperación explícita. Es idempotente.
    pub fn recover_graceful(&mut self) -> Result<()> {
        self.recover_with(true)
    }

    fn recover_with(&mut self, graceful: bool) -> Result<()> {
        self.transaction(|db| {
            for mission in db
                .missions
                .values_mut()
                .filter(|m| m.stage != Stage::Done && !m.canceled)
            {
                if !graceful || mission.tasks.iter().any(was_cut) {
                    mission.paused = true;
                }
                mission.tasks.iter_mut().for_each(recover_task);
            }
            Ok(())
        })
    }
}

/// La tarea estaba en marcha o esperaba una tarjeta (que se pierde con el proceso).
fn was_cut(task: &Task) -> bool {
    let lost_card = task.status.state == State::InputRequired
        && task.block.as_ref().is_some_and(BlockReason::awaits_card);
    matches!(task.status.state, State::Working | State::AuthRequired) || lost_card
}

/// Deja para conciliar una tarea que pudo actuar antes del reinicio, sin perder la causa que ya tenía.
///
/// Las detenidas por conciliación conservan su causa; las que estaban en marcha o esperaban
/// una tarjeta (que se pierde con el proceso) pasan a `Restarted` con la causa previa.
fn recover_task(task: &mut Task) {
    if was_cut(task) {
        let prior = task.block.take().map(Box::new);
        task.block(BlockReason::Restarted { prior }, State::InputRequired);
    }
}

/// Texto en una línea de como mucho `max` caracteres.
pub fn clip(text: &str, max: usize) -> String {
    let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.chars().count() <= max {
        return flat;
    }
    format!("{}…", flat.chars().take(max.saturating_sub(1)).collect::<String>())
}

/// Rechaza referencias inexistentes y ciclos antes de mostrar el plan al usuario.
pub fn validate_dependencies(tasks: &[Task]) -> Result<()> {
    let ids: BTreeSet<_> = tasks.iter().map(|t| t.id.as_str()).collect();
    if ids.len() != tasks.len() {
        return Err("ids de tarea repetidos".into());
    }
    let mut done = BTreeSet::new();
    loop {
        let before = done.len();
        for task in tasks {
            if task.dependencies.iter().any(|d| !ids.contains(d.as_str())) {
                return Err("dependencia desconocida".into());
            }
            if task.dependencies.iter().all(|d| done.contains(d.as_str())) {
                done.insert(task.id.as_str());
            }
        }
        if done.len() == tasks.len() {
            return Ok(());
        }
        if done.len() == before {
            return Err("dependencias cíclicas".into());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cycles_and_unknown_dependencies_are_rejected() {
        let mut a = Task::new("a", Stage::Executing, "a".into(), vec![]).unwrap();
        let b = Task::new("b", Stage::Executing, "b".into(), vec![a.id.clone()]).unwrap();
        assert!(validate_dependencies(&[a.clone(), b.clone()]).is_ok());
        a.dependencies.push(b.id.clone());
        assert!(validate_dependencies(&[a.clone(), b]).is_err());
        assert!(validate_dependencies(&[a]).is_err());
    }
    #[test]
    fn transactions_record_stage_times_task_times_and_agent_messages() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let mission = crate::mission_flow::tests::fixture();
        let (mid, tid) = (mission.id.clone(), mission.tasks[0].id.clone());
        store.transaction(|db| { db.missions.insert(mid.clone(), mission); Ok(()) }).unwrap();
        let m = &store.data.missions[&mid];
        assert_eq!((m.stage_log.len(), m.events[0].kind.clone()), (1, EventKind::Created));
        assert_eq!(m.revision, store.data.revision);
        store.transaction(|db| {
            let m = db.missions.get_mut(&mid).unwrap();
            m.tasks[0].status.state = State::Working;
            m.tasks[0].messages.push(Message { role: "agent".into(), parts: vec![Part::Text { text: "reparto listo".into() }] });
            Ok(())
        }).unwrap();
        let t = &store.data.missions[&mid].tasks[0];
        assert!(t.started_at.is_some() && t.finished_at.is_none());
        store.transaction(|db| {
            let m = db.missions.get_mut(&mid).unwrap();
            m.tasks[0].status.state = State::Completed;
            m.stage = Stage::Planning;
            Ok(())
        }).unwrap();
        let m = &store.data.missions[&mid];
        assert!(m.tasks[0].finished_at.is_some());
        let kinds: Vec<_> = m.events.iter().map(|e| e.kind.clone()).collect();
        assert!(kinds.contains(&EventKind::Message { text: "reparto listo".into() }));
        assert!(kinds.contains(&EventKind::Stage { stage: Stage::Planning }));
        assert!(m.events.iter().any(|e| e.task_id.as_deref() == Some(&tid) && e.kind == EventKind::TaskState { state: State::Completed }));
        assert_eq!(m.stage_log.last().map(|s| &s.stage), Some(&Stage::Planning));
        let seqs: Vec<u64> = m.events.iter().map(|e| e.seq).collect();
        assert!(seqs.windows(2).all(|w| w[0] < w[1]), "orden estable");
        let before = store.data.missions[&mid].revision;
        store.transaction(|db| { db.requests.insert("x".into(), "y".into()); Ok(()) }).unwrap();
        assert_eq!(store.data.missions[&mid].revision, before, "otra transacción no la marca");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn old_state_without_events_or_times_still_loads() {
        let mut value = serde_json::to_value(crate::mission_flow::tests::fixture()).unwrap();
        for key in ["events", "next_seq", "stage_log", "revision", "updated_at"] {
            value.as_object_mut().unwrap().remove(key);
        }
        for key in ["started_at", "finished_at", "duration_ms", "turns"] {
            value["tasks"][0].as_object_mut().unwrap().remove(key);
        }
        let m: Mission = serde_json::from_value(value).unwrap();
        assert!(m.events.is_empty() && m.tasks[0].started_at.is_none());
    }

    #[test]
    fn usage_accumulates_and_attention_prioritizes_what_needs_a_person() {
        let mut m = crate::mission_flow::tests::fixture();
        m.tasks[0].add_turn(100, 10, 0.5, 2000);
        m.tasks[0].add_turn(50, 5, 0.25, 1000);
        assert_eq!((m.tasks[0].input_tokens, m.tasks[0].output_tokens, m.tasks[0].duration_ms, m.tasks[0].turns), (Some(150), Some(15), 3000, 2));
        assert!((m.cost_usd() - 0.75).abs() < 1e-9);
        m.tasks[0].add_turn(0, 0, f64::NAN, 0);
        m.tasks[0].add_turn(0, 0, f64::INFINITY, 0);
        assert!((m.cost_usd() - 0.75).abs() < 1e-9, "un costo no finito no se acumula");
        assert_eq!(m.tasks[0], m.tasks[0].clone());
        assert_eq!(m.attention(), Attention::Running);
        m.tasks[0].status.state = State::AuthRequired;
        assert_eq!(m.attention(), Attention::Permission);
        m.canceled = true;
        assert_eq!(m.attention(), Attention::Canceled);
        let mut planned = crate::mission_flow::tests::planned();
        assert_eq!(planned.attention(), Attention::Approval);
        assert_eq!(planned.overview()["attention"], "approval");
        planned.log(None, EventKind::Note { text: "x".into() }, 1);
        for _ in 0..EVENTS_KEPT {
            planned.log(None, EventKind::Note { text: "y".into() }, 2);
        }
        assert_eq!(planned.events.len(), EVENTS_KEPT, "se descartan los más antiguos");
        assert_eq!(clip("  a\n b  ", 10), "a b");
        assert_eq!(clip("abcdef", 4), "abc…");
    }

    #[test]
    fn unchanged_transaction_skips_revision_and_disk() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        store.transaction(|db| { db.requests.insert("a".into(), "b".into()); Ok(()) }).unwrap();
        let (writes, revision) = (store.writes(), store.data.revision);
        store.transaction(|db| { db.requests.insert("a".into(), "b".into()); Ok(()) }).unwrap();
        assert_eq!((store.writes(), store.data.revision), (writes, revision));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_transaction_does_not_publish() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let result: Result<()> = store.transaction(|db| {
            db.schema = 99;
            Err("fallo".into())
        });
        assert!(result.is_err());
        assert_eq!(store.data.schema, 1);
        store
            .transaction(|db| {
                db.requests.insert("a".into(), "b".into());
                Ok(())
            })
            .unwrap();
        assert_eq!(Store::open(&dir).unwrap().data.requests["a"], "b");
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn restart_pauses_and_marks_uncertain_work_without_replaying() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let mut mission = crate::mission_flow::tests::planned();
        mission
            .approve(mission.version, &mission.fingerprint.clone())
            .unwrap();
        mission.tasks.last_mut().unwrap().status.state = State::Working;
        let mid = mission.id.clone();
        store
            .transaction(|db| {
                db.missions.insert(mid.clone(), mission);
                Ok(())
            })
            .unwrap();
        let mut restored = Store::open(&dir).unwrap();
        restored.recover().unwrap();
        let mission = &restored.data.missions[&mid];
        assert!(mission.paused);
        assert_eq!(
            mission.tasks.last().unwrap().status.state,
            State::InputRequired
        );
        assert!(!crate::mission_runtime::ready(
            mission,
            mission.tasks.last().unwrap()
        ));
        assert!(matches!(mission.tasks.last().unwrap().block, Some(BlockReason::Restarted { prior: None })));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn graceful_recovery_only_pauses_missions_with_cut_tasks() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let approved = || {
            let mut m = crate::mission_flow::tests::planned();
            m.approve(m.version, &m.fingerprint.clone()).unwrap();
            m.id = id().unwrap();
            m
        };
        let (mut cut, idle, mut by_user) = (approved(), approved(), approved());
        cut.tasks.last_mut().unwrap().status.state = State::Working;
        by_user.paused = true;
        let ids = [cut.id.clone(), idle.id.clone(), by_user.id.clone()];
        store.transaction(|db| {
            for m in [cut, idle, by_user] {
                db.missions.insert(m.id.clone(), m);
            }
            Ok(())
        }).unwrap();
        store.recover_graceful().unwrap();
        let state = |store: &Store| ids.clone().map(|id| store.data.missions[&id].paused);
        assert_eq!(state(&store), [true, false, true], "solo pausa la que tenía una tarea cortada; respeta la pausa del usuario");
        let cut_task = store.data.missions[&ids[0]].tasks.iter().find(|t| matches!(t.block, Some(BlockReason::Restarted { .. })));
        assert!(cut_task.is_some(), "la tarea cortada queda detenida con el motivo a la vista");
        assert!(store.data.missions[&ids[1]].tasks.iter().all(|t| t.block.is_none()), "la ociosa no se toca");
        let revision = store.data.revision;
        store.recover_graceful().unwrap();
        assert_eq!(store.data.revision, revision, "es idempotente: la misión pausada no se vuelve a tocar");
        assert_eq!(state(&store), [true, false, true]);
        store.recover().unwrap();
        assert_eq!(state(&store), [true, true, true], "tras un crash se pausan todas");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reiniciar_conserva_la_causa_previa_y_una_pregunta_perdida_queda_como_reinicio() {
        let mut empty = Task::new("a", Stage::Executing, "x".into(), vec![]).unwrap();
        empty.block(BlockReason::EmptyOutput { stop_reason: Some("end_turn".into()), last_tool: None }, State::InputRequired);
        let cause = empty.block.clone();
        recover_task(&mut empty);
        assert_eq!(empty.block, cause, "una detención por conciliar no se pisa");
        let mut legacy = Task::new("a", Stage::Executing, "x".into(), vec![]).unwrap();
        legacy.status.state = State::InputRequired;
        recover_task(&mut legacy);
        assert!(legacy.block.is_none() && legacy.error.is_none(), "sin causa no se inventa una");
        let mut asking = Task::new("a", Stage::Executing, "x".into(), vec![]).unwrap();
        asking.block(BlockReason::Question, State::InputRequired);
        recover_task(&mut asking);
        assert!(matches!(&asking.block, Some(BlockReason::Restarted { prior: Some(p) }) if **p == BlockReason::Question));
        assert!(asking.error.as_deref().is_some_and(|e| e.contains("reiniciado") && e.contains("pregunta")));
    }

    #[test]
    fn la_atencion_distingue_pregunta_de_tarea_detenida_y_el_estado_antiguo_carga() {
        let mut m = crate::mission_flow::tests::planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let i = m.tasks.iter().position(|t| t.stage == Stage::Executing).unwrap();
        m.tasks[i].block(BlockReason::Question, State::InputRequired);
        assert_eq!(m.attention(), Attention::Question);
        m.tasks[i].block(BlockReason::Incomplete, State::InputRequired);
        assert_eq!(m.attention(), Attention::Reconcile);
        assert!(m.tasks[i].blocked_at.is_some() && m.tasks[i].error.as_deref().is_some_and(|e| e.contains("complete:true")));
        m.tasks[i].unblock(State::Completed);
        assert!(m.tasks[i].block.is_none() && m.tasks[i].error.is_none() && m.tasks[i].blocked_at.is_none());
        let mut value = serde_json::to_value(&m.tasks[i]).unwrap();
        for key in ["block", "blocked_at", "resolution"] {
            value.as_object_mut().unwrap().remove(key);
        }
        let old: Task = serde_json::from_value(value).unwrap();
        assert!(old.block.is_none() && old.resolution.is_none());
    }
}
