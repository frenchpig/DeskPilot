//! Registro del ciclo de vida de los agentes del servicio.
//!
//! Una línea por evento en stderr, que el servicio redirige a `service.log`: arranque con pid, salida
//! con código o señal, proceso matado al soltarlo, reanudaciones y motivo del cierre. Cada línea lleva
//! la sesión a la que pertenece para poder reconstruir por qué murió una.

use std::fmt::Display;
use std::time::{SystemTime, UNIX_EPOCH};

/// Escribe una línea de ciclo de vida.
///
/// @param session id de la sesión del servicio, si el evento es de una.
/// @param event nombre corto del evento (`spawn`, `exit`, `killed_by_drop`, `resume_ok`...).
/// @param detail datos del evento en `clave=valor`; puede estar vacío.
pub fn log(session: Option<&str>, event: &str, detail: impl Display) {
    eprintln!("{}", line(now_secs(), session, event, &detail.to_string()));
}

/// Da forma a una línea de registro; separada de `log` para poder probarla.
fn line(secs: u64, session: Option<&str>, event: &str, detail: &str) -> String {
    let mut out = format!("[lifecycle] {} event={event}", utc_stamp(secs));
    if let Some(id) = session {
        out.push_str(&format!(" session={id}"));
    }
    if !detail.is_empty() {
        out.push(' ');
        out.push_str(detail);
    }
    out
}

/// Segundos desde la época Unix.
fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// Fecha y hora UTC como `2026-11-18T09:30:00Z`.
fn utc_stamp(secs: u64) -> String {
    let (days, rest) = (secs / 86_400, secs % 86_400);
    let (year, month, day) = civil_from_days(days as i64);
    format!("{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z", rest / 3600, rest % 3600 / 60, rest % 60)
}

/// Fecha civil (año, mes, día) de un número de días desde 1970-01-01 (calendario gregoriano proléptico).
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_hora_se_formatea_en_utc() {
        assert_eq!(utc_stamp(0), "1970-01-01T00:00:00Z");
        assert_eq!(utc_stamp(1_731_922_245), "2024-11-18T09:30:45Z");
        assert_eq!(utc_stamp(1_709_251_199), "2024-02-29T23:59:59Z");
    }

    #[test]
    fn la_linea_lleva_sesion_y_detalle_solo_si_existen() {
        assert_eq!(line(0, Some("s1"), "spawn", "pid=7"), "[lifecycle] 1970-01-01T00:00:00Z event=spawn session=s1 pid=7");
        assert_eq!(line(0, None, "shutdown", ""), "[lifecycle] 1970-01-01T00:00:00Z event=shutdown");
    }
}
