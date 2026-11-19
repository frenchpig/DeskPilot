//! Supervisor del enlace: mantiene una conexión viva, reconecta con backoff exponencial y
//! publica el estado (`Connected`, `Reconnecting`, `Down`).
//!
//! Regla de reintentos: una llamada en vuelo cuando cae la conexión termina en `OutcomeUnknown`
//! y no se repite. Solo `call_idempotent` (órdenes de sesión con `request_id` y deduplicación
//! durable en el servicio) espera a la reconexión y reenvía la misma petición.

use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use serde_json::Value;
use tokio::sync::{Notify, watch};
use tokio::time::Instant;

use super::{Connection, LinkState, Transport, is_suspend_close};
use crate::error::CallError;
use crate::perf::Perf;

/// Backoff exponencial acotado con jitter.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Backoff {
    pub initial: Duration,
    pub max: Duration,
    /// Fracción de variación aleatoria (0,2 = ±20 %).
    pub jitter: f64,
}

impl Default for Backoff {
    fn default() -> Self {
        Self { initial: Duration::from_millis(250), max: Duration::from_secs(5), jitter: 0.2 }
    }
}

impl Backoff {
    /// Espera previa al intento `attempt` (1 = primer reintento).
    ///
    /// @param attempt número de fallos consecutivos; 0 cuenta como 1.
    /// @param unit número en [0, 1) que desplaza el jitter; 0,5 no lo altera.
    pub fn delay(&self, attempt: u32, unit: f64) -> Duration {
        let exponent = attempt.saturating_sub(1).min(16);
        let base = self.initial.saturating_mul(1u32 << exponent).min(self.max);
        let factor = 1.0 + self.jitter * (2.0 * unit.clamp(0.0, 1.0) - 1.0);
        base.mul_f64(factor.max(0.0))
    }
}

/// Parámetros del supervisor, ajustables en las pruebas.
#[derive(Debug, Clone)]
pub struct SupervisorConfig {
    pub backoff: Backoff,
    /// Fallos consecutivos tras los cuales el estado pasa de `Reconnecting` a `Down`.
    pub down_after: u32,
    /// Una conexión que dura menos que esto no reinicia el contador de fallos.
    pub stable_after: Duration,
    /// Intentos totales de `call_idempotent`.
    pub idempotent_attempts: u32,
    /// Plazo total de `call_idempotent`, incluida la espera de reconexión.
    pub idempotent_deadline: Duration,
}

impl Default for SupervisorConfig {
    fn default() -> Self {
        Self {
            backoff: Backoff::default(),
            down_after: 5,
            stable_after: Duration::from_secs(2),
            idempotent_attempts: 5,
            idempotent_deadline: Duration::from_secs(30),
        }
    }
}

struct Inner {
    transport: std::sync::Mutex<Arc<dyn Transport>>,
    conn: watch::Sender<Option<Arc<dyn Connection>>>,
    state: watch::Sender<LinkState>,
    cfg: SupervisorConfig,
    shutdown: watch::Sender<bool>,
    kick: Notify,
    seed: AtomicU64,
    perf: Arc<Perf>,
}

impl Inner {
    fn current_transport(&self) -> Arc<dyn Transport> {
        self.transport.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
}

/// Enlace supervisado con el servicio; clonar es barato.
#[derive(Clone)]
pub struct Supervisor {
    inner: Arc<Inner>,
}

impl Supervisor {
    /// Arranca el bucle de conexión en `runtime`.
    pub fn start(transport: Arc<dyn Transport>, cfg: SupervisorConfig, perf: Arc<Perf>, runtime: &tokio::runtime::Handle) -> Self {
        let (conn, _) = watch::channel(None);
        let (state, _) = watch::channel(LinkState::Reconnecting { attempt: 0, retry_in_ms: 0, reason: "iniciando".into() });
        let (shutdown, _) = watch::channel(false);
        let seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0x9E37_79B9, |d| d.as_nanos() as u64) | 1;
        let inner = Arc::new(Inner { transport: std::sync::Mutex::new(transport), conn, state, cfg, shutdown, kick: Notify::new(), seed: AtomicU64::new(seed), perf });
        runtime.spawn(run(inner.clone()));
        Self { inner }
    }

    /// Estado actual y suscripción a sus cambios.
    pub fn state(&self) -> watch::Receiver<LinkState> {
        self.inner.state.subscribe()
    }

    pub fn current_state(&self) -> LinkState {
        self.inner.state.borrow().clone()
    }

    /// Conexión viva en este instante, si existe.
    pub fn connection(&self) -> Option<Arc<dyn Connection>> {
        self.inner.conn.borrow().clone()
    }

    /// Etiqueta del transporte (para mensajes y diagnósticos).
    pub fn label(&self) -> String {
        self.inner.current_transport().label()
    }

    /// Sustituye el transporte (cambio de distro o de ruta) y reconecta enseguida.
    pub fn set_transport(&self, transport: Arc<dyn Transport>) {
        *self.inner.transport.lock().unwrap_or_else(|e| e.into_inner()) = transport;
        if let Some(conn) = self.connection() {
            conn.close("cambió el transporte");
        }
        self.inner.kick.notify_one();
    }

    /// Reinicia el servicio por la fuerza con el transporte actual y reconecta enseguida.
    ///
    /// @param term_grace espera tras SIGTERM antes de SIGKILL.
    /// @throws `Unavailable` si el transporte no puede hacerlo o el reinicio falla.
    pub async fn force_restart(&self, term_grace: Duration) -> Result<(), CallError> {
        let result = self.inner.current_transport().force_restart(term_grace).await;
        self.reconnect_now();
        result
    }

    /// Salta la espera del backoff y reintenta ya (botón «reintentar»).
    pub fn reconnect_now(&self) {
        self.inner.kick.notify_one();
    }

    /// Detiene el bucle y cierra la conexión actual. No toca el servicio.
    pub fn shutdown(&self) {
        let _ = self.inner.shutdown.send(true);
        if let Some(conn) = self.connection() {
            conn.close("cierre de la aplicación");
        }
    }

    /// Espera hasta `max` a que haya una conexión viva.
    pub async fn wait_connected(&self, max: Duration) -> Option<Arc<dyn Connection>> {
        let mut rx = self.inner.conn.subscribe();
        let wait = async {
            loop {
                if let Some(conn) = rx.borrow_and_update().clone().filter(|c| !c.is_closed()) {
                    return Some(conn);
                }
                if rx.changed().await.is_err() {
                    return None;
                }
            }
        };
        tokio::time::timeout(max, wait).await.ok().flatten()
    }

    /// Llamada única sobre la conexión actual, sin reintentos.
    ///
    /// @throws `Unavailable` (con `retry_after_ms`) si no hay conexión; `OutcomeUnknown` si cae durante la llamada.
    pub async fn call(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, CallError> {
        let Some(conn) = self.connection().filter(|c| !c.is_closed()) else {
            return Err(self.offline_error());
        };
        let started = Instant::now();
        let result = conn.call(method, params, timeout).await;
        self.inner.perf.record(method, started.elapsed());
        result
    }

    /// Llamada que sobrevive a cortes: espera la reconexión y reenvía la misma petición.
    ///
    /// Solo es válida para peticiones con deduplicación durable en el servicio (`session_command`
    /// con su `request_id`). Reintenta ante `Unavailable`, `OutcomeUnknown` y rechazos
    /// `unavailable` del servicio; cualquier otro error se devuelve tal cual.
    pub async fn call_idempotent(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, CallError> {
        let cfg = &self.inner.cfg;
        let deadline = Instant::now() + cfg.idempotent_deadline;
        let mut attempt = 0u32;
        loop {
            attempt += 1;
            let remaining = deadline.saturating_duration_since(Instant::now());
            let outcome = match self.wait_connected(remaining).await {
                Some(_) => self.call(method, params.clone(), timeout.min(remaining.max(Duration::from_millis(1)))).await,
                None => Err(self.offline_error()),
            };
            let error = match outcome {
                Ok(value) => return Ok(value),
                Err(error) => error,
            };
            let retryable = matches!(error, CallError::Unavailable { .. } | CallError::OutcomeUnknown { .. })
                || matches!(&error, CallError::Protocol { code: agent_team_protocol::ErrorCode::Unavailable, .. });
            if !retryable || attempt >= cfg.idempotent_attempts || Instant::now() >= deadline {
                return Err(error);
            }
            let pause = error.retry_after_ms().map_or_else(|| cfg.backoff.delay(attempt, self.next_unit()), Duration::from_millis);
            tokio::time::sleep(pause.min(deadline.saturating_duration_since(Instant::now()))).await;
        }
    }

    fn offline_error(&self) -> CallError {
        let retry_after_ms = match &*self.inner.state.borrow() {
            LinkState::Reconnecting { retry_in_ms, .. } => Some((*retry_in_ms).max(1)),
            LinkState::Down { .. } => Some(self.inner.cfg.backoff.max.as_millis() as u64),
            LinkState::Connected { .. } => None,
        };
        CallError::Unavailable { message: "sin conexión con el servicio".into(), retry_after_ms }
    }

    fn next_unit(&self) -> f64 {
        next_unit(&self.inner.seed)
    }
}

/// Generador xorshift64 compartido; devuelve un número en [0, 1).
fn next_unit(seed: &AtomicU64) -> f64 {
    let mut x = seed.load(Ordering::Relaxed);
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    seed.store(x, Ordering::Relaxed);
    (x >> 11) as f64 / (1u64 << 53) as f64
}

async fn run(inner: Arc<Inner>) {
    let mut shutdown = inner.shutdown.subscribe();
    let mut attempt = 0u32;
    loop {
        if *shutdown.borrow() {
            return;
        }
        let transport = inner.current_transport();
        transport.prepare_connect(attempt).await;
        let reason = match transport.connect().await {
            Ok(conn) => {
                let connected_at = Instant::now();
                let info = conn.info().clone();
                inner.conn.send_replace(Some(conn.clone()));
                inner.state.send_replace(LinkState::Connected { missing: info.missing(), info });
                let reason = tokio::select! {
                    reason = conn.closed() => reason,
                    _ = shutdown.changed() => {
                        conn.close("cierre de la aplicación");
                        inner.conn.send_replace(None);
                        return;
                    }
                };
                inner.conn.send_replace(None);
                if connected_at.elapsed() >= inner.cfg.stable_after {
                    attempt = 0;
                }
                reason
            }
            Err(error) => error.to_string(),
        };
        if is_suspend_close(&reason) {
            // El equipo estuvo suspendido: no es una caída del servicio. Se reconecta ya, sin contar el intento.
            attempt = 0;
            inner.state.send_replace(LinkState::Reconnecting { attempt, retry_in_ms: 0, reason });
            continue;
        }
        attempt += 1;
        let delay = inner.cfg.backoff.delay(attempt, next_unit(&inner.seed));
        let retry_in_ms = delay.as_millis() as u64;
        let state = if attempt >= inner.cfg.down_after {
            LinkState::Down { attempt, reason }
        } else {
            LinkState::Reconnecting { attempt, retry_in_ms, reason }
        };
        inner.state.send_replace(state);
        tokio::select! {
            () = tokio::time::sleep(delay) => {}
            () = inner.kick.notified() => { attempt = 0; }
            _ = shutdown.changed() => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_backoff_crece_de_250ms_a_5s_con_jitter_acotado() {
        let backoff = Backoff::default();
        let secs: Vec<f64> = (1..=8).map(|n| backoff.delay(n, 0.5).as_secs_f64()).collect();
        assert_eq!(secs, vec![0.25, 0.5, 1.0, 2.0, 4.0, 5.0, 5.0, 5.0]);
        assert!(backoff.delay(3, 0.0) >= Duration::from_millis(800));
        assert!(backoff.delay(3, 0.999) <= Duration::from_millis(1200));
        assert_eq!(backoff.delay(0, 0.5), backoff.delay(1, 0.5));
        assert!(backoff.delay(u32::MAX, 1.0) <= Duration::from_millis(6000));
    }

    /// Transporte que nunca conecta y anota las caídas seguidas que se le informan.
    #[derive(Default)]
    struct Recorder {
        drops: std::sync::Mutex<Vec<u32>>,
    }

    impl Transport for Recorder {
        fn label(&self) -> String {
            "recorder".into()
        }

        fn connect(&self) -> super::super::BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
            Box::pin(async { Err(CallError::unavailable("sin servicio")) })
        }

        fn prepare_connect(&self, consecutive_drops: u32) -> super::super::BoxFuture<'_, ()> {
            Box::pin(async move { self.drops.lock().unwrap().push(consecutive_drops) })
        }
    }

    #[tokio::test(start_paused = true)]
    async fn el_supervisor_informa_las_caidas_seguidas_antes_de_cada_intento() {
        let transport = Arc::new(Recorder::default());
        let _link = Supervisor::start(transport.clone(), SupervisorConfig::default(), Arc::new(Perf::default()), &tokio::runtime::Handle::current());
        tokio::time::sleep(Duration::from_secs(10)).await;
        let seen = transport.drops.lock().unwrap().clone();
        assert_eq!(seen[..3], [0, 1, 2], "{seen:?}");
    }

    #[test]
    fn el_generador_de_jitter_queda_en_el_rango() {
        let seed = AtomicU64::new(12345);
        for _ in 0..1000 {
            let unit = next_unit(&seed);
            assert!((0.0..1.0).contains(&unit));
        }
    }
}
