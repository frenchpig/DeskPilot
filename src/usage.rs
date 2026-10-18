//! Uso de la cuenta: límites de 5 h y semanal de cada agente, y la última ventana de contexto vista.
//! Es de la cuenta y no de una sesión, así que lo comparten las pestañas del mismo agente y se
//! guarda en `usage.toml` para mostrarlo al abrir la app antes del primer mensaje.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::backend::BackendKind;
use crate::store::{self, StoreError};

/// Archivo TOML con el último uso conocido.
const USAGE_FILE: &str = "usage.toml";
/// Umbrales de uso semanal (%) que disparan un aviso, de menor a mayor.
const WEEK_ALERTS: [f64; 2] = [80.0, 95.0];

/// Una ventana de límite: fracción usada (0-1) y cuándo se reinicia (epoch en segundos).
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Window {
    pub utilization: f64,
    pub resets_at: u64,
}

impl Window {
    /// Porcentaje usado, 0-100.
    pub fn percent(&self) -> f64 {
        (self.utilization * 100.0).clamp(0.0, 100.0)
    }
}

/// Lo que trae un `rate_limit_event` del stream.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct RateLimit {
    pub five_hour: Option<Window>,
    pub seven_day: Option<Window>,
}

/// Últimos límites conocidos de la cuenta de un agente.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Limits {
    pub five_hour: Option<Window>,
    pub seven_day: Option<Window>,
    /// Cuándo llegó el último evento de límites (epoch en segundos); 0 = nunca.
    pub updated_at: u64,
    /// Umbrales semanales ya avisados en esta ejecución (no se guarda).
    #[serde(skip)]
    week_alerted: usize,
    /// `resets_at` de la ventana semanal a la que corresponden esos avisos (no se guarda).
    #[serde(skip)]
    alerted_window: u64,
}

impl Limits {
    /// Incorpora un evento de límites; las ventanas que no trae se conservan.
    ///
    /// @param limit ventanas recibidas.
    /// @param now epoch actual en segundos.
    /// @returns (si cambió algún valor y conviene guardar, aviso si el uso semanal cruzó un umbral nuevo).
    pub fn update(&mut self, limit: RateLimit, now: u64) -> (bool, Option<String>) {
        let (five, week) = (limit.five_hour.or(self.five_hour), limit.seven_day.or(self.seven_day));
        let changed = (five, week) != (self.five_hour, self.seven_day);
        (self.five_hour, self.seven_day) = (five, week);
        self.updated_at = now;
        (changed, self.week_alert())
    }

    /// Aviso único por umbral semanal y ventana.
    fn week_alert(&mut self) -> Option<String> {
        let week = self.seven_day?;
        // Los avisos se rearman solo cuando empieza otra ventana semanal, no por una bajada momentánea.
        if week.resets_at != self.alerted_window {
            self.alerted_window = week.resets_at;
            self.week_alerted = 0;
        }
        let pct = week.percent();
        let crossed = WEEK_ALERTS.iter().filter(|&&t| pct >= t).count();
        if crossed <= self.week_alerted {
            return None;
        }
        self.week_alerted = crossed;
        Some(format!("⚠ uso semanal al {pct:.0} %"))
    }
}

/// Último uso conocido de las cuentas.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AccountUsage {
    pub claude: Limits,
    pub codex: Limits,
    /// Última ventana de contexto informada por Claude; 0 = desconocida.
    pub context_window: u64,
}

impl AccountUsage {
    /// Carga `usage.toml` desde `dir`; si no existe devuelve un uso vacío.
    ///
    /// # Errores
    /// `StoreError::Toml` si el archivo es inválido (se aparta a `.bad`); `StoreError::Io` si falla la E/S.
    pub fn load(dir: &Path) -> Result<Self, StoreError> {
        store::load_toml(&dir.join(USAGE_FILE))
    }

    /// Guarda el uso en `usage.toml` dentro de `dir` (atómico, 0600).
    ///
    /// # Errores
    /// `StoreError::Io` si falla la escritura; `StoreError::Toml` si no se puede serializar.
    pub fn save(&self, dir: &Path) -> Result<(), StoreError> {
        store::save_toml(&dir.join(USAGE_FILE), self)
    }

    /// Límites de la cuenta de un agente; `None` si ese agente no los informa (Cursor).
    pub fn of(&self, kind: BackendKind) -> Option<&Limits> {
        match kind {
            BackendKind::Claude => Some(&self.claude),
            BackendKind::Codex => Some(&self.codex),
            BackendKind::Cursor => None,
        }
    }

    /// Incorpora un evento de límites en la cuenta del agente que lo emitió.
    ///
    /// @param kind agente de la pestaña que recibió el evento.
    /// @param limit ventanas recibidas.
    /// @param now epoch actual en segundos.
    /// @returns igual que `Limits::update`; (false, None) si el agente no lleva límites.
    pub fn update(&mut self, kind: BackendKind, limit: RateLimit, now: u64) -> (bool, Option<String>) {
        match kind {
            BackendKind::Claude => self.claude.update(limit, now),
            BackendKind::Codex => self.codex.update(limit, now),
            BackendKind::Cursor => (false, None),
        }
    }

    /// Registra la ventana de contexto vista en un turno; true si cambió.
    pub fn observe_window(&mut self, window: u64) -> bool {
        if window == 0 || window == self.context_window {
            return false;
        }
        self.context_window = window;
        true
    }

    /// Ventana con la que arranca una sesión nueva: la última vista, o `fallback` si no hay.
    pub fn initial_window(&self, fallback: u64) -> u64 {
        if self.context_window > 0 { self.context_window } else { fallback }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn week(utilization: f64) -> RateLimit {
        week_until(utilization, 10)
    }

    fn week_until(utilization: f64, resets_at: u64) -> RateLimit {
        RateLimit { five_hour: None, seven_day: Some(Window { utilization, resets_at }) }
    }

    #[test]
    fn conserva_ventanas_que_no_llegan() {
        let mut u = Limits::default();
        u.update(RateLimit { five_hour: Some(Window { utilization: 0.3, resets_at: 5 }), seven_day: None }, 1);
        assert!(u.update(week(0.5), 2).0);
        assert!(!u.update(week(0.5), 3).0, "sin cambios no hace falta guardar");
        assert_eq!(u.five_hour.map(|w| w.resets_at), Some(5));
        assert_eq!(u.seven_day.map(|w| w.percent().round()), Some(50.0));
        assert_eq!(u.updated_at, 3);
    }

    #[test]
    fn avisa_una_vez_por_umbral_semanal() {
        let mut u = Limits::default();
        let mut alert = |l, now| u.update(l, now).1.is_some();
        assert!(!alert(week(0.7), 1));
        assert!(alert(week(0.81), 2));
        assert!(!alert(week(0.85), 3), "no repite el mismo umbral");
        assert!(alert(week(0.96), 4));
        assert!(!alert(week(0.94), 5));
        assert!(!alert(week(0.96), 6), "una bajada momentánea no rearma el aviso");
        assert!(!alert(week_until(0.1, 20), 7), "ventana nueva");
        assert!(alert(week_until(0.82, 20), 8), "en la ventana nueva vuelve a avisar");
    }

    #[test]
    fn cada_agente_lleva_su_cuenta() {
        let mut u = AccountUsage::default();
        u.update(BackendKind::Claude, week(0.7), 1);
        u.update(BackendKind::Codex, week(0.2), 2);
        assert!(!u.update(BackendKind::Cursor, week(0.9), 3).0, "Cursor no informa límites");
        let pct = |k| u.of(k).and_then(|l| l.seven_day).map(|w| w.percent().round());
        assert_eq!(pct(BackendKind::Claude), Some(70.0));
        assert_eq!(pct(BackendKind::Codex), Some(20.0));
        assert!(u.of(BackendKind::Cursor).is_none());
    }

    #[test]
    fn ventana_inicial_usa_la_ultima_vista() {
        let mut u = AccountUsage::default();
        assert_eq!(u.initial_window(1_000_000), 1_000_000);
        assert!(u.observe_window(200_000));
        assert!(!u.observe_window(200_000) && !u.observe_window(0));
        assert_eq!(u.initial_window(1_000_000), 200_000);
    }

    #[test]
    fn round_trip_en_disco() {
        let dir = std::env::temp_dir().join(format!("atc-usage-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(AccountUsage::load(&dir).unwrap(), AccountUsage::default());
        let mut u = AccountUsage::default();
        u.update(BackendKind::Claude, week(0.74), 9);
        u.update(BackendKind::Codex, week(0.3), 9);
        u.observe_window(1_000_000);
        u.save(&dir).unwrap();
        let mut expected = u.clone();
        expected.claude.week_alerted = 0;
        expected.claude.alerted_window = 0;
        expected.codex.alerted_window = 0;
        assert_eq!(AccountUsage::load(&dir).unwrap(), expected, "los avisos de la ejecución no se guardan");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
