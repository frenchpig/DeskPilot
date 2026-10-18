//! Uso de la cuenta: límites (5 h / semanal) y ventana de contexto por agente.
//! Se guarda en `usage.toml` para mostrarlo al abrir la app antes del primer mensaje.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::backend::BackendKind;
use crate::store::{self, StoreError};

/// Archivo TOML con el último uso conocido.
const USAGE_FILE: &str = "usage.toml";
/// Umbrales de uso semanal (%) que disparan un aviso, de menor a mayor.
const WEEK_ALERTS: [f64; 2] = [80.0, 95.0];
/// Ventana de contexto típica de Codex si aún no informó otra.
pub const DEFAULT_CODEX_WINDOW: u64 = 258_400;
/// Ventana típica de Cursor (Composer/Auto) si aún no se infirió otra del modelo.
pub const DEFAULT_CURSOR_WINDOW: u64 = crate::cursor::DEFAULT_CURSOR_WINDOW;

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

    /// Si aún no hay ninguna ventana de límites.
    pub fn is_empty(&self) -> bool {
        self.five_hour.is_none() && self.seven_day.is_none()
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

/// Último uso conocido de las cuentas, con ventana de contexto por agente.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct AccountUsage {
    pub claude: Limits,
    pub codex: Limits,
    /// Cursor tiene límite de plan; se rellena cuando haya fuente (hoy a menudo vacío).
    pub cursor: Limits,
    /// Última ventana de contexto informada por Claude; 0 = desconocida.
    pub claude_window: u64,
    /// Última ventana de contexto informada por Codex; 0 = desconocida.
    pub codex_window: u64,
    /// Última ventana inferida/observada de Cursor; 0 = desconocida.
    pub cursor_window: u64,
    /// Compatibilidad: ventana antigua global (solo migración; no usar en código nuevo).
    #[serde(default, skip_serializing)]
    context_window: u64,
}

impl AccountUsage {
    /// Carga `usage.toml` desde `dir`; migra el formato plano antiguo si hace falta.
    ///
    /// # Errores
    /// `StoreError::Toml` si el archivo es inválido (se aparta a `.bad`); `StoreError::Io` si falla la E/S.
    pub fn load(dir: &Path) -> Result<Self, StoreError> {
        let path = dir.join(USAGE_FILE);
        let mut usage = store::load_toml::<AccountUsage>(&path)?;
        if usage.migrate_legacy(&path)? {
            let _ = usage.save(dir);
        }
        Ok(usage)
    }

    /// Guarda el uso en `usage.toml` dentro de `dir` (atómico, 0600).
    ///
    /// # Errores
    /// `StoreError::Io` si falla la escritura; `StoreError::Toml` si no se puede serializar.
    pub fn save(&self, dir: &Path) -> Result<(), StoreError> {
        store::save_toml(&dir.join(USAGE_FILE), self)
    }

    /// Si el TOML es el formato plano (antes de separar agentes), pasa límites y ventana a Claude.
    ///
    /// @returns true si hubo que migrar.
    fn migrate_legacy(&mut self, path: &Path) -> Result<bool, StoreError> {
        let mut changed = false;
        // Ventana global antigua → Claude (era el único agente que la informaba).
        if self.claude_window == 0 && self.context_window > 0 {
            self.claude_window = self.context_window;
            self.context_window = 0;
            changed = true;
        }
        if !self.claude.is_empty() {
            return Ok(changed);
        }
        let Ok(raw) = std::fs::read_to_string(path) else { return Ok(changed) };
        let Ok(legacy) = toml::from_str::<LegacyFlat>(&raw) else { return Ok(changed) };
        // Formato nuevo ya trae [claude] con datos.
        if !legacy.claude.is_empty() {
            return Ok(changed);
        }
        if legacy.five_hour.is_none() && legacy.seven_day.is_none() && legacy.updated_at == 0 {
            return Ok(changed);
        }
        self.claude = Limits {
            five_hour: legacy.five_hour,
            seven_day: legacy.seven_day,
            updated_at: legacy.updated_at,
            week_alerted: 0,
            alerted_window: 0,
        };
        if self.claude_window == 0 && legacy.context_window > 0 {
            self.claude_window = legacy.context_window;
        }
        Ok(true)
    }

    /// Límites de la cuenta de un agente (Cursor incluido: vacío hasta que haya fuente).
    pub fn of(&self, kind: BackendKind) -> Option<&Limits> {
        Some(match kind {
            BackendKind::Claude => &self.claude,
            BackendKind::Codex => &self.codex,
            BackendKind::Cursor => &self.cursor,
        })
    }

    /// Incorpora un evento de límites en la cuenta del agente que lo emitió.
    pub fn update(&mut self, kind: BackendKind, limit: RateLimit, now: u64) -> (bool, Option<String>) {
        match kind {
            BackendKind::Claude => self.claude.update(limit, now),
            BackendKind::Codex => self.codex.update(limit, now),
            BackendKind::Cursor => self.cursor.update(limit, now),
        }
    }

    /// Registra la ventana de contexto vista en un turno del agente; true si cambió.
    pub fn observe_window(&mut self, kind: BackendKind, window: u64) -> bool {
        if window == 0 {
            return false;
        }
        let slot = match kind {
            BackendKind::Claude => &mut self.claude_window,
            BackendKind::Codex => &mut self.codex_window,
            BackendKind::Cursor => &mut self.cursor_window,
        };
        if window == *slot {
            return false;
        }
        *slot = window;
        true
    }

    /// Ventana con la que arranca una sesión del agente: la última vista, o `fallback` si no hay.
    pub fn initial_window(&self, kind: BackendKind, fallback: u64) -> u64 {
        match kind {
            BackendKind::Claude if self.claude_window > 0 => self.claude_window,
            BackendKind::Codex if self.codex_window > 0 => self.codex_window,
            BackendKind::Cursor if self.cursor_window > 0 => self.cursor_window,
            _ => fallback,
        }
    }

    /// Fallback de ventana si aún no hay observación: Claude usa config; Codex/Cursor valores típicos.
    pub fn default_fallback(kind: BackendKind, claude_cfg: u64) -> u64 {
        match kind {
            BackendKind::Claude => claude_cfg,
            BackendKind::Codex => DEFAULT_CODEX_WINDOW,
            BackendKind::Cursor => DEFAULT_CURSOR_WINDOW,
        }
    }
}

/// Formato antiguo de `usage.toml` (límites en la raíz, sin `[claude]`).
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct LegacyFlat {
    updated_at: u64,
    context_window: u64,
    five_hour: Option<Window>,
    seven_day: Option<Window>,
    claude: Limits,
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
        u.update(BackendKind::Cursor, week(0.4), 3);
        let pct = |k| u.of(k).and_then(|l| l.seven_day).map(|w| w.percent().round());
        assert_eq!(pct(BackendKind::Claude), Some(70.0));
        assert_eq!(pct(BackendKind::Codex), Some(20.0));
        assert_eq!(pct(BackendKind::Cursor), Some(40.0));
    }

    #[test]
    fn ventanas_de_contexto_no_se_cruzan() {
        let mut u = AccountUsage::default();
        assert_eq!(u.initial_window(BackendKind::Claude, 1_000_000), 1_000_000);
        assert!(u.observe_window(BackendKind::Claude, 1_000_000));
        assert!(u.observe_window(BackendKind::Codex, 258_400));
        assert!(u.observe_window(BackendKind::Cursor, 200_000));
        assert_eq!(u.initial_window(BackendKind::Claude, 1), 1_000_000);
        assert_eq!(u.initial_window(BackendKind::Codex, 1), 258_400);
        assert_eq!(u.initial_window(BackendKind::Cursor, 99), 200_000);
        assert_eq!(AccountUsage::default_fallback(BackendKind::Cursor, 1), DEFAULT_CURSOR_WINDOW);
    }

    #[test]
    fn migra_usage_toml_plano() {
        let dir = std::env::temp_dir().join(format!("atc-usage-mig-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join(USAGE_FILE),
            "updated_at = 9\ncontext_window = 1000000\n\n[five_hour]\nutilization = 0.02\nresets_at = 100\n\n[seven_day]\nutilization = 0.91\nresets_at = 200\n",
        )
        .unwrap();
        let u = AccountUsage::load(&dir).unwrap();
        assert_eq!(u.claude_window, 1_000_000);
        assert_eq!(u.claude.seven_day.map(|w| w.percent().round()), Some(91.0));
        assert_eq!(u.claude.five_hour.map(|w| (w.utilization * 100.0).round()), Some(2.0));
        assert!(u.codex.is_empty());
        let saved = std::fs::read_to_string(dir.join(USAGE_FILE)).unwrap();
        assert!(saved.contains("[claude]"), "{saved}");
        assert!(!saved.contains("context_window ="), "ya no escribe la clave global");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn round_trip_en_disco() {
        let dir = std::env::temp_dir().join(format!("atc-usage-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(AccountUsage::load(&dir).unwrap(), AccountUsage::default());
        let mut u = AccountUsage::default();
        u.update(BackendKind::Claude, week(0.74), 9);
        u.update(BackendKind::Codex, week(0.3), 9);
        u.observe_window(BackendKind::Claude, 1_000_000);
        u.save(&dir).unwrap();
        let mut expected = u.clone();
        expected.claude.week_alerted = 0;
        expected.claude.alerted_window = 0;
        expected.codex.alerted_window = 0;
        assert_eq!(AccountUsage::load(&dir).unwrap(), expected, "los avisos de la ejecución no se guardan");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
