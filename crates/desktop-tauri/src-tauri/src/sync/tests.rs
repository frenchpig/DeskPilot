//! Pruebas de la sincronización contra un servicio simulado en memoria, con reloj de tokio pausado:
//! el tiempo avanza solo cuando todas las tareas esperan, así que los ritmos (20 Hz, 500 ms) se
//! miden sin dormir de verdad.

use std::sync::Mutex;
use std::time::Duration;

use agent_team_core::agent::BackendKind;
use agent_team_core::model::ChatItem;
use agent_team_protocol::{AgentCapabilities, ChatEntry, Cursor, EventEnvelope, SessionEvent, SessionId, SessionStatus, SessionSummary};
use serde_json::{Value, json};
use tokio::sync::{Notify, Semaphore, mpsc};

use super::*;
use crate::service_notice::{ServiceHealth, ServicePhase};
use crate::transport::{BoxFuture, Connection, LinkInfo, SupervisorConfig, Transport};

const SESSION: &str = "s1";

struct Model {
    instance: String,
    sequence: u64,
    journal: Vec<EventEnvelope>,
    entries: Vec<ChatEntry>,
    entry_revs: Vec<u64>,
    rev: u64,
    status: SessionStatus,
    streaming: String,
    panels: Value,
    board_revision: u64,
    watch_busy: Option<u64>,
}

impl Model {
    fn summary(&self) -> SessionSummary {
        SessionSummary {
            id: SessionId(SESSION.into()),
            label: "Prueba".into(),
            project: "p".into(),
            cwd: "/tmp".into(),
            agent: BackendKind::Claude,
            status: self.status.clone(),
            active_agents: 0,
            end_reason: None,
            end_detail: None,
            silent_since: None,
            revision: self.rev,
            capabilities: AgentCapabilities::default(),
            relay: None,
        }
    }

    fn cursor(&self) -> Cursor {
        Cursor { instance: self.instance.clone(), sequence: self.sequence }
    }

    fn full(&self) -> Value {
        json!({
            "summary": self.summary(), "history": {"entries": self.entries, "next_before": null}, "interactions": [],
            "model": "m", "permission_mode": "plan", "collaboration_mode": "default", "streaming": self.streaming,
            "thinking": "", "panels": self.panels,
        })
    }

    fn panels_rev(&self) -> String {
        format!("p{}", self.panels)
    }
}

/// Servicio simulado con la semántica de `sessions_watch`, `sessions_snapshot` y `mission_board`.
struct Fake {
    model: Mutex<Model>,
    changed: Notify,
    calls: Mutex<Vec<(String, Value, Instant)>>,
    /// Espera antes de responder `sessions_snapshot` (servicio lento).
    snapshot_delay: Mutex<Option<Duration>>,
    /// Mientras sea `Some`, `sessions_snapshot` responde este rechazo en vez de la sesión.
    snapshot_error: Mutex<Option<String>>,
    /// `Some(n)`: el servicio drena con `n` turnos activos (lo anuncia `status`).
    drain: Mutex<Option<u32>>,
    /// Bloque `health` que anuncia `status` (`None` = servicio sin él).
    health: Mutex<Option<Value>>,
    /// El servicio no responde a `status` (se está reiniciando).
    status_down: AtomicBool,
    /// `Some((causa, sesiones))`: `status` anuncia cómo arrancó esta instancia y cuántas sesiones quedaron cortadas.
    start: Mutex<Option<(&'static str, u32)>>,
    features: Vec<String>,
    snapshot_gate: Mutex<Option<Arc<SnapshotGate>>>,
}

struct SnapshotGate {
    started: Notify,
    release: Semaphore,
}

fn all_features() -> Vec<&'static str> {
    vec!["board_rev", "sessions_watch_wait_v1", "snapshot_delta_v1", "library_v1"]
}

impl Fake {
    fn new(features: &[&str]) -> Arc<Self> {
        Arc::new(Self {
            model: Mutex::new(Model {
                instance: "i1".into(),
                sequence: 0,
                journal: Vec::new(),
                entries: Vec::new(),
                entry_revs: Vec::new(),
                rev: 0,
                status: SessionStatus::Idle,
                streaming: String::new(),
                panels: json!({"files": []}),
                board_revision: 1,
                watch_busy: None,
            }),
            changed: Notify::new(),
            calls: Mutex::new(Vec::new()),
            snapshot_delay: Mutex::new(None),
            snapshot_error: Mutex::new(None),
            drain: Mutex::new(None),
            health: Mutex::new(None),
            status_down: AtomicBool::new(false),
            start: Mutex::new(None),
            features: features.iter().map(|f| (*f).to_owned()).collect(),
            snapshot_gate: Mutex::new(None),
        })
    }

    fn has(&self, feature: &str) -> bool {
        self.features.iter().any(|f| f == feature)
    }

    fn push_event(m: &mut Model, event: SessionEvent) {
        m.sequence += 1;
        let cursor = m.cursor();
        m.journal.push(EventEnvelope { cursor, event });
    }

    /// Añade una entrada de chat al historial y al diario, y despierta a quien espera.
    fn chat(&self, text: &str) {
        let mut m = self.model.lock().unwrap();
        m.rev += 1;
        let sequence = m.entries.len() as u64 + 1;
        let entry = ChatEntry { sequence, item: ChatItem::Assistant(text.into()) };
        m.entries.push(entry.clone());
        let rev = m.rev;
        m.entry_revs.push(rev);
        Self::push_event(&mut m, SessionEvent::Chat { session: SessionId(SESSION.into()), revision: rev, entry });
        drop(m);
        self.changed.notify_waiters();
    }

    fn set_status(&self, status: SessionStatus) {
        let mut m = self.model.lock().unwrap();
        m.status = status;
        let summary = m.summary();
        Self::push_event(&mut m, SessionEvent::Upsert(summary));
        drop(m);
        self.changed.notify_waiters();
    }

    fn set_streaming(&self, text: &str) {
        self.model.lock().unwrap().streaming = text.into();
        self.changed.notify_waiters();
    }

    /// Simula un reinicio del servicio: otra instancia, diario vacío y sin historial.
    fn restart(&self) {
        let mut m = self.model.lock().unwrap();
        m.instance = "i2".into();
        m.sequence = 0;
        m.journal.clear();
        m.entries.clear();
        m.entry_revs.clear();
        m.rev = 0;
        drop(m);
        self.changed.notify_waiters();
    }

    fn bump_board(&self) {
        self.model.lock().unwrap().board_revision += 1;
        self.changed.notify_waiters();
    }

    fn calls_of(&self, method: &str) -> Vec<(Value, Instant)> {
        self.calls.lock().unwrap().iter().filter(|(m, ..)| m == method).map(|(_, p, at)| (p.clone(), *at)).collect()
    }

    async fn handle(&self, method: &str, params: Value) -> Result<Value, CallError> {
        self.calls.lock().unwrap().push((method.to_owned(), params.clone(), Instant::now()));
        match method {
            "status" if self.status_down.load(Ordering::Relaxed) => Err(CallError::unavailable("reiniciando")),
            "status" => {
                let busy = *self.drain.lock().unwrap();
                let instance = self.model.lock().unwrap().instance.clone();
                let mut status = json!({"instance": instance, "features": self.features, "draining": busy.is_some(), "drain_busy": busy.unwrap_or(0)});
                if let Some((cause, interrupted)) = *self.start.lock().unwrap() {
                    status["start_cause"] = json!(cause);
                    status["interrupted_on_start"] = json!(interrupted);
                }
                if let Some(health) = self.health.lock().unwrap().clone() {
                    status["health"] = health;
                }
                Ok(status)
            }
            "sessions_watch" => self.watch(params).await,
            "sessions_snapshot" => {
                let gate = self.snapshot_gate.lock().unwrap().take();
                if let Some(gate) = gate {
                    gate.started.notify_one();
                    gate.release.acquire().await.unwrap().forget();
                }
                let delay = *self.snapshot_delay.lock().unwrap();
                if let Some(delay) = delay {
                    tokio::time::sleep(delay).await;
                }
                if let Some(message) = self.snapshot_error.lock().unwrap().clone() {
                    return Ok(json!({"error": {"code": "not_found", "message": message}}));
                }
                let mut snapshot = self.snapshot(&params);
                if let Some(session) = params.get("session") {
                    snapshot["summary"]["id"] = session.clone();
                }
                Ok(json!({"ok": snapshot}))
            }
            "mission_board" => self.board(params).await,
            other => Err(CallError::Remote { message: format!("método desconocido: {other}") }),
        }
    }

    async fn watch(&self, params: Value) -> Result<Value, CallError> {
        let wait = if self.has("sessions_watch_wait_v1") { params["wait_ms"].as_u64().unwrap_or(0) } else { 0 };
        let mut notified = std::pin::pin!(self.changed.notified());
        notified.as_mut().enable();
        {
            let mut m = self.model.lock().unwrap();
            if let Some(retry) = m.watch_busy.take() {
                return Ok(json!({"error": {"code": "unavailable", "message": "ocupado", "retry_after_ms": retry}}));
            }
            let cursor: Option<Cursor> = params.get("cursor").and_then(|c| serde_json::from_value(c.clone()).ok());
            match cursor {
                Some(c) if c.instance == m.instance => {
                    let events: Vec<_> = m.journal.iter().filter(|e| e.cursor.sequence > c.sequence).cloned().collect();
                    if !events.is_empty() || wait == 0 {
                        return Ok(json!({"ok": {"cursor": m.cursor(), "events": events, "resync": false}}));
                    }
                }
                _ => return Ok(json!({"ok": {"cursor": m.cursor(), "resync": true, "snapshots": [m.full()]}})),
            }
        }
        let _ = tokio::time::timeout(Duration::from_millis(wait), notified).await;
        let m = self.model.lock().unwrap();
        let cursor: Cursor = serde_json::from_value(params["cursor"].clone()).unwrap();
        if cursor.instance != m.instance {
            return Ok(json!({"ok": {"cursor": m.cursor(), "resync": true, "snapshots": [m.full()]}}));
        }
        let events: Vec<_> = m.journal.iter().filter(|e| e.cursor.sequence > cursor.sequence).cloned().collect();
        Ok(json!({"ok": {"cursor": m.cursor(), "events": events, "resync": false}}))
    }

    fn snapshot(&self, params: &Value) -> Value {
        let m = self.model.lock().unwrap();
        if params.get("panels_rev").is_none() {
            return m.full();
        }
        let after = params.get("after_rev").and_then(Value::as_u64);
        let same_run = params.get("history_instance").and_then(Value::as_str).is_none_or(|i| i == m.instance);
        let delta = same_run && after.is_some_and(|after| after <= m.rev);
        let after = after.unwrap_or(0);
        let entries: Vec<_> = if delta {
            m.entries.iter().zip(&m.entry_revs).filter(|(_, rev)| **rev > after).map(|(e, _)| e.clone()).collect()
        } else {
            m.entries.clone()
        };
        let mut out = json!({
            "delta": delta, "history_rev": m.rev, "history_epoch": 0, "history_instance": m.instance,
            "summary": m.summary(), "history": {"entries": entries, "next_before": null}, "interactions": [],
            "model": "m", "permission_mode": "plan", "collaboration_mode": "default",
            "streaming": m.streaming, "thinking": "", "panels_rev": m.panels_rev(),
        });
        if params.get("panels_rev").and_then(Value::as_str) != Some(m.panels_rev().as_str()) {
            out["panels"] = m.panels.clone();
        }
        out
    }

    async fn board(&self, params: Value) -> Result<Value, CallError> {
        let mut notified = std::pin::pin!(self.changed.notified());
        notified.as_mut().enable();
        let parked = {
            let m = self.model.lock().unwrap();
            self.has("board_rev") && params["revision"].as_u64().is_some_and(|r| r >= m.board_revision)
        };
        if parked {
            let _ = tokio::time::timeout(Duration::from_secs(30), notified).await;
        }
        let m = self.model.lock().unwrap();
        Ok(json!({"revision": m.board_revision, "activity": 0, "overview": [{"id": "m1"}], "features": self.features}))
    }
}

struct FakeConn {
    fake: Arc<Fake>,
    info: LinkInfo,
    closed: tokio::sync::watch::Sender<Option<String>>,
}

impl Connection for FakeConn {
    fn info(&self) -> &LinkInfo {
        &self.info
    }

    fn call(&self, method: &str, params: Value, timeout: Duration) -> BoxFuture<'_, Result<Value, CallError>> {
        let method = method.to_owned();
        Box::pin(async move {
            match tokio::time::timeout(timeout, self.fake.handle(&method, params)).await {
                Ok(result) => result,
                Err(_) => Err(CallError::unknown("plazo vencido")),
            }
        })
    }

    fn closed(&self) -> BoxFuture<'_, String> {
        let mut rx = self.closed.subscribe();
        Box::pin(async move {
            loop {
                if let Some(reason) = rx.borrow_and_update().clone() {
                    return reason;
                }
                if rx.changed().await.is_err() {
                    return "descartada".into();
                }
            }
        })
    }

    fn is_closed(&self) -> bool {
        self.closed.borrow().is_some()
    }

    fn close(&self, reason: &str) {
        self.closed.send_replace(Some(reason.into()));
    }
}

struct FakeTransport(Arc<Fake>);

impl Transport for FakeTransport {
    fn label(&self) -> String {
        "fake".into()
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        let fake = self.0.clone();
        Box::pin(async move {
            let info = LinkInfo { max_inflight: 16, features: fake.features.clone(), started: false, transport: "fake".into(), local: vec![], max_request: 1 << 20 };
            Ok(Arc::new(FakeConn { fake, info, closed: tokio::sync::watch::channel(None).0 }) as Arc<dyn Connection>)
        })
    }
}

struct Harness {
    fake: Arc<Fake>,
    hub: SyncHub,
    link: Supervisor,
    rx: mpsc::UnboundedReceiver<SyncMsg>,
}

fn harness(features: &[&str]) -> Harness {
    let fake = Fake::new(features);
    let perf = Arc::new(Perf::default());
    let handle = tokio::runtime::Handle::current();
    let link = Supervisor::start(Arc::new(FakeTransport(fake.clone())), SupervisorConfig::default(), perf.clone(), &handle);
    let (tx, rx) = mpsc::unbounded_channel();
    let sink: Sink = Arc::new(move |msg| tx.send(msg).is_ok());
    let hub = SyncHub::default();
    hub.start(link.clone(), perf, sink, Tuning::default(), &handle);
    Harness { fake, hub, link, rx }
}

impl Harness {
    /// Deja correr `span` de tiempo virtual y devuelve lo recibido.
    async fn run(&mut self, span: Duration) -> Vec<SyncMsg> {
        tokio::time::sleep(span).await;
        let mut out = Vec::new();
        while let Ok(msg) = self.rx.try_recv() {
            out.push(msg);
        }
        out
    }
}

fn deltas(msgs: &[SyncMsg]) -> Vec<&DeltaMsg> {
    msgs.iter().filter_map(|m| if let SyncMsg::Delta(delta) = m { Some(delta) } else { None }).collect()
}

fn sequences(msgs: &[SyncMsg]) -> Vec<u64> {
    deltas(msgs).iter().flat_map(|d| d.snapshot.history.entries.iter().map(|e| e.sequence)).collect()
}

fn lists(msgs: &[SyncMsg]) -> Vec<&Vec<SessionSummary>> {
    msgs.iter().filter_map(|m| if let SyncMsg::Sessions(list) = m { Some(list) } else { None }).collect()
}

#[tokio::test(start_paused = true)]
async fn la_lista_llega_completa_y_despues_solo_cuando_cambia() {
    let mut h = harness(&all_features());
    let first = h.run(Duration::from_millis(100)).await;
    assert!(first.iter().any(|m| matches!(m, SyncMsg::Status(s) if s.state == ConnState::Connected && s.features.len() == 4)));
    let initial = lists(&first);
    assert!(matches!(&initial[..], [list] if list.len() == 1 && list[0].id.0 == SESSION));

    h.fake.set_status(SessionStatus::Busy);
    let next = h.run(Duration::from_millis(100)).await;
    let updated = lists(&next);
    assert!(matches!(&updated[..], [list] if list[0].status == SessionStatus::Busy), "{next:?}");
    let waits = h.fake.calls_of("sessions_watch");
    assert!(waits.iter().skip(1).all(|(p, _)| p["wait_ms"] == 25_000), "las esperas siguientes usan espera larga: {waits:?}");
}

#[tokio::test(start_paused = true)]
async fn el_chat_no_viaja_por_la_lista_ni_sin_sesion_visible() {
    let mut h = harness(&all_features());
    h.run(Duration::from_millis(100)).await;
    h.fake.chat("hola");
    let msgs = h.run(Duration::from_millis(100)).await;
    assert!(lists(&msgs).is_empty(), "un mensaje de chat no cambia la lista de sesiones");
    let json = serde_json::to_string(&msgs).unwrap();
    assert!(!json.contains("hola"), "el contenido solo viaja por el delta de la sesión visible");
}

#[tokio::test(start_paused = true)]
async fn el_delta_de_la_sesion_visible_no_repite_entradas() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.fake.chat("uno");
    h.fake.chat("dos");
    let mut seen = h.run(Duration::from_millis(300)).await;
    let first = deltas(&seen);
    assert!(!first[0].snapshot.delta, "la primera carga reemplaza el historial");
    assert_eq!(sequences(&seen), vec![1, 2]);
    h.fake.chat("tres");
    seen.extend(h.run(Duration::from_millis(300)).await);
    h.fake.chat("cuatro");
    h.fake.chat("cinco");
    seen.extend(h.run(Duration::from_millis(300)).await);
    assert_eq!(sequences(&seen), vec![1, 2, 3, 4, 5], "ninguna entrada se repite ni se pierde");
    assert_eq!(deltas(&seen).iter().filter(|d| !d.snapshot.delta).count(), 1);
    let params: Vec<_> = h.fake.calls_of("sessions_snapshot").into_iter().map(|(p, _)| p).collect();
    assert!(params[0].get("after_rev").is_none(), "la primera carga no pide after_rev: {}", params[0]);
    let last = params.last().unwrap();
    assert!(last["history_instance"] == "i1" && last["panels_rev"].is_string());
}

#[tokio::test(start_paused = true)]
async fn los_paneles_solo_viajan_cuando_cambian() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.fake.chat("x");
    let msgs = h.run(Duration::from_millis(400)).await;
    let with_panels = |msgs: &[SyncMsg]| deltas(msgs).iter().filter(|d| d.snapshot.panels.is_some()).count();
    assert_eq!(with_panels(&msgs), 1, "una sola vez con la carga inicial");
    h.fake.model.lock().unwrap().panels = json!({"files": ["a.rs"]});
    h.fake.chat("y");
    let msgs = h.run(Duration::from_millis(400)).await;
    assert_eq!(with_panels(&msgs), 1, "y de nuevo al cambiar");
}

#[tokio::test(start_paused = true)]
async fn con_streaming_el_delta_no_supera_20_hz_y_en_reposo_se_calma() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.fake.set_status(SessionStatus::Busy);
    h.run(Duration::from_millis(200)).await;
    let start = Instant::now();
    let mut count = 0;
    for i in 0..200 {
        h.fake.set_streaming(&"x".repeat(i + 1));
        count += deltas(&h.run(Duration::from_millis(5)).await).len();
    }
    let elapsed = start.elapsed().as_secs_f64();
    let rate = count as f64 / elapsed;
    assert!(rate <= 21.0, "{rate} deltas/s en {elapsed} s");
    assert!(rate >= 10.0, "el streaming llega fluido: {rate} deltas/s");

    h.fake.set_streaming("");
    h.fake.set_status(SessionStatus::Idle);
    h.run(Duration::from_secs(5)).await;
    let before = h.fake.calls_of("sessions_snapshot").len();
    h.run(Duration::from_secs(30)).await;
    let idle_polls = h.fake.calls_of("sessions_snapshot").len() - before;
    assert!(idle_polls <= 12, "en reposo solo sondeo lento de seguridad: {idle_polls} en 30 s");
}

#[tokio::test(start_paused = true)]
async fn sin_las_features_todo_funciona_por_sondeo_de_500ms() {
    let mut h = harness(&["board_rev"]);
    h.hub.select_session(Some(SESSION.into()));
    h.fake.chat("uno");
    let mut seen = h.run(Duration::from_secs(2)).await;
    h.fake.chat("dos");
    seen.extend(h.run(Duration::from_secs(2)).await);
    assert!(seen.iter().any(|m| matches!(m, SyncMsg::Status(s) if s.state == ConnState::Degraded && s.message.as_deref().is_some_and(|t| t.contains("snapshot_delta_v1")))));
    for (params, _) in h.fake.calls_of("sessions_snapshot") {
        assert!(params.get("after_rev").is_none(), "sin snapshot_delta_v1 no se piden deltas: {params}");
    }
    for (params, _) in h.fake.calls_of("sessions_watch") {
        assert!(params.get("wait_ms").is_none(), "sin espera larga no se envía wait_ms: {params}");
    }
    let watches = h.fake.calls_of("sessions_watch");
    let gaps: Vec<_> = watches.windows(2).map(|w| w[1].1 - w[0].1).collect();
    assert!(gaps.iter().all(|gap| *gap >= Duration::from_millis(480)), "sondeo de 500 ms: {gaps:?}");
    let all = deltas(&seen);
    assert_eq!(all.len(), 2, "solo se emite cuando el historial cambia: {} deltas", all.len());
    assert!(all.iter().all(|d| !d.snapshot.delta), "sin delta del servidor el historial se reemplaza");
    assert_eq!(all[1].snapshot.history.entries.len(), 2);
    assert!(all.iter().all(|d| d.snapshot.history_instance == LEGACY_INSTANCE && !d.snapshot.panels_rev.is_empty()));
    assert!(all[1].snapshot.history_rev > all[0].snapshot.history_rev, "revisión sintética creciente");
}

#[tokio::test(start_paused = true)]
async fn sin_delta_el_reposo_no_supera_el_sondeo_degradado() {
    let mut h = harness(&["board_rev"]);
    h.hub.select_session(Some(SESSION.into()));
    h.run(Duration::from_secs(10)).await;
    let before = h.fake.calls_of("sessions_snapshot").len();
    h.run(Duration::from_secs(10)).await;
    let polls = h.fake.calls_of("sessions_snapshot").len() - before;
    assert!(polls >= 18, "con el servicio antiguo la sesión visible se sondea cada 500 ms aun en reposo: {polls} en 10 s");
}

#[tokio::test(start_paused = true)]
async fn un_servicio_reiniciado_fuerza_resync_de_sesion() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.fake.chat("uno");
    h.run(Duration::from_millis(300)).await;
    h.fake.restart();
    h.fake.chat("nuevo");
    let msgs = h.run(Duration::from_millis(600)).await;
    assert!(msgs.iter().any(|m| matches!(m, SyncMsg::Resync(r) if r.session.as_deref() == Some(SESSION))), "{msgs:?}");
    assert!(!lists(&msgs).is_empty(), "el cursor de otra ejecución pide la lista completa");
    let last = deltas(&msgs).into_iter().last().unwrap();
    assert!(!last.snapshot.delta && last.snapshot.history.entries.len() == 1);
}

#[tokio::test(start_paused = true)]
async fn el_servicio_ocupado_se_respeta_con_su_espera() {
    let mut h = harness(&all_features());
    h.run(Duration::from_millis(100)).await;
    h.fake.model.lock().unwrap().watch_busy = Some(1000);
    h.fake.chat("x");
    h.run(Duration::from_secs(3)).await;
    let watches = h.fake.calls_of("sessions_watch");
    // 1.ª: lista inicial; 2.ª: espera aparcada que despierta el chat; 3.ª: rechazada por ocupado; 4.ª: reintento.
    let busy_at = watches[2].1;
    let retried_at = watches.get(3).map(|w| w.1).expect("reintenta");
    assert!(retried_at - busy_at >= Duration::from_millis(1000), "esperó retry_after_ms: {:?}", retried_at - busy_at);
}

#[tokio::test(start_paused = true)]
async fn el_tablero_espera_y_solo_emite_cuando_cambia() {
    let mut h = harness(&all_features());
    let first = h.run(Duration::from_millis(100)).await;
    assert_eq!(first.iter().filter(|m| matches!(m, SyncMsg::Missions(board) if board.missions.len() == 1 && board.missions[0].id == "m1")).count(), 1);
    let idle = h.run(Duration::from_secs(20)).await;
    assert_eq!(idle.iter().filter(|m| matches!(m, SyncMsg::Missions(_))).count(), 0, "parked, sin sondeo");
    assert!(h.fake.calls_of("mission_board").len() <= 2);
    h.fake.bump_board();
    let changed = h.run(Duration::from_millis(100)).await;
    assert_eq!(changed.iter().filter(|m| matches!(m, SyncMsg::Missions(board) if board.revision == 2)).count(), 1);
    let revisions: Vec<_> = h.fake.calls_of("mission_board").into_iter().map(|(p, _)| p["revision"].clone()).collect();
    assert_eq!(revisions.last().unwrap(), &json!(2));
}

#[tokio::test(start_paused = true)]
async fn el_tablero_descarta_su_cursor_cuando_el_servicio_cambia_de_instancia() {
    let mut h = harness(&all_features());
    h.run(Duration::from_secs(5)).await;
    let before = h.fake.calls_of("mission_board");
    assert!(before.last().is_some_and(|(p, _)| p.get("revision").is_some()), "antes del reinicio el tablero espera con su cursor");
    h.fake.restart();
    h.run(Duration::from_secs(3)).await;
    let after = h.fake.calls_of("mission_board");
    assert!(
        after[before.len()..].iter().any(|(p, _)| p.get("revision").is_none()),
        "el cursor de la instancia anterior engañaría al servicio nuevo: tras el reinicio hace falta una consulta sin cursor",
    );
}

#[tokio::test(start_paused = true)]
async fn pausar_detiene_el_delta_y_kick_lo_adelanta() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.run(Duration::from_millis(200)).await;
    h.hub.set_paused(true);
    h.run(Duration::from_millis(100)).await;
    let before = h.fake.calls_of("sessions_snapshot").len();
    h.fake.chat("oculto");
    h.run(Duration::from_secs(5)).await;
    assert_eq!(h.fake.calls_of("sessions_snapshot").len(), before, "en pausa no se sondea la sesión visible");
    h.hub.set_paused(false);
    let msgs = h.run(Duration::from_millis(200)).await;
    assert_eq!(sequences(&msgs), vec![1]);
    h.run(Duration::from_secs(10)).await;
    let polls = h.fake.calls_of("sessions_snapshot").len();
    h.hub.kick();
    h.run(Duration::from_millis(100)).await;
    assert_eq!(h.fake.calls_of("sessions_snapshot").len(), polls + 1, "kick fuerza un sondeo inmediato");
}

/// Parámetros de cada `sessions_snapshot` pedido a partir de la llamada número `skip`.
fn snapshot_params_after(fake: &Fake, skip: usize) -> Vec<Value> {
    fake.calls_of("sessions_snapshot").into_iter().skip(skip).map(|(p, _)| p).collect()
}

#[test]
fn seguimiento_rechaza_snapshot_de_otra_sesion() {
    let fake = Fake::new(&all_features());
    let caps = Caps { wait: true, delta: true, board_rev: true };
    let mut follow = Follow::new(SESSION.into(), &Tuning::default());
    let mut snapshot = fake.snapshot(&follow.params(caps));
    snapshot["summary"]["id"] = json!("otra");
    assert!(follow.apply(snapshot, caps).is_err());
    assert!(follow.rev.is_none());
    assert!(follow.panels_rev.is_none());
}

#[test]
fn seguimiento_no_confirma_paneles_que_no_recibio() {
    let fake = Fake::new(&all_features());
    let caps = Caps { wait: true, delta: true, board_rev: true };
    let mut follow = Follow::new(SESSION.into(), &Tuning::default());
    let mut snapshot = fake.snapshot(&follow.params(caps));
    snapshot.as_object_mut().unwrap().remove("panels");
    follow.apply(snapshot, caps).unwrap();
    assert_eq!(follow.params(caps)["panels_rev"], "");
    let retry = fake.snapshot(&follow.params(caps));
    assert!(retry.get("panels").is_some());
    let messages = follow.apply(retry, caps).unwrap();
    assert!(deltas(&messages).iter().any(|d| d.snapshot.panels.is_some()));
    assert_ne!(follow.params(caps)["panels_rev"], "");
}

#[tokio::test(start_paused = true)]
async fn respuesta_tardia_no_se_emite_si_la_sesion_deja_de_ser_visible() {
    let mut h = harness(&all_features());
    let gate = Arc::new(SnapshotGate { started: Notify::new(), release: Semaphore::new(0) });
    *h.fake.snapshot_gate.lock().unwrap() = Some(gate.clone());
    h.hub.select_session(Some(SESSION.into()));
    gate.started.notified().await;
    h.hub.select_session(None);
    gate.release.add_permits(1);
    let msgs = h.run(Duration::from_millis(200)).await;
    assert!(deltas(&msgs).is_empty(), "la respuesta pendiente no debe llegar a la UI");
}

#[tokio::test(start_paused = true)]
async fn respuesta_tardia_a_b_a_no_reemplaza_la_copia_nueva() {
    let mut h = harness(&all_features());
    let gate = Arc::new(SnapshotGate { started: Notify::new(), release: Semaphore::new(0) });
    *h.fake.snapshot_gate.lock().unwrap() = Some(gate.clone());
    h.hub.select_session(Some(SESSION.into()));
    gate.started.notified().await;
    h.hub.select_session(Some("otra".into()));
    h.hub.select_session(Some(SESSION.into()));
    gate.release.add_permits(1);
    let msgs = h.run(Duration::from_millis(200)).await;
    let params = snapshot_params_after(&h.fake, 1);
    assert!(!params.is_empty(), "se debe consultar de nuevo tras A→B→A");
    assert!(params[0].get("after_rev").is_none(), "el seguimiento nuevo pide una página completa");
    assert_eq!(deltas(&msgs).len(), 1, "solo se emite la respuesta del seguimiento nuevo");
}

#[tokio::test(start_paused = true)]
async fn un_cambio_rapido_a_b_a_reinicia_el_seguimiento() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.fake.chat("uno");
    h.fake.chat("dos");
    h.run(Duration::from_millis(300)).await;
    let before = h.fake.calls_of("sessions_snapshot").len();
    // Sin ceder el control entre medias, el `watch` solo entrega A: la sesión no parece haber cambiado.
    h.hub.select_session(Some("otra".into()));
    h.hub.select_session(Some(SESSION.into()));
    let msgs = h.run(Duration::from_millis(300)).await;
    let params = snapshot_params_after(&h.fake, before);
    assert!(params[0].get("after_rev").is_none(), "tras A→B→A se pide la página completa: {}", params[0]);
    let first = deltas(&msgs).into_iter().next().expect("empuja la copia nueva");
    assert!(!first.snapshot.delta, "la UI recibe un historial completo, no un delta sin base");
    assert_eq!(sequences(&msgs), vec![1, 2]);
}

#[tokio::test(start_paused = true)]
async fn reset_follow_vuelve_a_enviar_la_ultima_pagina_completa() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.fake.chat("uno");
    h.run(Duration::from_millis(300)).await;
    h.run(Duration::from_secs(10)).await;
    let before = h.fake.calls_of("sessions_snapshot").len();
    h.hub.reset_follow();
    let msgs = h.run(Duration::from_millis(200)).await;
    let params = snapshot_params_after(&h.fake, before);
    assert!(params[0].get("after_rev").is_none() && params[0].get("history_instance").is_none(), "{}", params[0]);
    let first = deltas(&msgs).into_iter().next().expect("reenvía la sesión");
    assert!(!first.snapshot.delta && first.snapshot.panels.is_some());
    assert_eq!(sequences(&msgs), vec![1]);
    assert!(!msgs.iter().any(|m| matches!(m, SyncMsg::Resync(_))), "no es un resync: la UI conserva sus páginas antiguas");
}

/// Servicio con tres entradas, la instancia `i1` y los paneles vigentes; devuelve la huella de los paneles.
fn service_with_three_entries(fake: &Fake) -> String {
    for text in ["uno", "dos", "tres"] {
        fake.chat(text);
    }
    fake.model.lock().unwrap().panels_rev()
}

#[tokio::test(start_paused = true)]
async fn cambiar_a_una_sesion_con_cache_valida_pide_solo_lo_nuevo() {
    let mut h = harness(&all_features());
    let panels_rev = service_with_three_entries(&h.fake);
    let resume = Resume { after_rev: Some(2), history_instance: Some("i1".into()), panels_rev: Some(panels_rev.clone()) };
    h.hub.select_session_resuming(Some(SESSION.into()), Some(resume));
    let msgs = h.run(Duration::from_millis(200)).await;
    let params = snapshot_params_after(&h.fake, 0);
    assert_eq!(params[0]["after_rev"], 2, "{}", params[0]);
    assert_eq!(params[0]["history_instance"], "i1");
    assert_eq!(params[0]["panels_rev"], panels_rev.as_str());
    let first = deltas(&msgs).into_iter().next().expect("empuja lo nuevo");
    assert!(first.snapshot.delta && first.snapshot.panels.is_none(), "delta sin paneles repetidos");
    assert_eq!(sequences(&msgs), vec![3]);
    assert!(!msgs.iter().any(|m| matches!(m, SyncMsg::Resync(_))));
}

#[tokio::test(start_paused = true)]
async fn una_instancia_distinta_cae_a_snapshot_completo_que_reemplaza_la_copia() {
    let mut h = harness(&all_features());
    service_with_three_entries(&h.fake);
    let resume = Resume { after_rev: Some(2), history_instance: Some("anterior".into()), panels_rev: None };
    h.hub.select_session_resuming(Some(SESSION.into()), Some(resume));
    let msgs = h.run(Duration::from_millis(200)).await;
    let first = deltas(&msgs).into_iter().next().expect("empuja la copia nueva");
    assert!(!first.snapshot.delta, "el servicio responde completo");
    assert_eq!(first.snapshot.history_instance, "i1", "otra instancia: la UI reemplaza, no mezcla");
    assert_eq!(sequences(&msgs), vec![1, 2, 3]);
    assert!(first.snapshot.panels.is_some(), "sin huella conocida llegan los paneles");
    h.fake.chat("cuatro");
    let later = h.run(Duration::from_millis(200)).await;
    assert_eq!(sequences(&later), vec![4], "después sigue incremental con la instancia nueva");
}

#[tokio::test(start_paused = true)]
async fn una_revision_sin_instancia_se_ignora_y_pide_el_historial_completo() {
    let mut h = harness(&all_features());
    service_with_three_entries(&h.fake);
    let resume = Resume { after_rev: Some(2), history_instance: None, panels_rev: None };
    h.hub.select_session_resuming(Some(SESSION.into()), Some(resume));
    let msgs = h.run(Duration::from_millis(200)).await;
    let params = snapshot_params_after(&h.fake, 0);
    assert!(params[0].get("after_rev").is_none(), "{}", params[0]);
    assert_eq!(sequences(&msgs), vec![1, 2, 3]);
}

#[tokio::test(start_paused = true)]
async fn reset_follow_despues_de_reanudar_vuelve_a_pedir_la_pagina_completa() {
    let mut h = harness(&all_features());
    service_with_three_entries(&h.fake);
    let resume = Resume { after_rev: Some(3), history_instance: Some("i1".into()), panels_rev: None };
    h.hub.select_session_resuming(Some(SESSION.into()), Some(resume));
    h.run(Duration::from_millis(200)).await;
    let before = h.fake.calls_of("sessions_snapshot").len();
    h.hub.reset_follow();
    h.run(Duration::from_millis(200)).await;
    let params = snapshot_params_after(&h.fake, before);
    assert!(params[0].get("after_rev").is_none(), "el reinicio pide la página completa: {}", params[0]);
}

#[tokio::test(start_paused = true)]
async fn cambiar_de_sesion_cancela_el_sondeo_en_vuelo_de_la_anterior() {
    let mut h = harness(&all_features());
    h.hub.select_session(Some(SESSION.into()));
    h.run(Duration::from_millis(300)).await;
    *h.fake.snapshot_delay.lock().unwrap() = Some(Duration::from_secs(15));
    h.hub.kick();
    h.run(Duration::from_millis(100)).await;
    *h.fake.snapshot_delay.lock().unwrap() = None;
    let before = h.fake.calls_of("sessions_snapshot").len();
    let switched = Instant::now();
    h.hub.select_session(Some("otra".into()));
    let msgs = h.run(Duration::from_millis(100)).await;
    let calls = h.fake.calls_of("sessions_snapshot");
    assert!(calls.len() > before, "la sesión nueva se pide sin esperar el sondeo lento");
    let (params, at) = &calls[before];
    assert_eq!(params["session"], "otra");
    assert!(at.duration_since(switched) < Duration::from_millis(10), "sin espera: {:?}", at.duration_since(switched));
    let sessions: Vec<_> = deltas(&msgs).iter().map(|d| d.session.as_str()).collect();
    assert!(!sessions.is_empty() && sessions.iter().all(|s| *s == "otra"), "nada de la sesión anterior: {sessions:?}");
}

#[tokio::test(start_paused = true)]
async fn si_nadie_escucha_la_sincronizacion_se_detiene() {
    let h = harness(&all_features());
    let Harness { fake, hub, link, rx } = h;
    drop(rx);
    tokio::time::sleep(Duration::from_millis(100)).await;
    fake.chat("a");
    tokio::time::sleep(Duration::from_secs(60)).await;
    let calls = fake.calls_of("sessions_watch").len();
    tokio::time::sleep(Duration::from_secs(60)).await;
    assert_eq!(fake.calls_of("sessions_watch").len(), calls, "sin destino no hay más llamadas");
    drop(hub);
    link.shutdown();
}

/// Recargar la interfaz repite `sync_start` con un canal nuevo: el anterior deja de recibir y el nuevo
/// parte de un estado completo (estado del enlace y lista de sesiones), sin tareas duplicadas.
#[tokio::test(start_paused = true)]
async fn recargar_la_interfaz_sustituye_el_canal_sin_duplicar_suscripciones() {
    let mut h = harness(&all_features());
    h.run(Duration::from_millis(100)).await;
    let watchers = h.fake.calls_of("sessions_watch").len();

    let (tx, mut reloaded) = mpsc::unbounded_channel();
    let sink: Sink = Arc::new(move |msg| tx.send(msg).is_ok());
    h.hub.start(h.link.clone(), Arc::new(Perf::default()), sink, Tuning::default(), &tokio::runtime::Handle::current());
    tokio::time::sleep(Duration::from_millis(100)).await;

    let mut fresh = Vec::new();
    while let Ok(msg) = reloaded.try_recv() {
        fresh.push(msg);
    }
    assert!(fresh.iter().any(|m| matches!(m, SyncMsg::Status(s) if s.state == ConnState::Connected)), "{fresh:?}");
    assert!(matches!(&lists(&fresh)[..], [list] if list.len() == 1), "el canal nuevo recibe la lista completa: {fresh:?}");

    h.fake.set_status(SessionStatus::Busy);
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert!(h.rx.try_recv().is_err(), "el canal anterior ya no recibe nada");
    let mut after = Vec::new();
    while let Ok(msg) = reloaded.try_recv() {
        after.push(msg);
    }
    assert!(matches!(&lists(&after)[..], [list] if list[0].status == SessionStatus::Busy), "{after:?}");
    let watchers_now = h.fake.calls_of("sessions_watch").len();
    assert!(watchers_now <= watchers + 3, "una sola suscripción activa: {watchers} -> {watchers_now}");
}

fn session_errors(msgs: &[SyncMsg]) -> Vec<&SessionErrorMsg> {
    msgs.iter().filter_map(|m| if let SyncMsg::SessionError(e) = m { Some(e) } else { None }).collect()
}

#[tokio::test(start_paused = true)]
async fn uno_o_dos_rechazos_seguidos_no_se_muestran() {
    let mut h = harness(&all_features());
    *h.fake.snapshot_error.lock().unwrap() = Some("sesión desconocida".into());
    h.hub.select_session(Some(SESSION.into()));
    let msgs = h.run(Duration::from_millis(700)).await;
    assert!(h.fake.calls_of("sessions_snapshot").len() >= 2, "ya falló al menos dos veces");
    assert!(session_errors(&msgs).is_empty(), "los fallos transitorios no se muestran: {msgs:?}");
    *h.fake.snapshot_error.lock().unwrap() = None;
    let later = h.run(Duration::from_secs(3)).await;
    assert!(session_errors(&later).is_empty(), "al recuperarse sin haber avisado no hay nada que limpiar: {later:?}");
    assert!(!deltas(&later).is_empty(), "la sesión se carga con normalidad");
}

#[tokio::test(start_paused = true)]
async fn un_rechazo_persistente_se_avisa_una_vez_con_reintentos_crecientes_y_se_limpia_al_recuperarse() {
    let mut h = harness(&all_features());
    *h.fake.snapshot_error.lock().unwrap() = Some("sesión desconocida".into());
    h.hub.select_session(Some(SESSION.into()));
    let msgs = h.run(Duration::from_secs(20)).await;
    let errors = session_errors(&msgs);
    assert_eq!(errors.len(), 1, "un solo aviso aunque siga fallando: {msgs:?}");
    assert_eq!((errors[0].session.as_str(), errors[0].message.as_deref()), (SESSION, Some("sesión desconocida")));
    let calls = h.fake.calls_of("sessions_snapshot");
    assert!(calls.len() > SESSION_ERROR_AFTER as usize, "sigue reintentando");
    assert!(calls.len() < 20, "con retroceso, no cada 500 ms: {} llamadas en 20 s", calls.len());
    assert!(deltas(&msgs).is_empty());

    *h.fake.snapshot_error.lock().unwrap() = None;
    let later = h.run(Duration::from_secs(10)).await;
    let cleared = session_errors(&later);
    assert!(matches!(&cleared[..], [e] if e.message.is_none() && e.session == SESSION), "se limpia al recuperarse: {later:?}");
    assert!(!deltas(&later).is_empty());
}

#[test]
fn el_rechazo_con_el_enlace_caido_no_cuenta_como_error_de_sesion() {
    let mut follow = Follow::new(SESSION.into(), &Tuning::default());
    let error = CallError::unavailable("enlace caído");
    for _ in 0..10 {
        assert!(follow.record_failure(&error, false, &Tuning::default()).is_none());
    }
    let busy = CallError::Protocol { code: agent_team_protocol::ErrorCode::Unavailable, message: "ocupado".into(), retry_after_ms: Some(100) };
    for _ in 0..10 {
        assert!(follow.record_failure(&busy, true, &Tuning::default()).is_none(), "ocupado con espera sugerida es transitorio");
    }
}

#[test]
fn la_reanudacion_de_otra_sesion_no_se_descarta() {
    let slot: PendingResume = Arc::new(Mutex::new(Some(("nueva".into(), Resume { after_rev: Some(5), ..Resume::default() }))));
    assert_eq!(take_pending(&slot, "vieja"), None, "el bucle aún sigue a la sesión anterior");
    assert!(slot.lock().unwrap().is_some(), "la reanudación de la nueva sigue pendiente");
    assert_eq!(take_pending(&slot, "nueva").and_then(|r| r.after_rev), Some(5));
    assert!(slot.lock().unwrap().is_none(), "se consume una sola vez");
}

#[tokio::test(start_paused = true)]
async fn reiniciar_la_sincronizacion_descarta_la_reanudacion_pendiente() {
    let mut h = harness(&all_features());
    h.run(Duration::from_millis(100)).await;
    h.hub.stop();
    h.hub.select_session_resuming(Some(SESSION.into()), Some(Resume { after_rev: Some(2), history_instance: Some("i1".into()), panels_rev: None }));
    assert!(h.hub.resume.lock().unwrap().is_some());
    let (tx, _rx) = mpsc::unbounded_channel();
    let sink: Sink = Arc::new(move |msg| tx.send(msg).is_ok());
    h.hub.start(h.link.clone(), Arc::new(Perf::default()), sink, Tuning::default(), &tokio::runtime::Handle::current());
    assert!(h.hub.resume.lock().unwrap().is_none(), "la reanudación de la ejecución anterior no sobrevive al reinicio");
}

#[tokio::test(start_paused = true)]
async fn reintentar_corta_la_espera_y_avisa_de_nuevo_si_sigue_fallando() {
    let mut h = harness(&all_features());
    *h.fake.snapshot_error.lock().unwrap() = Some("sesión desconocida".into());
    h.hub.select_session(Some(SESSION.into()));
    h.run(Duration::from_secs(20)).await;
    h.hub.reset_follow();
    let again = h.run(Duration::from_secs(4)).await;
    assert_eq!(session_errors(&again).len(), 1, "si sigue fallando, el reintento vuelve a avisar: {again:?}");
    *h.fake.snapshot_error.lock().unwrap() = None;
    h.run(Duration::from_millis(10)).await;
    h.hub.reset_follow();
    let ok = h.run(Duration::from_millis(100)).await;
    assert!(!deltas(&ok).is_empty(), "reintentar no espera al retroceso: {ok:?}");
}

fn service_phases(msgs: &[SyncMsg]) -> Vec<(ServicePhase, Option<u32>)> {
    msgs.iter().filter_map(|m| if let SyncMsg::Service(n) = m { Some((n.phase, n.busy)) } else { None }).collect()
}

fn drain_features() -> Vec<&'static str> {
    let mut features = all_features();
    features.push("drain_v1");
    features
}

#[tokio::test(start_paused = true)]
async fn el_reinicio_gracioso_se_propaga_como_drenaje_reinicio_y_actualizado() {
    let mut h = harness(&drain_features());
    assert!(service_phases(&h.run(Duration::from_secs(5)).await).is_empty(), "en reposo no se avisa");
    *h.fake.drain.lock().unwrap() = Some(2);
    let draining = h.run(Duration::from_secs(3)).await;
    assert_eq!(service_phases(&draining), [(ServicePhase::Draining, Some(2))]);
    *h.fake.drain.lock().unwrap() = Some(1);
    assert_eq!(service_phases(&h.run(Duration::from_secs(3)).await), [(ServicePhase::Draining, Some(1))]);
    h.fake.status_down.store(true, Ordering::Relaxed);
    assert_eq!(service_phases(&h.run(Duration::from_secs(3)).await), [(ServicePhase::Restarting, None)]);
    h.fake.status_down.store(false, Ordering::Relaxed);
    *h.fake.drain.lock().unwrap() = None;
    h.fake.restart();
    assert_eq!(service_phases(&h.run(Duration::from_secs(3)).await), [(ServicePhase::Updated, None)]);
    assert_eq!(service_phases(&h.run(Duration::from_secs(10)).await), [(ServicePhase::Normal, None)], "el aviso se apaga solo");
}

#[tokio::test(start_paused = true)]
async fn tras_una_caida_el_aviso_cuenta_las_sesiones_interrumpidas_en_vez_de_prometer_reanudar() {
    let mut h = harness(&drain_features());
    h.run(Duration::from_secs(5)).await;
    *h.fake.start.lock().unwrap() = Some(("after_crash", 2));
    h.fake.restart();
    let notices: Vec<_> = h.run(Duration::from_secs(3)).await.into_iter().filter_map(|m| if let SyncMsg::Service(n) = m { Some(n) } else { None }).collect();
    assert_eq!(notices.len(), 1, "{notices:?}");
    assert_eq!((notices[0].phase, notices[0].interrupted), (ServicePhase::Recovered, Some(2)));
}

fn healths(msgs: &[SyncMsg]) -> Vec<ServiceHealth> {
    msgs.iter().filter_map(|m| if let SyncMsg::Health(h) = m { Some(*h) } else { None }).collect()
}

#[tokio::test(start_paused = true)]
async fn la_salud_del_servicio_se_avisa_solo_al_cambiar() {
    let mut h = harness(&drain_features());
    assert!(healths(&h.run(Duration::from_secs(5)).await).is_empty(), "un servicio sano no avisa");
    *h.fake.health.lock().unwrap() = Some(json!({"safe_mode": false, "degraded": true, "persistent_failure": false}));
    let degraded = healths(&h.run(Duration::from_secs(3)).await);
    assert_eq!(degraded, [ServiceHealth { safe_mode: false, degraded: true, persistent_failure: false }]);
    assert!(healths(&h.run(Duration::from_secs(10)).await).is_empty(), "sin cambios no repite");
    *h.fake.health.lock().unwrap() = None;
    assert_eq!(healths(&h.run(Duration::from_secs(3)).await), [ServiceHealth::default()], "al sanar se avisa para quitar el aviso");
}

#[tokio::test(start_paused = true)]
async fn un_servicio_sin_drain_v1_no_se_sondea_ni_avisa() {
    let mut h = harness(&all_features());
    *h.fake.drain.lock().unwrap() = Some(3);
    h.fake.restart();
    let msgs = h.run(Duration::from_secs(20)).await;
    assert!(service_phases(&msgs).is_empty(), "{msgs:?}");
    assert!(h.fake.calls_of("status").is_empty(), "sin la característica no se sondea");
}

#[test]
fn el_reintento_del_watch_crece_con_jitter_y_respeta_retry_after_y_too_large() {
    let tuning = Tuning::default();
    let transient = CallError::OutcomeUnknown { message: "cae".into() };
    let pauses: Vec<_> = (1..=6).map(|n| watch_backoff(&tuning, n, &transient, 0.5)).collect();
    assert_eq!(pauses[0], tuning.error_pause);
    assert!(pauses.windows(2).all(|w| w[1] >= w[0]), "creciente: {pauses:?}");
    assert_eq!(*pauses.last().unwrap(), tuning.error_pause_max, "acotado en error_pause_max");
    assert!(watch_backoff(&tuning, 1, &transient, 0.0) < watch_backoff(&tuning, 1, &transient, 0.99), "el jitter desplaza la espera");
    assert!(watch_backoff(&tuning, 30, &transient, 0.99) <= tuning.error_pause_max);
    let busy = CallError::Protocol { code: agent_team_protocol::ErrorCode::Unavailable, message: "saturado".into(), retry_after_ms: Some(5000) };
    assert_eq!(watch_backoff(&tuning, 1, &busy, 0.5), Duration::from_secs(5));
    let big = CallError::Protocol { code: agent_team_protocol::ErrorCode::TooLarge, message: "grande".into(), retry_after_ms: None };
    assert_eq!(watch_backoff(&tuning, 1, &big, 0.5), tuning.error_pause_max);
}

#[tokio::test(start_paused = true)]
async fn el_resync_pide_la_forma_liviana() {
    let mut h = harness(&all_features());
    h.run(Duration::from_secs(2)).await;
    let first = h.fake.calls_of("sessions_watch");
    assert_eq!(first[0].0["light"], json!(true), "el escritorio pide solo summary e interactions");
    assert!(first[0].0.get("cursor").is_none());
}
