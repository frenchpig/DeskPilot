//! Uso de la cuenta: límites (5 h / semanal) y ventana de contexto por agente.
//! Se guarda en `usage.toml` para mostrarlo al abrir la app antes del primer mensaje.

use std::io::Write;
use std::path::Path;
use agent_team_platform::console::HideWindow;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use crate::backend::BackendKind;
use crate::store::{self, StoreError};
use crate::task::{self, Task};

/// Archivo TOML con el último uso conocido.
const USAGE_FILE: &str = "usage.toml";
/// Umbrales de uso semanal (%) que disparan un aviso, de menor a mayor.
const WEEK_ALERTS: [f64; 2] = [80.0, 95.0];
const CLAUDE_USAGE_URL: &str = "https://api.anthropic.com/api/oauth/usage";
const CLAUDE_USAGE_POLL: Duration = Duration::from_secs(60);
const CLAUDE_USAGE_RETRY: Duration = Duration::from_secs(300);
/// Ventana de contexto típica de Codex si aún no informó otra.
pub const DEFAULT_CODEX_WINDOW: u64 = 258_400;
/// Ventana típica de Cursor (Composer/Auto) si aún no se infirió otra del modelo.
pub const DEFAULT_CURSOR_WINDOW: u64 = crate::cursor::DEFAULT_CURSOR_WINDOW;

pub use agent_team_core::usage::{RateLimit, Window};

/// Consulta en segundo plano el uso real de Claude y limita la frecuencia de reintentos.
pub struct ClaudeUsageRefresh {
    task: Option<Task<Option<RateLimit>>>,
    next_at: Instant,
}

impl Default for ClaudeUsageRefresh {
    fn default() -> Self {
        Self { task: None, next_at: Instant::now() }
    }
}

impl ClaudeUsageRefresh {
    /// Devuelve una lectura nueva si terminó; inicia otra consulta cuando corresponde.
    ///
    /// @returns límites nuevos o `None` mientras espera o si falló la consulta.
    pub fn poll(&mut self) -> Option<RateLimit> {
        if let Some(result) = task::take_ready(&mut self.task) {
            let limit = result.ok().flatten();
            self.next_at = Instant::now() + if limit.is_some() { CLAUDE_USAGE_POLL } else { CLAUDE_USAGE_RETRY };
            return limit;
        }
        if self.task.is_none() && Instant::now() >= self.next_at && !cfg!(test) {
            self.task = Some(Task::spawn(fetch_claude_usage));
        }
        None
    }

    /// Inyecta una lectura terminada en pruebas sin iniciar una petición de red.
    #[cfg(all(test, unix))]
    pub(crate) fn from_result(limit: RateLimit) -> Self {
        let (tx, rx) = std::sync::mpsc::channel();
        tx.send(Some(limit)).expect("canal de prueba");
        Self { task: Some(Task::from_receiver(rx)), next_at: Instant::now() }
    }
}

/// Lee el token local y consulta la API sin exponerlo en argumentos ni registros.
///
/// @returns límites válidos o `None` ante cualquier fallo de credenciales, red o respuesta.
fn fetch_claude_usage() -> Option<RateLimit> {
    let credentials = std::fs::read(store::claude_home()?.join(".credentials.json")).ok()?;
    let value: serde_json::Value = serde_json::from_slice(&credentials).ok()?;
    let token = value.get("claudeAiOauth")?.get("accessToken")?.as_str()?;
    if token.is_empty() || token.bytes().any(|byte| byte.is_ascii_control()) {
        return None;
    }
    let mut child = Command::new("curl")
        .args(["--disable", "--fail", "--silent", "--connect-timeout", "5", "--max-time", "15"])
        .args(["--header", "anthropic-beta: oauth-2025-04-20", "--header", "@-"])
        .arg(CLAUDE_USAGE_URL)
        .hide_window()
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let write_result = child.stdin.take()?.write_all(format!("Authorization: Bearer {token}\n").as_bytes());
    if write_result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
        return None;
    }
    let output = child.wait_with_output().ok()?;
    output.status.success().then(|| parse_claude_usage(&output.stdout)).flatten()
}

/// Normaliza los porcentajes de la API a fracciones usadas por `RateLimit`.
///
/// @param body JSON devuelto por Claude.
/// @returns al menos una ventana válida o `None` si la respuesta no es utilizable.
fn parse_claude_usage(body: &[u8]) -> Option<RateLimit> {
    let value: serde_json::Value = serde_json::from_slice(body).ok()?;
    let limit = RateLimit {
        five_hour: parse_claude_window(value.get("five_hour")),
        seven_day: parse_claude_window(value.get("seven_day")),
    };
    (limit.five_hour.is_some() || limit.seven_day.is_some()).then_some(limit)
}

/// Valida una ventana de uso y su fecha de reinicio.
///
/// @param value ventana JSON opcional.
/// @returns ventana normalizada si ambos campos son válidos.
fn parse_claude_window(value: Option<&serde_json::Value>) -> Option<Window> {
    let value = value?;
    let percent = value.get("utilization")?.as_f64()?;
    if !percent.is_finite() || !(0.0..=100.0).contains(&percent) {
        return None;
    }
    let resets_at = parse_reset_time(value.get("resets_at")?.as_str()?)?;
    Some(Window { utilization: percent / 100.0, resets_at })
}

/// Convierte una fecha ISO 8601 con zona a segundos Unix.
///
/// @param value fecha del reinicio con zona `Z` o desplazamiento `±HH:MM`.
/// @returns segundos Unix si la fecha existe y está bien formada.
fn parse_reset_time(value: &str) -> Option<u64> {
    let bytes = value.as_bytes();
    if !value.is_ascii() || bytes.len() < 20 || bytes[4] != b'-' || bytes[7] != b'-'
        || bytes[10] != b'T' || bytes[13] != b':' || bytes[16] != b':' {
        return None;
    }
    if ![0, 1, 2, 3, 5, 6, 8, 9, 11, 12, 14, 15, 17, 18]
        .into_iter().all(|index| bytes[index].is_ascii_digit()) {
        return None;
    }
    let year: i64 = value[0..4].parse().ok()?;
    let month: i64 = value[5..7].parse().ok()?;
    let day: i64 = value[8..10].parse().ok()?;
    let hour: i64 = value[11..13].parse().ok()?;
    let minute: i64 = value[14..16].parse().ok()?;
    let second: i64 = value[17..19].parse().ok()?;
    let leap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0);
    let days = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if leap => 29,
        2 => 28,
        _ => return None,
    };
    if year < 1970 || day < 1 || day > days || !(0..=23).contains(&hour)
        || !(0..=59).contains(&minute) || !(0..=59).contains(&second) {
        return None;
    }
    let mut zone_at = 19;
    if bytes.get(zone_at) == Some(&b'.') {
        zone_at += 1;
        let start = zone_at;
        while bytes.get(zone_at).is_some_and(u8::is_ascii_digit) {
            zone_at += 1;
        }
        if zone_at == start { return None; }
    }
    let offset = match &value[zone_at..] {
        "Z" => 0,
        zone if zone.len() == 6 && zone.as_bytes()[3] == b':' => {
            if !zone.as_bytes()[1..3].iter().chain(&zone.as_bytes()[4..6]).all(u8::is_ascii_digit) {
                return None;
            }
            let hours: i64 = zone[1..3].parse().ok()?;
            let minutes: i64 = zone[4..6].parse().ok()?;
            if !(0..=23).contains(&hours) || !(0..=59).contains(&minutes) { return None; }
            let seconds = hours * 3600 + minutes * 60;
            match zone.as_bytes()[0] {
                b'+' => seconds,
                b'-' => -seconds,
                _ => return None,
            }
        }
        _ => return None,
    };
    let year = year - i64::from(month <= 2);
    let era = year / 400;
    let year_of_era = year - era * 400;
    let month_prime = month + if month > 2 { -3 } else { 9 };
    let day_of_year = (153 * month_prime + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    let unix_days = era * 146_097 + day_of_era - 719_468;
    u64::try_from(unix_days * 86_400 + hour * 3600 + minute * 60 + second - offset).ok()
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

    #[test]
    fn parse_claude_usage_normaliza_porcentaje() {
        let body = br#"{"five_hour":null,"seven_day":{"utilization":65.0,"resets_at":"2026-11-01T05:00:00.119645+00:00"}}"#;
        let limit = parse_claude_usage(body).expect("uso válido");
        assert_eq!(limit.five_hour, None);
        let week = limit.seven_day.expect("ventana semanal");
        assert_eq!(week.utilization, 0.65);
        assert_eq!(week.resets_at, 1_793_509_200);
    }

    #[test]
    fn parse_claude_usage_descarta_respuestas_invalidas() {
        for body in [
            br#"{"five_hour":null,"seven_day":null}"#.as_slice(),
            br#"{"seven_day":{"utilization":101,"resets_at":"2026-11-01T05:00:00Z"}}"#,
            br#"{"seven_day":{"utilization":65,"resets_at":"fecha invalida"}}"#,
            br#"{"seven_day":{"utilization":65,"resets_at":"2026-11-01T-1:00:00Z"}}"#,
            br#"{"seven_day":{"utilization":65,"resets_at":"2026-11-01T05:00:00+-1:00"}}"#,
            br#"{"seven_day":{"utilization":"65","resets_at":"2026-11-01T05:00:00Z"}}"#,
            b"{".as_slice(),
        ] {
            assert_eq!(parse_claude_usage(body), None);
        }
    }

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
