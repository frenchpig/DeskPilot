//! Medición propia: memoria del proceso, latencia del puente y contadores de sincronización.
//!
//! `perf_dump` alimenta el presupuesto del plan (`status` ≤15 ms y delta ≤30 ms p95 en el puente).

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Muestras que se conservan por categoría de latencia.
const RING_SAMPLES: usize = 512;

/// Categoría de latencia de un método del servicio.
pub fn latency_kind(method: &str) -> &'static str {
    match method {
        "status" => "status",
        "sessions_snapshot" => "delta",
        "sessions_watch" | "mission_board" | "mission_watch" => "wait",
        _ => "other",
    }
}

/// Estadísticas de una categoría, en microsegundos.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct LatencyStats {
    pub count: u64,
    pub p50_us: u64,
    pub p95_us: u64,
    pub max_us: u64,
}

#[derive(Default)]
struct Ring {
    samples: VecDeque<u64>,
    total: u64,
}

/// Contadores y latencias compartidos por todo el núcleo.
pub struct Perf {
    started: Instant,
    rings: Mutex<HashMap<&'static str, Ring>>,
    counters: Mutex<HashMap<&'static str, u64>>,
}

impl Default for Perf {
    fn default() -> Self {
        Self { started: Instant::now(), rings: Mutex::default(), counters: Mutex::default() }
    }
}

/// Volcado completo que devuelve el comando `perf_dump`.
#[derive(Debug, Clone, Serialize, Deserialize, TS)]
pub struct PerfDump {
    pub uptime_ms: u64,
    /// Conjunto de trabajo del proceso (RSS en Linux).
    pub rss_bytes: Option<u64>,
    /// Memoria privada confirmada (Windows) o `VmData` (Linux).
    pub private_bytes: Option<u64>,
    pub latency: HashMap<String, LatencyStats>,
    pub counters: HashMap<String, u64>,
}

impl Perf {
    /// Registra la duración de una llamada en su categoría.
    pub fn record(&self, method: &str, elapsed: Duration) {
        let micros = u64::try_from(elapsed.as_micros()).unwrap_or(u64::MAX);
        let mut rings = self.rings.lock().unwrap_or_else(|e| e.into_inner());
        let ring = rings.entry(latency_kind(method)).or_default();
        if ring.samples.len() == RING_SAMPLES {
            ring.samples.pop_front();
        }
        ring.samples.push_back(micros);
        ring.total += 1;
    }

    /// Suma `n` a un contador con nombre.
    pub fn add(&self, name: &'static str, n: u64) {
        *self.counters.lock().unwrap_or_else(|e| e.into_inner()).entry(name).or_default() += n;
    }

    pub fn counter(&self, name: &'static str) -> u64 {
        self.counters.lock().unwrap_or_else(|e| e.into_inner()).get(name).copied().unwrap_or(0)
    }

    pub fn latency(&self, kind: &str) -> LatencyStats {
        let rings = self.rings.lock().unwrap_or_else(|e| e.into_inner());
        rings.get(kind).map(stats_of).unwrap_or_default()
    }

    pub fn dump(&self) -> PerfDump {
        let (rss_bytes, private_bytes) = process_memory();
        let latency = self.rings.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|(k, r)| ((*k).to_owned(), stats_of(r))).collect();
        let counters = self.counters.lock().unwrap_or_else(|e| e.into_inner()).iter().map(|(k, v)| ((*k).to_owned(), *v)).collect();
        PerfDump { uptime_ms: u64::try_from(self.started.elapsed().as_millis()).unwrap_or(u64::MAX), rss_bytes, private_bytes, latency, counters }
    }
}

fn stats_of(ring: &Ring) -> LatencyStats {
    let mut sorted: Vec<u64> = ring.samples.iter().copied().collect();
    sorted.sort_unstable();
    LatencyStats { count: ring.total, p50_us: percentile(&sorted, 50), p95_us: percentile(&sorted, 95), max_us: sorted.last().copied().unwrap_or(0) }
}

/// Percentil por rango más cercano de una lista ordenada (0 si está vacía).
pub fn percentile(sorted: &[u64], pct: usize) -> u64 {
    if sorted.is_empty() {
        return 0;
    }
    let rank = (pct * sorted.len()).div_ceil(100).clamp(1, sorted.len());
    sorted[rank - 1]
}

/// Memoria del propio proceso: `(conjunto de trabajo, memoria privada)`.
#[cfg(target_os = "linux")]
pub fn process_memory() -> (Option<u64>, Option<u64>) {
    let status = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    let kib = |key: &str| status.lines().find_map(|l| l.strip_prefix(key)).and_then(|v| v.trim().trim_end_matches("kB").trim().parse::<u64>().ok()).map(|k| k * 1024);
    (kib("VmRSS:"), kib("VmData:"))
}

#[cfg(windows)]
pub fn process_memory() -> (Option<u64>, Option<u64>) {
    use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX};
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    // SAFETY: la estructura se inicializa a cero con su tamaño y el pseudo-handle del proceso actual es siempre válido.
    unsafe {
        let mut counters: PROCESS_MEMORY_COUNTERS_EX = std::mem::zeroed();
        counters.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS_EX>() as u32;
        let ok = K32GetProcessMemoryInfo(GetCurrentProcess(), (&mut counters as *mut PROCESS_MEMORY_COUNTERS_EX).cast(), counters.cb);
        if ok == 0 {
            return (None, None);
        }
        (Some(counters.WorkingSetSize as u64), Some(counters.PrivateUsage as u64))
    }
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn process_memory() -> (Option<u64>, Option<u64>) {
    (None, None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn percentiles_por_rango_mas_cercano() {
        let data: Vec<u64> = (1..=100).collect();
        assert_eq!((percentile(&data, 50), percentile(&data, 95), percentile(&data, 100)), (50, 95, 100));
        assert_eq!(percentile(&[], 95), 0);
        assert_eq!(percentile(&[7], 95), 7);
    }

    #[test]
    fn el_anillo_descarta_lo_antiguo_pero_cuenta_todo() {
        let perf = Perf::default();
        for i in 0..(RING_SAMPLES as u64 + 10) {
            perf.record("status", Duration::from_micros(i));
        }
        perf.record("sessions_snapshot", Duration::from_micros(5));
        let status = perf.latency("status");
        assert_eq!(status.count, RING_SAMPLES as u64 + 10);
        assert_eq!(status.max_us, RING_SAMPLES as u64 + 9);
        assert_eq!(perf.latency("delta").p50_us, 5);
        assert_eq!(perf.latency("nada"), LatencyStats::default());
    }

    #[test]
    fn el_volcado_incluye_memoria_y_contadores() {
        let perf = Perf::default();
        perf.add("sync_msgs", 2);
        perf.add("sync_msgs", 3);
        let dump = perf.dump();
        assert_eq!(dump.counters["sync_msgs"], 5);
        #[cfg(target_os = "linux")]
        assert!(dump.rss_bytes.unwrap() > 0);
    }
}
