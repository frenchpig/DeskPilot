//! Sesiones propiedad del servicio; no contienen editores ni estado de ventanas.
use agent_team_protocol::{
    AgentCapabilities, ChatEntry, Command, EndReason, ErrorCode, HistoryPage, Interaction,
    InteractionKind, InteractionReply, ProtocolError, Request, SessionId,
    SessionSnapshot, SessionStatus, SessionSummary,
    receipts::{Receipts, Reservation},
    journal::{Journal, Replay},
    SessionEvent,
};
use crate::{
    backend::{self, Backend, BackendKind},
    config::Config,
    host::{HostConfig, HostMsg},
    model::{PermissionReply, State},
    panel_items::{self, TeamView},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::{Path, PathBuf}, sync::mpsc::Receiver};

mod relay;

type Result<T> = std::result::Result<T, ProtocolError>;

/// Interacción de un CreatePlan sin `ExitPlanMode`.
const PLAN_REVIEW_ID: &str = "plan-review";

/// Intervalo mínimo entre escrituras de `sessions.json` disparadas por el bucle de eventos.
const PERSIST_INTERVAL: std::time::Duration = std::time::Duration::from_secs(3);

/// Limpiezas de worktrees simultáneas que acepta el servicio; la siguiente recibe `busy`.
const CLEANUP_TASKS_MAX: usize = 4;
/// Cuánto vive una limpieza que nadie recoge antes de descartarse.
const CLEANUP_TASK_TTL: std::time::Duration = std::time::Duration::from_secs(60);
/// Espera sugerida (ms) al rechazar por `busy`.
const CLEANUP_RETRY_MS: u64 = 2000;

/// Una limpieza de worktrees lanzada en otro hilo y el instante en que empezó.
type CleanupTask = (std::time::Instant, crate::task::Task<std::result::Result<Value, ProtocolError>>);

/// Claves de `panels` que no se guardan: el proveedor las vuelve a enviar al recuperar la sesión.
const EPHEMERAL_PANELS: &[&str] = &["slash_commands"];

/// Claves de `view` que no se guardan: el chat se reconstruye del archivo de conversación en `open`
/// y `past_rounds` de `panels.past_rounds` (`view_past_rounds`), que ya lo guarda.
const EPHEMERAL_VIEW: &[&str] = &["chat", "slash_commands", "past_rounds"];

/// Pausa mínima entre dos reanudaciones automáticas, para no lanzar decenas de procesos de golpe.
const RESUME_SPACING: std::time::Duration = std::time::Duration::from_millis(300);
/// Reanudaciones lanzadas que pueden estar arrancando a la vez (se cuentan hasta `RESUME_SETTLE`).
const RESUME_MAX_CONCURRENT: usize = 4;
/// Tiempo tras el que una sesión recién reanudada deja de contar como «arrancando».
const RESUME_SETTLE: std::time::Duration = std::time::Duration::from_secs(3);
/// Intentos de reanudar una sesión antes de dejarla interrumpida con el motivo a la vista.
const RESUME_MAX_ATTEMPTS: u32 = 3;
/// Espera antes de reintentar una reanudación fallida.
const RESUME_RETRY_DELAY: std::time::Duration = std::time::Duration::from_secs(5);
/// Mensaje que se entrega primero a una sesión reanudada cuyo turno se cortó con el reinicio.
const RESUME_NOTICE: &str = "[Sistema] El servicio se reinició o se actualizó; tu turno anterior pudo cortarse. Continúa si quedó trabajo pendiente. No relances el reinicio del servicio salvo que el usuario lo pida.";

/// Reanudación automática pendiente de una sesión marcada con `resume_on_start`.
struct AutoResume {
    id: SessionId,
    /// El turno estaba en curso al cerrar: se avisa a la sesión tras reanudarla.
    notify: bool,
    /// El aviso ya se encoló (no se repite en un reintento).
    notified: bool,
    attempts: u32,
    /// No se intenta antes de este instante.
    not_before: std::time::Instant,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    #[serde(serialize_with = "serialize_snapshot")]
    snapshot: SessionSnapshot,
    config: Option<String>,
    resume: Option<String>,
    #[serde(default)]
    options: Option<agent_team_core::agent::AgentCfg>,
    #[serde(default)]
    visible_after: usize,
    #[serde(default)]
    queue: crate::session_queue::Queue,
    /// El servicio se cerró en un reinicio gracioso con esta sesión viva: al arrancar debe retomarse.
    /// Ausente en archivos anteriores (= `false`); lo consume la reanudación automática.
    #[serde(default, skip_serializing_if = "is_false")]
    resume_on_start: bool,
    /// Con `resume_on_start`: la sesión tenía un turno en curso al cerrar, que pudo cortarse.
    #[serde(default, skip_serializing_if = "is_false")]
    resume_turn_cut: bool,
    /// Arranques del servicio que ya intentaron reanudar esta sesión sin lograrlo; acota los bucles si
    /// el servicio muere antes de completar la reanudación.
    #[serde(default, skip_serializing_if = "is_zero")]
    resume_attempts: u32,
    /// Sesión de la que esta es relevo automático (el traspaso salió de aquella).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    relayed_from: Option<SessionId>,
    /// Sesión que relevó a esta cuando su contexto se llenó.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    relayed_to: Option<SessionId>,
    /// Relevos encadenados desde la sesión original (0 = no es un relevo).
    #[serde(default, skip_serializing_if = "is_zero")]
    relay_chain: u32,
    #[serde(default, skip_serializing)]
    transcript: Vec<ChatEntry>,
    #[serde(skip)]
    dirty_history: std::collections::BTreeSet<usize>,
    #[serde(skip)]
    archive_ready: bool,
    #[serde(default, serialize_with = "serialize_view")]
    view: Option<Value>,
    #[serde(skip)]
    revs: HistoryRevs,
    /// Huella cacheada de `snapshot.panels`; `None` si hay que recalcularla (ver `invalidate_panels_rev`).
    #[serde(skip)]
    panels_rev: std::sync::Mutex<Option<String>>,
}

/// Arma el plan de reanudación a partir de las marcas `resume_on_start`.
///
/// Las marcas permanecen en disco hasta que la reanudación se complete o se agoten los intentos
/// (`clear_resume_marks`): si el servicio muere antes de lanzarlas, el siguiente arranque las retoma.
/// `resume_attempts` cuenta los arranques que ya lo intentaron y evita un bucle de reinicios: pasado
/// `RESUME_MAX_ATTEMPTS`, la sesión queda interrumpida con `resume_failed`. Van primero las sesiones
/// que tenían un turno en curso o mensajes en cola.
fn plan_resumes(saved: &mut BTreeMap<SessionId, Saved>) -> std::collections::VecDeque<AutoResume> {
    let now = std::time::Instant::now();
    let mut plan = Vec::new();
    for (id, record) in saved.iter_mut().filter(|(_, record)| record.resume_on_start) {
        if record.snapshot.summary.status == SessionStatus::Ended {
            clear_resume_marks(record);
            continue;
        }
        record.resume_attempts += 1;
        if record.resume_attempts > RESUME_MAX_ATTEMPTS {
            clear_resume_marks(record);
            record.snapshot.summary.end_reason = Some(EndReason::ResumeFailed);
            record.snapshot.summary.end_detail = Some("el servicio se reinició varias veces antes de completar la reanudación".into());
            continue;
        }
        let notify = record.resume_turn_cut;
        let urgent = notify || !record.queue.items.is_empty();
        plan.push((!urgent, AutoResume { id: id.clone(), notify, notified: false, attempts: 0, not_before: now }));
    }
    plan.sort_by_key(|(later, _)| *later);
    plan.into_iter().map(|(_, resume)| resume).collect()
}

/// Quita las marcas de reanudación pendientes de una sesión (reanudada, abandonada o cerrada a mano).
fn clear_resume_marks(record: &mut Saved) {
    record.resume_on_start = false;
    record.resume_turn_cut = false;
    record.resume_attempts = 0;
}

/// Para `skip_serializing_if`: omite los booleanos en `false` y deja el archivo igual al anterior.
fn is_false(value: &bool) -> bool {
    !*value
}

/// Para `skip_serializing_if`: omite los contadores en cero.
fn is_zero(value: &u32) -> bool {
    *value == 0
}

impl Saved {
    /// Huella de `snapshot.panels`, calculada una vez y reutilizada hasta que los paneles cambien.
    ///
    /// @returns la huella de `panels_revision`.
    fn panels_revision(&self) -> String {
        let mut cached = self.panels_rev.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        cached.get_or_insert_with(|| panels_revision(&self.snapshot.panels)).clone()
    }

    /// Descarta la huella cacheada. Llamar tras cualquier escritura en `snapshot.panels`.
    fn invalidate_panels_rev(&mut self) {
        *self.panels_rev.get_mut().unwrap_or_else(std::sync::PoisonError::into_inner) = None;
    }
}

/// Revisión monótona por entrada del historial, para que los snapshots incrementales incluyan también
/// las entradas modificadas en el sitio (p. ej. el resultado de una herramienta).
///
/// Las revisiones no se guardan: al arrancar el servicio todas valen `base` (milisegundos Unix, siempre
/// mayor que cualquier revisión de una ejecución anterior) y `reset == base`, de modo que un cliente con
/// una revisión anterior recibe un reemplazo completo.
struct HistoryRevs {
    base: u64,
    current: u64,
    /// Revisión del último `/clear` (o del arranque): un cliente anterior a ella debe reemplazar su copia.
    reset: u64,
    touched: BTreeMap<usize, u64>,
    /// Identificador único de esta ejecución: un cliente de otra ejecución nunca comparte revisiones con esta.
    instance: String,
}

impl Default for HistoryRevs {
    fn default() -> Self {
        let base = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_millis() as u64);
        let instance = crate::missions::id().unwrap_or_else(|_| format!("{base:x}"));
        Self { base, current: base, reset: base, touched: BTreeMap::new(), instance }
    }
}

impl HistoryRevs {
    /// Marca la entrada `index` como insertada o reemplazada.
    fn touch(&mut self, index: usize) {
        self.current += 1;
        self.touched.insert(index, self.current);
    }

    /// Marca que el historial visible se reinició (`/clear`).
    fn reset(&mut self) {
        self.current += 1;
        self.reset = self.current;
    }

    /// Revisión de la entrada `index`.
    fn of(&self, index: usize) -> u64 {
        self.touched.get(&index).copied().unwrap_or(self.base)
    }
}
/// Mapa JSON que se serializa sin las claves indicadas, sin clonar el valor.
struct WithoutKeys<'a> {
    value: &'a Value,
    skipped: &'static [&'static str],
}

impl Serialize for WithoutKeys<'_> {
    /// Serializa un objeto omitiendo `skipped`; cualquier otro valor se escribe tal cual.
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        let Value::Object(map) = self.value else { return self.value.serialize(serializer) };
        let mut out = serializer.serialize_map(None)?;
        for (key, value) in map.iter().filter(|(key, _)| !self.skipped.contains(&key.as_str())) {
            out.serialize_entry(key, value)?;
        }
        out.end()
    }
}

/// Forma en disco de `SessionSnapshot`: sin `history` (se reconstruye de la conversación en `open`)
/// y con los paneles efímeros omitidos. Sigue siendo legible como `SessionSnapshot`.
#[derive(Serialize)]
struct SnapshotOnDisk<'a> {
    summary: &'a SessionSummary,
    history: HistoryPage,
    interactions: &'a [Interaction],
    model: &'a str,
    permission_mode: &'a str,
    collaboration_mode: &'a str,
    streaming: &'a str,
    thinking: &'a str,
    panels: WithoutKeys<'a>,
}

/// `serialize_with` de `Saved::snapshot`.
fn serialize_snapshot<S: serde::Serializer>(snapshot: &SessionSnapshot, serializer: S) -> std::result::Result<S::Ok, S::Error> {
    SnapshotOnDisk {
        summary: &snapshot.summary,
        history: HistoryPage { entries: Vec::new(), next_before: None },
        interactions: &snapshot.interactions,
        model: &snapshot.model,
        permission_mode: &snapshot.permission_mode,
        collaboration_mode: &snapshot.collaboration_mode,
        streaming: &snapshot.streaming,
        thinking: &snapshot.thinking,
        panels: WithoutKeys { value: &snapshot.panels, skipped: EPHEMERAL_PANELS },
    }.serialize(serializer)
}

/// `serialize_with` de `Saved::view`: omite el chat y lo efímero.
fn serialize_view<S: serde::Serializer>(view: &Option<Value>, serializer: S) -> std::result::Result<S::Ok, S::Error> {
    match view {
        Some(value) => serializer.serialize_some(&WithoutKeys { value, skipped: EPHEMERAL_VIEW }),
        None => serializer.serialize_none(),
    }
}

#[derive(Serialize)]
struct SessionsOnDisk<'a> {
    schema_version: u32,
    sessions: &'a BTreeMap<SessionId, Saved>,
    deleted: &'a std::collections::BTreeSet<SessionId>,
}

struct Live {
    state: State,
    host: Backend,
    events: Receiver<HostMsg>,
    history_base: u64,
    model_before: Option<(String, String)>,
    approve_mode: Option<String>,
    permission_modes: Vec<String>,
    models_task: Option<crate::task::Task<Vec<String>>>,
    /// Silencio de un agente ocupado tras el que se avisa; cero lo desactiva (`[sessions] silent_after_secs`).
    silent_after: std::time::Duration,
    /// Última señal del agente (evento o stderr) o último instante en que no estaba trabajando.
    last_signal: std::time::Instant,
    /// Epoch en ms de la última señal, si el agente lleva más de `silent_after` mudo estando ocupado.
    silent_since: Option<u64>,
    /// Última línea de stderr recibida, para explicar un fin inesperado.
    last_stderr: Option<String>,
    /// Instante en que se vio que el proceso ya había terminado sin que llegara su aviso de salida.
    exit_seen: Option<std::time::Instant>,
    /// Instante de la última interrupción pedida por el usuario; explica una salida inmediata posterior.
    interrupted_at: Option<std::time::Instant>,
    /// Inactividad tras la que la sesión se duerme; cero la desactiva (`[sessions] hibernate_after_mins`).
    hibernate_after: std::time::Duration,
    /// Desde cuándo la sesión no hace nada ni da señales; `None` mientras trabaja o espera a la persona.
    idle_since: Option<std::time::Instant>,
    /// Tokens de contexto desde los que se releva la sesión; cero lo desactiva.
    relay_at: u64,
    /// Relevos encadenados máximos desde la sesión original.
    relay_max_chain: u32,
    /// Gracia entre el aviso de relevo y el traspaso (`[sessions] relay_grace_secs`).
    relay_grace: std::time::Duration,
    /// Plantilla del traspaso (`[sessions] relay_template`); vacía = la incluida.
    relay_template: String,
    /// Tiempos máximos del relevo y si la sesión vieja se cierra al terminar (`[sessions] relay_*`).
    relay_limits: relay::Limits,
}

/// Cuánto se espera a que llegue el aviso de salida del lector antes de dar por terminado un proceso
/// que `try_wait` ya recogió (un nieto que herede stdout impide el EOF).
const EXIT_DETECT_GRACE: std::time::Duration = std::time::Duration::from_secs(2);
/// Una salida tan cerca de una interrupción del usuario se atribuye a ella.
const INTERRUPT_EXIT_WINDOW: std::time::Duration = std::time::Duration::from_secs(10);
/// Caracteres máximos del detalle de fin que viaja en el resumen de la sesión.
const END_DETAIL_CHARS: usize = 240;

impl Live {
    /// El agente dio señales de vida (evento o stderr): reinicia el reloj de silencio.
    ///
    /// @returns `true` si había un aviso de silencio activo que ahora se retira.
    fn hear_from_agent(&mut self) -> bool {
        self.last_signal = std::time::Instant::now();
        self.idle_since = None;
        self.silent_since.take().is_some()
    }

    /// Lleva la cuenta de la inactividad y dice si ya toca dormir la sesión.
    ///
    /// Solo cuenta como ociosa una sesión sin turno, subagentes ni procesos de fondo, sin permiso o pregunta
    /// pendientes y sin mensajes en cola; cualquier señal del agente reinicia la cuenta.
    ///
    /// @param queued la sesión tiene mensajes en cola por entregar.
    /// @returns `true` si lleva `hibernate_after` ociosa.
    fn note_idle(&mut self, queued: bool) -> bool {
        if self.hibernate_after.is_zero() { return false; }
        if Sessions::is_active(self) || !self.state.queued.is_empty() || !self.state.queued_asks.is_empty() || queued {
            self.idle_since = None;
            return false;
        }
        self.idle_since.get_or_insert_with(std::time::Instant::now).elapsed() >= self.hibernate_after
    }

    /// El agente está trabajando por su cuenta: ni espera una respuesta del usuario ni está ocioso.
    fn is_computing(&self) -> bool {
        self.state.is_working() && self.state.pending.is_none() && self.state.pending_ask.is_none()
    }

    /// Avisa una sola vez (nota en el chat y `silent_since`) cuando un agente ocupado lleva `silent_after`
    /// sin ninguna señal. Solo informa: no mata ni reinicia nada.
    ///
    /// @returns `true` si cambió algo que hay que publicar.
    fn note_silence(&mut self) -> bool {
        if self.silent_after.is_zero() { return false; }
        if !self.is_computing() {
            self.last_signal = std::time::Instant::now();
            return self.silent_since.take().is_some();
        }
        let quiet = self.last_signal.elapsed();
        if self.silent_since.is_some() || quiet < self.silent_after { return false; }
        let now_ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
        let since_ms = now_ms.saturating_sub(quiet.as_millis());
        self.silent_since = u64::try_from(since_ms).ok();
        self.state.provider_note(format!(
            "El agente lleva {} min sin dar señales. El proceso sigue vivo; si no responde, interrumpe el turno o cierra la sesión.",
            quiet.as_secs() / 60,
        ));
        true
    }

    /// Detecta un proceso que ya terminó sin que llegara su aviso de salida (p. ej. un nieto que hereda
    /// stdout impide el EOF). Espera `EXIT_DETECT_GRACE` para que el lector entregue antes el suyo.
    fn detect_exit(&mut self) -> Option<ExitDetail> {
        let status = self.host.poll_exit()?;
        let seen = *self.exit_seen.get_or_insert_with(std::time::Instant::now);
        (seen.elapsed() >= EXIT_DETECT_GRACE).then(|| ExitDetail::from_status(status, self.last_stderr.clone()))
    }

    /// El equipo acaba de despertar de una suspensión: el silencio previo no cuenta y, si el proceso murió
    /// durante ella, se detecta sin esperar la gracia del lector.
    fn after_suspend(&mut self) {
        self.last_signal = std::time::Instant::now();
        self.silent_since = None;
        if self.host.poll_exit().is_some() {
            self.exit_seen = Some(std::time::Instant::now().checked_sub(EXIT_DETECT_GRACE).unwrap_or_else(std::time::Instant::now));
        }
    }

    /// La salida es consecuencia de una interrupción pedida hace poco por el usuario.
    fn interrupted_recently(&self) -> bool {
        self.interrupted_at.is_some_and(|at| at.elapsed() < INTERRUPT_EXIT_WINDOW)
    }

    /// Deja en el chat por qué terminó el agente: error si fue un fallo, nota en caso contrario.
    fn announce_exit(&mut self, reason: EndReason, detail: &str) {
        if reason.is_failure() {
            self.state.chat.push(crate::model::ChatItem::Error(format!("El agente terminó de forma inesperada ({detail}). Reanuda la sesión para seguir.")));
        } else {
            self.state.provider_note(format!("El agente terminó ({detail})."));
        }
    }
}

/// El bucle del servicio es el único escritor de sesiones y recibos.
pub struct Sessions {
    directory: PathBuf,
    saved: BTreeMap<SessionId, Saved>,
    deleted: std::collections::BTreeSet<SessionId>,
    live: BTreeMap<SessionId, Live>,
    receipts: Receipts,
    journal: Journal,
    uploads: BTreeMap<String, Upload>,
    upload_activity: BTreeMap<String, std::time::Instant>,
    delegates: BTreeMap<String, usize>,
    panel_tasks: BTreeMap<(SessionId, String), crate::task::Task<PanelRead>>,
    /// Limpiezas de worktrees en curso o sin recoger, con el instante en que empezaron.
    cleanup_tasks: BTreeMap<(SessionId, String), CleanupTask>,
    usage: crate::usage::AccountUsage,
    usage_refresh: crate::usage::ClaudeUsageRefresh,
    usage_dirty: bool,
    /// Hay cambios en memoria que `sessions.json` aún no refleja (escritura diferida del bucle de eventos).
    persist_pending: bool,
    /// Un cambio que no admite pérdida (thread de reanudación) exige escribir `sessions.json` en el siguiente `tick`.
    persist_now: bool,
    /// Instante de la última escritura de `sessions.json`.
    last_persist: std::time::Instant,
    /// Equipos y misiones abiertas que publica el servicio; alimentan `panels.team`.
    team_views: Vec<TeamView>,
    /// Reinicio gracioso en curso: los mensajes nuevos se encolan, la cola no se entrega y no se
    /// crean ni recuperan sesiones.
    draining: bool,
    /// Sesión desde la que se pidió el reinicio (la CLI corre dentro de su agente): su propio turno no
    /// retrasa el drenaje y, al cerrar, se reanuda sin dar su turno por cortado.
    drain_caller: Option<SessionId>,
    /// Sesiones por reanudar tras un reinicio gracioso, en orden: primero las que tenían turno o cola.
    resume_queue: std::collections::VecDeque<AutoResume>,
    /// Reanudaciones ya lanzadas que aún cuentan para el límite simultáneo.
    resuming: BTreeMap<SessionId, (std::time::Instant, AutoResume)>,
    /// Instante a partir del cual puede lanzarse la siguiente reanudación.
    next_resume: std::time::Instant,
    /// Sesiones que `open` encontró vivas en disco sin constancia de cierre ordenado (caída o `kill -9`).
    interrupted_on_start: u32,
    /// Detecta saltos del reloj de pared entre ticks (suspensión del equipo).
    clock: ClockWatch,
    /// Métricas de carga y modo degradado del servicio.
    guard: crate::service_guard::Guard,
    /// Espera creciente entre intentos de guardado tras un fallo de E/S; el servicio sigue vivo.
    persist_gate: crate::service_guard::RetryGate,
    /// Relevo automático de cada sesión viva; solo en memoria (ver `relay`).
    relays: BTreeMap<SessionId, relay::RelayRun>,
}

/// Diferencia entre el reloj de pared y el monótono entre dos ticks a partir de la cual se da por hecho
/// que el equipo estuvo suspendido (el monótono no avanza al suspender; el de pared sí).
const SUSPEND_GAP: std::time::Duration = std::time::Duration::from_secs(60);
/// Tiempo tras despertar durante el que una muerte de agente se atribuye a la suspensión.
const SUSPEND_ATTRIBUTION_WINDOW: std::time::Duration = std::time::Duration::from_secs(60);

/// Compara los relojes de pared y monótono entre ticks para reconocer una suspensión del equipo.
struct ClockWatch {
    wall: std::time::SystemTime,
    mono: std::time::Instant,
    /// Último despertar detectado.
    woke_at: Option<std::time::Instant>,
}

impl ClockWatch {
    fn new() -> Self {
        Self { wall: std::time::SystemTime::now(), mono: std::time::Instant::now(), woke_at: None }
    }

    /// Anota el tick actual y avisa si entre el anterior y este el reloj de pared se adelantó al monótono
    /// en más de `SUSPEND_GAP`.
    ///
    /// @returns `true` justo en el tick en que se detecta el despertar.
    fn tick(&mut self) -> bool {
        let (wall, mono) = (std::time::SystemTime::now(), std::time::Instant::now());
        let wall_elapsed = wall.duration_since(self.wall).unwrap_or_default();
        let gap = wall_elapsed.saturating_sub(mono.duration_since(self.mono));
        (self.wall, self.mono) = (wall, mono);
        let woke = gap >= SUSPEND_GAP;
        if woke { self.woke_at = Some(mono); }
        woke
    }

    /// El despertar fue hace poco: una muerte de agente ahora se debe a la suspensión.
    fn recently_woke(&self) -> bool {
        self.woke_at.is_some_and(|at| at.elapsed() < SUSPEND_ATTRIBUTION_WINDOW)
    }
}

/// Lectura de un panel en segundo plano: el texto de siempre y, si el panel lo ofrece, su estructura.
type PanelRead = (Value, Option<Value>);

enum Upload {
    Loading(crate::task::Task<std::result::Result<crate::attach::Attachment, String>>),
    Ready(std::result::Result<crate::attach::Attachment, String>),
}

impl Sessions {
    /// Restaura vistas como interrumpidas, sin lanzar procesos ni repetir permisos.
    /// Falla ante un archivo corrupto para evitar sobrescribirlo.
    #[cfg(all(test, unix))]
    pub fn open(directory: &Path) -> Result<Self> {
        Self::open_with(directory, false)
    }

    /// Como `open`; con `safe` arranca sin restaurar paneles pesados ni la vista de cada sesión
    /// (lo retirado se archiva en `trimmed-<sesión>.jsonl`) y sin planear reanudaciones.
    ///
    /// @param directory carpeta de datos del servicio.
    /// @param safe modo seguro, para recuperar un servicio que se cae al arrancar.
    pub fn open_with(directory: &Path, safe: bool) -> Result<Self> {
        let path = directory.join("sessions.json");
        let mut schema = 0;
        let mut deleted = std::collections::BTreeSet::<SessionId>::new();
        let mut saved: BTreeMap<SessionId, Saved> = match std::fs::read(&path) {
            Ok(bytes) => {
                let mut value: Value = serde_json::from_slice(&bytes).map_err(unavailable)?;
                if let Some(version) = value.get("schema_version") {
                    schema = version.as_u64().ok_or_else(|| unsupported("versión de almacenamiento inválida"))?;
                    if schema != 1 && schema != 2 { return Err(unsupported("versión de almacenamiento de sesiones incompatible")); }
                    deleted = serde_json::from_value(value.get("deleted").cloned().unwrap_or_else(|| json!([]))).map_err(unavailable)?;
                    serde_json::from_value(value["sessions"].take()).map_err(unavailable)?
                } else {
                    let records = serde_json::from_value(value).map_err(unavailable)?;
                    let backup = directory.join("sessions.pre-v1.json");
                    if !backup.exists() { std::fs::copy(&path, backup).map_err(unavailable)?; }
                    records
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(e) => return Err(unavailable(e)),
        };
        if schema < 2 && path.exists() {
            let backup = directory.join("sessions.pre-v2.json");
            if !backup.exists() { std::fs::copy(&path, backup).map_err(unavailable)?; }
        }
        for id in &deleted {
            saved.remove(id);
            crate::session_archive::remove(directory, id).map_err(unavailable)?;
        }
        let mut interrupted_on_start = 0;
        for (id, record) in &mut saved {
            if schema == 2 {
                match crate::session_archive::load(directory, id) {
                    Ok(transcript) => record.transcript = transcript,
                    Err(error) => isolate_damaged_history(directory, id, record, &error)?,
                }
            } else {
                crate::session_archive::initialize(directory, id, &record.transcript).map_err(unavailable)?;
            }
            if record.visible_after > record.transcript.len() {
                isolate_damaged_history(directory, id, record, "el límite del historial excede el archivo de conversación")?;
            }
            record.archive_ready = true;
            let mut trimmed = if safe { crate::session_trim::strip_heavy(&mut record.snapshot.panels) } else { crate::session_trim::trim_panels(&mut record.snapshot.panels) };
            if safe {
                // La vista descartada se archiva (sin la conversación, que vive en su archivo) para no perderla.
                trimmed.view = record.view.take().map(|mut view| {
                    if let Some(map) = view.as_object_mut() { map.remove("chat"); }
                    view
                });
            }
            crate::session_trim::archive(directory, &id.0, &trimmed).map_err(unavailable)?;
            record.queue.paused = true;
            record.snapshot.panels["queue"] = record.queue.view();
            record.snapshot.panels["history_epoch"] = json!(record.visible_after);
            let start = record.transcript.len().saturating_sub(200).max(record.visible_after);
            record.snapshot.history = HistoryPage {
                entries: record.transcript[start..].to_vec(),
                next_before: (start > record.visible_after).then(|| record.transcript[start].sequence),
            };
            interrupted_on_start += u32::from(settle_after_restart(record));
            settle_dead_session(record);
            record.snapshot.summary.relay = relay::info_after_restart(record);
            let rounds = record.snapshot.panels.get("past_rounds").filter(|rounds| rounds.is_array()).map(view_past_rounds);
            if let Some(view) = record.view.as_mut() {
                match rounds {
                    Some(rounds) => view["past_rounds"] = rounds,
                    None if view.get("past_rounds").is_none() => view["past_rounds"] = json!([]),
                    None => {}
                }
                if view.get("slash_commands").is_none() { view["slash_commands"] = json!([]); }
                let start = record.transcript.len().saturating_sub(crate::model::MAX_CHAT).max(record.visible_after);
                view["chat"] = json!(record.transcript[start..].iter().map(|entry| &entry.item).collect::<Vec<_>>());
            }
        }
        crate::store::remove_stale_tmp(&path);
        let resume_plan = if safe { std::collections::VecDeque::new() } else { plan_resumes(&mut saved) };
        let mut sessions = Self {
            directory: directory.into(), saved, deleted, live: BTreeMap::new(),
            receipts: Receipts::open(directory.join("session-commands.json"))?,
            journal: Journal::new(crate::missions::id().map_err(unavailable)?, 2048),
            uploads: BTreeMap::new(),
            upload_activity: BTreeMap::new(),
            panel_tasks: BTreeMap::new(),
            cleanup_tasks: BTreeMap::new(),
            delegates: BTreeMap::new(),
            usage: crate::usage::AccountUsage::load(directory).map_err(unavailable)?,
            usage_refresh: crate::usage::ClaudeUsageRefresh::default(),
            usage_dirty: false,
            persist_pending: false,
            persist_now: false,
            last_persist: std::time::Instant::now(),
            team_views: Vec::new(),
            draining: false,
            drain_caller: None,
            resume_queue: resume_plan,
            resuming: BTreeMap::new(),
            next_resume: std::time::Instant::now(),
            interrupted_on_start,
            clock: ClockWatch::new(),
            guard: crate::service_guard::Guard::new(std::time::Instant::now()),
            persist_gate: crate::service_guard::RetryGate::new(crate::service_guard::RETRY_MAX),
            relays: BTreeMap::new(),
        };
        sessions.persist()?;
        Ok(sessions)
    }

    /// Sesiones que `open` encontró vivas en disco sin constancia de cierre ordenado y dejó interrumpidas
    /// (el servicio anterior cayó o lo mataron); las de un cierre ordenado no cuentan.
    pub fn interrupted_on_start(&self) -> u32 {
        self.interrupted_on_start
    }

    /// Entra en modo drenaje: lo nuevo se encola y los turnos en curso pueden terminar.
    ///
    /// @param caller sesión cuyo agente lanzó el reinicio, si lo hizo; se excluye de la espera.
    pub fn begin_drain(&mut self, caller: Option<SessionId>) {
        self.draining = true;
        self.drain_caller = caller;
    }

    /// Sesión viva con trabajo en curso: turno principal, subagentes en segundo plano o una
    /// interacción esperando respuesta.
    fn is_active(live: &Live) -> bool {
        live.state.is_working() || live.state.pending.is_some() || live.state.pending_ask.is_some()
    }

    /// Sesiones vivas con trabajo en curso que el drenaje debe esperar (sin la que pidió el reinicio).
    pub fn active_turns(&self) -> usize {
        self.live.iter().filter(|(id, live)| Some(*id) != self.drain_caller.as_ref() && Self::is_active(live)).count()
    }

    /// Marca con `resume_on_start` las sesiones vivas y escribe `sessions.json` de inmediato.
    ///
    /// Se llama justo antes del cierre del drenaje; la reanudación automática (al arrancar) las retoma.
    ///
    /// @returns cuántas sesiones quedaron marcadas.
    /// @throws si falla el guardado.
    pub fn mark_resume_on_start(&mut self) -> Result<usize> {
        self.close_orderly(EndReason::ServiceRestart, true)
    }

    /// Deja constancia en disco de un cierre ordenado del servicio, antes de que sus hijos mueran.
    ///
    /// Cada sesión viva queda `Interrupted` con `reason` (así el siguiente arranque no la cuenta como caída
    /// ni la marca como error) y, con `resume`, con `resume_on_start` para que la reanudación automática la
    /// retome. Escribe `sessions.json` de inmediato.
    ///
    /// @param reason por qué se cierra (`ServiceRestart` o `ServiceShutdown`).
    /// @param resume si la reanudación automática debe retomar las sesiones al arrancar.
    /// @returns cuántas sesiones vivas quedaron marcadas.
    /// @throws si falla el guardado.
    pub fn close_orderly(&mut self, reason: EndReason, resume: bool) -> Result<usize> {
        let mut marked = 0;
        if !resume {
            // Un cierre sin reanudación anula también las marcas que quedaban de un reinicio anterior.
            self.saved.values_mut().for_each(clear_resume_marks);
        }
        for (id, live) in &self.live {
            let Some(saved) = self.saved.get_mut(id) else { continue };
            if resume {
                saved.resume_on_start = true;
                // Solo un reinicio por actualización retoma el turno cortado: tras cerrar la app o apagar el equipo
                // la sesión se reabre, pero el agente no sigue trabajando sin que el usuario lo pida.
                // La sesión que pidió el reinicio no recibe el aviso: no debe inducirla a relanzarlo.
                saved.resume_turn_cut = reason == EndReason::ServiceRestart
                    && Some(id) != self.drain_caller.as_ref()
                    && Self::is_active(live);
            }
            capture_history(saved, live);
            settle_dead_session(saved);
            let summary = &mut saved.snapshot.summary;
            summary.status = SessionStatus::Interrupted;
            summary.revision += 1;
            summary.end_reason = Some(reason);
            summary.end_detail = None;
            self.journal.push(SessionEvent::Upsert(summary.clone()));
            crate::lifecycle::log(Some(&id.0), "closed_orderly", format_args!("reason={} resume={resume}", reason_label(reason)));
            marked += 1;
        }
        self.persist()?;
        Ok(marked)
    }

    /// Da por terminada una sesión cuyo proceso ya no existe: la suelta, la deja `Interrupted` con el motivo
    /// y, si era una reanudación automática en curso, la cuenta como fallida.
    ///
    /// @param reason por qué terminó el agente.
    /// @param detail texto legible (código o señal y última línea de stderr).
    fn bury(&mut self, id: &SessionId, reason: EndReason, detail: &str) {
        self.live.remove(id);
        let Some(saved) = self.saved.get_mut(id) else { return };
        settle_dead_session(saved);
        let summary = &mut saved.snapshot.summary;
        summary.status = SessionStatus::Interrupted;
        summary.revision += 1;
        summary.end_reason = Some(reason);
        summary.end_detail = Some(detail.to_owned());
        self.journal.push(SessionEvent::Upsert(summary.clone()));
        crate::lifecycle::log(Some(&id.0), "agent_exit", format_args!("reason={} detail={detail:?}", reason_label(reason)));
        self.persist_now = true;
        if let Some((_, plan)) = self.resuming.remove(id) {
            self.resume_failed(plan, "el proceso terminó al reanudar", std::time::Instant::now());
        }
    }

    /// Duerme la sesión si lleva el tiempo configurado ociosa y se puede reanudar después.
    ///
    /// No actúa durante un drenaje, mientras la sesión se reanuda sola ni si aún no tiene hilo del proveedor
    /// (dormirla perdería el contexto).
    ///
    /// @returns `true` si la sesión pasó a dormida.
    fn hibernate_if_due(&mut self, id: &SessionId) -> bool {
        if self.draining || self.resuming.contains_key(id) { return false; }
        let Some(saved) = self.saved.get(id) else { return false };
        let (queued, resumable) = (!saved.queue.items.is_empty(), saved.resume.is_some());
        let Some(live) = self.live.get_mut(id) else { return false };
        if !live.note_idle(queued) || !resumable { return false; }
        self.hibernate(id);
        true
    }

    /// Termina el proceso del agente (con sus MCP) y deja la sesión `Interrupted` con el motivo `Hibernated`.
    ///
    /// Es una pausa para liberar memoria, no un fin ni un fallo: conserva el hilo del proveedor y el historial,
    /// no deja marca de reanudación automática y no cuenta como caída al reabrir el servicio. Escribir en la
    /// sesión (`wake`) o recuperarla la reanuda.
    fn hibernate(&mut self, id: &SessionId) {
        let Some(live) = self.live.remove(id) else { return };
        let Some(saved) = self.saved.get_mut(id) else { return };
        capture_history(saved, &live);
        drop(live);
        settle_dead_session(saved);
        let summary = &mut saved.snapshot.summary;
        summary.status = SessionStatus::Interrupted;
        summary.revision += 1;
        summary.end_reason = Some(EndReason::Hibernated);
        summary.end_detail = None;
        self.journal.push(SessionEvent::Upsert(summary.clone()));
        crate::lifecycle::log(Some(&id.0), "hibernated", "");
        self.persist_now = true;
    }

    /// Reanuda una sesión dormida para atender una orden que necesita el agente vivo.
    ///
    /// @throws si el servicio drena, se alcanzó el límite de sesiones o no se pudo lanzar el agente; la
    ///         sesión sigue dormida y la orden no se aplica.
    fn wake(&mut self, id: &SessionId) -> Result<()> {
        if self.live.contains_key(id) || self.saved[id].snapshot.summary.end_reason != Some(EndReason::Hibernated) { return Ok(()); }
        self.restart(id)?;
        crate::lifecycle::log(Some(&id.0), "woken", "");
        Ok(())
    }

    /// Lanza, de forma escalonada, las reanudaciones pendientes tras un reinicio gracioso.
    ///
    /// Respeta `RESUME_SPACING` entre lanzamientos y `RESUME_MAX_CONCURRENT` reanudaciones arrancando a la
    /// vez; `restart` aplica además el límite de sesiones activas. Una sesión que falla se reintenta
    /// más tarde sin frenar a las demás.
    ///
    /// @returns `true` si lanzó alguna sesión.
    /// @throws si falla al refrescar una sesión reanudada.
    fn advance_auto_resume(&mut self) -> Result<bool> {
        if self.draining || (self.resume_queue.is_empty() && self.resuming.is_empty()) { return Ok(false); }
        let now = std::time::Instant::now();
        self.settle_resumed(now);
        let mut launched = false;
        while now >= self.next_resume && self.resuming.len() < RESUME_MAX_CONCURRENT {
            let Some(index) = self.resume_queue.iter().position(|plan| plan.not_before <= now) else { break };
            let Some(mut plan) = self.resume_queue.remove(index) else { break };
            if self.live.contains_key(&plan.id) || !self.saved.contains_key(&plan.id) { continue; }
            match self.restart(&plan.id) {
                Ok(()) => {
                    self.after_auto_resume(&mut plan)?;
                    self.next_resume = now + RESUME_SPACING;
                    self.resuming.insert(plan.id.clone(), (now, plan));
                    launched = true;
                }
                Err(error) => self.resume_failed(plan, &error.message, now),
            }
        }
        Ok(launched)
    }

    /// Da por lograda la reanudación de las sesiones que llevan `RESUME_SETTLE` vivas: quita sus marcas en
    /// disco para que un cierre posterior no las reanude otra vez.
    fn settle_resumed(&mut self, now: std::time::Instant) {
        let settled: Vec<_> = self.resuming.iter()
            .filter(|(_, (since, _))| now.duration_since(*since) >= RESUME_SETTLE)
            .map(|(id, _)| id.clone()).collect();
        for id in settled {
            self.resuming.remove(&id);
            if let Some(saved) = self.saved.get_mut(&id) {
                clear_resume_marks(saved);
                self.persist_pending = true;
                self.persist_now = true;
            }
        }
    }

    /// Prepara la cola de una sesión recién reanudada: aviso primero (si su turno se cortó) y cola despausada,
    /// para que lo encolado durante el drenaje se entregue en orden en cuanto la sesión esté lista.
    /// El aviso no se duplica si una reanudación anterior (de otro arranque) ya lo dejó en la cola.
    ///
    /// @throws si falla al refrescar la sesión.
    fn after_auto_resume(&mut self, plan: &mut AutoResume) -> Result<()> {
        let saved = self.saved.get_mut(&plan.id).ok_or_else(not_found)?;
        let notice_id = format!("resume-notice-{}", plan.id.0);
        if plan.notify && !plan.notified && !saved.queue.items.iter().any(|item| item.id == notice_id) {
            saved.queue.items.push_front(crate::session_queue::Item {
                id: notice_id, text: RESUME_NOTICE.into(), files: vec![], uncertain: false,
            });
        }
        plan.notified = true;
        saved.queue.paused = false;
        self.refresh(&plan.id)?;
        self.persist_pending = true;
        Ok(())
    }

    /// Una reanudación falló: la reintenta tras `RESUME_RETRY_DELAY` o, agotados los intentos, deja la
    /// sesión interrumpida (cola en pausa) con el motivo en su conversación.
    fn resume_failed(&mut self, mut plan: AutoResume, reason: &str, now: std::time::Instant) {
        plan.attempts += 1;
        if plan.attempts < RESUME_MAX_ATTEMPTS {
            plan.not_before = now + RESUME_RETRY_DELAY;
            self.resume_queue.push_back(plan);
            return;
        }
        let Some(saved) = self.saved.get_mut(&plan.id) else { return };
        clear_resume_marks(saved);
        saved.queue.paused = true;
        saved.snapshot.summary.end_reason = Some(EndReason::ResumeFailed);
        saved.snapshot.summary.end_detail = Some(reason.chars().take(END_DETAIL_CHARS).collect());
        crate::lifecycle::log(Some(&plan.id.0), "resume_failed", format_args!("attempts={} reason={reason:?}", plan.attempts));
        let position = saved.transcript.len();
        let entry = ChatEntry {
            sequence: position as u64 + 1,
            item: crate::model::ChatItem::Error(format!("No se pudo reanudar la sesión tras el reinicio ({} intentos): {reason}", plan.attempts)),
        };
        saved.transcript.push(entry.clone());
        saved.dirty_history.insert(position);
        saved.revs.touch(position);
        saved.snapshot.history.entries.push(entry);
        saved.snapshot.panels["queue"] = saved.queue.view();
        saved.invalidate_panels_rev();
        saved.snapshot.summary.revision += 1;
        self.journal.push(SessionEvent::Upsert(saved.snapshot.summary.clone()));
        self.persist_pending = true;
        self.persist_now = true;
    }

    /// Atiende lecturas sin efectos y comandos con reserva durable previa.
    pub fn dispatch(&mut self, method: &str, params: &Value) -> Result<Value> {
        match method {
            "sessions_previous" => {
                let path = params["cwd"].as_str().filter(|path| !path.is_empty() && path.len() <= 4096 && !path.contains('\0'))
                    .ok_or_else(|| invalid("carpeta inválida"))?;
                let cwd = agent_team_platform::fsx::canonicalize(Path::new(path)).map_err(invalid)?;
                if !cwd.is_dir() { return Err(invalid("la ruta no es un directorio")); }
                let key = (SessionId(format!("previous:{}", cwd.display())), "previous".into());
                if let Some(task) = self.panel_tasks.get(&key) {
                    return match task.poll() {
                        crate::task::Poll::Ready((content, _)) => { self.panel_tasks.remove(&key); Ok(json!({"ready":true,"entries":content})) }
                        crate::task::Poll::Lost => { self.panel_tasks.remove(&key); Err(unavailable("se interrumpió la lectura del historial")) }
                        crate::task::Poll::Pending => Ok(json!({"ready":false})),
                    };
                }
                if self.panel_tasks.len() >= 8 { return Err(conflict("espera a que terminen las lecturas pendientes")); }
                self.panel_tasks.insert(key, crate::task::Task::spawn(move || {
                    let cwd = cwd.to_string_lossy();
                    let mut entries = crate::store::claude_home().map(|home| crate::store::list_previous(&home, &cwd, 50)).unwrap_or_default();
                    if let Some(home) = crate::store::home_dir() {
                        entries.extend(crate::store::list_previous_cursor(&home.join(".cursor"), &cwd, 50));
                    }
                    entries.sort_by_key(|entry| std::cmp::Reverse(entry.modified));
                    (json!(entries.iter().take(100).map(|entry| json!({
                        "id":entry.session_id,"label":entry.title,"provider":entry.source,
                    })).collect::<Vec<_>>()), None)
                }));
                Ok(json!({"ready":false}))
            }
            "sessions_panel" => {
                let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta sesión"))?.into());
                let panel = params["panel"].as_str().filter(|p| ["worktrees", "flows", "file_index", "documentation"].contains(p)).ok_or_else(|| invalid("panel desconocido"))?;
                let saved = self.saved.get(&id).ok_or_else(not_found)?;
                let key = (id.clone(), panel.to_owned());
                if let Some(task) = self.panel_tasks.get(&key) {
                    return match task.poll() {
                        crate::task::Poll::Ready((content, items)) => {
                            self.panel_tasks.remove(&key);
                            let mut out = json!({"ready":true,"content":content});
                            if let Some(items) = items { out["items"] = items; }
                            Ok(out)
                        }
                        crate::task::Poll::Lost => { self.panel_tasks.remove(&key); Err(unavailable("se interrumpió la lectura del panel")) }
                        crate::task::Poll::Pending => Ok(json!({"ready":false})),
                    };
                }
                if self.panel_tasks.len() >= 8 {
                    self.panel_tasks.retain(|_, task| matches!(task.poll(), crate::task::Poll::Pending));
                    if self.panel_tasks.len() >= 8 { return Err(conflict("hay demasiadas lecturas de paneles pendientes")); }
                }
                let cwd = saved.snapshot.summary.cwd.clone();
                let provider_id = saved.resume.clone().unwrap_or_default();
                let panel = panel.to_owned();
                self.panel_tasks.insert(key, crate::task::Task::spawn(move || read_panel(&cwd, &provider_id, &panel)));
                Ok(json!({"ready":false}))
            }
            "worktrees_cleanup" => self.worktrees_cleanup(params),
            "models_list" => self.models_list(params),
            "sessions_delegate" => self.delegate(params),
            "sessions_attach" => {
                if self.uploads.len() >= 32 { return Err(conflict("demasiados adjuntos; retira los que no uses")); }
                if self.uploads.values().filter(|upload| matches!(upload, Upload::Loading(_))).count() >= 2 {
                    return Err(conflict("hay dos adjuntos procesándose; espera antes de añadir otro"));
                }
                let retained: u64 = self.uploads.values().filter_map(|upload| match upload {
                    Upload::Ready(Ok(file)) => Some(file.bytes as u64), _ => None,
                }).sum();
                if retained >= 64 * 1024 * 1024 { return Err(conflict("retira adjuntos: se alcanzó el límite de memoria de 64 MiB")); }
                let path = params["path"].as_str().filter(|s| !s.is_empty() && s.len() <= 4096 && !s.contains('\0'))
                    .ok_or_else(|| invalid("ruta de adjunto inválida"))?;
                let path = PathBuf::from(path);
                let metadata = std::fs::metadata(&path).map_err(invalid)?;
                if !metadata.is_file() || metadata.len() > 16 * 1024 * 1024 {
                    return Err(invalid("el adjunto debe ser un archivo de hasta 16 MiB"));
                }
                let id = crate::missions::id().map_err(unavailable)?;
                self.uploads.insert(id.clone(), Upload::Loading(crate::task::Task::spawn(move || crate::attach::Attachment::from_path(&path))));
                self.upload_activity.insert(id.clone(), std::time::Instant::now());
                Ok(json!({"attachment":id,"ready":false}))
            }
            "sessions_attachment" => {
                let id = params["attachment"].as_str().ok_or_else(|| invalid("falta attachment"))?;
                if let Some(last_used) = self.upload_activity.get_mut(id) { *last_used = std::time::Instant::now(); }
                match self.uploads.get(id).ok_or_else(not_found)? {
                    Upload::Loading(_) => Ok(json!({"attachment":id,"ready":false})),
                    Upload::Ready(Ok(file)) => Ok(json!({"attachment":id,"ready":true,"name":file.name,"bytes":file.bytes,"media_type":file.media_type})),
                    Upload::Ready(Err(e)) => Err(invalid(e)),
                }
            }
            "sessions_detach" => {
                let id = params["attachment"].as_str().ok_or_else(|| invalid("falta attachment"))?;
                self.uploads.remove(id);
                self.upload_activity.remove(id);
                Ok(json!({"removed":true}))
            }
            "sessions_list" => Ok(json!(self.saved.values().map(|s| &s.snapshot.summary).collect::<Vec<_>>())),
            "sessions_watch" => {
                watch_wait(params)?;
                let replay = params.get("cursor").map(|value| serde_json::from_value(value.clone()).map_err(invalid))
                    .transpose()?.map(|cursor| self.journal.replay(&cursor));
                match replay {
                    Some(Replay::Events(events)) => Ok(json!({"cursor":self.journal.cursor(),"events":events,"resync":false})),
                    _ => self.resync_reply(params),
                }
            }
            "sessions_state" => {
                let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta session"))?.into());
                let saved = self.saved.get(&id).ok_or_else(not_found)?;
                let state = if let Some(live) = self.live.get(&id) {
                    serde_json::to_value(&live.state).map_err(unavailable)?
                } else { saved_view(saved)? };
                Ok(json!({"state":state,"summary":saved.snapshot.summary,"interactions":saved.snapshot.interactions}))
            }
            "session_tool_detail" => {
                let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta session"))?.into());
                let tool_id = params["tool_id"].as_str().filter(|t| !t.is_empty() && t.len() <= 512).ok_or_else(|| invalid("tool_id inválido"))?;
                if !self.saved.contains_key(&id) { return Err(not_found()); }
                let live = self.live.get(&id).and_then(|live| live.state.details.get(tool_id).cloned().or_else(|| live.state.details.get_running(tool_id)));
                let detail = match live {
                    Some(detail) => Some(detail),
                    None => crate::tool_detail_store::find(&self.directory, &id, tool_id).map_err(unavailable)?,
                };
                detail.map(|detail| json!(detail)).ok_or_else(|| ProtocolError::new(ErrorCode::NotFound, "detalle de herramienta no disponible"))
            }
            "sessions_snapshot" => {
                let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta session"))?.into());
                let saved = self.saved.get(&id).ok_or_else(not_found)?;
                if ["after_rev", "after_sequence", "panels_rev"].iter().all(|key| params.get(key).is_none()) {
                    return Ok(json!(saved.snapshot));
                }
                snapshot_delta(saved, params)
            }
            "sessions_history" => {
                let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta session"))?.into());
                let saved = self.saved.get(&id).ok_or_else(not_found)?;
                let before = params.get("before").map(|v| v.as_u64().ok_or_else(|| invalid("before inválido"))).transpose()?
                    .unwrap_or(u64::MAX);
                let limit = params.get("limit").map(|v| v.as_u64().ok_or_else(|| invalid("limit inválido"))).transpose()?.unwrap_or(200);
                if limit == 0 || limit > agent_team_protocol::MAX_PAGE_SIZE as u64 { return Err(invalid("limit fuera de rango")); }
                let end = saved.transcript.partition_point(|entry| entry.sequence < before).max(saved.visible_after);
                let start = end.saturating_sub(limit as usize).max(saved.visible_after);
                Ok(json!(HistoryPage {
                    entries: saved.transcript[start..end].to_vec(),
                    next_before: (start > saved.visible_after).then(|| saved.transcript[start].sequence),
                }))
            }
            "sessions_search" => {
                let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta sesión"))?.into());
                let query = params["query"].as_str().filter(|q| q.len() <= 512).ok_or_else(|| invalid("búsqueda demasiado larga"))?.to_lowercase();
                let saved = self.saved.get(&id).ok_or_else(not_found)?;
                let mut entries = saved.transcript[saved.visible_after..].iter().rev().filter(|entry| {
                    use crate::model::ChatItem;
                    let text = match &entry.item {
                        ChatItem::User(text) | ChatItem::Assistant(text) | ChatItem::Note(text) | ChatItem::Error(text) | ChatItem::Thinking(text) => text.clone(),
                        ChatItem::Tool { name, label, detail, .. } => format!("{name}\n{label}\n{detail}"),
                    };
                    text.to_lowercase().contains(&query)
                }).take(200).cloned().collect::<Vec<_>>();
                entries.reverse();
                Ok(json!(HistoryPage { entries, next_before: None }))
            }
            "session_command" => {
                let request = Request::decode(&serde_json::to_vec(params).map_err(invalid)?)?;
                if let Reservation::Completed(outcome) = self.receipts.reserve(&request)? {
                    return outcome;
                }
                let outcome = self.execute(request.command);
                self.receipts.complete(&request.request_id, outcome.clone())?;
                outcome
            }
            _ => Err(invalid("operación de sesión desconocida")),
        }
    }

    /// Respuesta de `sessions_watch` cuando el cliente no puede continuar desde su cursor.
    ///
    /// Con `light: true` cada entrada de `snapshots` lleva solo `summary` e `interactions`: el cliente
    /// de escritorio no usa los paneles y con 100+ sesiones el resync completo pesaba decenas de MB.
    /// Sin `light` se conserva la forma completa para clientes antiguos.
    ///
    /// @param params parámetros del `sessions_watch`.
    /// @throws `unavailable` con `retry_after_ms` si el vigilante está en modo degradado o hay demasiados resyncs.
    fn resync_reply(&mut self, params: &Value) -> Result<Value> {
        let light = params["light"].as_bool().unwrap_or(false);
        if let Err(retry_after_ms) = self.guard.note_resync(std::time::Instant::now(), light) {
            return Err(ProtocolError::new(ErrorCode::Unavailable, format!("servicio saturado; reintenta en {retry_after_ms} ms")).with_retry_after(retry_after_ms));
        }
        let snapshots: Vec<Value> = if light {
            self.saved.values().map(|s| json!({"summary":s.snapshot.summary,"interactions":s.snapshot.interactions})).collect()
        } else {
            self.saved.values().map(|s| json!(s.snapshot)).collect()
        };
        Ok(json!({"cursor":self.journal.cursor(),"resync":true,"snapshots":snapshots}))
    }

    /// Indica si un `sessions_watch` con espera larga debe aparcarse: pide espera (`wait_ms > 0`)
    /// y su cursor ya coincide con el del diario, así que no hay eventos que entregar.
    ///
    /// @param params parámetros de la petición `sessions_watch`.
    /// @returns la espera máxima si procede aparcar; `None` si debe responderse ya.
    pub fn watch_parkable(&self, params: &Value) -> Option<std::time::Duration> {
        let wait = watch_wait(params).ok().flatten()?;
        let cursor: agent_team_protocol::Cursor = serde_json::from_value(params.get("cursor")?.clone()).ok()?;
        (cursor == self.journal.cursor()).then_some(wait)
    }

    /// Límites de cuenta conocidos, para las vistas de uso del servicio.
    pub fn usage(&self) -> &crate::usage::AccountUsage { &self.usage }

    /// Carpetas de las sesiones que no han terminado (incluye las interrumpidas, que pueden reanudarse).
    fn open_cwds(&self) -> Vec<String> {
        self.saved.values().filter(|s| s.snapshot.summary.status != SessionStatus::Ended)
            .map(|s| s.snapshot.summary.cwd.clone()).collect()
    }

    /// Limpieza de worktrees del repo de una sesión, en dos pasos: `dry_run` clasifica y devuelve un
    /// token; `apply` retira las rutas pedidas solo si el token sigue vigente. Trabaja en otro hilo:
    /// se repite la misma petición hasta que responde `ready`.
    ///
    /// @param params `session`, `mode` (`dry_run` | `apply`) y, para `apply`, `paths` y `token`.
    /// @returns `{ready:false}` o `{ready:true, mode, ...}` con `items` y `token` (dry_run) o `results` (apply).
    /// @throws `invalid_request` por parámetros inválidos; `conflict` si el token venció; `busy` si hay
    /// demasiadas limpiezas pendientes; `not_found` sin sesión.
    fn worktrees_cleanup(&mut self, params: &Value) -> Result<Value> {
        let id = SessionId(params["session"].as_str().ok_or_else(|| invalid("falta sesión"))?.into());
        let mode = params["mode"].as_str().filter(|m| ["dry_run", "apply"].contains(m)).ok_or_else(|| invalid("mode debe ser dry_run o apply"))?;
        let cwd = self.saved.get(&id).ok_or_else(not_found)?.snapshot.summary.cwd.clone();
        let apply = if mode == "apply" { Some(cleanup_apply_args(params)?) } else { None };
        let key = (id, format!("worktrees_cleanup:{mode}:{}", apply.as_ref().map(|(token, paths)| format!("{token}:{}", paths.join("\n"))).unwrap_or_default()));
        self.expire_cleanup_tasks(std::time::Instant::now());
        if let Some((_, task)) = self.cleanup_tasks.get(&key) {
            return match task.poll() {
                crate::task::Poll::Ready(result) => { self.cleanup_tasks.remove(&key); result }
                crate::task::Poll::Lost => { self.cleanup_tasks.remove(&key); Err(unavailable("se interrumpió la limpieza de worktrees")) }
                crate::task::Poll::Pending => Ok(json!({"ready":false})),
            };
        }
        if self.cleanup_tasks.len() >= CLEANUP_TASKS_MAX {
            return Err(busy("hay demasiadas limpiezas de worktrees pendientes; reintenta en unos segundos"));
        }
        let open = self.open_cwds();
        self.cleanup_tasks.insert(key, (std::time::Instant::now(), crate::task::Task::spawn(move || run_cleanup(&cwd, &open, apply))));
        Ok(json!({"ready":false}))
    }

    /// Descarta las tareas de limpieza que nadie recogió en `CLEANUP_TASK_TTL` (terminadas o aún en curso).
    ///
    /// Sin esto, un cliente que se va sin repetir la petición dejaría ocupado el cupo para siempre.
    /// Un hilo todavía en curso no se interrumpe: termina solo y su resultado se descarta.
    ///
    /// @param now instante de referencia.
    fn expire_cleanup_tasks(&mut self, now: std::time::Instant) {
        self.cleanup_tasks.retain(|_, (started, _)| now.saturating_duration_since(*started) < CLEANUP_TASK_TTL);
    }

    /// Catálogo de modelos de un agente, el mismo que usan F7 y el selector de misiones de la TUI:
    /// el que anuncian sus sesiones activas y, si no hay ninguna, los de la configuración.
    ///
    /// @param params `agent` (`claude`, `codex` o `cursor`) y `config` opcional (ruta del config).
    /// @returns `{agent, models, detected, default, current}`; `models` va ordenado y sin repetidos.
    /// @throws `invalid_request` si el agente es desconocido o la configuración no se puede leer.
    fn models_list(&self, params: &Value) -> Result<Value> {
        let kind = params["agent"].as_str().and_then(BackendKind::from_name).ok_or_else(|| invalid("agent debe ser claude, codex o cursor"))?;
        let config = params.get("config").filter(|v| !v.is_null())
            .map(|v| v.as_str().filter(|p| !p.is_empty() && p.len() <= 4096 && !p.contains('\0')).ok_or_else(|| invalid("config inválido")))
            .transpose()?;
        let settings = Config::load(config.map(PathBuf::from)).map_err(invalid)?.agent(kind);
        let announced = self.live.iter().filter(|(id, _)| self.saved[*id].snapshot.summary.agent == kind);
        let mut models: Vec<String> = announced.clone().flat_map(|(_, live)| live.state.available_models.iter().cloned()).collect();
        let detected = !models.is_empty();
        if !detected {
            models.extend(settings.model_cycle.iter().cloned());
            models.push(settings.model.clone());
        }
        models.retain(|model| !model.trim().is_empty());
        models.sort();
        models.dedup();
        let mut current: Vec<String> = announced.map(|(_, live)| live.state.model.clone()).filter(|m| !m.is_empty()).collect();
        current.sort();
        current.dedup();
        Ok(json!({"agent":kind.as_str(),"models":models,"detected":detected,"default":settings.model,"current":current}))
    }

    /// Conserva deduplicación y límite de delegaciones al independizar MCP de la TUI.
    fn delegate(&mut self, params: &Value) -> Result<Value> {
        let request = Request::decode(&serde_json::to_vec(&json!({
            "version":agent_team_protocol::VERSION,"request_id":params["request_id"],
            "command":{"type":"send","data":{"session":params["session"],"text":params["prompt"],"attachments":[]}}
        })).map_err(invalid)?)?;
        if let Reservation::Completed(outcome) = self.receipts.reserve(&request)? { return outcome; }
        let outcome = (|| {
            let Command::Send { session, text, .. } = &request.command else { unreachable!() };
            let record = self.saved.get(session).ok_or_else(not_found)?;
            if let Some(mission) = crate::team_app::extract_mission_id(text) {
                let cfg = Config::load(record.config.as_ref().map(PathBuf::from)).map_err(invalid)?;
                let count = self.delegates.entry(mission).or_default();
                if *count >= cfg.teams.max_delegate_per_turn as usize {
                    return Err(conflict("límite de delegaciones por misión"));
                }
                *count += 1;
            }
            self.execute(request.command.clone())
        })();
        self.receipts.complete(&request.request_id, outcome.clone())?;
        outcome
    }

    /// Procesa un lote acotado por agente y actualiza el estado que verán los clientes.
    ///
    /// Las conversaciones nuevas se añaden de inmediato a su archivo (es un append barato) y un
    /// cambio de `resume` fuerza la escritura de `sessions.json`; el resto (streaming, actividad,
    /// paneles) se agrupa y se escribe cada `PERSIST_INTERVAL` o al cerrar (`flush`).
    ///
    /// @throws si falla el guardado del consumo, de una conversación o del archivo de sesiones.
    pub fn tick(&mut self) -> Result<()> {
        const ATTACHMENT_IDLE_TTL: std::time::Duration = std::time::Duration::from_secs(30 * 60);
        self.upload_activity.retain(|_, at| at.elapsed() < ATTACHMENT_IDLE_TTL);
        self.uploads.retain(|id, _| self.upload_activity.contains_key(id));
        for upload in self.uploads.values_mut() {
            let Upload::Loading(task) = upload else { continue };
            match task.poll() {
                crate::task::Poll::Ready(result) => *upload = Upload::Ready(result),
                crate::task::Poll::Lost => *upload = Upload::Ready(Err("se interrumpió la lectura del adjunto".into())),
                crate::task::Poll::Pending => {}
            }
        }
        let mut dirty = self.advance_auto_resume()?;
        let woke = self.clock.tick();
        if woke { crate::lifecycle::log(None, "system_resume", "salto del reloj de pared entre ticks"); }
        let ids: Vec<_> = self.live.keys().cloned().collect();
        let mut closed = false;
        for id in ids {
            let live = self.live.get_mut(&id).expect("sesión existente");
            if woke { live.after_suspend(); }
            let mut changed = false;
            let mut exit: Option<ExitDetail> = None;
            if let Some(task) = live.models_task.as_mut() {
                match task.poll() {
                    crate::task::Poll::Ready(models) => {
                        live.state.apply(crate::event::Event::ModelCatalog(models));
                        live.models_task = None;
                        changed = true;
                    }
                    crate::task::Poll::Lost => live.models_task = None,
                    crate::task::Poll::Pending => {}
                }
            }
            for _ in 0..256 {
                let message = live.events.try_recv();
                if matches!(message, Ok(HostMsg::Events(_) | HostMsg::Stderr(_))) {
                    changed |= live.hear_from_agent();
                }
                match message {
                    Ok(HostMsg::Events(events)) => {
                        for event in events {
                            let refresh_plan = matches!(&event, crate::event::Event::PlanFile { .. } | crate::event::Event::PlanDraft { .. } | crate::event::Event::TurnResult { .. });
                            match &event {
                                crate::event::Event::RateLimit(limit) => {
                                    let (changed, notice) = self.usage.update(self.saved[&id].snapshot.summary.agent, *limit, crate::store::now_secs());
                                    self.usage_dirty |= changed;
                                    if let Some(notice) = notice { live.state.provider_note(notice); }
                                }
                                crate::event::Event::ControlError { request_id, .. }
                                    if live.model_before.as_ref().is_some_and(|(id, _)| id == request_id) => {
                                        if let Some((_, model)) = live.model_before.take() { live.state.model = model; }
                                    }
                                crate::event::Event::ControlOk { request_id }
                                    if live.model_before.as_ref().is_some_and(|(id, _)| id == request_id) => live.model_before = None,
                                _ => {}
                            }
                            if matches!(event, crate::event::Event::Reset) {
                                live.history_base = self.saved[&id].transcript.len() as u64;
                                let saved = self.saved.get_mut(&id).expect("sesión guardada");
                                saved.visible_after = live.history_base as usize;
                                saved.resume = None;
                                saved.revs.reset();
                                self.persist_now = true;
                            }
                            let task_parent = match &event {
                                crate::event::Event::TaskDone { task_id, .. } => live.state.agents.iter().rev().find(|a| &a.task_id == task_id && a.done.is_none()).map(|a| a.tool_use_id.as_str()).filter(|id| !id.is_empty()),
                                _ => None,
                            };
                            let saved = self.saved.get_mut(&id).expect("sesión guardada");
                            if record_agent_activity(&mut saved.snapshot.panels, &event, task_parent) {
                                saved.invalidate_panels_rev();
                            }
                            let pause_cursor_ask = matches!(&event, crate::event::Event::Ask { .. })
                                && self.saved[&id].snapshot.summary.agent == BackendKind::Cursor;
                            live.state.apply(event);
                            if pause_cursor_ask {
                                let _ = live.host.interrupt();
                            }
                            self.usage_dirty |= self.usage.observe_window(self.saved[&id].snapshot.summary.agent, live.state.context_window);
                            if refresh_plan {
                                if let Some(path) = live.state.plan_path.as_ref() {
                                    match crate::plans::read_plan_text(path) {
                                        Ok(markdown) => live.state.plan_markdown = Some(markdown),
                                        Err(error) => live.state.chat.push(crate::model::ChatItem::Error(format!("No se pudo abrir el plan: {error}"))),
                                    }
                                }
                                if let Some(markdown) = live.state.plan_markdown.as_deref()
                                    && let Some(items) = crate::plans::plan_items_from_markdown(markdown) {
                                    live.state.apply(crate::event::Event::PlanUpdated(items));
                                }
                            }
                            capture_history(self.saved.get_mut(&id).expect("sesión guardada"), live);
                        }
                        changed = true;
                    }
                    Ok(HostMsg::Stderr(line)) => {
                        live.last_stderr = Some(line.chars().take(END_DETAIL_CHARS).collect());
                        live.state.provider_note(line);
                        capture_history(self.saved.get_mut(&id).expect("sesión guardada"), live);
                        changed = true;
                    }
                    Ok(HostMsg::Exited { code, signal, stderr_tail }) => {
                        exit = Some(ExitDetail { code, signal, stderr_tail: stderr_tail.or_else(|| live.last_stderr.clone()) });
                        break;
                    }
                    Err(std::sync::mpsc::TryRecvError::Disconnected) => {
                        exit = Some(ExitDetail { stderr_tail: live.last_stderr.clone(), ..ExitDetail::default() });
                        break;
                    }
                    Err(std::sync::mpsc::TryRecvError::Empty) => break,
                }
            }
            let death = exit.or_else(|| live.detect_exit()).map(|detail| {
                let (reason, text) = detail.classify(live.interrupted_recently());
                (blame_suspension(reason, self.clock.recently_woke()), text)
            });
            match &death {
                Some((reason, detail)) => {
                    live.announce_exit(*reason, detail);
                    changed = true;
                }
                None => changed |= live.note_silence(),
            }
            if changed {
                self.refresh(&id)?;
                dirty = true;
            }
            if let Some((reason, detail)) = death {
                closed = true;
                self.bury(&id, reason, &detail);
            } else if self.deliver_queued(&id)? || self.hibernate_if_due(&id) {
                dirty = true;
            }
        }
        dirty |= self.advance_relays()?;
        if let Some(limit) = self.usage_refresh.poll() {
            let (_, notice) = self.usage.update(BackendKind::Claude, limit, crate::store::now_secs());
            self.usage_dirty = true;
            for (id, saved) in &mut self.saved {
                if saved.snapshot.summary.agent != BackendKind::Claude { continue; }
                saved.snapshot.panels["rate_limit"] = json!(self.usage.of(BackendKind::Claude));
                saved.snapshot.summary.revision += 1;
                self.journal.push(SessionEvent::Upsert(saved.snapshot.summary.clone()));
                if let Some(notice) = &notice
                    && let Some(live) = self.live.get_mut(id) {
                    live.state.provider_note(notice.clone());
                }
            }
            dirty = true;
        }
        self.persist_pending |= dirty;
        self.guarded_flush(closed);
        Ok(())
    }

    /// Guarda lo pendiente al final de un tick sin propagar fallos de E/S: un disco lleno o un guardado
    /// roto se registran y se reintentan con espera creciente en vez de tumbar el servicio.
    ///
    /// El intervalo de guardado se alarga en modo degradado y la revisión periódica del vigilante
    /// (RSS, métricas) corre aquí.
    ///
    /// @param closed una sesión terminó en este tick: se guarda sin esperar al intervalo.
    fn guarded_flush(&mut self, closed: bool) {
        let now = std::time::Instant::now();
        self.guard.poll(now, crate::service_guard::rss_bytes);
        if !self.persist_gate.ready(now) { return; }
        let interval = self.guard.persist_interval(PERSIST_INTERVAL);
        let due = self.persist_pending && (self.persist_now || closed || self.last_persist.elapsed() >= interval);
        let result = self.save_usage().and_then(|()| self.append_history()).and_then(|()| if due { self.persist() } else { Ok(()) });
        match result {
            Ok(()) => self.persist_gate.succeeded(),
            Err(error) => self.persist_gate.failed(now, "persist", error),
        }
    }

    /// Fallos de guardado seguidos y modo degradado, para el estado que anuncia el servicio.
    ///
    /// @returns `(fallos seguidos, degradado, RSS en bytes)`.
    pub fn health(&self) -> (u32, bool, Option<u64>) {
        (self.persist_gate.failures(), self.guard.degraded(), self.guard.rss())
    }

    /// Escribe de inmediato lo diferido por el bucle de eventos; no hace nada si no hay cambios pendientes.
    ///
    /// @throws si no se pudo guardar el archivo de sesiones.
    pub fn flush(&mut self) -> Result<()> {
        if self.persist_pending { self.persist()?; }
        self.save_usage()
    }

    fn execute(&mut self, command: Command) -> Result<Value> {
        if let Command::Create { agent, cwd, config, resume, options } = command {
            return self.create(agent, cwd, config, resume, options);
        }
        if let Command::Delete { session, confirmation } = &command {
            if confirmation != &session.0 { return Err(invalid("confirmación incorrecta")); }
            return self.delete(session);
        }
        let id = match &command {
            Command::Rename { session, .. } | Command::Send { session, .. } |
            Command::Interrupt { session } | Command::Restart { session } |
            Command::Finish { session } | Command::Resolve { session, .. } |
            Command::SetModel { session, .. } | Command::SetPermissionMode { session, .. } |
            Command::SetCollaborationMode { session, .. } | Command::Compact { session, .. } |
            Command::LoadPlan { session, .. } | Command::ImplementPlan { session, .. } |
            Command::Relay { session } | Command::RelayCancel { session } => session.clone(),
            Command::PauseQueue { session } | Command::ResumeQueue { session } |
            Command::DiscardQueued { session, .. } | Command::EditQueued { session, .. } |
            Command::MoveQueued { session, .. } | Command::Delete { session, .. } => session.clone(),
            Command::Create { .. } => unreachable!(),
        };
        if !self.saved.contains_key(&id) { return Err(not_found()); }
        let reopens = needs_live_agent(&command) || matches!(command, Command::Restart { .. });
        if needs_live_agent(&command) { self.wake(&id)?; }
        match command {
            Command::Rename { label, .. } => self.saved.get_mut(&id).expect("sesión").snapshot.summary.label = label,
            Command::PauseQueue { .. } => self.saved.get_mut(&id).expect("sesión").queue.paused = true,
            Command::ResumeQueue { .. } => {
                if self.saved[&id].queue.items.iter().any(|item| item.uncertain) {
                    return Err(conflict("hay una entrega incierta; revisa y retira ese mensaje antes de continuar"));
                }
                self.saved.get_mut(&id).expect("sesión").queue.paused = false;
            }
            Command::DiscardQueued { entry, .. } => {
                let queue = &mut self.saved.get_mut(&id).expect("sesión").queue;
                let index = queue.items.iter().position(|item| item.id == entry)
                    .ok_or_else(|| conflict("el mensaje ya no está en la cola"))?;
                queue.items.remove(index);
            }
            Command::EditQueued { entry, text, .. } => {
                let queue = &mut self.saved.get_mut(&id).expect("sesión").queue;
                queue.edit(&entry, text).map_err(conflict)?;
            }
            Command::MoveQueued { entry, before, .. } => {
                let queue = &mut self.saved.get_mut(&id).expect("sesión").queue;
                queue.move_before(&entry, before.as_deref()).map_err(conflict)?;
            }
            Command::Finish { .. } => {
                self.live.remove(&id);
                let saved = self.saved.get_mut(&id).expect("sesión");
                saved.queue.paused = true;
                clear_resume_marks(saved);
                settle_dead_session(saved);
                saved.snapshot.summary.status = SessionStatus::Ended;
                saved.snapshot.summary.end_reason = Some(EndReason::UserClosed);
                saved.snapshot.summary.end_detail = None;
                crate::lifecycle::log(Some(&id.0), "user_closed", "");
            }
            // Recuperar una sesión relevada que sigue viva («Deshacer» el relevo) no relanza nada: solo
            // cancela su cierre aplazado, lo que se hace tras el éxito del comando.
            Command::Restart { .. } if self.live.contains_key(&id) && self.saved[&id].relayed_to.is_some() => {}
            Command::Restart { .. } => self.restart(&id)?,
            Command::Resolve { interaction_id, expected_revision, reply, .. } => {
                self.resolve(&id, &interaction_id, expected_revision, reply)?;
            }
            Command::Relay { .. } => self.relay_now(&id)?,
            Command::RelayCancel { .. } => self.relay_cancel(&id)?,
            other => self.control(&id, other)?,
        }
        if reopens { self.relay_keep_open(&id); }
        if self.live.contains_key(&id) { self.refresh(&id)?; }
        else {
            let saved = self.saved.get_mut(&id).expect("sesión");
            saved.snapshot.panels["queue"] = saved.queue.view();
            saved.invalidate_panels_rev();
            saved.snapshot.summary.revision += 1;
            self.journal.push(SessionEvent::Upsert(saved.snapshot.summary.clone()));
        }
        self.persist()?;
        Ok(json!({"session":id,"revision":self.saved[&id].snapshot.summary.revision}))
    }

    /// Borra el registro y el historial de Agent Team. La marca durable permite terminar la limpieza tras una caída.
    /// Requiere una sesión detenida; no elimina archivos ni historiales de los proveedores.
    fn delete(&mut self, id: &SessionId) -> Result<Value> {
        if self.live.contains_key(id) { return Err(conflict("cierra la sesión antes de eliminarla")); }
        if self.deleted.contains(id) {
            crate::session_archive::remove(&self.directory, id).map_err(unavailable)?;
            return Ok(json!({"deleted":id}));
        }
        let saved = self.saved.remove(id).ok_or_else(not_found)?;
        self.deleted.insert(id.clone());
        if let Err(error) = self.persist() {
            self.deleted.remove(id);
            self.saved.insert(id.clone(), saved);
            return Err(error);
        }
        self.panel_tasks.retain(|(session, _), _| session != id);
        self.journal.push(SessionEvent::Removed { session: id.clone() });
        crate::session_archive::remove(&self.directory, id).map_err(unavailable)?;
        Ok(json!({"deleted":id}))
    }

    fn create(&mut self, agent: BackendKind, cwd: String, config: Option<String>, resume: Option<String>, options: Option<agent_team_core::agent::AgentCfg>) -> Result<Value> {
        if self.draining { return Err(conflict("el servicio se está reiniciando; reintenta en unos segundos")); }
        let cwd = std::fs::canonicalize(cwd).map_err(invalid)?;
        if !cwd.is_dir() { return Err(invalid("cwd no es un directorio")); }
        let config = config.map(std::fs::canonicalize).transpose().map_err(invalid)?
            .map(|p| p.to_string_lossy().into_owned());
        let cwd = cwd.to_string_lossy().into_owned();
        if let Some(resume_id) = &resume
            && let Some((id, record)) = self.saved.iter().find(|(id, record)| {
                record.resume.as_ref() == Some(resume_id) && record.snapshot.summary.cwd == cwd
                    && record.snapshot.summary.agent == agent && self.live.contains_key(*id)
            }) {
                return Ok(json!({"session":id,"revision":record.snapshot.summary.revision}));
        }
        self.check_capacity(config.as_deref())?;
        let id = SessionId(crate::missions::id().map_err(unavailable)?);
        let mut live = launch(&id, agent, &cwd, config.as_deref(), resume.clone(), options.clone())?;
        live.state.context_window = self.usage.initial_window(agent, live.state.context_window);
        let summary = SessionSummary {
            id: id.clone(), label: agent.label().into(), project: Path::new(&cwd).file_name().unwrap_or_default().to_string_lossy().into_owned(),
            cwd, agent, status: SessionStatus::Starting, active_agents: 0, revision: 0,
            end_reason: None, end_detail: None, silent_since: None, relay: None,
            capabilities: AgentCapabilities {
                compact: agent.can_compact(), permissions: true, questions: true,
                images: true, model_selection: true, collaboration_mode: agent == BackendKind::Codex,
                accepts_while_busy: agent.accepts_while_busy(),
            },
        };
        self.saved.insert(id.clone(), Saved {
            snapshot: SessionSnapshot {
                summary, history: HistoryPage { entries: vec![], next_before: None },
                interactions: vec![], model: live.state.model.clone(),
                permission_mode: live.state.permission_mode.clone(),
                collaboration_mode: live.state.collaboration_mode.clone(),
                streaming: String::new(), thinking: String::new(), panels: json!({}),
            }, config, resume, options, visible_after: 0, queue: Default::default(), resume_on_start: false, resume_turn_cut: false, resume_attempts: 0, relayed_from: None, relayed_to: None, relay_chain: 0, transcript: vec![], dirty_history: Default::default(), archive_ready: false, view: None, revs: Default::default(), panels_rev: Default::default(),
        });
        self.live.insert(id.clone(), live);
        self.refresh(&id)?;
        self.persist()?;
        Ok(json!({"session":id,"revision":0}))
    }

    fn restart(&mut self, id: &SessionId) -> Result<()> {
        if self.draining { return Err(conflict("el servicio se está reiniciando; reintenta en unos segundos")); }
        if self.live.contains_key(id) { return Err(conflict("interrumpe o finaliza la sesión antes de recuperarla")); }
        let saved = &self.saved[id];
        self.check_capacity(saved.config.as_deref())?;
        let summary = &saved.snapshot.summary;
        let mut live = launch(id, summary.agent, &summary.cwd, saved.config.as_deref(), saved.resume.clone(), saved.options.clone())?;
        live.state.context_window = self.usage.initial_window(summary.agent, live.state.context_window);
        let start = saved.transcript.len().saturating_sub(crate::model::MAX_CHAT).max(saved.visible_after);
        live.state.chat = saved.transcript[start..].iter().map(|entry| entry.item.clone()).collect();
        live.state.trimmed = 0;
        live.history_base = start as u64;
        self.live.insert(id.clone(), live);
        Ok(())
    }

    /// Aplica el límite del perfil a los proveedores vivos, incluso sin ventanas conectadas.
    fn check_capacity(&self, config: Option<&str>) -> Result<()> {
        let maximum = Config::load(config.map(PathBuf::from)).map_err(invalid)?.claude.max_sessions;
        if self.live.len() >= maximum {
            return Err(conflict(format!("límite de {maximum} sesiones activas; finaliza una antes de abrir otra")));
        }
        Ok(())
    }

    fn control(&mut self, id: &SessionId, command: Command) -> Result<()> {
        let agent = self.saved[id].snapshot.summary.agent;
        let relaying = self.relay_in_flight(id);
        let live = self.live.get_mut(id).ok_or_else(|| conflict("sesión interrumpida; requiere recuperación explícita"))?;
        match command {
            Command::LoadPlan { path, .. } => {
                use std::io::Read;
                if live.state.busy || live.state.pending.is_some() || live.state.pending_ask.is_some() {
                    return Err(conflict("espera a que termine el turno antes de abrir otro plan"));
                }
                let path = Path::new(&self.saved[id].snapshot.summary.cwd).join(path).canonicalize().map_err(invalid)?;
                let file = std::fs::File::open(&path).map_err(invalid)?;
                let metadata = file.metadata().map_err(invalid)?;
                if !metadata.is_file() || metadata.len() > 1024 * 1024 { return Err(invalid("el plan debe ser un archivo de hasta 1 MiB")); }
                let mut markdown = String::new();
                file.take(1024 * 1024 + 1).read_to_string(&mut markdown).map_err(invalid)?;
                if markdown.len() > 1024 * 1024 || markdown.trim().is_empty() { return Err(invalid("plan vacío o demasiado grande")); }
                live.state.plan_path = Some(path);
                live.state.plan_markdown = Some(markdown.clone());
                live.state.apply(crate::event::Event::PlanUpdated(crate::plans::plan_items_from_markdown(&markdown).unwrap_or_default()));
            }
            Command::ImplementPlan { expected_revision, .. } => {
                if self.saved[id].snapshot.summary.revision != expected_revision {
                    return Err(conflict("el plan o la sesión cambió; revisa la versión actual antes de implementar"));
                }
                if live.state.busy || live.state.pending.is_some() || live.state.pending_ask.is_some() {
                    return Err(conflict("responde la interacción pendiente antes de implementar"));
                }
                if live.state.permission_mode == "plan" || live.state.collaboration_mode == "plan" {
                    return Err(conflict("elige un modo de ejecución en Opciones de sesión y vuelve a implementar el plan"));
                }
                let markdown = live.state.plan_markdown.as_deref().filter(|text| !text.trim().is_empty())
                    .ok_or_else(|| conflict("no hay un plan abierto"))?;
                let text = format!("Implementa este plan aceptado:\n\n{markdown}");
                live.host.send_user(&text, &[]).map_err(uncertain)?;
                live.state.user_sent(&text);
                live.state.plan_review = false;
            }
            Command::Send { text, attachments, .. } => {
                if text.trim() == "/clear" && attachments.is_empty() && agent != BackendKind::Claude {
                    if live.state.busy || live.state.pending.is_some() || live.state.pending_ask.is_some() {
                        return Err(conflict("interrumpe el turno antes de limpiar la conversación"));
                    }
                    live.host.clear_session().map_err(uncertain)?;
                    live.history_base = self.saved[id].transcript.len() as u64;
                    let saved = self.saved.get_mut(id).expect("sesión guardada");
                    saved.visible_after = live.history_base as usize;
                    saved.resume = None;
                    saved.revs.reset();
                    live.state.apply(crate::event::Event::Reset);
                    return Ok(());
                }
                let images = attachments.iter().map(|id| match self.uploads.get(id) {
                    Some(Upload::Ready(Ok(file))) => Ok(file.clone()),
                    Some(Upload::Ready(Err(e))) => Err(invalid(e)),
                    Some(Upload::Loading(_)) => Err(conflict("el adjunto todavía se está leyendo")),
                    None => Err(invalid("adjunto desconocido; vuelve a adjuntarlo")),
                }).collect::<Result<Vec<_>>>()?;
                if images.iter().map(|f| f.data.len()).sum::<usize>() > 32 * 1024 * 1024 {
                    return Err(invalid("los adjuntos superan 32 MiB en base64"));
                }
                let waiting = live.state.pending.is_some() || live.state.pending_ask.is_some();
                if self.draining || waiting || relaying || live.state.busy && !agent.accepts_while_busy() || !self.saved[id].queue.items.is_empty() {
                    let bytes = text.len() + images.iter().map(|file| file.data.len()).sum::<usize>();
                    let retained = self.saved.values().map(|saved| saved.queue.bytes()).sum::<usize>();
                    if self.saved[id].queue.items.len() >= crate::session_queue::MAX_ITEMS
                        || retained + bytes > crate::session_queue::MAX_BYTES {
                        return Err(conflict("cola llena: máximo 32 mensajes por sesión y 64 MiB en total"));
                    }
                    let item = crate::session_queue::Item {
                        id: crate::missions::id().map_err(unavailable)?, text,
                        files: images.into_iter().map(Into::into).collect(), uncertain: false,
                    };
                    self.saved.get_mut(id).expect("sesión").queue.items.push_back(item);
                    for attachment in attachments {
                        self.uploads.remove(&attachment);
                        self.upload_activity.remove(&attachment);
                    }
                    return Ok(());
                }
                live.host.send_user(&text, &images).map_err(uncertain)?;
                if self.saved[id].snapshot.summary.label == agent.label() && !text.trim_start().starts_with('/')
                    && let Some(label) = crate::store::session_title_from_text(&text) {
                    self.saved.get_mut(id).expect("sesión existente").snapshot.summary.label = label;
                }
                let shown = if images.is_empty() { text } else {
                    format!("{text}\nAdjuntos: {}", images.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(", "))
                };
                live.state.user_sent(&shown);
                for id in attachments {
                    self.uploads.remove(&id);
                    self.upload_activity.remove(&id);
                }
            }
            Command::Interrupt { .. } => {
                self.saved.get_mut(id).expect("sesión").queue.paused = true;
                live.interrupted_at = Some(std::time::Instant::now());
                live.host.interrupt().map_err(uncertain)?;
            }
            Command::SetModel { model, .. } => {
                let request_id = live.host.set_model(&model).map_err(uncertain)?;
                live.model_before = Some((request_id, std::mem::replace(&mut live.state.model, model)));
            }
            Command::SetPermissionMode { mode, .. } => {
                if !live.permission_modes.contains(&mode) {
                    return Err(invalid("el modo no está habilitado en el perfil de este proveedor"));
                }
                live.host.set_permission_mode(&mode).map_err(uncertain)?;
            }
            Command::SetCollaborationMode { mode, .. } => {
                let Backend::Codex(host) = &mut live.host else { return Err(unsupported("colaboración requiere Codex")); };
                host.set_collaboration_mode(&mode).map_err(invalid)?;
                live.state.collaboration_mode = mode;
            }
            Command::Compact { instructions, .. } => match &mut live.host {
                Backend::Codex(host) => {
                    host.compact().map_err(uncertain)?;
                    if agent_team_protocol::sanitize_compact_instructions(instructions.as_deref()).is_some() {
                        live.state.chat.push(crate::model::ChatItem::Note("Codex compacta sin instrucciones: se ignoraron las indicaciones".into()));
                    }
                }
                Backend::Claude(host) => host.send_user(&agent_team_protocol::compact_prompt(instructions.as_deref())).map_err(uncertain)?,
                Backend::Cursor(_) => return Err(unsupported("Cursor gestiona su contexto automáticamente")),
            },
            _ => return Err(invalid("comando no aplicable")),
        }
        Ok(())
    }

    fn resolve(&mut self, id: &SessionId, interaction_id: &str, revision: u64, reply: InteractionReply) -> Result<()> {
        let interaction = self.saved[id].snapshot.interactions.iter()
            .find(|i| i.id == interaction_id).ok_or_else(|| conflict("interacción ya resuelta o retirada"))?;
        let live = self.live.get_mut(id).ok_or_else(|| conflict("sesión interrumpida"))?;
        if interaction.revision != revision {
            return Err(conflict("revisión de interacción obsoleta"));
        }
        if live.state.plan_review
            && (interaction_id == PLAN_REVIEW_ID || matches!(interaction.kind, InteractionKind::Plan))
            && live.state.pending.as_ref().is_none_or(|p| !p.is_plan())
        {
            match reply {
                InteractionReply::Deny { .. } => {
                    live.state.plan_review = false;
                    live.state.chat.push(crate::model::ChatItem::Note("plan rechazado · no se implementará".into()));
                    return Ok(());
                }
                InteractionReply::Allow { updates } => {
                    let mode = updates.iter().find_map(|u| u.get("mode").and_then(Value::as_str).filter(|m| !m.is_empty())).unwrap_or("default");
                    if live.state.permission_mode == "plan" || live.state.collaboration_mode == "plan" {
                        live.host.set_permission_mode(mode).map_err(uncertain)?;
                        live.state.permission_mode = mode.to_string();
                    }
                    let markdown = live.state.plan_markdown.as_deref().filter(|t| !t.trim().is_empty())
                        .ok_or_else(|| conflict("no hay un plan abierto"))?;
                    let text = format!("Implementa este plan aceptado:\n\n{markdown}");
                    live.host.send_user(&text, &[]).map_err(uncertain)?;
                    live.state.user_sent(&text);
                    live.state.plan_review = false;
                    return Ok(());
                }
                InteractionReply::Answers { .. } => return Err(invalid("un plan no acepta respuestas de formulario")),
            }
        }
        if let Some(form) = live.state.pending_ask.as_ref().filter(|f| f.request_id == interaction_id) {
            let response = match reply {
                InteractionReply::Deny { .. } => crate::ask::cancelled_response(),
                InteractionReply::Answers { answers } => {
                    let answers = answers.as_object().ok_or_else(|| invalid("answers debe ser un objeto"))?;
                    let mut completed = form.clone();
                    for (index, question) in form.questions.iter().enumerate() {
                        let text = answer_text_for(question, answers)
                            .ok_or_else(|| invalid("responde todas las preguntas"))?;
                        completed.others[index] = text;
                    }
                    json!({"behavior":"allow","updatedInput":completed.updated_input()})
                }
                InteractionReply::Allow { .. } => return Err(invalid("la pregunta requiere respuestas")),
            };
            let result = live.host.respond(interaction_id, response).map_err(uncertain);
            live.state.take_ask();
            if let Err(error) = result {
                self.refresh(id)?;
                self.persist()?;
                return Err(error);
            }
            return Ok(());
        }
        let request = live.state.pending.as_ref().filter(|p| p.request_id == interaction_id)
            .ok_or_else(|| unsupported("la interacción requiere el formulario de preguntas"))?;
        let reply = match reply {
            InteractionReply::Allow { updates } => PermissionReply::Allow(updates),
            InteractionReply::Deny { reason } => PermissionReply::Deny(reason),
            InteractionReply::Answers { .. } => return Err(invalid("un permiso no acepta respuestas de formulario")),
        };
        let result = live.host.answer_permission(interaction_id, &reply, &request.input).map_err(uncertain);
        live.state.take_permission();
        if result.is_err() {
            self.refresh(id)?;
            self.persist()?;
        }
        result
    }

    /// Panel `team` de una sesión: la misión abierta cuyo equipo incluye su carpeta, si la hay.
    fn team_panel(&self, id: &SessionId) -> Option<Value> {
        let cwd = &self.saved.get(id)?.snapshot.summary.cwd;
        let view = panel_items::team_for(&self.team_views, cwd)?;
        Some(view.to_json(|path| self.session_in(path)))
    }

    /// Sesión del servicio que trabaja en una carpeta; prefiere una activa.
    fn session_in(&self, path: &str) -> Option<String> {
        let mut found = self.saved.iter().filter(|(_, saved)| saved.snapshot.summary.cwd == path);
        let first = found.next()?;
        let chosen = std::iter::once(first).chain(found).find(|(id, _)| self.live.contains_key(*id)).unwrap_or(first);
        Some(chosen.0.0.clone())
    }

    /// Publica las misiones abiertas; refresca las sesiones cuyo panel `team` cambió.
    ///
    /// @param views una vista por misión abierta (`TeamView::of_mission`).
    /// @throws si no se pudo refrescar o guardar una sesión.
    pub fn set_team_views(&mut self, views: Vec<TeamView>) -> Result<()> {
        if views == self.team_views { return Ok(()); }
        let previous = std::mem::replace(&mut self.team_views, views);
        let affected: Vec<SessionId> = self.live.keys().filter(|id| {
            let cwd = &self.saved[*id].snapshot.summary.cwd;
            panel_items::team_for(&previous, cwd) != panel_items::team_for(&self.team_views, cwd)
        }).cloned().collect();
        for id in &affected { self.refresh(id)?; }
        if !affected.is_empty() { self.persist()?; }
        Ok(())
    }

    /// Vista restaurable del estado vivo y los detalles de herramientas pendientes de guardar.
    ///
    /// El chat no se serializa: la vista lo descarta al persistir y se reconstruye desde la conversación,
    /// así que se aparta un instante del estado en vez de copiarlo a JSON en cada refresco.
    ///
    /// @throws si la sesión no está viva o el estado no se puede serializar.
    fn take_view(&mut self, id: &SessionId) -> Result<(Value, Vec<agent_team_core::tool_detail::ToolDetail>)> {
        let live = self.live.get_mut(id).ok_or_else(not_found)?;
        let chat = std::mem::take(&mut live.state.chat);
        let view = serde_json::to_value(&live.state);
        live.state.chat = chat;
        Ok((view.map_err(unavailable)?, live.state.details.take_outbox()))
    }

    fn refresh(&mut self, id: &SessionId) -> Result<()> {
        let team = self.team_panel(id);
        let (view, details) = self.take_view(id)?;
        if let Err(error) = crate::tool_detail_store::append(&self.directory, id, &details) {
            eprintln!("no se pudo guardar el detalle de herramientas: {error}");
        }
        let live = &self.live[id];
        let saved = self.saved.get_mut(id).ok_or_else(not_found)?;
        capture_history(saved, live);
        saved.view = Some(view);
        let links = relay::Links::of(saved);
        let snapshot = &mut saved.snapshot;
        snapshot.summary.revision += 1;
        let previous_status = snapshot.summary.status.clone();
        snapshot.summary.status = if live.state.pending.is_some() || live.state.pending_ask.is_some() {
            SessionStatus::Waiting
        } else if live.state.is_working() { SessionStatus::Busy } else { SessionStatus::Idle };
        if snapshot.summary.status != previous_status { self.persist_now = true; }
        snapshot.summary.end_reason = None;
        snapshot.summary.end_detail = None;
        snapshot.summary.relay = relay::info(self.relays.get(id), links, Some(live.relay_at));
        snapshot.summary.silent_since = live.silent_since.filter(|_| snapshot.summary.status == SessionStatus::Busy);
        snapshot.summary.active_agents = u32::try_from(live.state.working_agents()).unwrap_or(u32::MAX);
        let previous = std::mem::take(&mut snapshot.interactions);
        if let Some(form) = &live.state.pending_ask {
            let revision = previous.iter().find(|i| i.id == form.request_id)
                .map_or(snapshot.summary.revision, |i| i.revision);
            let questions: Vec<_> = form.questions.iter().map(|q| json!({
                "id":q.id,"question":q.question,"header":q.header,"secret":q.secret,
                "multi":q.multi,"options":q.options.iter().map(|o| json!({"label":o.label,"description":o.description})).collect::<Vec<_>>()
            })).collect();
            snapshot.interactions.push(Interaction {
                id: form.request_id.clone(), revision, kind: InteractionKind::Question,
                payload: json!({"questions":questions}),
            });
        }
        if let Some(permission) = &live.state.pending {
            let revision = previous.iter().find(|i| i.id == permission.request_id)
                .map_or(snapshot.summary.revision, |i| i.revision);
            snapshot.interactions.push(Interaction {
                id: permission.request_id.clone(), revision,
                kind: if permission.is_plan() { InteractionKind::Plan } else { InteractionKind::Permission },
                payload: json!({"tool":permission.tool,"input":permission.input,"suggestions":permission.suggestions,"description":permission.description,"approve_mode":live.approve_mode}),
            });
        } else if live.state.plan_review {
            if let Some(markdown) = live.state.plan_markdown.as_deref().filter(|t| !t.trim().is_empty()) {
                let revision = previous.iter().find(|i| i.id == PLAN_REVIEW_ID)
                    .map_or(snapshot.summary.revision, |i| i.revision);
                snapshot.interactions.push(Interaction {
                    id: PLAN_REVIEW_ID.into(), revision,
                    kind: InteractionKind::Plan,
                    payload: json!({"tool":"CreatePlan","input":{"plan":markdown},"suggestions":[],"description":"Plan propuesto","approve_mode":live.approve_mode}),
                });
            }
        }
        snapshot.model.clone_from(&live.state.model);
        snapshot.permission_mode.clone_from(&live.state.permission_mode);
        snapshot.collaboration_mode.clone_from(&live.state.collaboration_mode);
        let start = saved.transcript.len().saturating_sub(agent_team_protocol::MAX_PAGE_SIZE).max(saved.visible_after);
        snapshot.history = HistoryPage {
            entries: saved.transcript[start..].to_vec(),
            next_before: (start > saved.visible_after).then(|| saved.transcript[start].sequence),
        };
        snapshot.streaming.clone_from(&live.state.streaming);
        snapshot.thinking.clone_from(&live.state.thinking);
        let mut fresh = panel_data(&live.state);
        fresh["history_epoch"] = json!(saved.visible_after);
        fresh["queue"] = saved.queue.view();
        fresh["rate_limit"] = json!(self.usage.of(snapshot.summary.agent));
        fresh["permission_modes"] = json!(live.permission_modes);
        if let Some(team) = team { fresh["team"] = team; }
        if !same_panels(&snapshot.panels, &fresh) { *saved.panels_rev.get_mut().unwrap_or_else(std::sync::PoisonError::into_inner) = None; }
        fresh["agent_activity"] = snapshot.panels.get_mut("agent_activity").map_or_else(|| json!({}), Value::take);
        fresh["agent_activity_seq"] = snapshot.panels.get_mut("agent_activity_seq").map_or_else(|| json!(0), Value::take);
        if let Some(total) = snapshot.panels.get_mut("agent_activity_total") { fresh["agent_activity_total"] = total.take(); }
        snapshot.panels = fresh;
        if !live.state.session_id.is_empty() && saved.resume.as_deref() != Some(live.state.session_id.as_str()) {
            saved.resume = Some(live.state.session_id.clone());
            self.persist_now = true;
        }
        self.journal.push(SessionEvent::Upsert(snapshot.summary.clone()));
        Ok(())
    }

    /// Marca la entrega antes de escribir al proveedor para evitar duplicados tras un crash.
    /// Un fallo de transporte conserva el mensaje incierto y pausa la cola.
    fn deliver_queued(&mut self, id: &SessionId) -> Result<bool> {
        let Some(live) = self.live.get(id) else { return Ok(false) };
        let queue = &self.saved[id].queue;
        if self.draining || queue.paused || queue.items.is_empty() || live.state.busy || self.relay_in_flight(id)
            || live.state.pending.is_some() || live.state.pending_ask.is_some() {
            return Ok(false);
        }
        let item = queue.items.front().expect("cola no vacía");
        if item.uncertain { return Ok(false); }
        let text = item.text.clone();
        let images = item.attachments().map_err(invalid)?;
        self.saved.get_mut(id).expect("sesión").queue.items.front_mut().expect("mensaje").uncertain = true;
        self.persist()?;
        let live = self.live.get_mut(id).expect("sesión activa");
        match live.host.send_user(&text, &images) {
            Ok(()) => {
                let shown = if images.is_empty() { text } else {
                    format!("{text}\nAdjuntos: {}", images.iter().map(|file| file.name.as_str()).collect::<Vec<_>>().join(", "))
                };
                live.state.user_sent(&shown);
                self.saved.get_mut(id).expect("sesión").queue.items.pop_front();
            }
            Err(error) => {
                self.saved.get_mut(id).expect("sesión").queue.paused = true;
                live.state.provider_note(format!("Entrega de la cola incierta: {error}. Revisa el historial antes de reenviar."));
            }
        }
        self.refresh(id)?;
        self.persist()?;
        Ok(true)
    }

    /// Guarda el consumo de cuenta si cambió; es un archivo pequeño y no se difiere.
    fn save_usage(&mut self) -> Result<()> {
        if self.usage_dirty {
            self.usage.save(&self.directory).map_err(unavailable)?;
            self.usage_dirty = false;
        }
        Ok(())
    }

    /// Escribe `sessions.json` y los archivos de conversación pendientes.
    ///
    /// Los comandos y las reservas durables la llaman directo; el bucle de eventos agrupa sus
    /// cambios y solo escribe cada `PERSIST_INTERVAL`.
    ///
    /// @throws si falla el guardado del consumo, de una conversación o del archivo de sesiones.
    fn persist(&mut self) -> Result<()> {
        self.save_usage()?;
        self.append_history()?;
        let started = std::time::Instant::now();
        let text = serde_json::to_string(&SessionsOnDisk { schema_version: 2, sessions: &self.saved, deleted: &self.deleted }).map_err(unavailable)?;
        crate::store::write_atomic(&self.directory.join("sessions.json"), &text).map_err(unavailable)?;
        self.guard.note_persist(std::time::Instant::now(), started.elapsed(), text.len() as u64);
        self.persist_pending = false;
        self.persist_now = false;
        self.last_persist = std::time::Instant::now();
        Ok(())
    }

    /// Añade a los archivos de conversación las entradas nuevas o modificadas; no toca `sessions.json`.
    ///
    /// @throws si falla la escritura de una conversación.
    fn append_history(&mut self) -> Result<()> {
        for (id, saved) in &mut self.saved {
            if !saved.dirty_history.is_empty() || !saved.archive_ready {
                crate::session_archive::append(&self.directory, id, saved.dirty_history.iter().map(|index| &saved.transcript[*index])).map_err(unavailable)?;
                saved.dirty_history.clear();
                saved.archive_ready = true;
            }
        }
        Ok(())
    }
}

impl Drop for Sessions {
    /// Red de seguridad: escribe lo diferido si nadie llamó `flush` antes; el cierre ordenado debe
    /// llamarlo explícitamente porque aquí el error solo puede registrarse.
    fn drop(&mut self) {
        if let Err(error) = self.flush() {
            eprintln!("no se pudo guardar las sesiones al cerrar: {error:?}");
        }
    }
}

/// Lanza el adaptador existente con el perfil canónico de esta sesión.
///
/// `session` se exporta al agente como `AGENT_TEAM_SESSION_ID` para que una CLI lanzada desde él sepa a
/// qué sesión del servicio pertenece.
fn launch(session: &SessionId, agent: BackendKind, cwd: &str, config: Option<&str>, resume: Option<String>, options: Option<agent_team_core::agent::AgentCfg>) -> Result<Live> {
    let cfg = Config::load(config.map(PathBuf::from)).map_err(invalid)?;
    let approve_mode = cfg.claude.approve_mode();
    let mut settings = options.unwrap_or_default().or(cfg.agent(agent));
    settings.permission_mode = crate::config::start_mode(&settings.permission_mode, &settings.mode_cycle);
    let permission_modes = settings.mode_cycle.clone();
    let (relay_at, relay_max_chain) = (settings.relay_at(), settings.relay_chain_max());
    let mut state = State::new(cwd);
    state.model.clone_from(&settings.model);
    state.permission_mode.clone_from(&settings.permission_mode);
    state.collaboration_mode.clone_from(&settings.collaboration_mode);
    state.context_window = crate::usage::AccountUsage::default_fallback(agent, cfg.claude.context_window);
    if agent == BackendKind::Cursor {
        state.context_inferred = true;
        state.context_window = crate::cursor::infer_context_window(&state.model, "");
    }
    if agent == BackendKind::Claude
        && let (Some(id), Some(home)) = (resume.as_deref(), crate::store::claude_home()) {
        state.restore(crate::history::load(&crate::history::transcript_path(&home, cwd, id), crate::model::MAX_CHAT));
        state.trimmed = 0;
    }
    let models_task = (agent == BackendKind::Cursor).then(|| {
        let bin = settings.bin.clone();
        crate::task::Task::spawn(move || crate::cursor::list_models(&bin).unwrap_or_default())
    });
    let mut host_config = service_host_config(agent, cwd, resume, settings, &cfg)?;
    host_config.session_id = Some(session.0.clone());
    let (host, events) = backend::spawn(agent, &host_config).map_err(unavailable)?;
    Ok(Live {
        state, host, events, history_base: 0, model_before: None, approve_mode, permission_modes, models_task,
        silent_after: std::time::Duration::from_secs(cfg.sessions.silent_after_secs),
        last_signal: std::time::Instant::now(), silent_since: None, last_stderr: None, exit_seen: None, interrupted_at: None,
        hibernate_after: std::time::Duration::from_secs(cfg.sessions.hibernate_after_mins.saturating_mul(60)),
        idle_since: None,
        relay_at, relay_max_chain, relay_grace: std::time::Duration::from_secs(cfg.sessions.relay_grace_secs),
        relay_template: cfg.sessions.relay_template.clone(),
        relay_limits: relay::Limits::of(&cfg.sessions),
    })
}

/// Construye el perfil compartido de un proveedor con plan y modo de sesión configurados.
///
/// @param agent proveedor de la sesión.
/// @param cwd directorio del proyecto.
/// @param resume thread previo, si se retoma.
/// @param settings opciones efectivas del agente.
/// @param cfg configuración de la sesión.
/// @returns perfil o error al leer la skill del usuario.
fn service_host_config(agent: BackendKind, cwd: &str, resume: Option<String>, settings: agent_team_core::agent::AgentCfg, cfg: &Config) -> Result<HostConfig> {
    let plan_prompt = settings.plan_prompt;
    let mut host_config = HostConfig::from_agent(settings, Some(cwd.into()), resume);
    host_config.service_owned = true;
    if plan_prompt { host_config.system_prompt = crate::plans::PLAN_PROMPT.into(); }
    crate::orchestration::configure(&mut host_config, cfg.sessions.orchestrator, crate::store::home_dir().as_deref()).map_err(invalid)?;
    if agent == BackendKind::Claude { host_config.plugin_dirs = cfg.claude.plugin_dirs.clone(); }
    Ok(host_config)
}

/// Estado de una sesión sin proceso: la última vista guardada con el chat de la conversación archivada.
///
/// La vista no guarda el chat (se descarta al persistir y no se serializa al refrescar), así que se
/// reconstruye aquí con los últimos `MAX_CHAT` mensajes visibles.
///
/// @throws si el estado vacío no se puede serializar.
fn saved_view(saved: &Saved) -> Result<Value> {
    let mut view = match &saved.view {
        Some(view) => view.clone(),
        None => serde_json::to_value(State::new(&saved.snapshot.summary.cwd)).map_err(unavailable)?,
    };
    if view.is_object() {
        let start = saved.transcript.len().saturating_sub(crate::model::MAX_CHAT).max(saved.visible_after);
        view["chat"] = json!(saved.transcript[start..].iter().map(|entry| &entry.item).collect::<Vec<_>>());
    }
    Ok(view)
}

/// Conserva IDs estables aunque la ventana del modelo descarte mensajes antiguos.
///
/// Compara por referencia y solo clona las entradas nuevas o modificadas.
fn capture_history(saved: &mut Saved, live: &Live) {
    for (index, item) in live.state.chat.iter().enumerate() {
        let position = live.history_base as usize + live.state.trimmed + index;
        let sequence = position as u64 + 1;
        if let Some(previous) = saved.transcript.get_mut(position) {
            if previous.sequence == sequence && previous.item == *item { continue; }
            *previous = ChatEntry { sequence, item: item.clone() };
        } else {
            saved.transcript.push(ChatEntry { sequence, item: item.clone() });
        }
        saved.dirty_history.insert(position);
        saved.revs.touch(position);
    }
}

/// Espera máxima de un `sessions_watch` aparcado, en milisegundos.
pub const MAX_WATCH_WAIT_MS: u64 = 25_000;

/// Lee `wait_ms` de un `sessions_watch`.
///
/// @param params parámetros de la petición.
/// @returns `None` si no pide espera (ausente, nulo o 0); la espera recortada a `MAX_WATCH_WAIT_MS` si la pide.
/// @throws `InvalidRequest` si `wait_ms` no es un entero no negativo.
fn watch_wait(params: &Value) -> Result<Option<std::time::Duration>> {
    let Some(value) = params.get("wait_ms").filter(|v| !v.is_null()) else { return Ok(None) };
    let ms = value.as_u64().ok_or_else(|| invalid("wait_ms inválido"))?;
    Ok((ms > 0).then(|| std::time::Duration::from_millis(ms.min(MAX_WATCH_WAIT_MS))))
}

/// Huella estable de los paneles: permite al cliente omitirlos cuando no cambiaron.
fn panels_revision(panels: &Value) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(serde_json::to_vec(panels).unwrap_or_default());
    digest[..8].iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Claves de `panels` que mantiene `record_agent_activity` y `refresh` conserva tal cual.
const ACTIVITY_PANELS: [&str; 3] = ["agent_activity", "agent_activity_seq", "agent_activity_total"];

/// Indica si `fresh` (paneles recién construidos, sin las claves de actividad) iguala a `old` salvo
/// por las claves de `ACTIVITY_PANELS`; así `refresh` conserva la huella cacheada cuando nada cambió.
///
/// @param old paneles guardados.
/// @param fresh paneles nuevos.
fn same_panels(old: &Value, fresh: &Value) -> bool {
    let (Some(old), Some(fresh)) = (old.as_object(), fresh.as_object()) else { return false };
    if !old.contains_key("agent_activity") || !old.contains_key("agent_activity_seq") { return false; }
    let kept = old.keys().filter(|key| !ACTIVITY_PANELS.contains(&key.as_str())).count();
    kept == fresh.len() && fresh.iter().all(|(key, value)| old.get(key) == Some(value))
}

/// Entradas visibles nuevas o modificadas desde la revisión `after_rev`; `None` si el cliente debe
/// reemplazar su copia (revisión de otra ejecución, anterior a un `/clear`, futura o demasiado atrasada).
fn entries_after_rev(saved: &Saved, after_rev: u64) -> Option<Vec<ChatEntry>> {
    let revs = &saved.revs;
    if after_rev < revs.reset || after_rev > revs.current { return None; }
    let changed: Vec<ChatEntry> = (saved.visible_after..saved.transcript.len())
        .filter(|index| revs.of(*index) > after_rev).map(|index| saved.transcript[index].clone()).collect();
    (changed.len() <= agent_team_protocol::MAX_PAGE_SIZE).then_some(changed)
}

/// Entradas con `sequence > after`; `None` si `after` no cabe en el historial visible o el hueco excede una página.
/// No ve las entradas modificadas en el sitio: es la vía de compatibilidad; usa `entries_after_rev`.
fn entries_after_sequence(saved: &Saved, after: u64) -> Option<Vec<ChatEntry>> {
    let last = saved.transcript.last().map_or(0, |entry| entry.sequence);
    if after > last || after < saved.visible_after as u64 { return None; }
    let start = saved.transcript.partition_point(|entry| entry.sequence <= after).max(saved.visible_after);
    let tail = &saved.transcript[start..];
    (tail.len() <= agent_team_protocol::MAX_PAGE_SIZE).then(|| tail.to_vec())
}

/// Snapshot incremental: solo las entradas nuevas o modificadas, más el estado volátil (streaming,
/// pensamiento, interacciones). Los paneles viajan solo si su huella difiere de `panels_rev`.
///
/// El cliente sincroniza con `after_rev` (devuelta como `history_rev`): recibe las entradas con revisión
/// mayor, que debe insertar o reemplazar por `sequence`. Con `after_rev: 0` obtiene el historial visible
/// y su `history_rev` inicial. `after_sequence` se mantiene por compatibilidad y no ve modificaciones en el sitio.
/// Si el cliente es anterior a un `/clear` o a un reinicio, envía un `history_instance` de otra ejecución,
/// la revisión no cabe, no existe o el hueco excede una página, devuelve el historial visible completo
/// con `delta:false` para que reemplace su copia.
///
/// @param saved sesión guardada.
/// @param params `after_rev` (u64), `after_sequence` (u64), `history_instance` (cadena devuelta antes) y
///   `panels_rev` (cadena), todos opcionales.
/// @throws `InvalidRequest` si algún parámetro tiene tipo incorrecto.
fn snapshot_delta(saved: &Saved, params: &Value) -> Result<Value> {
    let number = |key: &str| params.get(key).filter(|v| !v.is_null())
        .map(|v| v.as_u64().ok_or_else(|| invalid(format!("{key} inválido")))).transpose();
    let (after_rev, after) = (number("after_rev")?, number("after_sequence")?);
    let known = params.get("panels_rev").filter(|v| !v.is_null())
        .map(|v| v.as_str().ok_or_else(|| invalid("panels_rev inválido"))).transpose()?;
    let instance = params.get("history_instance").filter(|v| !v.is_null())
        .map(|v| v.as_str().ok_or_else(|| invalid("history_instance inválido"))).transpose()?;
    let snapshot = &saved.snapshot;
    let same_run = instance.is_none_or(|instance| instance == saved.revs.instance);
    let tail = match (after_rev, after) {
        _ if !same_run => None,
        (Some(rev), _) => entries_after_rev(saved, rev),
        (None, Some(after)) => entries_after_sequence(saved, after),
        (None, None) => None,
    };
    let delta = tail.is_some();
    let history = match tail {
        Some(entries) => HistoryPage { entries, next_before: None },
        None => snapshot.history.clone(),
    };
    let revision = saved.panels_revision();
    let mut out = json!({
        "delta": delta, "history_rev": saved.revs.current, "history_epoch": saved.visible_after,
        "history_instance": saved.revs.instance,
        "summary": snapshot.summary, "history": history,
        "interactions": snapshot.interactions, "model": snapshot.model,
        "permission_mode": snapshot.permission_mode, "collaboration_mode": snapshot.collaboration_mode,
        "streaming": snapshot.streaming, "thinking": snapshot.thinking, "panels_rev": revision,
    });
    if known != Some(revision.as_str()) { out["panels"] = snapshot.panels.clone(); }
    Ok(out)
}

/// Texto de una respuesta: string, lista de strings, o la primera clave que coincida (id, pregunta, etiqueta).
fn answer_text_for(question: &crate::ask::AskQuestion, answers: &serde_json::Map<String, Value>) -> Option<String> {
    let mut keys = vec![question.id.as_str(), question.question.as_str()];
    keys.extend(question.options.iter().map(|o| o.label.as_str()));
    for key in keys {
        if key.is_empty() {
            continue;
        }
        if let Some(text) = answers.get(key).and_then(value_as_answer) {
            return Some(text);
        }
    }
    if answers.len() == 1 {
        return answers.values().next().and_then(value_as_answer);
    }
    None
}

fn value_as_answer(v: &Value) -> Option<String> {
    match v {
        Value::String(s) if !s.trim().is_empty() && !s.contains('\0') => Some(s.clone()),
        Value::Array(items) => {
            let parts: Vec<String> = items.iter().filter_map(|i| i.as_str().map(str::to_string)).filter(|s| !s.trim().is_empty()).collect();
            (!parts.is_empty()).then(|| parts.join(", "))
        }
        _ => None,
    }
}

/// Proyecta los paneles sin decisiones visuales. Los tiempos viajan como marcas absolutas en epoch ms
/// (`at_ms`, `started_at_ms`, `ended_at_ms`) y nunca como edades: así la huella no cambia si no hay novedades.
fn panel_data(state: &State) -> Value {
    json!({
        "origin":state.origin,"asked":state.asked,"said":state.said,"thought":state.thought,
        "slash_commands":state.slash_commands,
        "files":state.files,"added":state.added,"removed":state.removed,"stats":state.stats,
        "turns":state.turns,"cost_usd":state.cost_usd,"context_tokens":state.context_tokens,
        "context_window":state.context_window,"available_models":state.available_models,
        "diff":state.diff,"code":state.typing,"phases":phases_json(&state.phases),"past_rounds":past_rounds_json(&state.past_rounds),
        "plan_path":state.plan_path,"plan_markdown":state.plan_markdown,"plan_review":state.plan_review,
        "plan":state.plan.iter().map(|p| json!({"title":p.text,"status":format!("{:?}",p.status)})).collect::<Vec<_>>(),
        "agents":state.agents.iter().map(agent_json).collect::<Vec<_>>(),
        "log":state.log.iter().map(|l| json!({"kind":l.kind,"label":l.label,"sub":l.sub,"at_ms":panel_items::instant_ms(l.at)})).collect::<Vec<_>>(),
        "recap":state.recap.iter().map(|r| json!({
            "n":r.n,"asked":r.asked,"said":r.said,"tools":r.tools,"ms":r.ms,"failed":r.failed,
            "tokens_in":r.tokens_in,"tokens_out":r.tokens_out,"cost_usd":r.cost_usd
        })).collect::<Vec<_>>()
    })
}

/// Un subagente de la ronda actual. `elapsed_ms` solo se informa al terminar (0 mientras corre):
/// el cliente lo calcula con `started_at_ms` y su reloj.
/// Marca como interrumpido el seguimiento de hijos al cerrar o recuperar una sesión sin proceso vivo.
/// Actualiza tanto el panel persistido como la vista restaurable, sin afirmar un resultado del proveedor.
fn interrupt_saved_agents(saved: &mut Saved) {
    saved.invalidate_panels_rev();
    let sources = std::iter::once(&mut saved.snapshot.panels).chain(saved.view.iter_mut());
    for agent in sources.filter_map(|source| source["agents"].as_array_mut()).flatten() {
        if agent["done"].is_null() {
            agent["done"] = json!("interrupted");
            agent["summary"] = json!("Se interrumpió el seguimiento al cerrar la sesión. El proveedor no confirmó el resultado de este subagente.");
        }
    }
}

/// Deja la vista guardada de una sesión sin proceso: sin turno en curso, preguntas, cola ni subagentes activos.
///
/// Es lo que se aplica al cargar desde disco y cuando el hijo sale; así los paneles no siguen mostrando
/// un turno que ya no existe.
fn settle_dead_session(saved: &mut Saved) {
    saved.snapshot.interactions.clear();
    saved.snapshot.summary.active_agents = 0;
    saved.snapshot.summary.silent_since = None;
    interrupt_saved_agents(saved);
    if let Some(view) = saved.view.as_mut().filter(|view| view.is_object()) {
        view["busy"] = json!(false);
        view["pending"] = Value::Null;
        view["pending_ask"] = Value::Null;
        view["queued"] = json!([]);
        view["queued_asks"] = json!([]);
    }
}

/// Órdenes que solo tienen sentido con el agente vivo: sobre una sesión dormida la despiertan antes de aplicarse.
fn needs_live_agent(command: &Command) -> bool {
    matches!(
        command,
        Command::Send { .. } | Command::SetModel { .. } | Command::SetPermissionMode { .. } | Command::SetCollaborationMode { .. }
            | Command::Compact { .. } | Command::LoadPlan { .. } | Command::ImplementPlan { .. } | Command::Relay { .. }
    )
}

/// Pasa a `Interrupted` una sesión que el servicio anterior dejó sin proceso y fija su motivo.
///
/// Una sesión `Interrupted` conserva el motivo que se le marcó al cerrar de forma ordenada; si no tiene
/// (archivo anterior al motivo) queda `Unknown`. Una que seguía viva en disco no dejó constancia de cierre
/// (caída o `kill -9`): también `Unknown`.
///
/// @returns `true` si la sesión estaba viva en disco.
fn settle_after_restart(record: &mut Saved) -> bool {
    let summary = &mut record.snapshot.summary;
    match summary.status {
        SessionStatus::Ended => false,
        SessionStatus::Interrupted => {
            summary.end_reason.get_or_insert(EndReason::Unknown);
            false
        }
        _ => {
            summary.status = SessionStatus::Interrupted;
            summary.revision += 1;
            summary.end_reason = Some(EndReason::Unknown);
            summary.end_detail = None;
            true
        }
    }
}

/// Aísla el historial dañado de una sesión para que no tumbe el arranque de las demás.
///
/// Aparta el archivo a `.corrupt`, deja una conversación con un único aviso de error y conserva el resto
/// de la sesión (el hilo del proveedor sigue siendo recuperable).
///
/// @param reason por qué se descartó, para el aviso.
/// @throws si no se puede apartar el archivo dañado.
fn isolate_damaged_history(directory: &Path, id: &SessionId, record: &mut Saved, reason: &str) -> Result<()> {
    crate::session_archive::quarantine(directory, id).map_err(unavailable)?;
    crate::lifecycle::log(Some(&id.0), "history_isolated", format_args!("reason={reason:?}"));
    record.visible_after = 0;
    record.transcript = vec![ChatEntry {
        sequence: 1,
        item: crate::model::ChatItem::Error(format!("El historial de esta conversación estaba dañado ({reason}) y se apartó en un archivo .corrupt. Lo anterior no se puede mostrar; la sesión sigue recuperable.")),
    }];
    record.dirty_history = std::iter::once(0).collect();
    Ok(())
}

/// Cómo terminó el proceso de un agente, tal como lo informó su lector.
#[derive(Default)]
struct ExitDetail {
    code: Option<i32>,
    signal: Option<i32>,
    stderr_tail: Option<String>,
}

impl ExitDetail {
    /// A partir del estado de salida que recogió `try_wait`.
    fn from_status(status: std::process::ExitStatus, stderr_tail: Option<String>) -> Self {
        Self { code: status.code(), signal: crate::backend::exit_signal(status), stderr_tail }
    }

    /// Motivo del fin y texto legible (código o señal y la última línea de stderr, corta).
    ///
    /// @param after_interrupt el usuario interrumpió el turno justo antes: una salida no limpia es suya.
    fn classify(&self, after_interrupt: bool) -> (EndReason, String) {
        let reason = match (self.code, self.signal) {
            (Some(0), _) => EndReason::AgentExitOk,
            (Some(_), _) | (_, Some(_)) if after_interrupt => EndReason::UserInterrupt,
            (Some(_), _) | (_, Some(_)) => EndReason::AgentCrash,
            (None, None) => EndReason::Unknown,
        };
        let how = match (self.code, self.signal) {
            (Some(code), _) => format!("código {code}"),
            (None, Some(signal)) => format!("señal {}", signal_label(signal)),
            (None, None) => "sin código de salida".into(),
        };
        let detail = match self.stderr_tail.as_deref().map(str::trim).filter(|line| !line.is_empty()) {
            Some(line) => format!("{how} · {line}"),
            None => how,
        };
        (reason, detail.chars().take(END_DETAIL_CHARS).collect())
    }
}

/// Una muerte no limpia justo después de despertar de una suspensión se atribuye a ella, no a un fallo del agente.
fn blame_suspension(reason: EndReason, just_woke: bool) -> EndReason {
    match reason {
        EndReason::AgentCrash | EndReason::Unknown if just_woke => EndReason::SystemSuspend,
        other => other,
    }
}

/// Número de señal con su nombre cuando es una de las habituales (`9 (SIGKILL)`).
#[cfg(not(unix))]
fn signal_label(signal: i32) -> String {
    signal.to_string()
}

/// Número de señal con su nombre cuando es una de las habituales (`9 (SIGKILL)`).
#[cfg(unix)]
fn signal_label(signal: i32) -> String {
    let name = match signal {
        libc::SIGHUP => "SIGHUP",
        libc::SIGINT => "SIGINT",
        libc::SIGABRT => "SIGABRT",
        libc::SIGKILL => "SIGKILL",
        libc::SIGSEGV => "SIGSEGV",
        libc::SIGPIPE => "SIGPIPE",
        libc::SIGTERM => "SIGTERM",
        _ => return signal.to_string(),
    };
    format!("{signal} ({name})")
}

/// Texto de un `EndReason` tal como viaja en el protocolo (`agent_crash`), para el registro.
fn reason_label(reason: EndReason) -> String {
    serde_json::to_value(reason).ok().and_then(|value| value.as_str().map(str::to_owned)).unwrap_or_default()
}

use crate::session_trim::{MAX_ACTIVITY_CHILDREN, MAX_ACTIVITY_EVENTS, MAX_ACTIVITY_PER_CHILD, MAX_ACTIVITY_TEXT_CHARS};

/// Eventos guardados en un mapa de actividad por hijo.
fn activity_len(activity: &serde_json::Map<String, Value>) -> usize {
    activity.values().filter_map(Value::as_array).map(Vec::len).sum()
}

/// Conserva los eventos por hijo, hijos y texto que fijan los topes de `session_trim`; acota disco y snapshots.
/// El total vive en `panels.agent_activity_total` para no recontar los eventos en cada llamada
/// (si falta, p. ej. en archivos antiguos, se cuenta una vez).
///
/// @param panels paneles persistidos.
/// @param event evento del proveedor; los que no identifican a un hijo se ignoran.
/// @param task_parent id de la herramienta que lanzó la tarea terminada, si se conoce.
/// @returns `true` si se registró algo (los paneles cambiaron).
fn record_agent_activity(panels: &mut Value, event: &crate::event::Event, task_parent: Option<&str>) -> bool {
    use crate::event::Event;
    let (parent, kind, text): (&str, &str, String) = match event {
        Event::AssistantText { parent: Some(parent), text } => (parent, "message", text.clone()),
        Event::ToolUse { parent: Some(parent), tool } => (parent, "tool", format!("{}\n{}", tool.name, tool.input)),
        Event::ToolResult { parent: Some(parent), text, is_error, .. } => (parent, if *is_error { "error" } else { "result" }, text.clone()),
        Event::ToolUse { parent: None, tool } if matches!(tool.name.as_str(), "Agent" | "Task" | "spawn_agent") => (&tool.id, "assignment", tool.input.to_string()),
        Event::TaskStarted { task_id, tool_use_id, description, .. } => (if tool_use_id.is_empty() { task_id.as_str() } else { tool_use_id.as_str() }, "started", description.clone()),
        Event::TaskDone { task_id, status, summary } => (task_parent.unwrap_or(task_id), "finished", format!("{status}\n{summary}")),
        _ => return false,
    };
    if !panels["agent_activity"].is_object() { panels["agent_activity"] = json!({}); }
    let sequence = panels["agent_activity_seq"].as_u64().unwrap_or(0).saturating_add(1);
    panels["agent_activity_seq"] = json!(sequence);
    let known_total = panels["agent_activity_total"].as_u64().map(|total| total as usize);
    let activity = panels["agent_activity"].as_object_mut().unwrap();
    let mut total = known_total.unwrap_or_else(|| activity_len(activity));
    if activity.len() >= MAX_ACTIVITY_CHILDREN &&!activity.contains_key(parent) {
        let oldest = activity.iter().min_by_key(|(_, events)| events.as_array().and_then(|events| events.last()).and_then(|event| event["at"].as_u64()).unwrap_or(0)).map(|(id, _)| id.clone());
        if let Some(removed) = oldest.and_then(|id| activity.remove(&id)) {
            total = total.saturating_sub(removed.as_array().map_or(0, Vec::len));
        }
    }
    let events = activity.entry(parent.to_string()).or_insert_with(|| json!([]));
    if !events.is_array() { *events = json!([]); }
    let events = events.as_array_mut().unwrap();
    if events.len() >= MAX_ACTIVITY_PER_CHILD {
        events.remove(0);
        total = total.saturating_sub(1);
    }
    let (tool_id, tool_name, file) = match event {
        Event::ToolUse { tool, .. } => (tool.id.as_str(), tool.name.as_str(), tool.input.get("file_path").or_else(|| tool.input.get("path")).and_then(Value::as_str).unwrap_or("")),
        Event::ToolResult { id, .. } => (id.as_str(), "", ""),
        _ => ("", "", ""),
    };
    let agent_id = match event { Event::TaskStarted { task_id, .. } | Event::TaskDone { task_id, .. } => task_id.as_str(), _ => "" };
    events.push(json!({"id":sequence.to_string(),"kind":kind,"text":text.chars().take(MAX_ACTIVITY_TEXT_CHARS).collect::<String>(),"at":crate::store::now_secs(),
        "tool_id":tool_id.chars().take(256).collect::<String>(),"tool_name":tool_name.chars().take(128).collect::<String>(),
        "file":file.chars().take(1024).collect::<String>(),"agent_id":agent_id,"truncated":text.chars().count() > MAX_ACTIVITY_TEXT_CHARS}));
    total += 1;
    // El límite global evita que un swarm grande haga crecer cada snapshot sin control.
    while total > MAX_ACTIVITY_EVENTS {
        let oldest = activity.iter().filter_map(|(id, entries)| {
            entries.as_array()?.first().map(|entry| (id.clone(), entry["at"].as_u64().unwrap_or(0)))
        }).min_by_key(|(_, at)| *at).map(|(id, _)| id);
        let Some(id) = oldest else {
            total = activity_len(activity);
            break;
        };
        activity.get_mut(&id).unwrap().as_array_mut().unwrap().remove(0);
        total -= 1;
    }
    panels["agent_activity_total"] = json!(total);
    true
}

fn agent_json(a: &crate::model::Agent) -> Value {
    json!({
        "id":a.task_id,"tool_use_id":a.tool_use_id,"label":a.label,"kind":a.kind,"done":a.done,"tools":a.tools,
        "tokens":a.tokens,"summary":a.summary,"last_tool":a.last_tool,"last_kind":a.last_kind,
        "streaming":a.streaming,"trace":a.trace,
        "elapsed_ms":a.ended.map_or(0, |ended| ended.saturating_duration_since(a.started).as_millis()),
        "started_at_ms":panel_items::instant_ms(a.started),"ended_at_ms":a.ended.map(panel_items::instant_ms),
    })
}

/// Rondas anteriores del swarm; cada agente cambia `started`/`ended` (edades) por marcas absolutas.
fn past_rounds_json(rounds: &[Vec<crate::model::Agent>]) -> Vec<Value> {
    rounds.iter().map(|round| round.iter().map(|agent| {
        let mut value = json!(agent);
        panel_items::absolute_times(&mut value, Some(agent.started), agent.ended);
        value
    }).collect()).map(Value::Array).collect()
}

/// Reconstruye `view.past_rounds` (edades `started`/`ended`, como serializa el modelo) desde
/// `panels.past_rounds` (marcas absolutas), para no guardar las rondas dos veces en disco.
///
/// @param rounds `panels.past_rounds`: lista de rondas, cada una con agentes en forma de `past_rounds_json`.
/// @returns la misma estructura con `started_at_ms`/`ended_at_ms` convertidos en edades respecto a ahora.
fn view_past_rounds(rounds: &Value) -> Value {
    let now = panel_items::instant_ms(std::time::Instant::now());
    let age = |value: Option<&Value>| value.and_then(Value::as_u64).map(|at| json!(now.saturating_sub(at)));
    let convert = |agent: &Value| {
        let mut agent = agent.clone();
        if let Some(object) = agent.as_object_mut() {
            let started = age(object.remove("started_at_ms").as_ref()).unwrap_or(json!(0));
            let ended = age(object.remove("ended_at_ms").as_ref()).unwrap_or(Value::Null);
            object.insert("started".into(), started);
            object.insert("ended".into(), ended);
        }
        agent
    };
    Value::Array(rounds.as_array().into_iter().flatten().map(|round| {
        Value::Array(round.as_array().into_iter().flatten().map(convert).collect())
    }).collect())
}

/// Fases del plan; cada una cambia `started`/`ended` (edades) por marcas absolutas.
fn phases_json(phases: &[crate::model::PhaseWork]) -> Vec<Value> {
    phases.iter().map(|phase| {
        let mut value = json!(phase);
        panel_items::absolute_times(&mut value, phase.started, phase.ended);
        value
    }).collect()
}

/// Lee integraciones de disco en un hilo separado, únicamente cuando un cliente abre el panel.
///
/// @returns el texto del panel y, para `worktrees` y `flows`, su estructura JSON (`items`).
fn read_panel(cwd: &str, session: &str, panel: &str) -> PanelRead {
    match panel {
        "worktrees" => read_worktrees(cwd),
        "flows" => read_flows(cwd, session),
        _ => (read_text_panel(cwd, panel), None),
    }
}

/// Valida los parámetros de `apply`: el token de la simulación y las rutas a retirar.
///
/// @throws `invalid_request` si falta el token, no hay rutas, hay demasiadas o alguna es inválida.
fn cleanup_apply_args(params: &Value) -> Result<(String, Vec<String>)> {
    let token = params["token"].as_str().filter(|t| !t.is_empty() && t.len() <= 128).ok_or_else(|| invalid("apply exige el token de dry_run"))?;
    let raw = params["paths"].as_array().filter(|p| !p.is_empty() && p.len() <= crate::worktrees::CLEANUP_MAX_PATHS).ok_or_else(|| invalid("paths debe tener entre 1 y 64 rutas"))?;
    let paths = raw.iter().map(|p| p.as_str().filter(|p| !p.is_empty() && p.len() <= 4096 && !p.contains('\0')).map(str::to_owned).ok_or_else(|| invalid("ruta inválida")))
        .collect::<Result<Vec<_>>>()?;
    Ok((token.to_owned(), paths))
}

/// Ejecuta la limpieza en el hilo de la tarea.
///
/// @param apply `None` simula; `Some((token, paths))` retira.
fn run_cleanup(cwd: &str, open: &[String], apply: Option<(String, Vec<String>)>) -> Result<Value> {
    let done = match apply {
        None => crate::worktrees::plan(cwd, open).map(|(cleanup, token)| panel_items::cleanup_plan(&cleanup, &token)),
        Some((token, paths)) => crate::worktrees::apply(cwd, open, &paths, &token).map(|out| panel_items::cleanup_results(&out)),
    };
    done.map(|mut reply| { reply["ready"] = json!(true); reply })
        .map_err(|e| if e == crate::worktrees::STALE_TOKEN { conflict(e) } else { unavailable(e) })
}

/// Panel de worktrees: texto legible y un objeto por worktree.
fn read_worktrees(cwd: &str) -> PanelRead {
    match crate::worktrees::snapshot(cwd) {
        Ok(items) => {
            let text = items.iter().map(|item| format!("{}\n{}\n{} · {}\n{}",
                item.label(), item.path, crate::worktrees::dirty_label(item),
                crate::worktrees::distance_label(item), item.subject)).collect::<Vec<_>>().join("\n\n");
            (json!(text), Some(json!(items.iter().map(panel_items::worktree_item).collect::<Vec<_>>())))
        }
        Err(error) => (json!(error), Some(json!([]))),
    }
}

/// Panel de flujos: texto legible y un objeto por ejecución de workflow.
fn read_flows(cwd: &str, session: &str) -> PanelRead {
    let Some(home) = crate::store::claude_home() else { return (json!("No hay directorio de workflows"), Some(json!([]))); };
    if session.is_empty() { return (json!("La sesión aún no tiene identificador del proveedor"), Some(json!([]))); }
    let mut watcher = crate::workflows::WorkflowWatcher::new(crate::workflows::session_dir(&home, cwd, session).join(crate::workflows::WORKFLOWS_SUBDIR));
    watcher.poll();
    let mut text = watcher.runs().iter().map(|run| {
        let agents = run.agents.iter().map(|agent| format!("  {} · {} · {}\n  {}", agent.label, agent.state, agent.phase_title, agent.last_summary)).collect::<Vec<_>>().join("\n");
        format!("{} · {}\n{} herramientas · {} tokens\n{}", run.name, run.status, run.total_tool_calls, run.total_tokens, agents)
    }).collect::<Vec<_>>().join("\n\n");
    for (path, error) in watcher.errors() { text.push_str(&format!("\n{}: {error}", path.display())); }
    let items = json!(watcher.runs().iter().map(|run| panel_items::flow_item(run)).collect::<Vec<_>>());
    (json!(if text.is_empty() { "Sin workflows todavía".into() } else { text }), Some(items))
}

/// Paneles de solo texto: documentación y, para cualquier otro, el índice de archivos.
fn read_text_panel(cwd: &str, panel: &str) -> Value {
    if panel == "documentation" {
        use std::io::Read;
        let mut content = String::new();
        for document in crate::docs::list_docs(std::path::Path::new(cwd)).into_iter().take(100) {
            if content.len() >= 1024 * 1024 { content.push_str("\nLímite de vista alcanzado; consulta los archivos del proyecto."); break; }
            let mut text = String::new();
            let result = std::fs::File::open(&document.path).and_then(|file| file.take(64 * 1024).read_to_string(&mut text));
            content.push_str(&format!("\n\n{} · {}\n", document.title, document.rel));
            match result {
                Ok(_) => content.push_str(&text),
                Err(error) => content.push_str(&format!("No se pudo leer: {error}")),
            }
        }
        return json!(if content.is_empty() { "No hay README.md ni documentación en docs/".into() } else { content });
    }
    json!(&*crate::complete::shared_index(std::path::Path::new(cwd)))
}

fn invalid(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::InvalidRequest, e.to_string()) }
fn unavailable(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::Unavailable, e.to_string()) }
fn uncertain(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::OutcomeUnknown, e.to_string()) }
fn conflict(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::Conflict, e.to_string()) }
fn busy(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::Busy, e.to_string()).with_retry_after(CLEANUP_RETRY_MS) }
fn unsupported(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::Unsupported, e.to_string()) }
fn not_found() -> ProtocolError { ProtocolError::new(ErrorCode::NotFound, "sesión desconocida") }

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::{Duration, Instant};

    struct Fixture { dir: PathBuf, config: String }
    impl Fixture {
        fn new() -> Self { Self::with("", "") }
        /// Como `new`, con líneas extra en `[cursor]` y en `[sessions]`.
        fn with(cursor: &str, sessions: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("shared-sessions-{}", crate::missions::id().unwrap()));
            std::fs::create_dir(&dir).unwrap();
            let fake = dir.join("agent");
            std::fs::write(&fake, include_str!("../tests/fixtures/mission-agent.py")).unwrap();
            std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o700)).unwrap();
            let config = dir.join("config.toml");
            std::fs::write(&config, format!("[claude]\nbin={fake:?}\n[codex]\nbin={fake:?}\n[cursor]\nbin={fake:?}\n{cursor}\n[sessions]\n{sessions}\n")).unwrap();
            Self { dir, config: config.to_string_lossy().into_owned() }
        }
        fn create(&self, sessions: &mut Sessions, agent: BackendKind) -> SessionId {
            let value = command(sessions, "create", Command::Create {
                agent, cwd: self.dir.to_string_lossy().into_owned(),
                config: Some(self.config.clone()), resume: None, options: None,
            }).unwrap();
            serde_json::from_value(value["session"].clone()).unwrap()
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.dir); }
    }
    fn command(sessions: &mut Sessions, request_id: &str, command: Command) -> Result<Value> {
        sessions.dispatch("session_command", &json!(Request {
            version: agent_team_protocol::VERSION, request_id: request_id.into(), command,
        }))
    }
    fn until(sessions: &mut Sessions, predicate: impl Fn(&Sessions) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(5);
        while !predicate(sessions) {
            assert!(Instant::now() < deadline, "sesión no alcanzó estado esperado");
            sessions.tick().unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    fn relay_state(sessions: &Sessions, id: &SessionId) -> Option<agent_team_protocol::RelayState> {
        sessions.saved[id].snapshot.summary.relay.as_ref().map(|relay| relay.state)
    }
    /// Envía un mensaje; Cursor tarda un instante en cerrar el proceso del turno anterior, así que reintenta.
    fn send(sessions: &mut Sessions, id: &SessionId, text: &str) {
        for _ in 0..200 {
            let request_id = format!("send-{}", crate::missions::id().unwrap());
            if command(sessions, &request_id, Command::Send { session: id.clone(), text: text.into(), attachments: vec![] }).is_ok() {
                return;
            }
            sessions.tick().unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
        panic!("el agente no aceptó el mensaje");
    }

    #[test]
    fn relay_hands_the_work_over_to_a_new_session_and_links_both() {
        use agent_team_protocol::RelayState::{Done, Idle};
        let f = Fixture::with("relay_at_tokens = 5\nrelay_max_chain = 1", "relay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        let to = sessions.saved[&id].relayed_to.clone().unwrap();
        assert_eq!((sessions.saved[&to].relayed_from.as_ref(), sessions.saved[&to].relay_chain), (Some(&id), 1));
        assert_eq!(sessions.saved[&to].snapshot.summary.label, sessions.saved[&id].snapshot.summary.label);
        let handoff = std::fs::read_to_string(f.dir.join("relevos").join(format!("{}.md", id.0))).unwrap();
        assert!(handoff.contains("Plan:"), "el traspaso guardado es la respuesta del agente");
        until(&mut sessions, |s| s.live.get(&to).is_some_and(|l| l.state.turns >= 1));
        assert!(sessions.live[&to].state.chat.iter().any(|item| matches!(item, crate::model::ChatItem::User(text) if text.contains("Plan:"))), "la sesión nueva recibe el traspaso");
        assert_eq!((relay_state(&sessions, &id), relay_state(&sessions, &to)), (Some(Done), Some(Idle)));
        for _ in 0..20 { sessions.tick().unwrap(); }
        assert_eq!(sessions.saved.len(), 2, "con la cadena al tope no hay más relevos");
        sessions.persist().unwrap();
        drop(sessions);
        let reopened = Sessions::open(&f.dir).unwrap();
        assert_eq!(reopened.saved[&id].relayed_to.as_ref(), Some(&to));
        assert_eq!(reopened.saved[&to].relayed_from.as_ref(), Some(&id));
        assert_eq!((relay_state(&reopened, &id), reopened.saved[&to].relay_chain), (Some(Done), 1));
    }

    #[test]
    fn a_failed_handoff_leaves_the_session_intact_and_does_not_loop() {
        use agent_team_protocol::RelayState::Failed;
        let f = Fixture::with("relay_at_tokens = 5", "relay_grace_secs = 0\nrelay_template = \"/no/existe/plantilla.md\"");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Failed));
        for _ in 0..30 { sessions.tick().unwrap(); }
        assert_eq!((sessions.saved.len(), sessions.saved[&id].relayed_to.clone()), (1, None));
        assert_eq!(relay_state(&sessions, &id), Some(Failed));
        let reason = sessions.saved[&id].snapshot.summary.relay.as_ref().unwrap().reason.clone().unwrap();
        assert!(reason.contains("plantilla"), "{reason}");
        assert!(sessions.live[&id].state.chat.iter().any(|item| matches!(item, crate::model::ChatItem::Error(text) if text.contains("Relevo fallido"))));
        send(&mut sessions, &id, "sigue funcionando");
        until(&mut sessions, |s| s.live[&id].state.turns >= 2 && !Sessions::is_active(&s.live[&id]));
        assert_eq!(sessions.saved.len(), 1, "el relevo apagado no se rearma en la misma sesión");
    }

    #[test]
    fn cancelling_an_armed_relay_keeps_the_session_and_does_not_rearm() {
        use agent_team_protocol::RelayState::{Armed, Idle};
        let f = Fixture::with("relay_at_tokens = 5", "relay_grace_secs = 600");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        assert!(command(&mut sessions, "cancel-none", Command::RelayCancel { session: id.clone() }).is_err());
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Armed));
        assert!(sessions.saved[&id].snapshot.summary.relay.as_ref().unwrap().deadline.is_some());
        command(&mut sessions, "cancel", Command::RelayCancel { session: id.clone() }).unwrap();
        for _ in 0..30 { sessions.tick().unwrap(); }
        assert_eq!((relay_state(&sessions, &id), sessions.saved.len()), (Some(Idle), 1));
    }

    #[test]
    fn typing_during_the_grace_postpones_the_relay() {
        use agent_team_protocol::RelayState::{Armed, Idle};
        let f = Fixture::with("relay_at_tokens = 5", "relay_grace_secs = 600");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Armed));
        send(&mut sessions, &id, "una cosa más");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Idle));
        assert!(sessions.live[&id].state.chat.iter().any(|item| matches!(item, crate::model::ChatItem::Note(text) if text.contains("Relevo pospuesto"))));
    }

    #[test]
    fn a_manual_relay_opens_the_cancelable_grace_and_cancelling_keeps_the_session() {
        use agent_team_protocol::RelayState::Armed;
        let f = Fixture::with("relay_at_tokens = 0", "relay_grace_secs = 600");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| s.live[&id].state.turns >= 1 && !Sessions::is_active(&s.live[&id]));
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        assert_eq!(relay_state(&sessions, &id), Some(Armed));
        assert!(sessions.saved[&id].snapshot.summary.relay.as_ref().unwrap().deadline.is_some());
        command(&mut sessions, "cancel", Command::RelayCancel { session: id.clone() }).unwrap();
        for _ in 0..30 { sessions.tick().unwrap(); }
        assert_ne!(relay_state(&sessions, &id), Some(Armed));
        assert_eq!(sessions.saved.len(), 1);
    }

    #[test]
    fn dismissing_a_failed_relay_returns_to_idle_without_rearming() {
        use agent_team_protocol::RelayState::{Failed, Idle};
        let f = Fixture::with("relay_at_tokens = 5", "relay_grace_secs = 0\nrelay_template = \"/no/existe/plantilla.md\"");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Failed));
        command(&mut sessions, "dismiss", Command::RelayCancel { session: id.clone() }).unwrap();
        for _ in 0..30 { sessions.tick().unwrap(); }
        assert_eq!((relay_state(&sessions, &id), sessions.saved.len()), (Some(Idle), 1));
    }

    #[test]
    fn a_manual_relay_without_grace_starts_at_once() {
        use agent_team_protocol::RelayState::Done;
        let f = Fixture::with("relay_at_tokens = 0", "relay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| s.live[&id].state.turns >= 1 && !Sessions::is_active(&s.live[&id]));
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
        assert_eq!(sessions.saved.len(), 2);
    }

    /// Deja una sesión de Cursor con un turno hecho y quieta, lista para relevarla a mano.
    fn quiet_session(f: &Fixture, sessions: &mut Sessions, agent: BackendKind) -> SessionId {        let id = f.create(sessions, agent);
        send(sessions, &id, "hola");
        until(sessions, |s| s.live[&id].state.turns >= 1 && !Sessions::is_active(&s.live[&id]));
        id
    }

    #[test]
    fn a_finished_relay_hibernates_the_old_session_and_waking_it_is_reversible() {
        use agent_team_protocol::RelayState::Done;
        let f = Fixture::with("", "relay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
        let to =sessions.saved[&id].relayed_to.clone().unwrap();
        assert!(!sessions.live.contains_key(&id), "la sesión vieja se hiberna al terminar el relevo");
        assert_eq!(sessions.saved[&id].snapshot.summary.end_reason, Some(EndReason::Hibernated));
        assert!(sessions.live.contains_key(&to), "la sesión nueva sigue viva");
        assert_eq!(sessions.saved[&id].relayed_to.as_ref(), Some(&to), "el enlace se conserva");
        send(&mut sessions, &id, "vuelvo aquí");
        assert!(sessions.live.contains_key(&id), "escribir en la vieja la despierta");
    }

    #[test]
    fn the_old_session_stays_open_when_closing_is_disabled() {
        use agent_team_protocol::RelayState::Done;
        let f = Fixture::with("", "relay_close_old = false\nrelay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
        for _ in 0..20 { sessions.tick().unwrap(); }
        assert!(sessions.live.contains_key(&id));
    }

    #[test]
    fn an_old_session_without_a_provider_thread_stays_open_with_a_note() {
        use agent_team_protocol::RelayState::Done;
        let f = Fixture::new();
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.relay_spawn_for_test(&id).unwrap();
        sessions.saved.get_mut(&id).unwrap().resume = None;
        sessions.live.get_mut(&id).unwrap().state.session_id.clear();
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
        for _ in 0..20 { sessions.tick().unwrap(); }
        let chat = &sessions.live[&id].state.chat;
        assert!(chat.iter().any(|item| matches!(item, crate::model::ChatItem::Note(text) if text.contains("queda abierta"))));
    }

    #[test]
    fn a_message_sent_during_the_handoff_moves_to_the_new_session_when_the_relay_ends() {
        use agent_team_protocol::RelayState::Done;
        let f = Fixture::with("", "relay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Claude);
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        command(&mut sessions, "mid-handoff", Command::Send { session: id.clone(), text: "mientras tanto".into(), attachments: vec![] }).unwrap();
        assert_eq!(sessions.saved[&id].queue.items.len(), 1, "el mensaje espera en la cola de la vieja");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
        let handoff = std::fs::read_to_string(f.dir.join("relevos").join(format!("{}.md", id.0))).unwrap();
        assert!(handoff.contains("Plan:") && !handoff.contains("mientras tanto"), "el traspaso es la respuesta a la petición, no al mensaje intermedio");
        let to = sessions.saved[&id].relayed_to.clone().unwrap();
        assert!(sessions.saved[&id].queue.items.is_empty(), "la vieja no conserva cola: el trabajo sigue en la nueva");
        assert_eq!(sessions.saved[&id].snapshot.panels["queue"]["items"].as_array().map(Vec::len), Some(0));
        assert!(!sessions.live.contains_key(&id), "sin cola pendiente la vieja se hiberna al terminar");
        assert_eq!(sessions.saved[&id].snapshot.summary.end_reason, Some(EndReason::Hibernated));
        until(&mut sessions, |s| s.live.get(&to).is_some_and(|live| live.state.chat.iter().any(|item| matches!(item, crate::model::ChatItem::User(text) if text.contains("mientras tanto")))));
    }

    #[test]
    fn a_message_to_the_old_session_after_the_relay_cancels_its_pending_close() {
        let f = Fixture::with("", "relay_close_old = false\nrelay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.relay_spawn_for_test(&id).unwrap();
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        sessions.relay_defer_close_for_test(&id);
        send(&mut sessions, &id, "sigo aquí");
        assert!(!sessions.relay_close_pending(&id), "escribir en la vieja cancela el cierre aplazado");
        let said = |s: &Sessions| s.live.get(&id).is_some_and(|live| live.state.chat.iter().any(|item| matches!(item, crate::model::ChatItem::User(text) if text.contains("sigo aquí"))) && !Sessions::is_active(live));
        until(&mut sessions, said);
        for _ in 0..20 { sessions.tick().unwrap(); }
        assert!(sessions.live.contains_key(&id), "la vieja no se hiberna tras el mensaje");
    }

    #[test]
    fn recovering_the_old_session_after_the_relay_cancels_its_pending_close() {
        let f = Fixture::with("", "relay_close_old = false\nrelay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.relay_spawn_for_test(&id).unwrap();
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        sessions.relay_defer_close_for_test(&id);
        sessions.hibernate(&id);
        command(&mut sessions, "restart", Command::Restart { session: id.clone() }).unwrap();
        for _ in 0..20 { sessions.tick().unwrap(); }
        assert!(sessions.live.contains_key(&id), "recuperarla no la vuelve a hibernar");
    }

    #[test]
    fn restarting_a_live_relayed_session_only_cancels_its_pending_close() {
        let f = Fixture::with("", "relay_close_old = false\nrelay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.relay_spawn_for_test(&id).unwrap();
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        sessions.relay_defer_close_for_test(&id);
        command(&mut sessions, "undo", Command::Restart { session: id.clone() }).unwrap();
        assert!(!sessions.relay_close_pending(&id));
        for _ in 0..20 { sessions.tick().unwrap(); }
        assert!(sessions.live.contains_key(&id), "sigue viva y no se hiberna");
        let to = sessions.saved[&id].relayed_to.clone().unwrap();
        assert!(command(&mut sessions, "live-restart", Command::Restart { session: to }).is_err(), "una sesión viva sin relevo sigue sin poder recuperarse");
    }

    #[test]
    fn a_rejected_command_does_not_cancel_the_pending_close() {
        let f = Fixture::with("", "relay_close_old = false\nrelay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.relay_spawn_for_test(&id).unwrap();
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        sessions.relay_defer_close_for_test(&id);
        let rejected = command(&mut sessions, "bad", Command::Send { session: id.clone(), text: "x".into(), attachments: vec!["inexistente".into()] });
        assert!(rejected.is_err());
        assert!(sessions.relay_close_pending(&id), "un comando que falla no cuenta como volver a usar la sesión");
    }

    /// Una entrada de cola de prueba.
    fn queued(id: &str, uncertain: bool) -> crate::session_queue::Item {
        crate::session_queue::Item { id: id.into(), text: id.into(), files: vec![], uncertain }
    }

    #[test]
    fn the_old_queue_goes_ahead_of_what_the_new_session_already_has() {
        let f = Fixture::with("", "relay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.saved.get_mut(&id).unwrap().queue.items.extend([queued("o1", false), queued("o2", true)]);
        sessions.relay_spawn_for_test(&id).unwrap();
        let to = sessions.saved.iter().find(|(_, saved)| saved.relayed_from.as_ref() == Some(&id)).map(|(to, _)| to.clone()).unwrap();
        sessions.saved.get_mut(&to).unwrap().queue.paused = true;
        sessions.saved.get_mut(&to).unwrap().queue.items.push_back(queued("n1", false));
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        let ids: Vec<_> = sessions.saved[&to].queue.items.iter().map(|item| (handoff_or_id(item), item.uncertain)).collect();
        assert_eq!(ids, [("traspaso".into(), false), ("o1".into(), false), ("o2".into(), true), ("n1".into(), false)],
            "el traspaso sigue primero, la vieja va antes que lo ya encolado y la marca incierta se conserva");
        assert!(sessions.live[&to].state.chat.iter().any(|item| matches!(item, crate::model::ChatItem::Note(text) if text.contains("incierta"))), "se avisa de la entrega incierta");
    }

    #[test]
    fn the_queue_move_respects_the_limit_and_keeps_the_rest_in_the_old_session() {
        let f = Fixture::with("", "relay_grace_secs = 0");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.saved.get_mut(&id).unwrap().queue.items.extend((1..=5).map(|n| queued(&format!("o{n}"), false)));
        sessions.relay_spawn_for_test(&id).unwrap();
        let to = sessions.saved.iter().find(|(_, saved)| saved.relayed_from.as_ref() == Some(&id)).map(|(to, _)| to.clone()).unwrap();
        sessions.saved.get_mut(&to).unwrap().queue.paused = true;
        sessions.saved.get_mut(&to).unwrap().queue.items.extend((1..=30).map(|n| queued(&format!("n{n}"), false)));
        until(&mut sessions, |s| s.saved[&id].relayed_to.is_some());
        let head: Vec<_> = sessions.saved[&to].queue.items.iter().map(handoff_or_id).take(3).collect();
        assert_eq!((sessions.saved[&to].queue.items.len(), head), (crate::session_queue::MAX_ITEMS, vec!["traspaso".to_string(), "o1".into(), "n1".into()]));
        let left: Vec<_> = sessions.saved[&id].queue.items.iter().map(|item| item.id.as_str()).collect();
        assert_eq!(left, ["o2", "o3", "o4", "o5"], "lo que no cabe se queda en la vieja, en orden");
    }

    /// Nombre corto de una entrada de cola: «traspaso» para el mensaje de continuación, su id para el resto.
    fn handoff_or_id(item: &crate::session_queue::Item) -> String {
        if item.text.contains("prueba") { "traspaso".into() } else { item.id.clone() }
    }

    #[test]
    fn dismissing_a_failed_relay_works_when_the_session_is_not_live() {
        use agent_team_protocol::RelayState::{Failed, Idle};
        let f = Fixture::with("relay_at_tokens = 5", "relay_grace_secs = 0\nrelay_template = \"/no/existe/plantilla.md\"");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Cursor);
        send(&mut sessions, &id, "hola");
        until(&mut sessions, |s| relay_state(s, &id) == Some(Failed));
        sessions.hibernate(&id);
        command(&mut sessions, "dismiss", Command::RelayCancel { session: id.clone() }).unwrap();
        assert_eq!(relay_state(&sessions, &id), Some(Idle));
    }

    #[test]
    fn a_manual_relay_with_grace_runs_when_the_grace_ends() {
        use agent_team_protocol::RelayState::{Armed, Done};
        let f = Fixture::with("relay_at_tokens = 0", "relay_grace_secs = 1");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        assert_eq!(relay_state(&sessions, &id), Some(Armed));
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
        assert_eq!(sessions.saved.len(), 2);
    }

    #[test]
    fn asking_to_relay_again_during_the_grace_starts_at_once() {
        use agent_team_protocol::RelayState::{Armed, Done};
        let f = Fixture::with("relay_at_tokens = 0", "relay_grace_secs = 600");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        command(&mut sessions, "relay", Command::Relay { session: id.clone() }).unwrap();
        assert_eq!(relay_state(&sessions, &id), Some(Armed));
        command(&mut sessions, "relay-now", Command::Relay { session: id.clone() }).unwrap();
        until(&mut sessions, |s| relay_state(s, &id) == Some(Done));
    }

    #[test]
    fn a_new_session_that_dies_while_booting_fails_the_relay_and_leaves_no_trace() {
        use agent_team_protocol::RelayState::Failed;
        let f = Fixture::with("relay_at_tokens = 5", "relay_grace_secs = 600");
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = quiet_session(&f, &mut sessions, BackendKind::Cursor);
        sessions.relay_spawn_for_test(&id).unwrap();
        let to = sessions.saved.iter().find(|(_, saved)| saved.relayed_from.as_ref() == Some(&id)).map(|(to, _)| to.clone()).unwrap();
        sessions.relays.entry(to.clone()).or_default();
        sessions.live.remove(&to);
        until(&mut sessions, |s| relay_state(s, &id) == Some(Failed));
        assert!(!sessions.saved.contains_key(&to), "la sesión nueva se descarta");
        assert!(!sessions.relays.contains_key(&to), "tampoco queda su estado de relevo");
        assert!(sessions.live.contains_key(&id) && sessions.saved[&id].relayed_to.is_none());
    }

    #[test]
    fn deletion_requires_confirmation_and_survives_reopen() {
        let f = Fixture::new();
        let mut sessions = Sessions::open(&f.dir).unwrap();
        let id = f.create(&mut sessions, BackendKind::Claude);
        assert!(command(&mut sessions, "delete-live", Command::Delete { session: id.clone(), confirmation: id.0.clone() }).is_err());
        sessions.saved.get_mut(&id).unwrap().snapshot.panels["agents"] = json!([{"id":"child","done":null},{"id":"finished","done":"completed"}]);
        command(&mut sessions, "finish-delete", Command::Finish { session: id.clone() }).unwrap();
        assert_eq!(sessions.saved[&id].snapshot.panels["agents"][0]["done"], "interrupted");
        assert_eq!(sessions.saved[&id].snapshot.panels["agents"][1]["done"], "completed");
        let backup = f.dir.join("sessions.pre-v2.json");
        std::fs::write(&backup, json!({"schema_version":1,"sessions":{id.0.clone():{"transcript":"privado"},"keep":{"transcript":"conservar"}}}).to_string()).unwrap();
        assert!(command(&mut sessions, "delete-wrong", Command::Delete { session: id.clone(), confirmation: "wrong".into() }).is_err());
        command(&mut sessions, "delete-valid", Command::Delete { session: id.clone(), confirmation: id.0.clone() }).unwrap();
        assert!(!sessions.saved.contains_key(&id));
        assert!(!f.dir.join(format!("history-{}.jsonl", id.0)).exists());
        let old: Value = serde_json::from_slice(&std::fs::read(&backup).unwrap()).unwrap();
        assert!(old["sessions"].get(&id.0).is_none());
        assert_eq!(old["sessions"]["keep"]["transcript"], "conservar");
        // Simula una caída entre persistir la marca y retirar el archivo.
        std::fs::write(f.dir.join(format!("history-{}.jsonl", id.0)), "remanente").unwrap();
        drop(sessions);
        let mut reopened = Sessions::open(&f.dir).unwrap();
        assert!(!reopened.saved.contains_key(&id));
        assert!(!f.dir.join(format!("history-{}.jsonl", id.0)).exists());
        assert!(command(&mut reopened, "delete-again", Command::Delete { session: id.clone(), confirmation: id.0.clone() }).is_ok());
    }

    #[test]
    fn child_activity_is_bounded_and_isolated() {
        let mut panels = json!({});
        record_agent_activity(&mut panels, &crate::event::Event::AssistantText { parent: None, text: "principal".into() }, None);
        assert!(panels.get("agent_activity").is_none());
        for _ in 0..MAX_ACTIVITY_PER_CHILD + 5 {
            record_agent_activity(&mut panels, &crate::event::Event::AssistantText { parent: Some("child".into()), text: "ñ".repeat(MAX_ACTIVITY_TEXT_CHARS + 1000) }, None);
        }
        assert_eq!(panels["agent_activity"]["child"].as_array().unwrap().len(), MAX_ACTIVITY_PER_CHILD);
        assert_eq!(panels["agent_activity"]["child"][0]["text"].as_str().unwrap().chars().count(), MAX_ACTIVITY_TEXT_CHARS);
        assert_eq!(panels["agent_activity"]["child"][0]["truncated"], true);
        record_agent_activity(&mut panels, &crate::event::Event::ToolUse { parent: Some("inspect".into()), tool: crate::event::ToolUse { id: "tool-1".into(), name: "Read".into(), input: json!({"file_path":"/repo/app.rs"}) } }, None);
        record_agent_activity(&mut panels, &crate::event::Event::ToolResult { parent: Some("inspect".into()), id: "tool-1".into(), is_error: true, text: "sin permiso".into() }, None);
        assert_eq!(panels["agent_activity"]["inspect"][0]["file"], "/repo/app.rs");
        assert_eq!(panels["agent_activity"]["inspect"][0]["tool_id"], panels["agent_activity"]["inspect"][1]["tool_id"]);
        assert_eq!(panels["agent_activity"]["inspect"][1]["kind"], "error");
        record_agent_activity(&mut panels, &crate::event::Event::TaskStarted { task_id: "reused-child".into(), tool_use_id: "new-call".into(), description: "encargo".into(), agent_type: "worker".into() }, None);
        record_agent_activity(&mut panels, &crate::event::Event::TaskDone { task_id: "reused-child".into(), status: "completed".into(), summary: "resultado".into() }, Some("new-call"));
        assert_eq!(panels["agent_activity"]["new-call"].as_array().unwrap().len(), 2);
        assert!(panels["agent_activity"].get("reused-child").is_none());
        for child in 0..4 {
            for _ in 0..MAX_ACTIVITY_PER_CHILD * 2 { record_agent_activity(&mut panels, &crate::event::Event::AssistantText { parent: Some(format!("child-{child}")), text: "avance".into() }, None); }
        }
        assert_eq!(panels["agent_activity"].as_object().unwrap().values().map(|v| v.as_array().unwrap().len()).sum::<usize>(), MAX_ACTIVITY_EVENTS);
    }

    #[test]
    fn servicio_inyecta_orquestador_en_codex_nuevo_y_retomado_solo_si_esta_habilitado() {
        for resume in [None, Some("thread-previo".to_string())] {
            let cfg = Config::default();
            let host = service_host_config(BackendKind::Codex, "/tmp", resume.clone(), cfg.codex().clone(), &cfg).unwrap();
            assert!(host.system_prompt.contains("ORQUESTADOR DE SESIÓN"));
            assert!(host.system_prompt.contains("no lo reactives"));
            assert_eq!(host.resume, resume);
            let disabled = Config::parse("[sessions]\norchestrator=false\n").unwrap();
            let host = service_host_config(BackendKind::Codex, "/tmp", resume, disabled.codex().clone(), &disabled).unwrap();
            assert!(!host.system_prompt.contains("ORQUESTADOR DE SESIÓN"));
        }
    }

    #[test]
    fn profile_context_and_service_capacity_match_terminal_configuration() {
        let fixture = Fixture::new();
        let profile = std::fs::read_to_string(&fixture.config).unwrap()
            .replacen("[claude]", "[claude]\nmax_sessions=1\ncontext_window=777000", 1);
        std::fs::write(&fixture.config, profile).unwrap();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        assert_eq!(sessions.live[&id].state.context_window, 777000);
        let create = Command::Create {
            agent: BackendKind::Claude, cwd: fixture.dir.to_string_lossy().into_owned(),
            config: Some(fixture.config.clone()), resume: None, options: None,
        };
        assert_eq!(command(&mut sessions, "over-capacity", create.clone()).unwrap_err().code, ErrorCode::Conflict);
        command(&mut sessions, "finish", Command::Finish { session: id }).unwrap();
        assert!(command(&mut sessions, "after-finish", create).is_ok());
    }

    #[test]
    fn external_account_usage_refreshes_idle_panels_and_persisted_cache() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let reset = crate::store::now_secs() + 86400;
        sessions.usage.update(BackendKind::Claude, crate::usage::RateLimit {
            five_hour: None,
            seven_day: Some(crate::usage::Window { utilization: 0.20, resets_at: reset }),
        }, 1);
        sessions.refresh(&id).unwrap();
        let revision = sessions.saved[&id].snapshot.summary.revision;
        sessions.usage_refresh = crate::usage::ClaudeUsageRefresh::from_result(crate::usage::RateLimit {
            five_hour: None,
            seven_day: Some(crate::usage::Window { utilization: 0.65, resets_at: reset }),
        });
        sessions.tick().unwrap();
        assert_eq!(sessions.usage.claude.seven_day.unwrap().percent(), 65.0);
        assert_eq!(sessions.saved[&id].snapshot.panels["rate_limit"]["seven_day"]["utilization"], json!(0.65));
        assert!(sessions.saved[&id].snapshot.summary.revision > revision);
        let persisted = crate::usage::AccountUsage::load(&fixture.dir).unwrap();
        assert_eq!(persisted.claude.seven_day.unwrap().percent(), 65.0);
    }

    #[test]
    fn observed_account_limits_survive_service_restart() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let (sender, events) = std::sync::mpsc::channel();
        sessions.live.get_mut(&id).unwrap().events = events;
        sender.send(HostMsg::Events(vec![crate::event::Event::RateLimit(crate::usage::RateLimit {
            five_hour: Some(crate::usage::Window { utilization: 0.8, resets_at: crate::store::now_secs() + 3600 }),
            seven_day: None,
        })])).unwrap();
        sessions.tick().unwrap();
        assert_eq!(sessions.saved[&id].snapshot.panels["rate_limit"]["five_hour"]["utilization"], json!(0.8));
        drop(sessions);
        let recovered = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(recovered.usage.of(BackendKind::Claude).unwrap().five_hour.unwrap().utilization, 0.8);
    }

    #[test]
    fn subagent_without_done_keeps_session_busy_after_main_turn_ends() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let (sender, events) = std::sync::mpsc::channel();
        sessions.live.get_mut(&id).unwrap().events = events;
        let started = crate::event::Event::TaskStarted {
            task_id: "t1".into(), tool_use_id: "tu-t1".into(), description: "explorar".into(), agent_type: "explore".into(),
        };
        let turn_end = crate::event::Event::TurnResult {
            cost_usd: 0.0, is_error: false, stop_reason: "end_turn".into(), duration_ms: 0, context_window: 0, usage: Default::default(),
        };
        sender.send(HostMsg::Events(vec![started, turn_end])).unwrap();
        until(&mut sessions, |s| s.saved[&id].snapshot.summary.active_agents == 1);
        assert!(!sessions.live[&id].state.busy, "el turno principal ya terminó");
        assert_eq!(sessions.saved[&id].snapshot.summary.status, SessionStatus::Busy);
        let done = crate::event::Event::TaskDone { task_id: "t1".into(), status: "completed".into(), summary: "ok".into() };
        sender.send(HostMsg::Events(vec![done])).unwrap();
        until(&mut sessions, |s| s.saved[&id].snapshot.summary.active_agents == 0);
        assert_eq!(sessions.saved[&id].snapshot.summary.status, SessionStatus::Idle);
    }

    #[test]
    fn clear_stays_cleared_across_history_search_and_restart() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        command(&mut sessions, "before-clear", Command::Send {
            session: id.clone(), text: "mensaje anterior".into(), attachments: vec![],
        }).unwrap();
        until(&mut sessions, |s| s.saved[&id].snapshot.summary.status == SessionStatus::Idle);
        let archived = sessions.saved[&id].transcript.len();
        command(&mut sessions, "clear", Command::Send {
            session: id.clone(), text: "/clear".into(), attachments: vec![],
        }).unwrap();
        assert_eq!(sessions.saved[&id].visible_after, archived);
        assert!(sessions.saved[&id].resume.is_none());
        assert_eq!(sessions.saved[&id].snapshot.history.entries.len(), 1, "solo queda el aviso de conversación nueva");
        for method in ["sessions_history", "sessions_search"] {
            let page = sessions.dispatch(method, &json!({"session":id,"query":"anterior","before":0})).unwrap();
            assert_eq!(page["entries"], json!([]));
        }
        drop(sessions);
        let mut recovered = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(recovered.saved[&id].transcript.len(), archived + 1);
        assert_eq!(recovered.saved[&id].snapshot.history.entries.len(), 1);
        command(&mut recovered, "restart", Command::Restart { session: id.clone() }).unwrap();
        assert_eq!(recovered.live[&id].state.chat.len(), 1);
        command(&mut recovered, "after-clear", Command::Send {
            session: id.clone(), text: "mensaje nuevo".into(), attachments: vec![],
        }).unwrap();
        until(&mut recovered, |s| s.saved[&id].snapshot.summary.status == SessionStatus::Idle);
        assert!(recovered.saved[&id].snapshot.history.entries.iter().all(|entry| entry.sequence > archived as u64));
    }

    #[test]
    fn queue_preserves_order_and_requires_explicit_resume_after_recovery() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        for (request, text) in [("first", "primero"), ("second", "segundo"), ("third", "tercero")] {
            command(&mut sessions, request, Command::Send { session: id.clone(), text: text.into(), attachments: vec![] }).unwrap();
        }
        assert_eq!(sessions.saved[&id].queue.items.len(), 2);
        command(&mut sessions, "pause", Command::PauseQueue { session: id.clone() }).unwrap();
        until(&mut sessions, |s| !s.live[&id].state.busy);
        drop(sessions);
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        assert!(sessions.saved[&id].queue.paused);
        assert_eq!(sessions.saved[&id].queue.items.len(), 2);
        command(&mut sessions, "recover", Command::Restart { session: id.clone() }).unwrap();
        for _ in 0..5 { sessions.tick().unwrap(); }
        assert_eq!(sessions.saved[&id].queue.items.len(), 2);
        command(&mut sessions, "resume", Command::ResumeQueue { session: id.clone() }).unwrap();
        until(&mut sessions, |s| s.saved[&id].queue.items.is_empty() && !s.live[&id].state.busy);
        let users = sessions.saved[&id].transcript.iter().filter_map(|entry| match &entry.item {
            crate::model::ChatItem::User(text) => Some(text.as_str()), _ => None,
        }).collect::<Vec<_>>();
        assert_eq!(users, ["primero", "segundo", "tercero"]);
    }

    #[test]
    fn drain_queues_new_work_then_flags_live_sessions_for_resume_on_start() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        let created = command(&mut sessions, "create-idle", Command::Create {
            agent: BackendKind::Codex, cwd: fixture.dir.to_string_lossy().into_owned(),
            config: Some(fixture.config.clone()), resume: None, options: None,
        }).unwrap();
        let idle: SessionId = serde_json::from_value(created["session"].clone()).unwrap();
        assert_ne!(idle, id);
        until(&mut sessions, |s| s.active_turns() == 0);
        command(&mut sessions, "turn", Command::Send { session: id.clone(), text: "en curso".into(), attachments: vec![] }).unwrap();
        assert_eq!(sessions.active_turns(), 1);
        sessions.begin_drain(None);
        command(&mut sessions, "during-drain", Command::Send { session: id.clone(), text: "durante el drenaje".into(), attachments: vec![] }).unwrap();
        command(&mut sessions, "idle-during-drain", Command::Send { session: idle.clone(), text: "sesión en reposo".into(), attachments: vec![] }).unwrap();
        assert_eq!(sessions.saved[&id].queue.items.len(), 1, "lo nuevo se encola");
        assert_eq!(sessions.saved[&idle].queue.items.len(), 1, "incluso en una sesión en reposo");
        assert!(command(&mut sessions, "create-during-drain", Command::Create {
            agent: BackendKind::Codex, cwd: fixture.dir.to_string_lossy().into_owned(),
            config: Some(fixture.config.clone()), resume: None, options: None,
        }).is_err(), "no se crean sesiones mientras drena");
        until(&mut sessions, |s| s.active_turns() == 0);
        for _ in 0..5 { sessions.tick().unwrap(); }
        assert_eq!(sessions.saved[&id].queue.items.len(), 1, "la cola no se entrega durante el drenaje");
        assert!(!disk_has_resume_flag(&fixture), "el flag solo se escribe al cerrar el drenaje");
        assert_eq!(sessions.mark_resume_on_start().unwrap(), 2);
        drop(sessions);
        assert!(disk_has_resume_flag(&fixture));
        let mut reopened = Sessions::open(&fixture.dir).unwrap();
        assert!(!reopened.draining);
        assert_eq!(reopened.resume_queue.len(), 2, "ambas sesiones quedan por reanudar");
        assert!(reopened.saved[&id].resume_on_start, "la marca persiste hasta completar la reanudación");
        assert!(disk_has_resume_flag(&fixture), "así un crash antes de reanudar no pierde la sesión");
        assert_eq!(reopened.saved[&id].queue.items.len(), 1, "el mensaje encolado sobrevive al reinicio");
        assert!(reopened.live.is_empty(), "open no lanza procesos");
        until(&mut reopened, |s| s.live.len() == 2 && s.saved.values().all(|saved| saved.queue.items.is_empty()) && s.active_turns() == 0);
        assert_eq!(user_texts(&reopened, &id), ["en curso", "durante el drenaje"], "la cola se entrega en orden y sin aviso: el turno había terminado");
        assert_eq!(user_texts(&reopened, &idle), ["sesión en reposo"]);
        until(&mut reopened, |s| !s.saved[&id].resume_on_start && !s.saved[&idle].resume_on_start);
        assert!(!disk_has_resume_flag(&fixture), "completada la reanudación la marca se limpia en disco");
    }

    fn user_texts(sessions: &Sessions, id: &SessionId) -> Vec<String> {
        sessions.saved[id].transcript.iter().filter_map(|entry| match &entry.item {
            crate::model::ChatItem::User(text) => Some(text.clone()), _ => None,
        }).collect()
    }

    fn create_named(fixture: &Fixture, sessions: &mut Sessions, request: &str) -> SessionId {
        let created = command(sessions, request, Command::Create {
            agent: BackendKind::Codex, cwd: fixture.dir.to_string_lossy().into_owned(),
            config: Some(fixture.config.clone()), resume: None, options: None,
        }).unwrap();
        serde_json::from_value(created["session"].clone()).unwrap()
    }

    #[test]
    fn cut_turn_gets_the_notice_first_and_queued_work_follows_in_order() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        until(&mut sessions, |s| s.active_turns() == 0);
        command(&mut sessions, "turn", Command::Send { session: id.clone(), text: "en curso".into(), attachments: vec![] }).unwrap();
        sessions.begin_drain(None);
        for (request, text) in [("q1", "uno"), ("q2", "dos")] {
            command(&mut sessions, request, Command::Send { session: id.clone(), text: text.into(), attachments: vec![] }).unwrap();
        }
        sessions.tick().unwrap();
        sessions.live.get_mut(&id).unwrap().state.busy = true;
        sessions.mark_resume_on_start().unwrap();
        drop(sessions);
        let mut reopened = Sessions::open(&fixture.dir).unwrap();
        until(&mut reopened, |s| s.live.contains_key(&id) && s.saved[&id].queue.items.is_empty() && s.active_turns() == 0);
        assert_eq!(user_texts(&reopened, &id), ["en curso", RESUME_NOTICE, "uno", "dos"]);
    }

    fn start_background_agent(sessions: &mut Sessions, id: &SessionId) {
        sessions.live.get_mut(id).unwrap().state.apply(crate::event::Event::TaskStarted {
            task_id: "t1".into(), tool_use_id: "u1".into(), description: "tarea de fondo".into(), agent_type: "general-purpose".into(),
        });
    }

    #[test]
    fn the_drain_waits_for_background_subagents_and_flags_their_turn_as_cut() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        until(&mut sessions, |s| s.active_turns() == 0);
        start_background_agent(&mut sessions, &id);
        assert!(!sessions.live[&id].state.busy, "el turno principal ya terminó");
        assert_eq!(sessions.active_turns(), 1, "un subagente en segundo plano cuenta como trabajo activo");
        sessions.mark_resume_on_start().unwrap();
        assert!(sessions.saved[&id].resume_turn_cut, "y su turno se da por cortado al cerrar");
    }

    #[test]
    fn the_session_that_asked_for_the_restart_is_not_waited_for_nor_told_its_turn_was_cut() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let caller = fixture.create(&mut sessions, BackendKind::Codex);
        let other = create_named(&fixture, &mut sessions, "create-other");
        until(&mut sessions, |s| s.active_turns() == 0);
        for id in [&caller, &other] { sessions.live.get_mut(id).unwrap().state.busy = true; }
        assert_eq!(sessions.active_turns(), 2);
        sessions.begin_drain(Some(caller.clone()));
        assert_eq!(sessions.active_turns(), 1, "su propio turno no retrasa el drenaje");
        sessions.mark_resume_on_start().unwrap();
        assert!(sessions.saved[&caller].resume_on_start && !sessions.saved[&caller].resume_turn_cut, "se reanuda sin aviso");
        assert!(sessions.saved[&other].resume_on_start && sessions.saved[&other].resume_turn_cut);
    }

    #[test]
    fn the_resume_notice_tells_the_agent_not_to_relaunch_the_restart() {
        assert!(RESUME_NOTICE.contains("No relances el reinicio del servicio salvo que el usuario lo pida"));
    }

    #[test]
    fn launched_agents_carry_their_session_id() {
        let fixture = Fixture::new();
        let script = fixture.dir.join("env-agent");
        std::fs::write(&script, "#!/bin/sh\nprintf '%s' \"$AGENT_TEAM_SESSION_ID\" > env.txt\nsleep 2\n").unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        let config = fixture.dir.join("env.toml");
        std::fs::write(&config, format!("[claude]\nbin={script:?}\n")).unwrap();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let created = command(&mut sessions, "create-env", Command::Create {
            agent: BackendKind::Claude, cwd: fixture.dir.to_string_lossy().into_owned(),
            config: Some(config.to_string_lossy().into_owned()), resume: None, options: None,
        }).unwrap();
        let id: SessionId = serde_json::from_value(created["session"].clone()).unwrap();
        let out = fixture.dir.join("env.txt");
        let deadline = Instant::now() + Duration::from_secs(5);
        while std::fs::read_to_string(&out).map_or(true, |text| text.is_empty()) {
            assert!(Instant::now() < deadline, "el agente no escribió su entorno");
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(std::fs::read_to_string(&out).unwrap(), id.0);
    }

    #[test]
    fn a_crash_without_the_flag_does_not_resume_by_itself() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        until(&mut sessions, |s| s.active_turns() == 0);
        drop(sessions);
        let mut reopened = Sessions::open(&fixture.dir).unwrap();
        assert!(reopened.resume_queue.is_empty());
        for _ in 0..5 { reopened.tick().unwrap(); }
        assert!(reopened.live.is_empty());
        assert_eq!(reopened.saved[&id].snapshot.summary.status, SessionStatus::Interrupted);
        assert_eq!(reopened.saved[&id].snapshot.summary.end_reason, Some(EndReason::Unknown), "sin constancia de cierre ordenado");
        assert_eq!(reopened.interrupted_on_start(), 1);
        assert!(reopened.saved[&id].queue.paused);
    }

    #[test]
    fn a_session_that_fails_to_resume_is_retried_and_does_not_block_the_rest() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let bad = fixture.create(&mut sessions, BackendKind::Codex);
        let good = create_named(&fixture, &mut sessions, "create-good");
        let broken = fixture.dir.join("roto.toml");
        std::fs::write(&broken, format!("[codex]\nbin={:?}\n", fixture.dir.join("no-existe"))).unwrap();
        sessions.saved.get_mut(&bad).unwrap().config = Some(broken.to_string_lossy().into_owned());
        sessions.saved.get_mut(&bad).unwrap().queue.items.push_back(crate::session_queue::Item {
            id: "pendiente".into(), text: "pendiente".into(), files: vec![], uncertain: false,
        });
        sessions.mark_resume_on_start().unwrap();
        drop(sessions);
        let mut reopened = Sessions::open(&fixture.dir).unwrap();
        for _ in 0..RESUME_MAX_ATTEMPTS {
            for plan in &mut reopened.resume_queue { plan.not_before = std::time::Instant::now(); }
            reopened.next_resume = std::time::Instant::now();
            reopened.tick().unwrap();
            assert!(reopened.live.contains_key(&good), "la otra sesión se reanudó pese al fallo");
        }
        assert!(!reopened.live.contains_key(&bad));
        assert!(reopened.resume_queue.is_empty(), "intentos agotados");
        let saved = &reopened.saved[&bad];
        assert_eq!(saved.snapshot.summary.status, SessionStatus::Interrupted);
        assert!(saved.queue.paused && saved.queue.items.len() == 1, "la cola se conserva en pausa");
        assert_eq!(saved.snapshot.summary.end_reason, Some(EndReason::ResumeFailed));
        assert!(!saved.resume_on_start, "agotados los intentos se quitan las marcas");
        assert!(matches!(&saved.transcript.last().unwrap().item, crate::model::ChatItem::Error(text) if text.contains("No se pudo reanudar")));
    }

    #[test]
    fn resumes_are_staggered_and_capped_by_the_concurrency_limit() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let total = RESUME_MAX_CONCURRENT + 2;
        let ids: Vec<_> = (0..total).map(|n| create_named(&fixture, &mut sessions, &format!("create-{n}"))).collect();
        sessions.mark_resume_on_start().unwrap();
        drop(sessions);
        let mut reopened = Sessions::open(&fixture.dir).unwrap();
        reopened.tick().unwrap();
        assert_eq!(reopened.live.len(), 1, "una por tick: se respeta el espaciado");
        let started = std::time::Instant::now();
        while started.elapsed() < RESUME_SPACING * (RESUME_MAX_CONCURRENT as u32 + 1) {
            reopened.tick().unwrap();
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        assert!(started.elapsed() < RESUME_SETTLE, "la prueba no debe cruzar el tiempo de asentamiento");
        assert_eq!(reopened.live.len(), RESUME_MAX_CONCURRENT, "tope de reanudaciones simultáneas");
        assert_eq!(reopened.resume_queue.len(), 2);
        reopened.resuming.clear();
        until(&mut reopened, |s| s.live.len() == total);
        assert!(ids.iter().all(|id| reopened.live.contains_key(id)));
    }

    #[test]
    fn files_without_resume_on_start_load_as_false_and_flag_is_omitted_when_unset() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.mark_resume_on_start().unwrap();
        assert!(disk_has_resume_flag(&fixture));
        let mut value: Value = serde_json::from_slice(&disk(&fixture)).unwrap();
        value["sessions"][&id.0].as_object_mut().unwrap().remove("resume_on_start");
        std::fs::write(fixture.dir.join("sessions.json"), value.to_string()).unwrap();
        drop(sessions);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert!(!reopened.saved[&id].resume_on_start, "ausente = false");
        assert!(!disk_has_resume_flag(&fixture), "en false no se serializa");
    }

    fn disk_has_resume_flag(fixture: &Fixture) -> bool {
        let value: Value = serde_json::from_slice(&disk(fixture)).unwrap();
        value["sessions"].as_object().unwrap().values().any(|session| session.get("resume_on_start").is_some())
    }

    #[test]
    fn uncertain_queue_entry_cannot_be_replayed_by_resume() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        sessions.saved.get_mut(&id).unwrap().queue.items.push_back(crate::session_queue::Item {
            id: "uncertain".into(), text: "no repetir".into(), files: vec![], uncertain: true,
        });
        sessions.persist().unwrap();
        drop(sessions);
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(command(&mut sessions, "resume", Command::ResumeQueue { session: id.clone() }).unwrap_err().code, ErrorCode::Conflict);
        command(&mut sessions, "discard", Command::DiscardQueued { session: id.clone(), entry: "uncertain".into() }).unwrap();
        assert!(sessions.saved[&id].queue.items.is_empty());
    }

    #[test]
    fn plan_review_requires_current_revision_and_keeps_accepted_text() {
        let fixture = Fixture::new();
        std::fs::write(fixture.dir.join("accepted.md"), "# Plan aprobado\n- [ ] Crear resultado").unwrap();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        until(&mut sessions, |s| s.saved[&id].snapshot.summary.status == SessionStatus::Idle);
        command(&mut sessions, "load-plan", Command::LoadPlan { session: id.clone(), path: "accepted.md".into() }).unwrap();
        let revision = sessions.saved[&id].snapshot.summary.revision;
        assert_eq!(command(&mut sessions, "stale-plan", Command::ImplementPlan {
            session: id.clone(), expected_revision: revision - 1,
        }).unwrap_err().code, ErrorCode::Conflict);
        assert!(!fixture.dir.join("result.txt").exists());
        std::fs::write(fixture.dir.join("accepted.md"), "Contenido posterior no revisado").unwrap();
        command(&mut sessions, "implement-plan", Command::ImplementPlan {
            session: id.clone(), expected_revision: revision,
        }).unwrap();
        assert!(sessions.saved[&id].transcript.iter().any(|entry| {
            matches!(&entry.item, crate::model::ChatItem::User(text) if text.contains("# Plan aprobado") && !text.contains("posterior"))
        }));
    }

    #[test]
    fn providers_share_history_and_restore_without_launching() {
        for agent in BackendKind::ALL {
            let fixture = Fixture::new();
            let mut sessions = Sessions::open(&fixture.dir).unwrap();
            let id = fixture.create(&mut sessions, agent);
            let modes = sessions.saved[&id].snapshot.panels["permission_modes"].as_array().unwrap();
            assert!(!modes.is_empty());
            if agent == BackendKind::Codex { assert!(modes.contains(&json!("on-request"))); }
            assert_eq!(command(&mut sessions, "invalid-mode", Command::SetPermissionMode {
                session: id.clone(), mode: "not-a-provider-mode".into(),
            }).unwrap_err().code, ErrorCode::InvalidRequest);
            let send = Command::Send { session: id.clone(), text: "Describe un plan".into(), attachments: vec![] };
            let accepted = command(&mut sessions, "send", send.clone()).unwrap();
            assert_eq!(command(&mut sessions, "send", send).unwrap(), accepted);
            until(&mut sessions, |s| s.saved[&id].transcript.iter().any(|e| matches!(e.item, crate::model::ChatItem::Assistant(_))));
            let before = sessions.saved[&id].transcript.clone();
            assert_eq!(before.iter().filter(|e| matches!(e.item, crate::model::ChatItem::User(_))).count(), 1);
            drop(sessions);
            let recovered = Sessions::open(&fixture.dir).unwrap();
            assert!(recovered.live.is_empty());
            assert_eq!(recovered.saved[&id].snapshot.summary.status, SessionStatus::Interrupted);
            assert_eq!(recovered.saved[&id].transcript, before);
            assert!(recovered.saved[&id].snapshot.interactions.is_empty());
        }
    }

    #[test]
    fn respuesta_codex_por_stream_persiste_y_se_recupera() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        let (sender, events) = std::sync::mpsc::channel();
        let live = sessions.live.get_mut(&id).unwrap();
        live.events = events;
        live.state.user_sent("consulta");
        sender.send(HostMsg::Events(vec![
            crate::event::Event::TextDelta { parent: None, text: "avance".into() },
            crate::event::Event::AssistantText { parent: None, text: "avance".into() },
            crate::event::Event::TextDelta { parent: None, text: "respuesta final".into() },
            crate::event::Event::AssistantText { parent: None, text: "respuesta final".into() },
            crate::event::Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "completed".into(), duration_ms: 1, context_window: 0, usage: Default::default() },
        ])).unwrap();
        sessions.tick().unwrap();
        let answers: Vec<_> = sessions.saved[&id].transcript.iter().filter_map(|entry| match &entry.item { crate::model::ChatItem::Assistant(text) => Some(text.as_str()), _ => None }).collect();
        assert_eq!(answers, ["avance", "respuesta final"]);
        drop(sessions);
        let recovered = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(recovered.saved[&id].transcript.iter().filter(|entry| matches!(entry.item, crate::model::ChatItem::Assistant(_))).count(), 2);
    }

    #[test]
    fn first_valid_permission_reply_wins() {
        let fixture = Fixture::new();
        std::fs::write(fixture.dir.join("require-permission"), "").unwrap();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        command(&mut sessions, "send", Command::Send {
            session: id.clone(), text: "Implementa y ejecuta pruebas pertinentes.".into(), attachments: vec![],
        }).unwrap();
        until(&mut sessions, |s| !s.saved[&id].snapshot.interactions.is_empty());
        let interaction = sessions.saved[&id].snapshot.interactions[0].clone();
        let reply = |revision| Command::Resolve {
            session: id.clone(), interaction_id: interaction.id.clone(), expected_revision: revision,
            reply: InteractionReply::Deny { reason: "cancelar".into() },
        };
        assert_eq!(command(&mut sessions, "stale", reply(interaction.revision + 1)).unwrap_err().code, ErrorCode::Conflict);
        command(&mut sessions, "first", reply(interaction.revision)).unwrap();
        assert_eq!(command(&mut sessions, "second", reply(interaction.revision)).unwrap_err().code, ErrorCode::Conflict);
        assert!(!fixture.dir.join("result.txt").exists());
    }

    #[test]
    fn history_pages_validate_limits_and_keep_order() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.saved.get_mut(&id).unwrap().transcript = (1..=10_000).map(|sequence| ChatEntry {
            sequence, item: crate::model::ChatItem::Note(sequence.to_string()),
        }).collect();
        let page: HistoryPage = serde_json::from_value(sessions.dispatch("sessions_history", &json!({"session":id,"limit":200})).unwrap()).unwrap();
        assert_eq!(page.entries.len(), 200);
        assert_eq!(page.entries[0].sequence, 9801);
        assert_eq!(page.next_before, Some(9801));
        let next: HistoryPage = serde_json::from_value(sessions.dispatch("sessions_history", &json!({"session":id,"before":9801,"limit":200})).unwrap()).unwrap();
        assert_eq!(next.entries.last().unwrap().sequence, 9800);
        assert!(sessions.dispatch("sessions_history", &json!({"session":id,"limit":201})).is_err());
        assert!(sessions.dispatch("sessions_history", &json!({"session":id,"before":-1})).is_err());
        sessions.saved.get_mut(&id).unwrap().dirty_history = (0..10_000).collect();
        sessions.persist().unwrap();
        let archive = fixture.dir.join(format!("history-{}.jsonl", id.0));
        let bytes = std::fs::metadata(&archive).unwrap().len();
        sessions.persist().unwrap();
        assert_eq!(std::fs::metadata(&archive).unwrap().len(), bytes, "el historial intacto no se vuelve a escribir");
        drop(sessions);
        let recovered = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(recovered.saved[&id].transcript.len(), 10_000);
        assert!(std::fs::metadata(fixture.dir.join("sessions.json")).unwrap().len() < 100_000);
    }

    #[test]
    fn long_watch_parks_only_when_cursor_is_current_and_caps_the_wait() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let cursor = sessions.dispatch("sessions_watch", &json!({}))
            .unwrap()["cursor"].clone();
        let wait = |sessions: &Sessions, params: Value| sessions.watch_parkable(&params);
        assert_eq!(wait(&sessions, json!({"cursor":cursor,"wait_ms":100})), Some(Duration::from_millis(100)));
        assert_eq!(wait(&sessions, json!({"cursor":cursor,"wait_ms":10_000_000})), Some(Duration::from_millis(MAX_WATCH_WAIT_MS)));
        assert_eq!(wait(&sessions, json!({"cursor":cursor})), None, "sin wait_ms responde al instante");
        assert_eq!(wait(&sessions, json!({"cursor":cursor,"wait_ms":0})), None);
        assert_eq!(wait(&sessions, json!({"wait_ms":100})), None, "sin cursor necesita snapshot");
        assert_eq!(wait(&sessions, json!({"cursor":{"instance":"otra","sequence":0},"wait_ms":100})), None);
        assert_eq!(sessions.dispatch("sessions_watch", &json!({"cursor":cursor,"wait_ms":"x"})).unwrap_err().code, ErrorCode::InvalidRequest);
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        assert_eq!(wait(&sessions, json!({"cursor":cursor,"wait_ms":100})), None, "un evento nuevo despierta la espera");
        let woken = sessions.dispatch("sessions_watch", &json!({"cursor":cursor,"wait_ms":100})).unwrap();
        assert!(woken["events"].as_array().unwrap().iter().any(|event| event["event"].to_string().contains(&id.0)));
        let current = woken["cursor"].clone();
        assert!(wait(&sessions, json!({"cursor":current,"wait_ms":100})).is_some());
    }

    #[test]
    fn snapshot_delta_sends_only_new_entries_and_changed_panels() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let note = |sequence: u64| ChatEntry { sequence, item: crate::model::ChatItem::Note(sequence.to_string()) };
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.transcript = (1..=10).map(note).collect();
        saved.snapshot.streaming = "parcial".into();
        let snapshot = |sessions: &mut Sessions, mut params: Value| {
            params["session"] = json!(id);
            sessions.dispatch("sessions_snapshot", &params).unwrap()
        };
        let full = snapshot(&mut sessions, json!({}));
        assert!(full.get("delta").is_none() && full.get("panels_rev").is_none(), "sin parámetros el snapshot no cambia");
        let delta = snapshot(&mut sessions, json!({"after_sequence":7}));
        let sequences: Vec<_> = delta["history"]["entries"].as_array().unwrap().iter().map(|entry| entry["sequence"].as_u64().unwrap()).collect();
        assert_eq!((delta["delta"].clone(), sequences), (json!(true), vec![8, 9, 10]));
        assert_eq!(delta["streaming"], "parcial");
        assert!(delta["panels"].is_object());
        let revision = delta["panels_rev"].clone();
        let same = snapshot(&mut sessions, json!({"after_sequence":10,"panels_rev":revision}));
        assert!(same["history"]["entries"].as_array().unwrap().is_empty() && same.get("panels").is_none());
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.snapshot.panels["queue"] = json!({"items":[1]});
        saved.invalidate_panels_rev();
        let changed = snapshot(&mut sessions, json!({"after_sequence":10,"panels_rev":revision}));
        assert!(changed["panels"].is_object() && changed["panels_rev"] != revision);
        sessions.saved.get_mut(&id).unwrap().visible_after = 9;
        let cleared = snapshot(&mut sessions, json!({"after_sequence":2}));
        assert_eq!(cleared["delta"], false, "un cliente anterior a /clear reemplaza su copia");
        assert_eq!(snapshot(&mut sessions, json!({"after_sequence":9}))["delta"], true);
        let future = snapshot(&mut sessions, json!({"after_sequence":99}));
        assert_eq!(future["delta"], false);
        let only_panels = snapshot(&mut sessions, json!({"panels_rev":"x"}));
        assert_eq!(only_panels["delta"], false);
        sessions.saved.get_mut(&id).unwrap().visible_after = 0;
        sessions.saved.get_mut(&id).unwrap().transcript = (1..=1000).map(note).collect();
        assert_eq!(snapshot(&mut sessions, json!({"after_sequence":1}))["delta"], false, "un hueco mayor que una página pide reemplazo");
        for bad in [json!({"after_sequence":"1"}), json!({"panels_rev":3}), json!({"after_rev":-1})] {
            let params = json!({"session":id,"after_sequence":bad.get("after_sequence"),"panels_rev":bad.get("panels_rev"),"after_rev":bad.get("after_rev")});
            assert_eq!(sessions.dispatch("sessions_snapshot", &params).unwrap_err().code, ErrorCode::InvalidRequest);
        }
    }

    #[test]
    fn snapshot_delta_by_revision_sees_in_place_changes_and_clear() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let note = |sequence: u64, text: &str| ChatEntry { sequence, item: crate::model::ChatItem::Note(text.into()) };
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.transcript = (1..=10).map(|n| note(n, "antes")).collect();
        let snapshot = |sessions: &mut Sessions, mut params: Value| {
            params["session"] = json!(id);
            sessions.dispatch("sessions_snapshot", &params).unwrap()
        };
        let start = snapshot(&mut sessions, json!({"after_rev":0}));
        assert_eq!(start["delta"], false, "after_rev 0 entrega el historial y su revisión inicial");
        let synced = start["history_rev"].as_u64().unwrap();
        let sequences = |view: &Value| view["history"]["entries"].as_array().unwrap().iter().map(|e| e["sequence"].as_u64().unwrap()).collect::<Vec<_>>();
        let nothing = snapshot(&mut sessions, json!({"after_rev":synced}));
        assert_eq!((nothing["delta"].clone(), sequences(&nothing)), (json!(true), vec![]));
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.transcript[3] = note(4, "después");
        saved.revs.touch(3);
        saved.transcript.push(note(11, "nueva"));
        saved.revs.touch(10);
        let changed = snapshot(&mut sessions, json!({"after_rev":synced}));
        assert_eq!((changed["delta"].clone(), sequences(&changed)), (json!(true), vec![4, 11]), "ve la entrada reemplazada en el sitio");
        let legacy = snapshot(&mut sessions, json!({"after_sequence":10}));
        assert_eq!(sequences(&legacy), vec![11], "after_sequence sigue sin ver cambios en el sitio");
        let current = changed["history_rev"].as_u64().unwrap();
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.visible_after = 11;
        saved.revs.reset();
        let cleared = snapshot(&mut sessions, json!({"after_rev":current}));
        assert_eq!(cleared["delta"], false, "un cliente anterior a /clear reemplaza su copia");
        assert_eq!(cleared["history_epoch"], 11);
        let resynced = snapshot(&mut sessions, json!({"after_rev":cleared["history_rev"]}));
        assert_eq!((resynced["delta"].clone(), sequences(&resynced)), (json!(true), vec![]));
        assert_eq!(snapshot(&mut sessions, json!({"after_rev":u64::MAX}))["delta"], false, "revisión futura");
        let instance = resynced["history_instance"].as_str().unwrap().to_owned();
        let rev = resynced["history_rev"].clone();
        assert_eq!(snapshot(&mut sessions, json!({"after_rev":rev,"history_instance":instance}))["delta"], true);
        assert_eq!(snapshot(&mut sessions, json!({"after_rev":rev,"history_instance":"otra"}))["delta"], false, "instancia ajena");
        assert_eq!(snapshot(&mut sessions, json!({"after_sequence":11,"history_instance":"otra"}))["delta"], false);
        let bad = json!({"session":id,"after_rev":rev,"history_instance":3});
        assert_eq!(sessions.dispatch("sessions_snapshot", &bad).unwrap_err().code, ErrorCode::InvalidRequest);
        drop(sessions);
        std::thread::sleep(Duration::from_millis(20));
        let mut restarted = Sessions::open(&fixture.dir).unwrap();
        let renewed = snapshot(&mut restarted, json!({"after_rev":0}));
        assert_ne!(renewed["history_instance"], json!(instance), "cada arranque tiene su instancia");
        let forged = json!({"after_rev":renewed["history_rev"],"history_instance":instance});
        assert_eq!(snapshot(&mut restarted, forged)["delta"], false, "una revisión que coincide por azar de otra ejecución no sirve");
        assert_eq!(snapshot(&mut restarted, json!({"after_rev":current}))["delta"], false, "otra ejecución pide reemplazo");
    }

    #[test]
    fn panel_data_agrega_edades_recap_y_herramienta_de_los_agentes() {
        use crate::model::{Agent, Kind, LogEntry, Recap};
        let mut state = State::new("/tmp");
        state.log.push(LogEntry { kind: Kind::Edit, label: "a.rs".into(), sub: false, at: Instant::now() - Duration::from_millis(1500) });
        state.recap.push(Recap { n: 1, asked: "q".into(), said: "r".into(), tools: 2, ms: 30, tokens_in: 100, tokens_out: 40, cost_usd: 0.25, failed: false });
        let started = Instant::now() - Duration::from_secs(10);
        state.agents.push(Agent {
            task_id: "t".into(), tool_use_id: "u".into(), label: "L".into(), kind: "k".into(), done: Some("completed".into()),
            tools: 3, tokens: 9, last_tool: "Read".into(), last_kind: Some(Kind::Search), summary: "s".into(),
            trace: Default::default(), streaming: String::new(),
            started, ended: Some(started + Duration::from_secs(4)),
        });
        state.agents.push(Agent {
            task_id: "t2".into(), tool_use_id: "u2".into(), label: "M".into(), kind: "k".into(), done: None,
            tools: 0, tokens: 0, last_tool: String::new(), last_kind: None, summary: String::new(),
            trace: Default::default(), streaming: String::new(), started, ended: None,
        });
        state.past_rounds.push(vec![state.agents[0].clone()]);
        state.phases.push(crate::model::PhaseWork {
            title: "fase".into(), status: crate::insights::PlanStatus::InProgress, started: Some(started), ended: None,
            tools: 1, kinds: Default::default(), files: Default::default(), added: 0, removed: 0, agents: Vec::new(),
        });
        let panels = panel_data(&state);
        let at = |value: &Value| value.as_u64().unwrap();
        let now_ms = panel_items::instant_ms(Instant::now());
        assert!((1_400..2_500).contains(&(now_ms - at(&panels["log"][0]["at_ms"]))));
        assert_eq!(panels["log"][0]["label"], "a.rs", "los campos anteriores siguen");
        assert!(panels["log"][0].get("age_ms").is_none());
        let recap = &panels["recap"][0];
        assert_eq!((recap["tokens_in"].clone(), recap["tokens_out"].clone(), recap["cost_usd"].clone()), (json!(100), json!(40), json!(0.25)));
        let (done, running) = (&panels["agents"][0], &panels["agents"][1]);
        assert!((9_900..11_000).contains(&(now_ms - at(&done["started_at_ms"]))));
        assert_eq!(at(&done["ended_at_ms"]) - at(&done["started_at_ms"]), 4_000);
        assert_eq!((done["last_tool"].clone(), done["last_kind"].clone(), done["elapsed_ms"].clone()), (json!("Read"), json!("Search"), json!(4_000)));
        assert!(running["ended_at_ms"].is_null() && running["elapsed_ms"] == 0, "lo que corre no lleva duración: la calcula el cliente");
        assert!(done.get("started_ms").is_none() && done.get("ended_ms").is_none());
        let (round, phase) = (&panels["past_rounds"][0][0], &panels["phases"][0]);
        assert_eq!(at(&round["started_at_ms"]), at(&done["started_at_ms"]));
        assert!(round.get("started").is_none() && round.get("ended").is_none());
        assert_eq!((at(&phase["started_at_ms"]), phase["ended_at_ms"].is_null()), (at(&done["started_at_ms"]), true));
        assert!(phase.get("started").is_none());
        std::thread::sleep(Duration::from_millis(25));
        assert_eq!(panel_data(&state), panels, "sin novedades los paneles no cambian con el tiempo");
        assert!(panels.get("team").is_none(), "sin misión no hay panel de equipo");
    }

    #[test]
    fn panels_rev_no_cambia_si_nada_cambio() {
        use crate::model::{Agent, Kind, LogEntry};
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let started = Instant::now() - Duration::from_secs(3);
        let state = &mut sessions.live.get_mut(&id).unwrap().state;
        state.log.push(LogEntry { kind: Kind::Shell, label: "ls".into(), sub: false, at: started });
        state.agents.push(Agent {
            task_id: "t".into(), tool_use_id: "u".into(), label: "L".into(), kind: "k".into(), done: None,
            tools: 1, tokens: 2, last_tool: "Read".into(), last_kind: None, summary: String::new(),
            trace: Default::default(), streaming: String::new(), started, ended: None,
        });
        sessions.refresh(&id).unwrap();
        let snapshot = |sessions: &mut Sessions| sessions.dispatch("sessions_snapshot", &json!({"session":id,"after_rev":0})).unwrap();
        let first = snapshot(&mut sessions);
        assert!(first["panels_rev"].is_string(), "la huella existe");
        std::thread::sleep(Duration::from_millis(30));
        sessions.refresh(&id).unwrap();
        let second = snapshot(&mut sessions);
        assert_eq!(first["panels_rev"], second["panels_rev"]);
        let known = sessions.dispatch("sessions_snapshot", &json!({"session":id,"panels_rev":first["panels_rev"]})).unwrap();
        assert!(known.get("panels").is_none(), "el cliente que ya tiene la huella no recibe los paneles");
        sessions.live.get_mut(&id).unwrap().state.log.push(LogEntry { kind: Kind::Edit, label: "b".into(), sub: false, at: Instant::now() });
        sessions.refresh(&id).unwrap();
        assert_ne!(snapshot(&mut sessions)["panels_rev"], first["panels_rev"], "una novedad sí cambia la huella");
    }

    #[test]
    fn el_panel_team_sigue_a_la_mision_abierta_de_la_carpeta() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let cwd = sessions.saved[&id].snapshot.summary.cwd.clone();
        let view = |mission: &str, path: &str| TeamView {
            team_id: "eq".into(), team_name: "Equipo".into(), mission_id: mission.into(), stage: crate::missions::Stage::Executing,
            created_at: 1,
            members: vec![panel_items::MemberView {
                id: "a".into(), label: "A".into(), path: path.into(), backend: "claude".into(), model: "sonnet".into(),
                busy: true, task_state: Some(crate::missions::State::Working), phase: Some("api".into()),
            }],
            log: vec![panel_items::LogView { at: 1_700_000_000, kind: "note", text: "hola".into(), task_id: None }],
        };
        let before = sessions.saved[&id].snapshot.summary.revision;
        sessions.set_team_views(vec![view("m1", "/otra")]).unwrap();
        assert_eq!(sessions.saved[&id].snapshot.summary.revision, before, "otra carpeta no refresca");
        assert!(sessions.saved[&id].snapshot.panels.get("team").is_none());
        sessions.set_team_views(vec![view("m1", &cwd)]).unwrap();
        let team = &sessions.saved[&id].snapshot.panels["team"];
        assert_eq!((team["team_id"].clone(), team["mission_id"].clone(), team["team_name"].clone()), (json!("eq"), json!("m1"), json!("Equipo")));
        assert_eq!(team["members"][0]["session"], json!(id.0), "enlaza el miembro con su sesión");
        assert_eq!(team["members"][0]["busy"], true);
        assert_eq!(team["log"][0]["at_ms"], 1_700_000_000_000u64);
        let refreshed = sessions.saved[&id].snapshot.summary.revision;
        assert!(refreshed > before);
        sessions.set_team_views(vec![view("m1", &cwd)]).unwrap();
        assert_eq!(sessions.saved[&id].snapshot.summary.revision, refreshed, "sin cambios no hay refresco");
        sessions.set_team_views(Vec::new()).unwrap();
        assert!(sessions.saved[&id].snapshot.panels.get("team").is_none(), "al cerrar la misión desaparece");
    }

    #[test]
    fn models_list_usa_el_catalogo_anunciado_o_la_configuracion() {
        let fixture = Fixture::new();
        let profile = std::fs::read_to_string(&fixture.config).unwrap()
            .replacen("[codex]", "[codex]\nmodel=\"gpt-a\"\nmodel_cycle=[\"gpt-b\",\"gpt-a\"]", 1);
        std::fs::write(&fixture.config, profile).unwrap();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let ask = |sessions: &Sessions, agent: &str| sessions.models_list(&json!({"agent":agent,"config":fixture.config}));
        let fallback = ask(&sessions, "codex").unwrap();
        assert_eq!((fallback["models"].clone(), fallback["detected"].clone(), fallback["default"].clone()), (json!(["gpt-a","gpt-b"]), json!(false), json!("gpt-a")));
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        sessions.live.get_mut(&id).unwrap().state.available_models = vec!["z-model".into(), "a-model".into(), "a-model".into()];
        sessions.live.get_mut(&id).unwrap().state.model = "a-model".into();
        let announced = ask(&sessions, "codex").unwrap();
        assert_eq!((announced["models"].clone(), announced["detected"].clone(), announced["current"].clone()), (json!(["a-model","z-model"]), json!(true), json!(["a-model"])));
        assert_eq!(ask(&sessions, "claude").unwrap()["detected"], false, "otro agente no ve el catálogo de Codex");
        for bad in [json!({}), json!({"agent":"gemini"}), json!({"agent":"codex","config":3})] {
            assert_eq!(sessions.dispatch("models_list", &bad).unwrap_err().code, ErrorCode::InvalidRequest);
        }
    }

    #[test]
    fn sessions_panel_de_worktrees_devuelve_texto_y_items() {
        let fixture = Fixture::new();
        let git = |args: &[&str]| assert!(std::process::Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args)
            .current_dir(&fixture.dir).output().unwrap().status.success(), "git {args:?}");
        git(&["init", "-q"]);
        git(&["commit", "-q", "--allow-empty", "-m", "inicio"]);
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let params = json!({"session":id,"panel":"worktrees"});
        let deadline = Instant::now() + Duration::from_secs(10);
        let reply = loop {
            let reply = sessions.dispatch("sessions_panel", &params).unwrap();
            if reply["ready"] == true { break reply; }
            assert!(Instant::now() < deadline, "el panel no terminó");
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(reply["content"].as_str().unwrap().contains("inicio"), "el texto de siempre");
        let item = &reply["items"][0];
        assert_eq!((item["main"].clone(), item["subject"].clone()), (json!(true), json!("inicio")));
        assert!(item["untracked"].as_u64().unwrap() > 0, "los archivos del fixture quedan sin seguimiento");
        assert_eq!(item["dirty"], item["untracked"]);
        assert!(item["path"].is_string() && item["label"].is_string());
        let docs = loop {
            let reply = sessions.dispatch("sessions_panel", &json!({"session":id,"panel":"documentation"})).unwrap();
            if reply["ready"] == true { break reply; }
            std::thread::sleep(Duration::from_millis(20));
        };
        assert!(docs.get("items").is_none(), "los paneles de texto no cambian");
    }

    #[test]
    fn compact_en_claude_acepta_con_y_sin_instrucciones() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let claude = fixture.create(&mut sessions, BackendKind::Claude);
        for (request, instructions) in [("plain", None), ("guided", Some("conserva\nlos tests".to_string()))] {
            command(&mut sessions, request, Command::Compact { session: claude.clone(), instructions }).unwrap();
        }
    }

    #[test]
    fn compact_en_cursor_esta_deshabilitado() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let cursor = fixture.create(&mut sessions, BackendKind::Cursor);
        assert!(!sessions.saved[&cursor].snapshot.summary.capabilities.compact);
        for (request, instructions) in [("plain", None), ("guided", Some("x".to_string()))] {
            let err = command(&mut sessions, request, Command::Compact { session: cursor.clone(), instructions }).unwrap_err();
            assert_eq!(err.code, ErrorCode::Unsupported);
        }
    }

    /// Compacta una sesión Codex nueva con `instructions` y cuenta los avisos de que las ignora.
    fn compact_codex_notes(instructions: Option<&str>) -> usize {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let codex = fixture.create(&mut sessions, BackendKind::Codex);
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut attempt = 0;
        while command(&mut sessions, &format!("codex-{attempt}"), Command::Compact { session: codex.clone(), instructions: instructions.map(str::to_string) }).is_err() {
            attempt += 1;
            assert!(Instant::now() < deadline, "Codex no quedó listo");
            std::thread::sleep(Duration::from_millis(20));
        }
        sessions.live[&codex].state.chat.iter().filter(|item| matches!(item, crate::model::ChatItem::Note(text) if text.contains("sin instrucciones"))).count()
    }

    #[test]
    fn compact_en_codex_avisa_solo_si_hay_instrucciones_que_ignora() {
        assert_eq!(compact_codex_notes(None), 0);
        assert_eq!(compact_codex_notes(Some(" \n")), 0, "instrucciones vacías cuentan como ninguna");
        assert_eq!(compact_codex_notes(Some("céntrate en la API")), 1);
    }

    /// Repite una petición hasta que responde `ready`.
    fn dispatch_ready(sessions: &mut Sessions, method: &str, params: &Value) -> Result<Value> {
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            let reply = sessions.dispatch(method, params)?;
            if reply["ready"] == true { return Ok(reply); }
            assert!(Instant::now() < deadline, "{method} no terminó");
            std::thread::sleep(Duration::from_millis(20));
        }
    }

    #[test]
    fn worktrees_cleanup_simula_con_token_y_solo_retira_lo_removible() {
        let fixture = Fixture::new();
        let git = |dir: &Path, args: &[&str]| assert!(std::process::Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).args(args)
            .current_dir(dir).output().unwrap().status.success(), "git {args:?}");
        git(&fixture.dir, &["init", "-q", "-b", "main"]);
        git(&fixture.dir, &["commit", "-q", "--allow-empty", "-m", "inicio"]);
        let side = fixture.dir.with_file_name(format!("{}-wt", fixture.dir.file_name().unwrap().to_string_lossy()));
        std::fs::create_dir(&side).unwrap();
        let (clean, dirty) = (side.join("limpio"), side.join("sucio"));
        for (name, path) in [("limpio", &clean), ("sucio", &dirty)] {
            git(&fixture.dir, &["worktree", "add", "-q", "-b", name, path.to_str().unwrap()]);
        }
        git(&clean, &["commit", "-q", "--allow-empty", "-m", "trabajo"]);
        git(&fixture.dir, &["merge", "-q", "--no-ff", "-m", "integra", "limpio"]);
        std::fs::write(dirty.join("nota.txt"), "no perder").unwrap();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let plan = dispatch_ready(&mut sessions, "worktrees_cleanup", &json!({"session":id,"mode":"dry_run"})).unwrap();
        let find = |name: &str| plan["items"].as_array().unwrap().iter().find(|i| i["branch"] == name).unwrap().clone();
        assert_eq!((find("limpio")["removable"].clone(), find("limpio")["merged"].clone()), (json!(true), json!(true)));
        assert_eq!(find("sucio")["removable"], json!(false));
        assert!(find("sucio")["reason"].as_str().unwrap().contains("sin seguimiento"));
        assert_eq!(plan["items"][0]["removable"], json!(false), "el principal y la sesión abierta no se retiran");
        let token = plan["token"].as_str().unwrap().to_owned();
        let paths = json!([clean.to_str().unwrap(), dirty.to_str().unwrap()]);
        for bad in [json!({"session":id,"mode":"apply","paths":paths}), json!({"session":id,"mode":"apply","token":token,"paths":[]}), json!({"session":id,"mode":"borrar"})] {
            assert_eq!(sessions.dispatch("worktrees_cleanup", &bad).unwrap_err().code, ErrorCode::InvalidRequest, "{bad}");
        }
        assert_eq!(sessions.dispatch("worktrees_cleanup", &json!({"session":"nadie","mode":"dry_run"})).unwrap_err().code, ErrorCode::NotFound);
        let err = dispatch_ready(&mut sessions, "worktrees_cleanup", &json!({"session":id,"mode":"apply","paths":paths,"token":"falso"})).unwrap_err();
        assert_eq!(err.code, ErrorCode::Conflict);
        assert!(clean.is_dir());
        let applied = dispatch_ready(&mut sessions, "worktrees_cleanup", &json!({"session":id,"mode":"apply","paths":paths,"token":token,"force":true})).unwrap();
        let results = applied["results"].as_array().unwrap();
        assert_eq!((results[0]["ok"].clone(), results[0]["branch_deleted"].clone()), (json!(true), json!(true)));
        assert_eq!(results[1]["ok"], json!(false), "el untracked se rechaza aunque se fuerce");
        assert!(!clean.exists() && dirty.join("nota.txt").exists());
        let _ = std::fs::remove_dir_all(&side);
    }

    #[test]
    fn la_limpieza_llena_responde_busy_y_las_tareas_viejas_expiran() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let (hold, _senders): (Vec<_>, Vec<_>) = (0..CLEANUP_TASKS_MAX).map(|n| {
            let (tx, rx) = std::sync::mpsc::channel();
            ((( id.clone(), format!("huérfana-{n}")), (Instant::now(), crate::task::Task::from_receiver(rx))), tx)
        }).unzip();
        sessions.cleanup_tasks.extend(hold);
        let request = json!({"session":id,"mode":"dry_run"});
        let err = sessions.dispatch("worktrees_cleanup", &request).unwrap_err();
        assert_eq!(err.code, ErrorCode::Busy, "el cupo lleno no es un conflicto de estado");
        assert_eq!(err.retry_after_ms, Some(CLEANUP_RETRY_MS));
        let key = (id.clone(), "huérfana-0".to_string());
        let old = Instant::now().checked_sub(CLEANUP_TASK_TTL + Duration::from_secs(1)).expect("instante pasado");
        sessions.cleanup_tasks.get_mut(&key).unwrap().0 = old;
        assert_eq!(sessions.dispatch("worktrees_cleanup", &request).unwrap(), json!({"ready":false}), "la expirada libera cupo");
        assert!(!sessions.cleanup_tasks.contains_key(&key));
        assert_eq!(sessions.cleanup_tasks.len(), CLEANUP_TASKS_MAX);
    }

    #[test]
    fn create_plan_sin_archivo_abre_tarjeta() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.live.get_mut(&id).unwrap().state.apply(crate::event::Event::PlanDraft {
            markdown: "# Plan\n- [ ] A".into(), name: "p".into(),
        });
        sessions.refresh(&id).unwrap();
        let found = sessions.saved[&id].snapshot.interactions.iter().find(|i| i.id == PLAN_REVIEW_ID)
            .expect("CreatePlan sin path abre la tarjeta");
        assert_eq!(found.kind, InteractionKind::Plan);
        let revision = found.revision;
        assert_eq!(sessions.saved[&id].snapshot.panels["plan_review"], json!(true));
        command(&mut sessions, "reject", Command::Resolve {
            session: id.clone(), interaction_id: PLAN_REVIEW_ID.into(),
            expected_revision: revision,
            reply: InteractionReply::Deny { reason: "no".into() },
        }).unwrap();
        sessions.refresh(&id).unwrap();
        assert!(sessions.saved[&id].snapshot.interactions.iter().all(|i| i.id != PLAN_REVIEW_ID));
        assert_eq!(sessions.saved[&id].snapshot.panels["plan_review"], json!(false));
    }

    #[test]
    fn ask_abre_formulario_y_acepta_clave_alternativa() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.live.get_mut(&id).unwrap().state.apply(crate::event::Event::Ask {
            request_id: "ask-1".into(),
            input: json!({"questions":[{"id":"donde","question":"¿Dónde?","options":[{"label":"A"}]}]}),
        });
        sessions.refresh(&id).unwrap();
        assert!(sessions.saved[&id].snapshot.interactions.iter().any(|i| i.id == "ask-1" && i.kind == InteractionKind::Question));
        let q = crate::ask::AskQuestion {
            id: "donde".into(), secret: false, question: "¿Dónde?".into(), header: String::new(),
            multi: false, options: vec![crate::ask::AskOption { label: "A".into(), description: String::new() }],
        };
        let mut answers = serde_json::Map::new();
        answers.insert("¿Dónde?".into(), json!("A"));
        assert_eq!(answer_text_for(&q, &answers).as_deref(), Some("A"));
        answers.clear();
        answers.insert("x".into(), json!("única"));
        assert_eq!(answer_text_for(&q, &answers).as_deref(), Some("única"));
    }

    fn disk(fixture: &Fixture) -> Vec<u8> {
        std::fs::read(fixture.dir.join("sessions.json")).unwrap()
    }

    #[test]
    fn event_loop_writes_are_debounced_and_flushed_on_close() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        command(&mut sessions, "finish", Command::Finish { session: id.clone() }).unwrap();
        let written = disk(&fixture);
        for round in 0..5 {
            sessions.saved.get_mut(&id).unwrap().snapshot.model = format!("modelo-{round}");
            sessions.persist_pending = true;
            sessions.tick().unwrap();
        }
        assert_eq!(disk(&fixture), written, "varios ticks dentro del intervalo no escriben");
        assert!(sessions.persist_pending);
        sessions.last_persist -= PERSIST_INTERVAL;
        sessions.tick().unwrap();
        let grouped = disk(&fixture);
        assert_ne!(grouped, written, "vencido el intervalo se escribe una vez con el último estado");
        assert!(String::from_utf8_lossy(&grouped).contains("modelo-4"));
        assert!(!sessions.persist_pending);

        sessions.saved.get_mut(&id).unwrap().snapshot.model = "modelo-final".into();
        sessions.persist_pending = true;
        drop(sessions);
        assert!(String::from_utf8_lossy(&disk(&fixture)).contains("modelo-final"), "al cerrar se escribe lo pendiente");
    }

    #[test]
    fn resume_change_is_written_without_waiting_for_the_interval() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.persist().unwrap();
        let written = disk(&fixture);
        sessions.live.get_mut(&id).unwrap().state.session_id = "hilo-nuevo".into();
        sessions.refresh(&id).unwrap();
        sessions.persist_pending = true;
        sessions.tick().unwrap();
        let after = disk(&fixture);
        assert_ne!(after, written, "un resume nuevo no espera al intervalo");
        assert!(String::from_utf8_lossy(&after).contains("hilo-nuevo"));
        assert!(!sessions.persist_pending && !sessions.persist_now);
    }

    #[test]
    fn unchanged_resume_keeps_the_write_deferred() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.live.get_mut(&id).unwrap().state.session_id = "hilo".into();
        sessions.refresh(&id).unwrap();
        sessions.persist().unwrap();
        let written = disk(&fixture);
        sessions.refresh(&id).unwrap();
        sessions.persist_pending = true;
        sessions.tick().unwrap();
        assert_eq!(disk(&fixture), written);
        assert!(sessions.persist_pending);
    }

    #[test]
    fn new_chat_entries_reach_the_archive_on_every_tick() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.persist().unwrap();
        let saved = sessions.saved.get_mut(&id).unwrap();
        let position = saved.transcript.len();
        saved.transcript.push(ChatEntry { sequence: position as u64 + 1, item: crate::model::ChatItem::Note("recién llegado".into()) });
        saved.dirty_history.insert(position);
        sessions.persist_pending = true;
        sessions.tick().unwrap();
        let archived = crate::session_archive::load(&fixture.dir, &id).unwrap();
        assert!(archived.iter().any(|entry| matches!(&entry.item, crate::model::ChatItem::Note(text) if text == "recién llegado")));
        assert!(sessions.saved[&id].dirty_history.is_empty());
    }

    #[test]
    fn delivered_queue_is_on_disk_before_the_tick_returns() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        until(&mut sessions, |s| !s.live[&id].state.busy);
        sessions.saved.get_mut(&id).unwrap().queue.items.push_back(crate::session_queue::Item {
            id: "pendiente".into(), text: "enviar una vez".into(), files: vec![], uncertain: false,
        });
        assert!(sessions.deliver_queued(&id).unwrap());
        let on_disk: Value = serde_json::from_slice(&disk(&fixture)).unwrap();
        assert!(on_disk["sessions"][&id.0]["queue"]["items"].as_array().is_none_or(Vec::is_empty), "lo entregado no queda en la cola persistida");
    }

    #[test]
    fn panels_without_activity_keys_are_never_considered_equal() {
        let fresh = json!({"queue": []});
        assert!(same_panels(&json!({"queue": [], "agent_activity": {}, "agent_activity_seq": 0}), &fresh));
        assert!(!same_panels(&json!({"queue": []}), &fresh));
        assert!(!same_panels(&json!({"queue": [], "agent_activity": {}}), &fresh));
    }

    #[test]
    fn disk_form_omits_rebuildable_data_and_old_files_still_load() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        command(&mut sessions, "finish", Command::Finish { session: id.clone() }).unwrap();
        let note = ChatEntry { sequence: 1, item: crate::model::ChatItem::Note("hola".into()) };
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.transcript.push(note.clone());
        saved.dirty_history.insert(0);
        saved.snapshot.history = HistoryPage { entries: vec![note.clone()], next_before: None };
        saved.snapshot.panels["slash_commands"] = json!([{"name":"compact"}]);
        saved.snapshot.panels["agent_activity"] = json!({"hijo":[{"id":"1"}]});
        saved.view = Some(json!({"chat":[{"Note":"hola"}],"slash_commands":[{"name":"compact"}],"busy":false}));
        sessions.persist().unwrap();

        let on_disk: Value = serde_json::from_slice(&disk(&fixture)).unwrap();
        let record = &on_disk["sessions"][&id.0];
        assert!(record["snapshot"]["history"]["entries"].as_array().unwrap().is_empty());
        assert!(record["snapshot"]["panels"].get("slash_commands").is_none());
        assert_eq!(record["snapshot"]["panels"]["agent_activity"]["hijo"][0]["id"], "1");
        assert!(record["view"].get("chat").is_none() && record["view"].get("slash_commands").is_none());
        assert_eq!(record["view"]["busy"], false);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(reopened.saved[&id].snapshot.history.entries, vec![note]);
        assert_eq!(reopened.saved[&id].view.as_ref().unwrap()["chat"].as_array().unwrap().len(), 1);
        drop(reopened);

        let mut old = on_disk;
        old["sessions"][&id.0]["snapshot"]["history"]["entries"] = json!([{"sequence":1,"item":{"Note":"hola"}}]);
        old["sessions"][&id.0]["snapshot"]["panels"]["slash_commands"] = json!([{"name":"compact"}]);
        old["sessions"][&id.0]["view"]["chat"] = json!([{"Note":"viejo"}]);
        std::fs::write(fixture.dir.join("sessions.json"), serde_json::to_vec(&old).unwrap()).unwrap();
        let legacy = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(legacy.saved[&id].snapshot.history.entries.len(), 1);
        assert_eq!(legacy.saved[&id].view.as_ref().unwrap()["chat"], json!([{"Note":"hola"}]), "el chat se reconstruye del archivo de conversación");
    }

    #[test]
    fn panels_revision_is_cached_until_panels_change() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let cached = |sessions: &Sessions| sessions.saved[&id].panels_rev.lock().unwrap().clone();
        let first = sessions.saved[&id].panels_revision();
        assert_eq!(cached(&sessions), Some(first.clone()), "la primera consulta guarda la huella");
        sessions.refresh(&id).unwrap();
        assert_eq!(cached(&sessions), Some(first.clone()), "un refresh sin novedades conserva la huella");
        sessions.live.get_mut(&id).unwrap().state.turns += 1;
        sessions.refresh(&id).unwrap();
        assert_eq!(cached(&sessions), None, "un panel distinto la invalida");
        let second = sessions.saved[&id].panels_revision();
        assert_ne!(first, second);
        assert_eq!(second, panels_revision(&sessions.saved[&id].snapshot.panels), "coincide con el cálculo directo");
        let event = crate::event::Event::AssistantText { parent: Some("hijo".into()), text: "avance".into() };
        let saved = sessions.saved.get_mut(&id).unwrap();
        assert!(record_agent_activity(&mut saved.snapshot.panels, &event, None));
        saved.invalidate_panels_rev();
        assert_ne!(saved.panels_revision(), second, "la actividad de subagentes cambia la huella");
        sessions.refresh(&id).unwrap();
        assert_eq!(sessions.saved[&id].snapshot.panels["agent_activity"]["hijo"].as_array().unwrap().len(), 1, "refresh conserva la actividad");
        assert_eq!(sessions.saved[&id].snapshot.panels["agent_activity_total"], 1);
    }

    #[test]
    fn a_light_resync_carries_only_summary_and_interactions_and_the_full_one_stays_for_old_clients() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.saved.get_mut(&id).unwrap().snapshot.panels["agent_activity"] = json!({"hijo":[{"id":"1","text":"x"}]});
        let light = sessions.dispatch("sessions_watch", &json!({"light":true})).unwrap();
        let entry = &light["snapshots"][0];
        assert_eq!(light["resync"], true);
        assert_eq!(entry["summary"]["id"], id.0);
        assert!(entry.get("interactions").is_some());
        assert!(entry.get("panels").is_none() && entry.get("history").is_none(), "sin paneles ni historial");
        let full = sessions.dispatch("sessions_watch", &json!({})).unwrap();
        assert!(full["snapshots"][0].get("panels").is_some(), "sin `light` se conserva la forma completa");
    }

    #[test]
    fn too_many_resyncs_are_rejected_with_a_retry_hint() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        for _ in 0..crate::service_guard::RESYNC_MAX_IN_WINDOW {
            sessions.dispatch("sessions_watch", &json!({})).unwrap();
        }
        let rejected = sessions.dispatch("sessions_watch", &json!({})).unwrap_err();
        assert_eq!((rejected.code, rejected.retry_after_ms), (ErrorCode::Unavailable, Some(crate::service_guard::DEGRADED_RETRY_AFTER_MS)));
        assert!(sessions.health().1, "el servicio queda en modo degradado");
        let light = sessions.dispatch("sessions_watch", &json!({"light":true})).unwrap();
        assert_eq!(light["resync"], true, "el escritorio que reconecta recibe sus sesiones aun en modo degradado");
        let with_cursor = sessions.dispatch("sessions_watch", &json!({"cursor":sessions.journal.cursor()})).unwrap();
        assert_eq!(with_cursor["resync"], false, "los incrementales no se rechazan");
    }

    #[test]
    fn open_trims_oversized_panels_and_archives_what_it_cuts() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let panels = &mut sessions.saved.get_mut(&id).unwrap().snapshot.panels;
        panels["past_rounds"] = json!((0..crate::session_trim::MAX_PAST_ROUNDS + 5).map(|n| json!([{"id":n}])).collect::<Vec<_>>());
        panels["agent_activity"] = json!({"hijo":(0..MAX_ACTIVITY_PER_CHILD + 10).map(|n| json!({"id":n.to_string(),"text":"t","at":n})).collect::<Vec<_>>()});
        sessions.persist().unwrap();
        drop(sessions);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        let panels = &reopened.saved[&id].snapshot.panels;
        assert_eq!(panels["past_rounds"].as_array().unwrap().len(), crate::session_trim::MAX_PAST_ROUNDS);
        assert_eq!(panels["agent_activity"]["hijo"].as_array().unwrap().len(), MAX_ACTIVITY_PER_CHILD);
        let archived = std::fs::read_to_string(fixture.dir.join(format!("trimmed-{}.jsonl", id.0))).unwrap();
        assert_eq!(archived.lines().count(), 15, "cinco rondas y diez eventos conservados en el archivo");
        let rewritten: Value = serde_json::from_slice(&std::fs::read(fixture.dir.join("sessions.json")).unwrap()).unwrap();
        assert_eq!(rewritten["sessions"][&id.0]["snapshot"]["panels"]["past_rounds"].as_array().unwrap().len(), crate::session_trim::MAX_PAST_ROUNDS);
    }

    #[test]
    fn safe_mode_opens_without_heavy_panels_view_or_resume_plan_and_archives_them() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.snapshot.panels["past_rounds"] = json!([[{"id":"a"}]]);
        saved.snapshot.panels["agent_activity"] = json!({"hijo":[{"id":"1","text":"x","at":1}]});
        saved.resume_on_start = true;
        sessions.persist().unwrap();
        drop(sessions);
        let safe = Sessions::open_with(&fixture.dir, true).unwrap();
        let panels = &safe.saved[&id].snapshot.panels;
        assert_eq!((panels["past_rounds"].clone(), panels["agent_activity"].clone()), (json!([]), json!({})));
        assert!(safe.saved[&id].view.is_none(), "sin vista restaurada");
        assert!(safe.resume_queue.is_empty(), "sin reanudaciones planeadas");
        let archived = std::fs::read_to_string(fixture.dir.join(format!("trimmed-{}.jsonl", id.0))).unwrap();
        assert_eq!(archived.lines().count(), 3, "una ronda, un evento y la vista archivados");
        let view_line: Value = serde_json::from_str(archived.lines().last().unwrap()).unwrap();
        assert_eq!(view_line["kind"], "view");
        assert!(view_line["view"].get("chat").is_none() && view_line["view"].get("busy").is_some(), "la vista se conserva sin la conversación");
    }

    #[test]
    fn a_persist_failure_is_logged_and_retried_instead_of_failing_the_tick() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.persist_pending = true;
        sessions.persist_now = true;
        let blocked = fixture.dir.join("sessions.json");
        std::fs::remove_file(&blocked).unwrap();
        std::fs::create_dir(&blocked).unwrap();
        sessions.tick().expect("un fallo de guardado no es fatal");
        assert_eq!(sessions.health().0, 1);
        assert!(sessions.persist_pending, "lo pendiente sigue pendiente");
        std::fs::remove_dir(&blocked).unwrap();
        sessions.persist_gate = crate::service_guard::RetryGate::new(crate::service_guard::RETRY_MAX);
        sessions.tick().unwrap();
        assert_eq!((sessions.health().0, sessions.persist_pending), (0, false));
        assert!(sessions.saved.contains_key(&id));
    }

    #[test]
    fn agent_activity_total_tracks_evictions_and_old_files() {
        let mut panels = json!({"agent_activity":{"viejo":[{"at":1},{"at":2}]}});
        let event = |child: usize| crate::event::Event::AssistantText { parent: Some(format!("c{child}")), text: "x".into() };
        assert!(record_agent_activity(&mut panels, &event(0), None));
        assert_eq!(panels["agent_activity_total"], 3, "sin contador previo se cuenta una vez");
        assert!(!record_agent_activity(&mut panels, &crate::event::Event::Reset, None), "un evento ignorado no cambia nada");
        for round in 0..300 { record_agent_activity(&mut panels, &event(round % 4), None); }
        let activity = panels["agent_activity"].as_object().unwrap();
        assert_eq!(panels["agent_activity_total"].as_u64().unwrap() as usize, activity_len(activity));
        assert!(activity_len(activity) <= MAX_ACTIVITY_EVENTS);
        for child in 0..200 { record_agent_activity(&mut panels, &event(child), None); }
        let activity = panels["agent_activity"].as_object().unwrap();
        assert!(activity.len() <= MAX_ACTIVITY_CHILDREN);
        assert!(activity_len(activity) <= MAX_ACTIVITY_EVENTS);
        assert_eq!(panels["agent_activity_total"].as_u64().unwrap() as usize, activity_len(activity), "el contador sigue al recuento real");
    }

    #[test]
    fn past_rounds_are_stored_once_and_rebuilt_on_open() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        command(&mut sessions, "finish", Command::Finish { session: id.clone() }).unwrap();
        let started = Instant::now() - Duration::from_secs(10);
        let agent = |task: &str, ended: Option<Instant>| crate::model::Agent {
            task_id: task.into(), tool_use_id: format!("u-{task}"), label: "L".into(), kind: "k".into(), done: ended.map(|_| "completed".into()),
            tools: 2, tokens: 5, last_tool: "Read".into(), last_kind: None, summary: "s".into(),
            trace: Default::default(), streaming: String::new(), started, ended,
        };
        let mut state = State::new("/tmp");
        state.past_rounds = vec![vec![agent("a", Some(started + Duration::from_secs(4))), agent("b", None)]];
        let view = serde_json::to_value(&state).unwrap();
        let saved = sessions.saved.get_mut(&id).unwrap();
        saved.snapshot.panels["past_rounds"] = panel_data(&state)["past_rounds"].clone();
        saved.view = Some(view.clone());
        sessions.persist().unwrap();

        let on_disk: Value = serde_json::from_slice(&disk(&fixture)).unwrap();
        let record = &on_disk["sessions"][&id.0];
        assert!(record["view"].get("past_rounds").is_none(), "las rondas se guardan solo en panels");
        assert_eq!(record["snapshot"]["panels"]["past_rounds"].as_array().unwrap().len(), 1);
        drop(sessions);

        let rebuilt = |path: &Value| {
            std::fs::write(fixture.dir.join("sessions.json"), serde_json::to_vec(path).unwrap()).unwrap();
            let reopened = Sessions::open(&fixture.dir).unwrap();
            reopened.saved[&id].view.as_ref().unwrap()["past_rounds"].clone()
        };
        let restored = rebuilt(&on_disk);
        let (round, original) = (&restored[0], &view["past_rounds"][0]);
        for (new, old) in round.as_array().unwrap().iter().zip(original.as_array().unwrap()) {
            let (mut new, mut old) = (new.clone(), old.clone());
            let ages = |value: &mut Value| (value["started"].take().as_u64().unwrap(), value["ended"].take().as_u64());
            let ((new_start, new_end), (old_start, old_end)) = (ages(&mut new), ages(&mut old));
            assert_eq!(new, old, "el resto de campos es idéntico");
            assert!(new_start.abs_diff(old_start) < 2_000);
            assert_eq!(new_end.is_some(), old_end.is_some());
            if let (Some(new_end), Some(old_end)) = (new_end, old_end) { assert!(new_end.abs_diff(old_end) < 2_000); }
        }
        let mut old_format = on_disk;
        old_format["sessions"][&id.0]["view"]["past_rounds"] = json!([[{"task_id":"viejo"}]]);
        assert_eq!(rebuilt(&old_format)[0][0]["task_id"], "a", "un archivo antiguo con ambas copias se unifica desde panels");
        let restored: State = serde_json::from_value({
            let reopened = Sessions::open(&fixture.dir).unwrap();
            reopened.saved[&id].view.clone().unwrap()
        }).unwrap();
        assert_eq!(restored.past_rounds[0].len(), 2, "la vista reconstruida deserializa como State");
    }

    #[test]
    fn capture_history_marks_only_changed_entries() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let live = sessions.live.get_mut(&id).unwrap();
        live.state.chat = vec![crate::model::ChatItem::Note("a".into()), crate::model::ChatItem::Note("b".into())];
        capture_history(sessions.saved.get_mut(&id).unwrap(), &sessions.live[&id]);
        let saved = sessions.saved.get_mut(&id).unwrap();
        assert_eq!(saved.dirty_history.len(), 2);
        saved.dirty_history.clear();
        capture_history(saved, &sessions.live[&id]);
        assert!(sessions.saved[&id].dirty_history.is_empty(), "sin cambios no se marca nada");
        sessions.live.get_mut(&id).unwrap().state.chat[1] = crate::model::ChatItem::Note("c".into());
        capture_history(sessions.saved.get_mut(&id).unwrap(), &sessions.live[&id]);
        assert_eq!(sessions.saved[&id].dirty_history.iter().copied().collect::<Vec<_>>(), [1]);
    }

    #[test]
    fn el_refresco_no_serializa_el_chat_y_la_sesion_sin_proceso_lo_reconstruye_del_archivo() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.live.get_mut(&id).unwrap().state.chat = vec![crate::model::ChatItem::Note("a".into()), crate::model::ChatItem::Note("b".into())];
        sessions.refresh(&id).unwrap();
        assert_eq!(sessions.saved[&id].view.as_ref().unwrap()["chat"], json!([]), "la vista no lleva el chat");
        assert_eq!(sessions.live[&id].state.chat.len(), 2, "el estado vivo conserva su chat");
        assert_eq!(sessions.saved[&id].transcript.len(), 2);
        sessions.live.remove(&id);
        let state = sessions.dispatch("sessions_state", &json!({"session": id.0})).unwrap();
        assert_eq!(state["state"]["chat"], json!([{"Note": "a"}, {"Note": "b"}]));
    }

    #[test]
    fn el_detalle_de_una_herramienta_se_sirve_en_vivo_y_desde_el_archivo() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        let tool = crate::event::ToolUse { id: "t1".into(), name: "Bash".into(), input: json!({"command": "ls"}) };
        sessions.live.get_mut(&id).unwrap().state.details.open(&tool);
        let running = sessions.dispatch("session_tool_detail", &json!({"session": id.0, "tool_id": "t1"})).unwrap();
        assert_eq!(running["output"], "");
        sessions.live.get_mut(&id).unwrap().state.details.close("t1", "uno\ndos");
        sessions.refresh(&id).unwrap();
        sessions.live.remove(&id);
        let stored = sessions.dispatch("session_tool_detail", &json!({"session": id.0, "tool_id": "t1"})).unwrap();
        assert_eq!(stored["output"], "uno\ndos");
        assert!(stored["input"].as_str().unwrap().contains("ls"));
        let missing = sessions.dispatch("session_tool_detail", &json!({"session": id.0, "tool_id": "zz"})).unwrap_err();
        assert_eq!(missing.code, ErrorCode::NotFound);
        let invalid = sessions.dispatch("session_tool_detail", &json!({"session": id.0, "tool_id": ""})).unwrap_err();
        assert_eq!(invalid.code, ErrorCode::InvalidRequest);
        let unknown = sessions.dispatch("session_tool_detail", &json!({"session": "nada", "tool_id": "t1"})).unwrap_err();
        assert_eq!(unknown.code, ErrorCode::NotFound);
    }

    /// Config cuyo proveedor Claude es un script de shell con el cuerpo dado. El host le manda primero un
    /// `initialize` y luego el mensaje del usuario: `read a; read b` espera a ambos.
    fn scripted(fixture: &Fixture, name: &str, body: &str) -> String {
        let script = fixture.dir.join(format!("{name}.sh"));
        std::fs::write(&script, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        let config = fixture.dir.join(format!("{name}.toml"));
        std::fs::write(&config, format!("[claude]\nbin={script:?}\n")).unwrap();
        config.to_string_lossy().into_owned()
    }

    fn create_scripted(fixture: &Fixture, sessions: &mut Sessions, config: String) -> SessionId {
        let created = command(sessions, "create-scripted", Command::Create {
            agent: BackendKind::Claude, cwd: fixture.dir.to_string_lossy().into_owned(),
            config: Some(config), resume: None, options: None,
        }).unwrap();
        serde_json::from_value(created["session"].clone()).unwrap()
    }

    fn say(sessions: &mut Sessions, id: &SessionId) {
        command(sessions, "say", Command::Send { session: id.clone(), text: "hola".into(), attachments: vec![] }).unwrap();
    }

    fn summary_of<'a>(sessions: &'a Sessions, id: &SessionId) -> &'a SessionSummary {
        &sessions.saved[id].snapshot.summary
    }

    #[test]
    fn an_agent_that_dies_with_an_error_ends_as_a_crash_and_the_view_stops_being_busy() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, "crash", "read a\nread b\necho 'boom: sin red' >&2\nexit 1"));
        say(&mut sessions, &id);
        assert_eq!(sessions.saved[&id].view.as_ref().unwrap()["busy"], true);
        until(&mut sessions, |s| s.live.is_empty());
        let summary = summary_of(&sessions, &id);
        assert_eq!((summary.status.clone(), summary.end_reason), (SessionStatus::Interrupted, Some(EndReason::AgentCrash)));
        let detail = summary.end_detail.as_deref().unwrap();
        assert!(detail.contains("código 1") && detail.contains("boom"), "{detail}");
        let view = sessions.saved[&id].view.as_ref().unwrap();
        assert_eq!((&view["busy"], &view["pending"]), (&json!(false), &Value::Null));
        assert_eq!(summary_of(&sessions, &id).active_agents, 0);
        assert!(sessions.saved[&id].transcript.iter().any(|entry| matches!(&entry.item, crate::model::ChatItem::Error(text) if text.contains("terminó de forma inesperada"))));
    }

    #[test]
    fn exit_by_signal_and_clean_exit_and_interrupt_get_distinct_reasons() {
        let cases = [
            ("kill", "read a\nread b\nkill -9 $$", EndReason::AgentCrash, "SIGKILL"),
            ("clean", "read a\nread b\nexit 0", EndReason::AgentExitOk, "código 0"),
            ("interrupted", "read a\nread b\nsleep 1\nexit 130", EndReason::UserInterrupt, "código 130"),
        ];
        for (name, body, reason, text) in cases {
            let fixture = Fixture::new();
            let mut sessions = Sessions::open(&fixture.dir).unwrap();
            let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, name, body));
            say(&mut sessions, &id);
            if name == "interrupted" {
                command(&mut sessions, "interrupt", Command::Interrupt { session: id.clone() }).unwrap();
            }
            until(&mut sessions, |s| s.live.is_empty());
            let summary = summary_of(&sessions, &id);
            assert_eq!(summary.end_reason, Some(reason), "{name}");
            assert!(summary.end_detail.as_deref().unwrap().contains(text), "{name}: {:?}", summary.end_detail);
        }
    }

    #[test]
    fn an_exit_that_the_reader_never_reports_is_found_by_polling_the_child() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let body = "read a\nread b\nsleep 30 &\nexit 3";
        let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, "grandchild", body));
        say(&mut sessions, &id);
        until(&mut sessions, |s| s.live.is_empty());
        assert_eq!(summary_of(&sessions, &id).end_reason, Some(EndReason::AgentCrash));
    }

    #[test]
    fn a_silent_busy_agent_is_flagged_once_and_the_flag_clears_with_any_signal() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let body = "read a\nread b\nsleep 1\necho vivo >&2\nsleep 30";
        let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, "mute", body));
        sessions.live.get_mut(&id).unwrap().silent_after = Duration::from_millis(300);
        say(&mut sessions, &id);
        until(&mut sessions, |s| summary_of(s, &id).silent_since.is_some());
        assert_eq!(summary_of(&sessions, &id).status, SessionStatus::Busy, "avisar no cambia el estado");
        let notes = |s: &Sessions| s.saved[&id].transcript.iter().filter(|e| matches!(&e.item, crate::model::ChatItem::Note(t) if t.contains("sin dar señales"))).count();
        assert_eq!(notes(&sessions), 1);
        until(&mut sessions, |s| summary_of(s, &id).silent_since.is_none());
        assert_eq!(summary_of(&sessions, &id).end_reason, None);
    }

    #[test]
    fn silence_detection_can_be_turned_off_and_ignores_idle_sessions() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, "idle", "sleep 30"));
        let live = sessions.live.get_mut(&id).unwrap();
        live.silent_after = Duration::from_millis(1);
        live.last_signal = Instant::now() - Duration::from_secs(60);
        assert!(!live.note_silence(), "ocioso: no hay nada que avisar");
        live.silent_after = Duration::ZERO;
        live.state.busy = true;
        assert!(!live.note_silence(), "cero desactiva el aviso");
    }

    /// Sesión con script ocioso, hilo del proveedor y umbral de hibernación corto.
    fn idle_with_thread(fixture: &Fixture, sessions: &mut Sessions, name: &str) -> SessionId {
        let id = create_scripted(fixture, sessions, scripted(fixture, name, "read a\nread b\nsleep 30"));
        sessions.saved.get_mut(&id).unwrap().resume = Some("hilo".into());
        sessions.live.get_mut(&id).unwrap().hibernate_after = Duration::from_millis(50);
        id
    }

    #[test]
    fn an_idle_session_hibernates_without_counting_as_an_end_or_a_failure_and_survives_reopening() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = idle_with_thread(&fixture, &mut sessions, "nap");
        until(&mut sessions, |s| s.live.is_empty());
        let summary = summary_of(&sessions, &id);
        assert_eq!((summary.status.clone(), summary.end_reason), (SessionStatus::Interrupted, Some(EndReason::Hibernated)));
        assert!(!EndReason::Hibernated.is_failure());
        assert!(!sessions.saved[&id].resume_on_start, "dormir no deja marca de reanudación automática");
        assert_eq!(sessions.saved[&id].resume.as_deref(), Some("hilo"), "se conserva el hilo para reanudar");
        sessions.flush().unwrap();
        drop(sessions);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(summary_of(&reopened, &id).end_reason, Some(EndReason::Hibernated), "sigue dormida tras reabrir");
        assert_eq!(reopened.interrupted_on_start(), 0, "no es una caída");
        assert!(reopened.resume_queue.is_empty());
    }

    #[test]
    fn hibernation_waits_for_real_inactivity() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = idle_with_thread(&fixture, &mut sessions, "busy-nap");
        let queued = || crate::session_queue::Item { id: "q".into(), text: "luego".into(), files: vec![], uncertain: false };
        let live = sessions.live.get_mut(&id).unwrap();
        live.hibernate_after = Duration::from_millis(1);
        live.state.busy = true;
        std::thread::sleep(Duration::from_millis(5));
        assert!(!live.note_idle(false), "con un turno en curso no se duerme");
        live.state.busy = false;
        assert!(!live.note_idle(true), "con cola no se duerme");
        assert!(live.idle_since.is_none(), "y la cuenta se reinicia");
        live.state.apply(crate::event::Event::TaskStarted { task_id: "t".into(), tool_use_id: "u".into(), description: "fondo".into(), agent_type: "worker".into() });
        assert!(!live.note_idle(false), "con un subagente o proceso de fondo sin terminar no se duerme");
        live.state.apply(crate::event::Event::TaskDone { task_id: "t".into(), status: "completed".into(), summary: String::new() });
        assert!(!live.note_idle(false), "la cuenta arranca ahora");
        std::thread::sleep(Duration::from_millis(5));
        assert!(live.note_idle(false));
        live.hear_from_agent();
        assert!(live.idle_since.is_none(), "una señal del agente reinicia la cuenta");
        live.hibernate_after = Duration::ZERO;
        assert!(!live.note_idle(false), "cero lo desactiva");
        let queue = &mut sessions.saved.get_mut(&id).unwrap().queue;
        queue.paused = true;
        queue.items.push_back(queued());
        sessions.live.get_mut(&id).unwrap().hibernate_after = Duration::from_millis(1);
        std::thread::sleep(Duration::from_millis(5));
        for _ in 0..3 { sessions.tick().unwrap(); std::thread::sleep(Duration::from_millis(5)); }
        assert!(sessions.live.contains_key(&id), "la cola de la sesión impide dormirla");
    }

    #[test]
    fn a_session_without_a_provider_thread_or_during_a_drain_is_not_hibernated() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = idle_with_thread(&fixture, &mut sessions, "no-thread");
        sessions.saved.get_mut(&id).unwrap().resume = None;
        for _ in 0..8 { sessions.tick().unwrap(); std::thread::sleep(Duration::from_millis(10)); }
        assert!(sessions.live.contains_key(&id), "sin hilo no hay con qué reanudar");
        sessions.saved.get_mut(&id).unwrap().resume = Some("hilo".into());
        sessions.begin_drain(None);
        for _ in 0..8 { sessions.tick().unwrap(); std::thread::sleep(Duration::from_millis(10)); }
        assert!(sessions.live.contains_key(&id), "durante un drenaje no se duerme");
    }

    #[test]
    fn sending_to_a_hibernated_session_wakes_it_and_delivers_the_message() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = idle_with_thread(&fixture, &mut sessions, "wake");
        until(&mut sessions, |s| s.live.is_empty());
        say(&mut sessions, &id);
        assert!(sessions.live.contains_key(&id), "el envío reanuda el agente");
        let summary = summary_of(&sessions, &id);
        assert_eq!((summary.status.clone(), summary.end_reason), (SessionStatus::Busy, None), "el mensaje llegó al agente");
        assert!(sessions.saved[&id].queue.items.is_empty(), "no queda en cola");
    }

    #[test]
    fn controls_that_need_no_agent_do_not_wake_a_hibernated_session() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = idle_with_thread(&fixture, &mut sessions, "stay");
        until(&mut sessions, |s| s.live.is_empty());
        command(&mut sessions, "rename", Command::Rename { session: id.clone(), label: "otra".into() }).unwrap();
        assert!(sessions.live.is_empty());
        assert_eq!(summary_of(&sessions, &id).end_reason, Some(EndReason::Hibernated));
        assert!(needs_live_agent(&Command::Send { session: id.clone(), text: String::new(), attachments: vec![] }));
        assert!(!needs_live_agent(&Command::Interrupt { session: id }));
    }

    #[test]
    fn a_closed_service_leaves_the_reason_and_an_unclean_one_leaves_unknown() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        until(&mut sessions, |s| s.active_turns() == 0);
        assert_eq!(sessions.close_orderly(EndReason::ServiceShutdown, false).unwrap(), 1);
        drop(sessions);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        let summary = summary_of(&reopened, &id);
        assert_eq!((summary.status.clone(), summary.end_reason), (SessionStatus::Interrupted, Some(EndReason::ServiceShutdown)));
        assert_eq!(reopened.interrupted_on_start(), 0, "un cierre ordenado no es una caída");
        assert!(reopened.resume_queue.is_empty(), "sin marca no se reanuda");
        drop(reopened);
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        command(&mut sessions, "restart", Command::Restart { session: id.clone() }).unwrap();
        until(&mut sessions, |s| s.active_turns() == 0);
        assert_eq!(summary_of(&sessions, &id).end_reason, None, "al volver a Idle se borra el motivo");
        drop(sessions);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(summary_of(&reopened, &id).end_reason, Some(EndReason::Unknown), "viva en disco sin cierre ordenado");
        assert_eq!(reopened.interrupted_on_start(), 1);
    }

    #[test]
    fn a_signal_shutdown_marks_sessions_for_resume() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        until(&mut sessions, |s| s.active_turns() == 0);
        sessions.close_orderly(EndReason::ServiceShutdown, true).unwrap();
        drop(sessions);
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(reopened.resume_queue.len(), 1);
        assert_eq!(summary_of(&reopened, &id).end_reason, Some(EndReason::ServiceShutdown));
    }

    #[test]
    fn finishing_a_session_marks_it_as_closed_by_the_user_and_cancels_its_resume() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        sessions.close_orderly(EndReason::ServiceRestart, true).unwrap();
        command(&mut sessions, "finish", Command::Finish { session: id.clone() }).unwrap();
        let summary = summary_of(&sessions, &id);
        assert_eq!((summary.status.clone(), summary.end_reason), (SessionStatus::Ended, Some(EndReason::UserClosed)));
        assert!(!sessions.saved[&id].resume_on_start);
    }

    #[test]
    fn resume_marks_survive_reopening_without_a_tick_and_stop_after_too_many_starts() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Codex);
        sessions.mark_resume_on_start().unwrap();
        drop(sessions);
        for _ in 0..RESUME_MAX_ATTEMPTS {
            let reopened = Sessions::open(&fixture.dir).unwrap();
            assert_eq!(reopened.resume_queue.len(), 1, "el plan se reconstruye desde disco");
        }
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert!(reopened.resume_queue.is_empty());
        let summary = summary_of(&reopened, &id);
        assert_eq!(summary.end_reason, Some(EndReason::ResumeFailed));
        assert!(!reopened.saved[&id].resume_on_start, "sin bucle de arranques");
    }

    #[test]
    fn a_missing_or_corrupt_history_isolates_that_session_without_stopping_the_start() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let lost = fixture.create(&mut sessions, BackendKind::Codex);
        let garbled = create_named(&fixture, &mut sessions, "create-garbled");
        let healthy = create_named(&fixture, &mut sessions, "create-healthy");
        for id in [&lost, &garbled, &healthy] {
            command(&mut sessions, &format!("say-{}", id.0), Command::Send { session: id.clone(), text: "hola".into(), attachments: vec![] }).unwrap();
        }
        until(&mut sessions, |s| s.active_turns() == 0);
        sessions.flush().unwrap();
        drop(sessions);
        std::fs::remove_file(fixture.dir.join(format!("history-{}.jsonl", lost.0))).unwrap();
        std::fs::write(fixture.dir.join(format!("history-{}.jsonl", garbled.0)), "no es json\n").unwrap();
        let reopened = Sessions::open(&fixture.dir).unwrap();
        assert_eq!(reopened.saved.len(), 3);
        for id in [&lost, &garbled] {
            assert!(matches!(&reopened.saved[id].transcript[0].item, crate::model::ChatItem::Error(text) if text.contains("dañado")), "{id:?}");
        }
        assert!(fixture.dir.join(format!("history-{}.jsonl.corrupt", garbled.0)).exists(), "el dañado se conserva aparte");
        assert!(reopened.saved[&healthy].transcript.len() > 1, "la sana conserva su conversación");
    }

    #[test]
    fn open_removes_temporaries_of_dead_writers_and_keeps_those_of_live_ones() {
        let fixture = Fixture::new();
        let dead = fixture.dir.join("sessions.json.2000000000.tmp");
        let alive = fixture.dir.join("sessions.json.1.tmp");
        std::fs::write(&dead, "{}").unwrap();
        std::fs::write(&alive, "{}").unwrap();
        let _sessions = Sessions::open(&fixture.dir).unwrap();
        assert!(!dead.exists());
        assert!(alive.exists());
    }

    #[test]
    fn a_status_change_forces_the_next_write() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = fixture.create(&mut sessions, BackendKind::Claude);
        sessions.persist().unwrap();
        sessions.refresh(&id).unwrap();
        assert!(!sessions.persist_now, "sin cambio de estado se sigue difiriendo");
        sessions.saved.get_mut(&id).unwrap().snapshot.summary.status = SessionStatus::Busy;
        sessions.refresh(&id).unwrap();
        assert!(sessions.persist_now, "Busy a Idle se escribe sin esperar el debounce");
    }

    #[test]
    fn a_death_right_after_a_suspension_is_attributed_to_it() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let body = "read a\nread b\nsleep 1\nexit 1";
        let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, "suspend", body));
        say(&mut sessions, &id);
        sessions.clock.wall = std::time::SystemTime::now() - Duration::from_secs(600);
        sessions.tick().unwrap();
        assert!(sessions.clock.recently_woke());
        until(&mut sessions, |s| s.live.is_empty());
        assert_eq!(summary_of(&sessions, &id).end_reason, Some(EndReason::SystemSuspend));
        let mut quiet = ClockWatch::new();
        assert!(!quiet.tick(), "sin salto no hay despertar");
        assert_eq!(blame_suspension(EndReason::AgentCrash, false), EndReason::AgentCrash);
        assert_eq!(blame_suspension(EndReason::AgentExitOk, true), EndReason::AgentExitOk);
    }

    #[test]
    fn a_dying_resume_counts_as_failed_and_keeps_the_session_for_the_next_attempt() {
        let fixture = Fixture::new();
        let mut sessions = Sessions::open(&fixture.dir).unwrap();
        let id = create_scripted(&fixture, &mut sessions, scripted(&fixture, "dies", "read a\nexit 1"));
        sessions.mark_resume_on_start().unwrap();
        drop(sessions);
        let mut reopened = Sessions::open(&fixture.dir).unwrap();
        reopened.tick().unwrap();
        until(&mut reopened, |s| s.live.is_empty() && !s.resuming.contains_key(&id) && s.resume_queue.iter().any(|plan| plan.attempts == 1));
        assert!(reopened.saved[&id].resume_on_start, "la marca sigue hasta lograr la reanudación");
        assert_eq!(summary_of(&reopened, &id).end_reason, Some(EndReason::AgentCrash));
    }
}
