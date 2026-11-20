//! Sincronización servicio → UI por un único canal `SyncMsg`.
//!
//! Cuatro tareas independientes comparten el enlace multiplexado:
//! - `sessions_watch` con espera larga (el servicio responde al haber novedades): lista de sesiones,
//!   nunca el contenido del chat;
//! - delta de la sesión visible, a 20 Hz como máximo mientras hay cambios y con retroceso cuando
//!   no los hay (`after_rev` + `history_instance` + `panels_rev`);
//! - `mission_board` con espera larga;
//! - estado del enlace.
//!
//! Sin las `FEATURES` de espera larga o delta (servicio antiguo que no se puede reiniciar) todo
//! sigue funcionando por sondeo cada 500 ms y la diferencia se calcula en el cliente.

use std::collections::{BTreeMap, hash_map::DefaultHasher};
use std::hash::{Hash, Hasher};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_team_protocol::{ChatEntry, Cursor, EventEnvelope, HistoryPage, Interaction, SessionEvent, SessionStatus, SessionSummary};
use serde::Deserialize;
use serde_json::{Value, json};
use tokio::sync::{Notify, watch};
use tokio::task::JoinHandle;
use tokio::time::Instant;

pub use crate::sync_types::*;

use crate::error::{CallError, unwrap_envelope};
use crate::perf::Perf;
use crate::service_notice::{FEATURE_DRAIN, Observation, ServiceHealth, ServiceWatch, StartCause};
use crate::transport::{FEATURE_BOARD_REV, FEATURE_SNAPSHOT_DELTA, FEATURE_WATCH_WAIT, LinkState, Supervisor};

/// Destino de los mensajes; devuelve `false` cuando nadie escucha (la ventana se cerró).
pub type Sink = Arc<dyn Fn(SyncMsg) -> bool + Send + Sync>;

/// Resúmenes de sesión por id; lo comparten la sincronización y el núcleo (p. ej. para saber el `cwd` visible).
pub type Summaries = Arc<Mutex<BTreeMap<String, SessionSummary>>>;

/// Tiempos de la sincronización, sustituibles en las pruebas.
#[derive(Debug, Clone)]
pub struct Tuning {
    pub watch_wait_ms: u64,
    pub watch_timeout: Duration,
    pub degraded_poll: Duration,
    pub delta_min: Duration,
    pub delta_busy_max: Duration,
    pub delta_idle: Duration,
    pub board_timeout: Duration,
    pub error_pause: Duration,
    /// Fallos seguidos de la sesión visible (con el enlace conectado) a partir de los cuales se avisa a la UI.
    pub session_error_after: u32,
    /// Tope de la espera creciente entre reintentos de una sesión que falla de forma persistente.
    pub error_pause_max: Duration,
    /// Cada cuánto se consulta `status` para seguir el reinicio gracioso (solo con `drain_v1`).
    pub service_poll: Duration,
    /// Plazo de la consulta de `status`.
    pub service_timeout: Duration,
    /// Cuánto se muestra «servicio actualizado» tras volver.
    pub service_updated_ttl: Duration,
}

/// Fallos seguidos de la sesión visible que se consideran persistentes (1-2 son transitorios y no se muestran).
pub const SESSION_ERROR_AFTER: u32 = 3;
/// Longitud máxima, en caracteres, del motivo que viaja a la UI.
const SESSION_ERROR_MAX_CHARS: usize = 200;

impl Default for Tuning {
    fn default() -> Self {
        Self {
            watch_wait_ms: 25_000,
            watch_timeout: Duration::from_secs(35),
            degraded_poll: Duration::from_millis(500),
            delta_min: Duration::from_millis(50),
            delta_busy_max: Duration::from_secs(1),
            delta_idle: Duration::from_secs(3),
            board_timeout: Duration::from_secs(45),
            error_pause: Duration::from_millis(500),
            session_error_after: SESSION_ERROR_AFTER,
            error_pause_max: Duration::from_secs(8),
            service_poll: Duration::from_secs(2),
            service_timeout: Duration::from_secs(5),
            service_updated_ttl: Duration::from_secs(8),
        }
    }
}

/// Capacidades del servicio conectado.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Caps {
    wait: bool,
    delta: bool,
    board_rev: bool,
}

struct Ctx {
    link: Supervisor,
    sink: Sink,
    perf: Arc<Perf>,
    tuning: Tuning,
    alive: AtomicBool,
    visible: watch::Receiver<Option<String>>,
    mission: watch::Receiver<Option<String>>,
    paused: watch::Receiver<bool>,
    wake: Arc<Notify>,
    /// Reintento pedido por la persona: corta la espera creciente de una sesión que falla.
    retry: Arc<Notify>,
    summaries: Summaries,
    /// Generación del seguimiento: cada cambio de sesión visible o reinicio pedido la incrementa y fuerza un `Follow` nuevo.
    follow_gen: Arc<AtomicU64>,
    /// Copia local que la UI declaró al cambiar de sesión; el siguiente `Follow` de esa sesión la consume.
    resume: PendingResume,
    /// Instancia del servicio que anuncia el cursor de `sessions_watch`; el tablero de misiones descarta su cursor al cambiar.
    instance: watch::Sender<Option<String>>,
}

/// Sesión y punto de reanudación pendientes de consumir.
type PendingResume = Arc<Mutex<Option<(String, Resume)>>>;

/// Saca de `slot` la reanudación de `session`; la de otra sesión se deja intacta.
fn take_pending(slot: &PendingResume, session: &str) -> Option<Resume> {
    let mut slot = slot.lock().unwrap_or_else(|e| e.into_inner());
    if slot.as_ref().is_some_and(|(owner, _)| owner == session) {
        return slot.take().map(|(_, resume)| resume);
    }
    None
}

impl Ctx {
    /// Toma el punto de reanudación pendiente si es de `session`; si es de otra se deja en su sitio
    /// (el bucle puede ir un paso por detrás de la UI y la sesión nueva aún lo necesita).
    fn take_resume(&self, session: &str) -> Option<Resume> {
        take_pending(&self.resume, session)
    }

    fn emit(&self, msg: SyncMsg) {
        if !matches!(msg, SyncMsg::Status(_)) {
            self.perf.add(if matches!(msg, SyncMsg::Delta(_)) { "sync_deltas" } else { "sync_msgs" }, 1);
        }
        if !(self.sink)(msg) {
            self.alive.store(false, Ordering::Relaxed);
        }
    }

    fn alive(&self) -> bool {
        self.alive.load(Ordering::Relaxed)
    }

    /// Registra la instancia del servicio vista en el cursor; avisa a los suscriptores solo si cambia respecto
    /// a una ya conocida (la primera lectura no cuenta).
    fn note_instance(&self, instance: &str) {
        self.instance.send_if_modified(|known| {
            let replaced = known.as_deref().is_some_and(|current| current != instance);
            if known.as_deref() != Some(instance) {
                *known = Some(instance.to_owned());
            }
            replaced
        });
    }

    fn caps(&self) -> Option<Caps> {
        let conn = self.link.connection().filter(|c| !c.is_closed())?;
        let info = conn.info();
        Some(Caps { wait: info.has(FEATURE_WATCH_WAIT), delta: info.has(FEATURE_SNAPSHOT_DELTA), board_rev: info.has(FEATURE_BOARD_REV) })
    }

    /// Espera a que cambie el estado del enlace (o 5 s) para no girar en vacío mientras no hay conexión.
    async fn wait_link(&self) {
        let mut rx = self.link.state();
        let _ = tokio::time::timeout(Duration::from_secs(5), rx.changed()).await;
    }

    async fn call_session(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, CallError> {
        unwrap_envelope(self.link.call(method, params, timeout).await?)
    }

    /// Pausa tras un error: la espera sugerida por el servicio o la de por defecto.
    async fn pause_after(&self, error: &CallError) {
        if error.is_unsent() && !matches!(self.link.current_state(), LinkState::Connected { .. }) {
            self.wait_link().await;
            return;
        }
        let pause = error.retry_after_ms().map_or(self.tuning.error_pause, Duration::from_millis);
        tokio::time::sleep(pause).await;
    }

    fn status_message(&self) -> SyncMsg {
        let stats = self.perf.latency("delta");
        let latency = (stats.count > 0).then_some(stats.p50_us / 1000);
        SyncMsg::Status(ConnectionStatus::from_link(&self.link.current_state(), &self.link.label(), latency))
    }
}

#[derive(Deserialize)]
struct WatchReply {
    cursor: Cursor,
    #[serde(default)]
    resync: bool,
    #[serde(default)]
    events: Vec<EventEnvelope>,
    #[serde(default)]
    snapshots: Vec<ResyncEntry>,
}

/// Entrada de un resync: el escritorio solo usa `summary` (el servicio con `light` omite el resto;
/// uno antiguo manda el snapshot completo y los demás campos se ignoran).
#[derive(Deserialize)]
struct ResyncEntry {
    summary: SessionSummary,
}

/// Fracción de variación aleatoria de la espera entre reintentos (0,2 = ±20 %).
const WATCH_JITTER: f64 = 0.2;
/// Factor del plazo de una petición de resync (sin cursor) respecto a `watch_timeout`: tolera un servicio lento
/// para no apilar un segundo resync mientras el primero aún se atiende.
const RESYNC_TIMEOUT_FACTOR: u32 = 2;

/// Espera antes de reintentar `sessions_watch` tras un fallo.
///
/// Respeta `retry_after_ms` del servicio; si no lo hay, crece exponencialmente desde `error_pause`
/// hasta `error_pause_max` con jitter. Un `too_large` no se reintenta con prisa: espera el tope.
///
/// @param failures fallos seguidos incluido este (1 = primero).
/// @param unit número en [0, 1) que desplaza el jitter; 0,5 no lo altera.
fn watch_backoff(tuning: &Tuning, failures: u32, error: &CallError, unit: f64) -> Duration {
    if let Some(ms) = error.retry_after_ms() {
        return Duration::from_millis(ms);
    }
    if matches!(error, CallError::Protocol { code: agent_team_protocol::ErrorCode::TooLarge, .. }) {
        return tuning.error_pause_max;
    }
    let factor = 1u32.checked_shl(failures.saturating_sub(1).min(16)).unwrap_or(u32::MAX);
    let base = tuning.error_pause.saturating_mul(factor).min(tuning.error_pause_max);
    base.mul_f64((1.0 + WATCH_JITTER * (2.0 * unit.clamp(0.0, 1.0) - 1.0)).max(0.0)).min(tuning.error_pause_max)
}

/// Número pseudoaleatorio en [0, 1) para el jitter, a partir de los nanosegundos del reloj.
fn jitter_unit() -> f64 {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.subsec_nanos());
    f64::from(nanos % 1000) / 1000.0
}

/// Aplica el diario a la lista de sesiones. Devuelve si la lista cambió y los ids de sesión tocados.
///
/// Los mensajes de chat solo marcan la sesión como tocada: su contenido llega por el delta de la sesión visible.
fn apply_events(list: &mut BTreeMap<String, SessionSummary>, events: Vec<EventEnvelope>) -> (bool, Vec<String>) {
    let (mut changed, mut touched) = (false, Vec::new());
    for envelope in events {
        match envelope.event {
            SessionEvent::Upsert(summary) => {
                touched.push(summary.id.0.clone());
                changed |= list.insert(summary.id.0.clone(), summary.clone()).as_ref() != Some(&summary);
            }
            SessionEvent::Removed { session } => {
                touched.push(session.0.clone());
                changed |= list.remove(&session.0).is_some();
            }
            SessionEvent::Chat { session, .. } | SessionEvent::Interaction { session, .. } | SessionEvent::Resolved { session, .. } => touched.push(session.0),
        }
    }
    (changed, touched)
}

async fn watch_loop(ctx: Arc<Ctx>) {
    let mut cursor: Option<Cursor> = None;
    let mut failures: u32 = 0;
    while ctx.alive() {
        let Some(caps) = ctx.caps() else {
            ctx.wait_link().await;
            continue;
        };
        let started = Instant::now();
        let mut params = json!({"light": true});
        let mut timeout = ctx.tuning.watch_timeout;
        if let Some(cursor) = &cursor {
            params["cursor"] = json!(cursor);
            if caps.wait {
                params["wait_ms"] = json!(ctx.tuning.watch_wait_ms);
            }
        } else {
            timeout = timeout.saturating_mul(RESYNC_TIMEOUT_FACTOR);
        }
        let outcome = ctx
            .call_session("sessions_watch", params, timeout)
            .await
            .and_then(|value| serde_json::from_value::<WatchReply>(value).map_err(|e| CallError::InvalidResponse { message: e.to_string() }));
        match outcome {
            Ok(reply) => {
                failures = 0;
                ctx.note_instance(&reply.cursor.instance);
                cursor = Some(reply.cursor);
                let (changed, touched) = {
                    let mut list = ctx.summaries.lock().unwrap_or_else(|e| e.into_inner());
                    if reply.resync {
                        *list = reply.snapshots.into_iter().map(|s| (s.summary.id.0.clone(), s.summary)).collect();
                        (true, list.keys().cloned().collect())
                    } else {
                        apply_events(&mut list, reply.events)
                    }
                };
                if ctx.visible.borrow().as_ref().is_some_and(|visible| touched.contains(visible)) {
                    ctx.wake.notify_one();
                }
                if changed {
                    let list: Vec<SessionSummary> = ctx.summaries.lock().unwrap_or_else(|e| e.into_inner()).values().cloned().collect();
                    ctx.emit(SyncMsg::Sessions(list));
                }
            }
            Err(error) => {
                if error.is_unsent() && !matches!(ctx.link.current_state(), LinkState::Connected { .. }) {
                    ctx.wait_link().await;
                    continue;
                }
                failures = failures.saturating_add(1);
                tokio::time::sleep(watch_backoff(&ctx.tuning, failures, &error, jitter_unit())).await;
                continue;
            }
        }
        let floor = if caps.wait { Duration::from_millis(20) } else { ctx.tuning.degraded_poll };
        if let Some(rest) = floor.checked_sub(started.elapsed()) {
            tokio::time::sleep(rest).await;
        }
    }
}

/// Campos de la respuesta de `sessions_snapshot` (completa o incremental).
#[derive(Deserialize)]
struct SnapshotReply {
    summary: SessionSummary,
    history: HistoryPage,
    #[serde(default)]
    interactions: Vec<Interaction>,
    #[serde(default)]
    model: String,
    #[serde(default)]
    permission_mode: String,
    #[serde(default)]
    collaboration_mode: String,
    #[serde(default)]
    streaming: String,
    #[serde(default)]
    thinking: String,
    #[serde(default)]
    delta: Option<bool>,
    #[serde(default)]
    history_rev: Option<u64>,
    #[serde(default)]
    history_epoch: Option<u64>,
    #[serde(default)]
    history_instance: Option<String>,
    #[serde(default)]
    panels_rev: Option<String>,
    #[serde(default)]
    panels: Option<Value>,
}

/// Instancia que se informa cuando el servicio no la anuncia (servicio sin `snapshot_delta_v1`).
pub const LEGACY_INSTANCE: &str = "legacy";

/// Huella estable de unos paneles (para sintetizar `panels_rev` sin `snapshot_delta_v1`).
pub fn panels_fingerprint(panels: &Value) -> String {
    let mut hasher = DefaultHasher::new();
    panels.to_string().hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

/// Convierte la respuesta de `sessions_snapshot` a la forma del contrato, sintetizando lo que un servicio
/// antiguo no envía (`history_rev` 0, instancia `legacy`, `panels_rev` por huella, `delta` falso).
///
/// @throws `InvalidResponse` si faltan `summary` o `history`.
pub fn normalize_snapshot(value: Value) -> Result<SnapshotDelta, CallError> {
    let reply: SnapshotReply = serde_json::from_value(value).map_err(|e| CallError::InvalidResponse { message: e.to_string() })?;
    let panels_rev = reply.panels_rev.clone().unwrap_or_else(|| reply.panels.as_ref().map(panels_fingerprint).unwrap_or_default());
    Ok(SnapshotDelta {
        delta: reply.delta.unwrap_or(false),
        history_rev: reply.history_rev.unwrap_or(0),
        history_epoch: reply.history_epoch.unwrap_or(0),
        history_instance: reply.history_instance.unwrap_or_else(|| LEGACY_INSTANCE.to_owned()),
        summary: reply.summary,
        history: reply.history,
        interactions: reply.interactions,
        model: reply.model,
        permission_mode: reply.permission_mode,
        collaboration_mode: reply.collaboration_mode,
        streaming: reply.streaming,
        thinking: reply.thinking,
        panels_rev,
        panels: reply.panels,
    })
}

/// Normaliza un snapshot y comprueba que pertenece a la sesión solicitada.
///
/// `value` es la respuesta del servicio y `session` la identidad solicitada.
/// Devuelve el delta normalizado o `InvalidResponse` si la respuesta es inválida o tiene otra identidad.
pub fn normalize_session_snapshot(value: Value, session: &str) -> Result<SnapshotDelta, CallError> {
    let snapshot = normalize_snapshot(value)?;
    if snapshot.summary.id.0 != session {
        return Err(CallError::InvalidResponse {
            message: format!("snapshot de sesión {} recibido para {session}", snapshot.summary.id.0),
        });
    }
    Ok(snapshot)
}

/// Lo que se compara entre sondeos para decidir si hay algo que enviar además de las entradas.
#[derive(Debug, Clone, PartialEq)]
struct Meta {
    summary: SessionSummary,
    interactions: Vec<Interaction>,
    model: String,
    permission_mode: String,
    collaboration_mode: String,
    streaming: String,
    thinking: String,
}

impl Meta {
    fn of(snapshot: &SnapshotDelta) -> Self {
        Self {
            summary: snapshot.summary.clone(),
            interactions: snapshot.interactions.clone(),
            model: snapshot.model.clone(),
            permission_mode: snapshot.permission_mode.clone(),
            collaboration_mode: snapshot.collaboration_mode.clone(),
            streaming: snapshot.streaming.clone(),
            thinking: snapshot.thinking.clone(),
        }
    }
}

/// Punto de la copia local de la UI desde el que se retoma el seguimiento de una sesión que ya tenía en caché.
///
/// Con él el primer `sessions_snapshot` pide solo lo nuevo en vez del historial y los paneles completos. Si el
/// servicio no reconoce la instancia o la revisión, responde el historial completo y la UI reemplaza su copia.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Resume {
    pub after_rev: Option<u64>,
    pub history_instance: Option<String>,
    pub panels_rev: Option<String>,
}

/// Estado del seguimiento de la sesión visible.
struct Follow {
    session: String,
    rev: Option<u64>,
    instance: Option<String>,
    panels_rev: Option<String>,
    meta: Option<Meta>,
    /// Sin delta del servidor: último historial y paneles enviados, para diferenciar en el cliente.
    last_history: Option<Vec<ChatEntry>>,
    legacy_rev: u64,
    interval: Duration,
    /// Fallos seguidos del servicio con el enlace conectado; los de transporte no cuentan (los cubre la barra de estado).
    failures: u32,
    /// Ya se avisó a la UI del error persistente: al recuperarse hay que avisar de que se limpió.
    error_reported: bool,
}

impl Follow {
    fn new(session: String, tuning: &Tuning) -> Self {
        Self {
            session, rev: None, instance: None, panels_rev: None, meta: None, last_history: None, legacy_rev: 0, interval: tuning.delta_min,
            failures: 0, error_reported: false,
        }
    }

    /// Registra un fallo del sondeo. Devuelve el aviso de error persistente la primera vez que se supera el umbral.
    ///
    /// Los fallos con el enlace caído o con espera sugerida por el servicio (ocupado) no cuentan.
    fn record_failure(&mut self, error: &CallError, connected: bool, tuning: &Tuning) -> Option<SyncMsg> {
        if !connected || error.retry_after_ms().is_some() {
            return None;
        }
        self.failures = self.failures.saturating_add(1);
        if self.failures < tuning.session_error_after || self.error_reported {
            return None;
        }
        self.error_reported = true;
        let message: String = error.to_string().chars().take(SESSION_ERROR_MAX_CHARS).collect();
        Some(SyncMsg::SessionError(SessionErrorMsg { session: self.session.clone(), message: Some(message) }))
    }

    /// Registra un sondeo correcto. Devuelve el aviso de limpieza si antes se había informado un error.
    fn record_success(&mut self) -> Option<SyncMsg> {
        self.failures = 0;
        std::mem::take(&mut self.error_reported).then(|| SyncMsg::SessionError(SessionErrorMsg { session: self.session.clone(), message: None }))
    }

    /// Espera extra, creciente y acotada, mientras el error es persistente (sin ella se reintenta cada `error_pause`).
    fn extra_backoff(&self, tuning: &Tuning) -> Duration {
        let Some(steps) = self.failures.checked_sub(tuning.session_error_after) else {
            return Duration::ZERO;
        };
        let factor = 1u32.checked_shl(steps.min(16)).unwrap_or(u32::MAX);
        tuning.error_pause.saturating_mul(factor).min(tuning.error_pause_max)
    }

    /// Precarga la revisión conocida por la UI. `after_rev` solo vale junto con su `history_instance`
    /// (sin instancia el servicio no podría detectar un reinicio): si falta alguno se pide el historial completo.
    fn resuming(mut self, resume: Resume) -> Self {
        if let (Some(rev), Some(instance)) = (resume.after_rev, resume.history_instance.filter(|i| !i.is_empty())) {
            self.rev = Some(rev);
            self.instance = Some(instance);
        }
        self.panels_rev = resume.panels_rev;
        self
    }

    fn params(&self, caps: Caps) -> Value {
        let mut params = json!({"session": self.session});
        if caps.delta {
            // Sin `after_rev` el servicio entrega el historial completo con su revisión; un
            // `panels_rev` vacío fuerza la forma incremental (con `history_rev`) y los paneles.
            if let Some(rev) = self.rev {
                params["after_rev"] = json!(rev);
            }
            if let Some(instance) = &self.instance {
                params["history_instance"] = json!(instance);
            }
            params["panels_rev"] = json!(self.panels_rev.as_deref().unwrap_or(""));
        }
        params
    }

    /// Aplica una respuesta y devuelve los mensajes a emitir (vacío si no cambió nada).
    fn apply(&mut self, value: Value, caps: Caps) -> Result<Vec<SyncMsg>, CallError> {
        let mut snapshot = normalize_session_snapshot(value, &self.session)?;
        let first = self.meta.is_none();
        let session = self.session.clone();
        let mut out = Vec::new();
        let history_changed = if caps.delta {
            !snapshot.delta || !snapshot.history.entries.is_empty()
        } else {
            let changed = self.last_history.as_ref() != Some(&snapshot.history.entries);
            if changed {
                self.last_history = Some(snapshot.history.entries.clone());
                self.legacy_rev += 1;
            }
            // Sin delta del servidor: se reemplaza el historial al cambiar y se omite si no cambió.
            snapshot.delta = !changed && !first;
            snapshot.history_rev = self.legacy_rev;
            if !changed {
                snapshot.history.entries.clear();
            }
            changed
        };
        let instance_changed = caps.delta && self.instance.as_ref().is_some_and(|known| *known != snapshot.history_instance);
        let panels_known = self.panels_rev.as_deref() == Some(snapshot.panels_rev.as_str());
        let panels_changed = snapshot.panels.is_some() && (caps.delta || !panels_known);
        if !caps.delta && panels_known {
            snapshot.panels = None;
        }
        let meta = Meta::of(&snapshot);
        let meta_changed = self.meta.as_ref() != Some(&meta);
        if !first && history_changed && !snapshot.delta && caps.delta {
            let reason = if instance_changed { "el servicio se reinició" } else { "historial reemplazado" };
            out.push(SyncMsg::Resync(ResyncMsg { session: Some(session.clone()), reason: reason.into() }));
        }
        self.rev = Some(snapshot.history_rev);
        self.instance = Some(snapshot.history_instance.clone());
        if snapshot.panels.is_some() {
            self.panels_rev = Some(snapshot.panels_rev.clone());
        }
        self.meta = Some(meta);
        if first || history_changed || meta_changed || panels_changed {
            out.push(SyncMsg::Delta(DeltaMsg { session, snapshot }));
        }
        Ok(out)
    }

    /// Siguiente espera: 20 Hz con cambios; con retroceso hasta 1 s si sigue ocupada; lenta en reposo.
    /// Sin delta del servidor ninguna espera pasa de `degraded_poll`: es el único camino por el que se ve lo nuevo.
    fn next_interval(&mut self, changed: bool, tuning: &Tuning, caps: Caps) -> Duration {
        let active = self.meta.as_ref().is_some_and(|m| {
            matches!(m.summary.status, SessionStatus::Starting | SessionStatus::Busy | SessionStatus::Waiting) || !m.streaming.is_empty() || !m.thinking.is_empty()
        });
        self.interval = match (changed, active) {
            (true, _) => tuning.delta_min,
            (false, true) => (self.interval * 2).clamp(tuning.delta_min, tuning.delta_busy_max),
            (false, false) => tuning.delta_idle,
        };
        if !caps.delta {
            self.interval = self.interval.min(tuning.degraded_poll);
        }
        self.interval
    }
}

async fn delta_loop(ctx: Arc<Ctx>) {
    let mut visible = ctx.visible.clone();
    let mut paused = ctx.paused.clone();
    let mut follow: Option<Follow> = None;
    let mut follow_gen = 0;
    let mut last_poll: Option<Instant> = None;
    let mut fresh = false;
    while ctx.alive() {
        let selected = visible.borrow_and_update().clone();
        let Some(session) = selected else {
            follow = None;
            if visible.changed().await.is_err() {
                return;
            }
            continue;
        };
        if *paused.borrow_and_update() {
            if paused.changed().await.is_err() {
                return;
            }
            continue;
        }
        let Some(caps) = ctx.caps() else {
            ctx.wait_link().await;
            continue;
        };
        // `watch` fusiona cambios rápidos (A→B→A llega como A): la generación detecta que la UI soltó la sesión.
        let generation = ctx.follow_gen.load(Ordering::Acquire);
        if follow.as_ref().is_none_or(|f| f.session != session) || generation != follow_gen {
            follow_gen = generation;
            let mut created = Follow::new(session.clone(), &ctx.tuning);
            if let Some(resume) = ctx.take_resume(&session) {
                created = created.resuming(resume);
            }
            follow = Some(created);
            fresh = true;
        }
        let state = follow.as_mut().expect("seguimiento creado");
        // Cambiar de sesión es una acción de la persona: el primer sondeo no espera el intervalo mínimo.
        let rest = last_poll.and_then(|at| ctx.tuning.delta_min.checked_sub(at.elapsed())).filter(|_| !fresh);
        fresh = false;
        if let Some(rest) = rest {
            tokio::select! {
                () = tokio::time::sleep(rest) => {}
                changed = visible.changed() => {
                    if changed.is_err() {
                        return;
                    }
                    continue;
                }
            }
        }
        if ctx.follow_gen.load(Ordering::Acquire) != generation || visible.borrow().as_deref() != Some(session.as_str()) {
            continue;
        }
        last_poll = Some(Instant::now());
        let params = state.params(caps);
        // Si la persona cambia de sesión con un sondeo en vuelo (hasta 20 s en un servicio lento), se descarta:
        // su respuesta ya no importa y la sesión nueva no debe esperarla.
        let reply = tokio::select! {
            reply = ctx.call_session("sessions_snapshot", params, crate::transport::CALL_TIMEOUT) => reply,
            changed = visible.changed() => {
                if changed.is_err() {
                    return;
                }
                continue;
            }
        };
        if ctx.follow_gen.load(Ordering::Acquire) != generation || visible.borrow().as_deref() != Some(session.as_str()) {
            continue;
        }
        let result = reply.and_then(|value| state.apply(value, caps));
        let wait = match result {
            Ok(messages) => {
                let recovered = state.record_success();
                let changed = !messages.is_empty();
                for message in recovered.into_iter().chain(messages) {
                    ctx.emit(message);
                }
                state.next_interval(changed, &ctx.tuning, caps)
            }
            Err(error) => {
                let connected = matches!(ctx.link.current_state(), LinkState::Connected { .. });
                if let Some(message) = state.record_failure(&error, connected, &ctx.tuning) {
                    ctx.emit(message);
                }
                let extra = state.extra_backoff(&ctx.tuning);
                // Un reintento manual o un cambio de sesión cortan la espera; las novedades del servicio no (`wake`).
                tokio::select! {
                    () = async {
                        ctx.pause_after(&error).await;
                        tokio::time::sleep(extra).await;
                    } => {}
                    () = ctx.retry.notified() => {}
                    _ = visible.changed() => {}
                }
                continue;
            }
        };
        tokio::select! {
            () = tokio::time::sleep(wait) => {}
            () = ctx.wake.notified() => {}
            _ = visible.changed() => {}
            _ = paused.changed() => {}
        }
    }
}

async fn board_loop(ctx: Arc<Ctx>) {
    let mut mission = ctx.mission.clone();
    let mut seen: Option<(u64, u64)> = None;
    let mut mission_revision: Option<u64> = None;
    let mut selected: Option<String> = None;
    let mut instance = ctx.instance.subscribe();
    while ctx.alive() {
        let Some(caps) = ctx.caps() else {
            ctx.wait_link().await;
            continue;
        };
        // Un servicio nuevo reinicia sus contadores: el cursor viejo lo haría esperar a un tablero que ya está al día.
        if instance.has_changed().unwrap_or(false) {
            instance.mark_unchanged();
            seen = None;
            mission_revision = None;
        }
        let current = mission.borrow_and_update().clone();
        if current != selected {
            selected = current;
            mission_revision = None;
            seen = None;
        }
        let mut params = json!({});
        if caps.board_rev && let Some((revision, activity)) = seen {
            params["revision"] = json!(revision);
            params["activity"] = json!(activity);
        }
        if let Some(id) = &selected {
            params["mission_id"] = json!(id);
            if let Some(revision) = mission_revision {
                params["mission_revision"] = json!(revision);
            }
        }
        let call = ctx.link.call("mission_board", params, ctx.tuning.board_timeout);
        let result = tokio::select! {
            result = call => result,
            _ = mission.changed() => continue,
            _ = instance.changed() => {
                seen = None;
                mission_revision = None;
                continue;
            }
        };
        let value = match result {
            Ok(value) => value,
            Err(error) => {
                ctx.pause_after(&error).await;
                continue;
            }
        };
        let board = MissionBoard::from_service(&value);
        let changed = seen != Some((board.revision, board.activity)) || board.mission.is_some();
        seen = Some((board.revision, board.activity));
        if let Some(revision) = board.mission.as_ref().and_then(|m| m["revision"].as_u64()) {
            mission_revision = Some(revision);
        }
        if changed {
            ctx.emit(SyncMsg::Missions(board));
        }
        if !caps.board_rev {
            tokio::time::sleep(ctx.tuning.degraded_poll).await;
        }
    }
}

async fn status_loop(ctx: Arc<Ctx>) {
    let mut rx = ctx.link.state();
    loop {
        rx.borrow_and_update();
        ctx.emit(ctx.status_message());
        if !ctx.alive() || rx.changed().await.is_err() {
            return;
        }
    }
}

/// Traduce la respuesta de `status` a una observación; `None` si no trae instancia (no hay nada fiable que seguir).
fn observe_status(value: &Value) -> Option<Observation> {
    let instance = value["instance"].as_str()?.to_owned();
    let busy = value["drain_busy"].as_u64().map_or(0, |n| u32::try_from(n).unwrap_or(u32::MAX));
    let start_cause = value["start_cause"].as_str().and_then(StartCause::parse);
    let interrupted = value["interrupted_on_start"].as_u64().map(|n| u32::try_from(n).unwrap_or(u32::MAX));
    Some(Observation::Status { instance, draining: value["draining"] == true, busy, start_cause, interrupted })
}

impl Ctx {
    /// Sondea `status` si el enlace está conectado a un servicio con `drain_v1`.
    ///
    /// @returns la observación, o `None` si la consulta falló sin ser una caída (no cambia la fase).
    async fn observe_service(&self) -> (Option<Observation>, Option<ServiceHealth>) {
        let Some(conn) = self.link.connection().filter(|c| !c.is_closed()) else { return (Some(Observation::Down), None) };
        if !conn.info().has(FEATURE_DRAIN) {
            return (Some(Observation::NoDrain), Some(ServiceHealth::default()));
        }
        match self.link.call("status", json!({}), self.tuning.service_timeout).await {
            Ok(value) => (observe_status(&value), Some(ServiceHealth::from_status(&value))),
            Err(CallError::Unavailable { .. }) => (Some(Observation::Down), None),
            Err(_) => (None, None),
        }
    }
}

/// Sigue el reinicio gracioso y la salud del servicio y avisa a la UI solo cuando cambian.
async fn service_loop(ctx: Arc<Ctx>) {
    let mut watch = ServiceWatch::default();
    let mut health = ServiceHealth::default();
    let mut rx = ctx.link.state();
    while ctx.alive() {
        rx.borrow_and_update();
        let (observation, seen) = ctx.observe_service().await;
        if let Some(observation) = observation
            && let Some(notice) = watch.observe(observation, Instant::now(), ctx.tuning.service_updated_ttl)
        {
            ctx.emit(SyncMsg::Service(notice));
        }
        if let Some(seen) = seen.filter(|seen| *seen != health) {
            health = seen;
            ctx.emit(SyncMsg::Health(seen));
        }
        tokio::select! {
            () = tokio::time::sleep(ctx.tuning.service_poll) => {}
            changed = rx.changed() => if changed.is_err() { return },
        }
    }
}

/// Controles que la UI usa mientras corre la sincronización.
pub struct SyncHub {
    running: Mutex<Vec<JoinHandle<()>>>,
    visible: watch::Sender<Option<String>>,
    mission: watch::Sender<Option<String>>,
    paused: watch::Sender<bool>,
    wake: Arc<Notify>,
    retry: Arc<Notify>,
    summaries: Summaries,
    follow_gen: Arc<AtomicU64>,
    resume: PendingResume,
}

impl Default for SyncHub {
    fn default() -> Self {
        Self {
            running: Mutex::new(Vec::new()),
            visible: watch::channel(None).0,
            mission: watch::channel(None).0,
            paused: watch::channel(false).0,
            wake: Arc::new(Notify::new()),
            retry: Arc::new(Notify::new()),
            summaries: Summaries::default(),
            follow_gen: Arc::new(AtomicU64::new(0)),
            resume: Arc::new(Mutex::new(None)),
        }
    }
}

impl SyncHub {
    /// Arranca (o reinicia, p. ej. tras recargar la UI) las tareas de sincronización hacia `sink`.
    pub fn start(&self, link: Supervisor, perf: Arc<Perf>, sink: Sink, tuning: Tuning, runtime: &tokio::runtime::Handle) {
        self.stop();
        // Una reanudación pendiente de la ejecución anterior no vale para la nueva (la UI recargada no conserva su copia).
        *self.resume.lock().unwrap_or_else(|e| e.into_inner()) = None;
        let ctx = Arc::new(Ctx {
            link,
            sink,
            perf,
            tuning,
            alive: AtomicBool::new(true),
            visible: self.visible.subscribe(),
            mission: self.mission.subscribe(),
            paused: self.paused.subscribe(),
            wake: self.wake.clone(),
            retry: self.retry.clone(),
            summaries: self.summaries.clone(),
            follow_gen: self.follow_gen.clone(),
            resume: self.resume.clone(),
            instance: watch::channel(None).0,
        });
        let mut running = self.running.lock().unwrap_or_else(|e| e.into_inner());
        running.push(runtime.spawn(status_loop(ctx.clone())));
        running.push(runtime.spawn(watch_loop(ctx.clone())));
        running.push(runtime.spawn(delta_loop(ctx.clone())));
        running.push(runtime.spawn(board_loop(ctx.clone())));
        running.push(runtime.spawn(service_loop(ctx)));
    }

    /// Detiene las tareas; el enlace y el servicio no se tocan.
    pub fn stop(&self) {
        for handle in self.running.lock().unwrap_or_else(|e| e.into_inner()).drain(..) {
            handle.abort();
        }
    }

    /// Sesión cuyo contenido se sincroniza (`None` = ninguna). Cada cambio reinicia el seguimiento, incluso
    /// si varios cambios seguidos terminan en la misma sesión (A→B→A).
    pub fn select_session(&self, session: Option<String>) {
        self.select_session_resuming(session, None);
    }

    /// Como `select_session`, pero la UI declara la copia que ya tiene de la sesión: el primer sondeo
    /// pide solo lo posterior. Si la sesión no cambia (ya era la visible) se ignora `resume`.
    pub fn select_session_resuming(&self, session: Option<String>, resume: Option<Resume>) {
        self.visible.send_if_modified(|current| {
            let changed = *current != session;
            if changed {
                let pending = session.clone().zip(resume).filter(|(_, r)| *r != Resume::default());
                *self.resume.lock().unwrap_or_else(|e| e.into_inner()) = pending;
                self.follow_gen.fetch_add(1, Ordering::AcqRel);
            }
            *current = session;
            changed
        });
    }

    /// Descarta el seguimiento de la sesión visible: el siguiente sondeo entrega la última página
    /// completa (sin `after_rev`). La UI lo pide cuando soltó su copia local.
    pub fn reset_follow(&self) {
        *self.resume.lock().unwrap_or_else(|e| e.into_inner()) = None;
        self.follow_gen.fetch_add(1, Ordering::AcqRel);
        self.wake.notify_one();
        self.retry.notify_one();
    }

    /// Misión abierta en la vista de misiones (`None` = solo el resumen).
    pub fn select_mission(&self, mission: Option<String>) {
        self.mission.send_if_modified(|current| {
            let changed = *current != mission;
            *current = mission;
            changed
        });
    }

    /// Con la ventana oculta o minimizada se suspende el delta de la sesión visible.
    pub fn set_paused(&self, paused: bool) {
        self.paused.send_if_modified(|current| {
            let changed = *current != paused;
            *current = paused;
            changed
        });
    }

    /// Fuerza un sondeo inmediato de la sesión visible (p. ej. tras enviar un mensaje).
    pub fn kick(&self) {
        self.wake.notify_one();
    }

    /// Carpeta de trabajo de la sesión visible, si se conoce.
    pub fn visible_cwd(&self) -> Option<String> {
        let id = self.visible.borrow().clone()?;
        self.summaries.lock().unwrap_or_else(|e| e.into_inner()).get(&id).map(|s| s.cwd.clone())
    }
}

impl Drop for SyncHub {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests;
