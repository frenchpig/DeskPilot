//! Salvaguardas del servicio: métricas de carga, modo degradado y reintentos con espera creciente.
//!
//! El servicio atiende peticiones y persiste en un único hilo; si `sessions.json` crece o un cliente
//! reintenta sin pausa, todo se frena. Este módulo mide (duración de guardado, tamaño del archivo,
//! RSS, resyncs por minuto), decide cuándo entrar en modo degradado y evita que un fallo de
//! entrada/salida mate el servicio.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

/// Guardado más lento que esto se registra en el log.
pub const PERSIST_LOG_THRESHOLD: Duration = Duration::from_millis(500);
/// Guardado más lento que esto cuenta como «lento» para el vigilante.
pub const PERSIST_SLOW: Duration = Duration::from_secs(1);
/// Guardados lentos seguidos que se consideran una situación sostenida.
pub const PERSIST_SLOW_STREAK: u32 = 3;
/// RSS a partir del cual el vigilante entra en modo degradado.
pub const WATCHDOG_RSS_BYTES: u64 = 1536 * 1024 * 1024;
/// Ventana en la que se cuentan los resyncs completos de `sessions_watch`.
pub const RESYNC_WINDOW: Duration = Duration::from_secs(30);
/// Resyncs tolerados dentro de `RESYNC_WINDOW`; el siguiente se rechaza y activa el modo degradado.
pub const RESYNC_MAX_IN_WINDOW: usize = 5;
/// Espera que se indica a un resync rechazado en modo degradado.
pub const DEGRADED_RETRY_AFTER_MS: u64 = 5_000;
/// Factor que alarga el intervalo de guardado en modo degradado.
pub const DEGRADED_PERSIST_FACTOR: u32 = 4;
/// Tiempo mínimo en modo degradado antes de volver a la normalidad si ya no hay síntomas.
pub const DEGRADED_MIN_HOLD: Duration = Duration::from_secs(60);
/// Separación mínima entre dos revisiones del vigilante (lee `/proc`).
pub const POLL_EVERY: Duration = Duration::from_secs(5);
/// Periodo de las líneas de métricas del log.
pub const METRICS_INTERVAL: Duration = Duration::from_secs(60);
/// Tamaño blando de `sessions.json`: por encima se avisa en el log.
pub const SESSIONS_SOFT_CAP_BYTES: u64 = 8 * 1024 * 1024;
/// Separación mínima entre dos avisos de tamaño del archivo.
pub const SOFT_CAP_WARN_EVERY: Duration = Duration::from_secs(300);
/// Primera espera tras un fallo de tick o de guardado.
pub const RETRY_BASE: Duration = Duration::from_millis(500);
/// Espera máxima entre reintentos tras fallos seguidos.
pub const RETRY_MAX: Duration = Duration::from_secs(30);
/// Fallos seguidos a partir de los cuales el fallo se declara persistente (aviso visible).
pub const PERSISTENT_FAILURES: u32 = 5;

/// Estado de las métricas y del modo degradado.
pub struct Guard {
    resyncs: VecDeque<Instant>,
    slow_streak: u32,
    degraded_since: Option<Instant>,
    last_metrics: Instant,
    last_soft_warn: Option<Instant>,
    sessions_bytes: u64,
    last_persist: Duration,
    resyncs_since_metrics: u32,
    last_rss: Option<u64>,
    last_poll: Option<Instant>,
}

impl Guard {
    /// Crea el vigilante sin síntomas.
    pub fn new(now: Instant) -> Self {
        Self {
            resyncs: VecDeque::new(), slow_streak: 0, degraded_since: None, last_metrics: now,
            last_soft_warn: None, sessions_bytes: 0, last_persist: Duration::ZERO, resyncs_since_metrics: 0, last_rss: None, last_poll: None,
        }
    }

    /// El servicio está en modo degradado (guardado espaciado y resyncs rechazados).
    pub fn degraded(&self) -> bool {
        self.degraded_since.is_some()
    }

    /// Último RSS leído, en bytes.
    pub fn rss(&self) -> Option<u64> {
        self.last_rss
    }

    /// Intervalo de guardado vigente: el base, multiplicado en modo degradado.
    pub fn persist_interval(&self, base: Duration) -> Duration {
        if self.degraded() { base * DEGRADED_PERSIST_FACTOR } else { base }
    }

    fn enter_degraded(&mut self, now: Instant, reason: &str) {
        if self.degraded_since.is_none() {
            self.degraded_since = Some(now);
            crate::lifecycle::log(None, "degraded_mode_on", format_args!("reason={reason}"));
        }
    }

    /// Anota un resync completo de `sessions_watch` y decide si se atiende.
    ///
    /// El resync `light` (solo resúmenes) es barato y es lo que necesita un escritorio al reconectar: se
    /// atiende siempre, también en modo degradado, y no cuenta para degradar. Solo se limita el completo.
    ///
    /// @param light el cliente pidió la forma ligera.
    /// @returns `Err(retry_after_ms)` si hay que rechazarlo (modo degradado o exceso de resyncs completos).
    pub fn note_resync(&mut self, now: Instant, light: bool) -> Result<(), u64> {
        self.resyncs_since_metrics += 1;
        if light { return Ok(()); }
        while self.resyncs.front().is_some_and(|at| now.duration_since(*at) > RESYNC_WINDOW) {
            self.resyncs.pop_front();
        }
        if self.degraded() {
            return Err(DEGRADED_RETRY_AFTER_MS);
        }
        self.resyncs.push_back(now);
        if self.resyncs.len() > RESYNC_MAX_IN_WINDOW {
            self.enter_degraded(now, "resyncs");
            return Err(DEGRADED_RETRY_AFTER_MS);
        }
        Ok(())
    }

    /// Anota un guardado de `sessions.json`: duración, tamaño y avisos de lentitud o de tamaño.
    pub fn note_persist(&mut self, now: Instant, took: Duration, bytes: u64) {
        self.sessions_bytes = bytes;
        self.last_persist = took;
        if took > PERSIST_LOG_THRESHOLD {
            crate::lifecycle::log(None, "persist_slow", format_args!("ms={} bytes={bytes}", took.as_millis()));
        }
        self.slow_streak = if took > PERSIST_SLOW { self.slow_streak + 1 } else { 0 };
        if self.slow_streak >= PERSIST_SLOW_STREAK {
            self.enter_degraded(now, "persist_slow");
        }
        let warned_recently = self.last_soft_warn.is_some_and(|at| now.duration_since(at) < SOFT_CAP_WARN_EVERY);
        if bytes > SESSIONS_SOFT_CAP_BYTES && !warned_recently {
            self.last_soft_warn = Some(now);
            crate::lifecycle::log(None, "sessions_json_large", format_args!("bytes={bytes} soft_cap={SESSIONS_SOFT_CAP_BYTES}"));
        }
    }

    /// Revisión periódica (a lo sumo cada `POLL_EVERY`): línea de métricas, umbral de RSS y salida
    /// del modo degradado.
    ///
    /// @param read_rss lectura de la memoria residente; solo se invoca cuando toca revisar.
    pub fn poll(&mut self, now: Instant, read_rss: impl FnOnce() -> Option<u64>) {
        if self.last_poll.is_some_and(|at| now.duration_since(at) < POLL_EVERY) { return; }
        self.last_poll = Some(now);
        let rss = read_rss();
        self.last_rss = rss;
        if rss.is_some_and(|bytes| bytes > WATCHDOG_RSS_BYTES) {
            self.enter_degraded(now, "rss");
        }
        if let Some(since) = self.degraded_since {
            let calm = rss.is_none_or(|bytes| bytes <= WATCHDOG_RSS_BYTES)
                && self.slow_streak < PERSIST_SLOW_STREAK
                && self.resyncs.iter().filter(|at| now.duration_since(**at) <= RESYNC_WINDOW).count() <= RESYNC_MAX_IN_WINDOW;
            if calm && now.duration_since(since) >= DEGRADED_MIN_HOLD {
                self.degraded_since = None;
                crate::lifecycle::log(None, "degraded_mode_off", "");
            }
        }
        let elapsed = now.duration_since(self.last_metrics);
        if elapsed >= METRICS_INTERVAL {
            let per_minute = (f64::from(self.resyncs_since_metrics) * 60.0 / elapsed.as_secs_f64().max(1.0)).round() as u32;
            crate::lifecycle::log(None, "metrics", format_args!(
                "rss_bytes={} sessions_json_bytes={} last_persist_ms={} resyncs_per_min={per_minute} degraded={}",
                rss.unwrap_or(0), self.sessions_bytes, self.last_persist.as_millis(), self.degraded()
            ));
            self.last_metrics = now;
            self.resyncs_since_metrics = 0;
        }
    }
}

/// Memoria residente del proceso, en bytes, leída de `/proc/self/statm`.
///
/// @returns `None` si no hay `/proc` o su contenido no se entiende.
pub fn rss_bytes() -> Option<u64> {
    let text = std::fs::read_to_string("/proc/self/statm").ok()?;
    parse_statm_rss(&text, page_size())
}

/// Segundos de página del sistema; 4096 si no se puede consultar.
fn page_size() -> u64 {
    // SAFETY: `sysconf` no tiene precondiciones.
    let size = unsafe { libc::sysconf(libc::_SC_PAGESIZE) };
    u64::try_from(size).ok().filter(|size| *size > 0).unwrap_or(4096)
}

/// Extrae el RSS (segunda columna, en páginas) de un `statm` y lo pasa a bytes.
fn parse_statm_rss(text: &str, page: u64) -> Option<u64> {
    text.split_whitespace().nth(1)?.parse::<u64>().ok()?.checked_mul(page)
}

/// Puerta de reintento con espera exponencial para operaciones que pueden fallar por E/S.
pub struct RetryGate {
    failures: u32,
    retry_at: Option<Instant>,
    max: Duration,
}

impl RetryGate {
    /// Crea la puerta; `max` acota la espera entre reintentos.
    pub fn new(max: Duration) -> Self {
        Self { failures: 0, retry_at: None, max }
    }

    /// Hay que intentar la operación ahora (no estamos en una espera).
    pub fn ready(&self, now: Instant) -> bool {
        self.retry_at.is_none_or(|at| now >= at)
    }

    /// Fallos seguidos hasta ahora.
    pub fn failures(&self) -> u32 {
        self.failures
    }

    /// El fallo se ha vuelto persistente: toca avisar a la persona.
    pub fn persistent(&self) -> bool {
        self.failures >= PERSISTENT_FAILURES
    }

    /// La operación salió bien: se reinicia la cuenta.
    pub fn succeeded(&mut self) {
        if self.failures > 0 {
            crate::lifecycle::log(None, "retry_recovered", format_args!("after_failures={}", self.failures));
        }
        self.failures = 0;
        self.retry_at = None;
    }

    /// La operación falló: se registra, se cuenta y se programa el siguiente intento.
    ///
    /// @param what nombre corto de la operación para el log.
    /// @param error causa.
    pub fn failed(&mut self, now: Instant, what: &str, error: impl std::fmt::Display) {
        self.failures = self.failures.saturating_add(1);
        let wait = backoff(self.failures, self.max);
        self.retry_at = Some(now + wait);
        let event = if self.persistent() { "failure_persistent" } else { "failure" };
        crate::lifecycle::log(None, event, format_args!("op={what} consecutive={} retry_in_ms={} error={error}", self.failures, wait.as_millis()));
    }
}

/// Espera tras el fallo número `failures` (1 = primero): `RETRY_BASE` doblada cada vez hasta `max`.
pub fn backoff(failures: u32, max: Duration) -> Duration {
    let doubled = RETRY_BASE.saturating_mul(1u32.checked_shl(failures.saturating_sub(1).min(16)).unwrap_or(u32::MAX));
    doubled.min(max)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_backoff_doubles_and_is_capped() {
        assert_eq!(backoff(1, RETRY_MAX), RETRY_BASE);
        assert_eq!(backoff(2, RETRY_MAX), RETRY_BASE * 2);
        assert_eq!(backoff(3, RETRY_MAX), RETRY_BASE * 4);
        assert_eq!(backoff(40, RETRY_MAX), RETRY_MAX);
    }

    #[test]
    fn the_retry_gate_waits_counts_and_resets() {
        let t0 = Instant::now();
        let mut gate = RetryGate::new(RETRY_MAX);
        assert!(gate.ready(t0));
        gate.failed(t0, "tick", "disco lleno");
        assert!(!gate.ready(t0));
        assert!(gate.ready(t0 + RETRY_BASE));
        for _ in 0..PERSISTENT_FAILURES { gate.failed(t0, "tick", "disco lleno"); }
        assert!(gate.persistent());
        gate.succeeded();
        assert!(gate.ready(t0) && gate.failures() == 0 && !gate.persistent());
    }

    #[test]
    fn too_many_resyncs_degrade_and_reject_until_calm() {
        let t0 = Instant::now();
        let mut guard = Guard::new(t0);
        for _ in 0..RESYNC_MAX_IN_WINDOW { assert!(guard.note_resync(t0, false).is_ok()); }
        assert_eq!(guard.note_resync(t0, false), Err(DEGRADED_RETRY_AFTER_MS));
        assert!(guard.degraded());
        assert!(guard.note_resync(t0, true).is_ok(), "el resync ligero se atiende también en modo degradado");
        assert_eq!(guard.persist_interval(Duration::from_secs(3)), Duration::from_secs(12));
        guard.poll(t0 + Duration::from_secs(10), || Some(1));
        assert!(guard.degraded(), "no sale antes del plazo mínimo");
        guard.poll(t0 + DEGRADED_MIN_HOLD + RESYNC_WINDOW, || Some(1));
        assert!(!guard.degraded());
        assert!(guard.note_resync(t0 + DEGRADED_MIN_HOLD + RESYNC_WINDOW, false).is_ok());
    }

    #[test]
    fn light_resyncs_never_degrade_the_service() {
        let t0 = Instant::now();
        let mut guard = Guard::new(t0);
        for _ in 0..RESYNC_MAX_IN_WINDOW * 3 { assert!(guard.note_resync(t0, true).is_ok()); }
        assert!(!guard.degraded());
    }

    #[test]
    fn sustained_slow_persists_and_high_rss_degrade() {
        let t0 = Instant::now();
        let mut guard = Guard::new(t0);
        guard.note_persist(t0, PERSIST_SLOW * 2, 1);
        guard.note_persist(t0, Duration::from_millis(10), 1);
        guard.note_persist(t0, PERSIST_SLOW * 2, 1);
        assert!(!guard.degraded(), "una escritura rápida corta la racha");
        for _ in 0..PERSIST_SLOW_STREAK { guard.note_persist(t0, PERSIST_SLOW * 2, 1); }
        assert!(guard.degraded());
        let mut guard = Guard::new(t0);
        guard.poll(t0, || Some(WATCHDOG_RSS_BYTES + 1));
        assert!(guard.degraded());
    }

    #[test]
    fn statm_is_parsed_to_bytes() {
        assert_eq!(parse_statm_rss("100 25 3 0 0 10 0", 4096), Some(25 * 4096));
        assert_eq!(parse_statm_rss("", 4096), None);
        assert!(rss_bytes().is_some_and(|bytes| bytes > 0));
    }
}
