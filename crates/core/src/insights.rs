//! Funciones puras de presentación y análisis, portadas del mod v1.0 (`insights.ts`, `wrap.ts`, `session.ts`, `inputs.ts`).

use crate::diff::{DiffLine, counts as diff_counts, hunks, line_diff};

const DIFF_MAX_LINES: usize = 8;
const DIFF_LINE_CHARS: usize = 90;
/// Líneas iguales que acompañan a cada cambio en la vista previa.
const DIFF_CONTEXT: usize = 1;
const ALERT_ON_PERCENT: f64 = 85.0;
const ALERT_OFF_PERCENT: f64 = 70.0;
/// Por debajo de este % del umbral de relevo se reponen las condiciones para volver a armarlo.
const RELAY_REARM_PERCENT: u64 = 70;
const TYPING_ROWS: usize = 10;
const TYPING_LINE_CHARS: usize = 100;
const PATH_KEEP_SEGMENTS: usize = 3;

/// Barra `▓▓▓░░` para un porcentaje 0-100 (ancho mínimo 4) con los caracteres `(lleno, vacío)` del tema.
pub fn meter(percent: f64, width: usize, (full, empty): (char, char)) -> String {
    let w = width.max(4);
    let filled = ((percent.clamp(0.0, 100.0) / 100.0) * w as f64).round() as usize;
    format!("{}{}", full.to_string().repeat(filled), empty.to_string().repeat(w - filled))
}

/// Tokens abreviados: `950`, `12.3k`, `120k`, `1.2M`.
pub fn short_tokens(tokens: u64) -> String {
    match tokens {
        1_000_000.. => format!("{:.1}M", tokens as f64 / 1_000_000.0),
        100_000.. => format!("{}k", (tokens as f64 / 1000.0).round() as u64),
        1_000.. => format!("{:.1}k", tokens as f64 / 1000.0),
        _ => tokens.to_string(),
    }
}

/// `45s` o `3m12s`.
pub fn elapsed(secs: u64) -> String {
    if secs < 60 { format!("{secs}s") } else { format!("{}m{:02}s", secs / 60, secs % 60) }
}

/// `45s`, `12m`, `2h05m`.
pub fn long_elapsed(ms: u64) -> String {
    let minutes = ms / 60_000;
    match minutes {
        0 => format!("{}s", ms / 1000),
        1..=59 => format!("{minutes}m"),
        _ => format!("{}h{:02}m", minutes / 60, minutes % 60),
    }
}


/// Acorta una ruta: el home pasa a `~` y, si sigue larga, deja los últimos segmentos.
///
/// @param path ruta absoluta.
/// @param home directorio home del usuario, si se conoce.
pub fn short_path(path: &str, home: Option<&str>) -> String {
    let swapped = match home {
        Some(h) if !h.is_empty() && (path == h || path.starts_with(&format!("{h}/"))) => format!("~{}", &path[h.len()..]),
        _ => path.to_string(),
    };
    let parts: Vec<&str> = swapped.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() <= PATH_KEEP_SEGMENTS {
        return swapped;
    }
    format!("…/{}", parts[parts.len() - PATH_KEEP_SEGMENTS..].join("/"))
}

/// Vista previa de una edición: los cambios con una línea de contexto, recortados.
#[derive(Debug, Clone, PartialEq, Default, serde::Serialize, serde::Deserialize)]
pub struct DiffPreview {
    pub file: String,
    /// Líneas visibles; `None` es un salto entre tramos.
    pub lines: Vec<Option<DiffLine>>,
    pub added: usize,
    pub removed: usize,
    /// Líneas que no entraron en la vista previa.
    pub hidden: usize,
}

fn clip_line(l: &DiffLine) -> DiffLine {
    let text = if l.text.chars().count() > DIFF_LINE_CHARS { format!("{}…", l.text.chars().take(DIFF_LINE_CHARS - 1).collect::<String>()) } else { l.text.clone() };
    DiffLine { op: l.op, text }
}

/// Vista previa de una edición con diff por líneas, hasta `DIFF_MAX_LINES` líneas de `DIFF_LINE_CHARS` caracteres.
pub fn diff_preview(file: &str, old: &str, new: &str) -> DiffPreview {
    let diff = line_diff(old, new);
    let (added, removed) = diff_counts(&diff);
    let shown = hunks(&diff, DIFF_CONTEXT);
    let hidden = shown.len().saturating_sub(DIFF_MAX_LINES);
    let lines = shown.into_iter().take(DIFF_MAX_LINES).map(|l| l.map(clip_line)).collect();
    DiffPreview { file: file.to_string(), lines, added, removed, hidden }
}

/// Decide si avisar de contexto casi lleno, con histéresis.
///
/// @param percent uso actual 0-100.
/// @param was_alerted si ya se avisó y no bajó del umbral de reposición.
/// @returns (avisar ahora, nuevo estado de "ya avisado").
pub fn context_alert(percent: f64, was_alerted: bool) -> (bool, bool) {
    if percent >= ALERT_ON_PERCENT {
        return (!was_alerted, true);
    }
    (false, if percent < ALERT_OFF_PERCENT { false } else { was_alerted })
}

/// Porcentaje de contexto frente al límite que de verdad importa: la ventana, o el límite efectivo si es menor.
///
/// @param tokens tokens que ocupan el contexto.
/// @param window ventana del modelo (0 = desconocida).
/// @param limit límite efectivo en tokens (0 = sin límite propio).
/// @returns 0-100; 0 si no hay ventana ni límite.
pub fn alert_percent(tokens: u64, window: u64, limit: u64) -> f64 {
    let base = match (window, limit) {
        (0, l) => l,
        (w, 0) => w,
        (w, l) => w.min(l),
    };
    if base == 0 {
        return 0.0;
    }
    (tokens as f64 / base as f64 * 100.0).min(100.0)
}

/// Decide si armar el relevo automático de sesión, con histéresis.
///
/// Dispara una sola vez al alcanzar el umbral. Se rearma si el contexto baja de
/// `RELAY_REARM_PERCENT` % del umbral (p. ej. tras compactar), de modo que cancelar un relevo no lo
/// repite en cada turno.
///
/// @param ctx_tokens tokens que ocupan el contexto.
/// @param at_tokens umbral configurado (0 = relevo desactivado).
/// @param chain relevos ya encadenados desde la sesión original.
/// @param max_chain máximo de relevos encadenados.
/// @param was_armed si ya se armó y el contexto no bajó del umbral de reposición.
/// @returns (armar ahora, nuevo estado de "ya armado").
pub fn relay_decision(ctx_tokens: u64, at_tokens: u64, chain: u32, max_chain: u32, was_armed: bool) -> (bool, bool) {
    if at_tokens == 0 || chain >= max_chain {
        return (false, false);
    }
    if ctx_tokens >= at_tokens {
        return (!was_armed, true);
    }
    let rearm_below = at_tokens / 100 * RELAY_REARM_PERCENT;
    (false, if ctx_tokens < rearm_below { false } else { was_armed })
}

/// Lo tecleado tras `frames` pasos a `cps` caracteres por paso; `cps = 0` lo da entero.
fn typed_chars(text: &str, frames: u64, cps: usize) -> String {
    if cps == 0 {
        return text.to_string();
    }
    text.chars().take((frames as usize + 1) * cps).collect()
}

/// Pasos que hacen falta para teclear todo `text` (para mostrarlo completo sin animación).
pub fn typing_steps(text: &str, cps: usize) -> u64 {
    (text.chars().count() / cps.max(1)) as u64 + 1
}

/// Últimas líneas del código tecleado hasta ahora, con `cursor` mientras no termine.
///
/// @param text código completo.
/// @param frames pasos transcurridos.
/// @param cps caracteres por paso (0 = entero).
/// @param cursor marca del final mientras teclea.
/// @returns como mucho `TYPING_ROWS` líneas recortadas.
pub fn typed_window(text: &str, frames: u64, cps: usize, cursor: &str) -> Vec<String> {
    let typed = typed_chars(text, frames, cps);
    let done = typed.chars().count() >= text.chars().count();
    let mut lines: Vec<String> = typed.split('\n').map(str::to_string).collect();
    if !done && let Some(last) = lines.last_mut() {
        last.push_str(cursor);
    }
    let skip = lines.len().saturating_sub(TYPING_ROWS);
    lines
        .into_iter()
        .skip(skip)
        .map(|l| if l.chars().count() > TYPING_LINE_CHARS { format!("{}…", l.chars().take(TYPING_LINE_CHARS - 1).collect::<String>()) } else { l })
        .collect()
}

/// `escribiendo 42%` o `listo`.
pub fn typing_progress(text: &str, frames: u64, cps: usize) -> String {
    let total = text.chars().count().max(1);
    let done = typed_chars(text, frames, cps).chars().count();
    if done >= total { "listo".to_string() } else { format!("escribiendo {}%", done * 100 / total) }
}

/// Texto plegado por párrafos: líneas visibles y cuántas quedan ocultas.
#[derive(Debug, PartialEq)]
pub struct Folded<'a> {
    pub visible: Vec<&'a str>,
    pub hidden: usize,
}

/// Pliega un texto por líneas a una altura estimada máxima.
///
/// @param text texto completo.
/// @param max_rows filas estimadas que caben plegado (mínimo 1).
/// @param est_width ancho estimado para calcular filas por línea (mínimo 10).
pub fn fold_lines(text: &str, max_rows: usize, est_width: usize) -> Folded<'_> {
    let lines: Vec<&str> = text.split('\n').collect();
    let limit = max_rows.max(1);
    let width = est_width.max(10);
    let mut rows = 0;
    for (i, line) in lines.iter().enumerate() {
        rows += line.chars().count().div_ceil(width).max(1);
        if rows > limit && i > 0 {
            return Folded { visible: lines[..i].to_vec(), hidden: lines.len() - i };
        }
    }
    Folded { visible: lines, hidden: 0 }
}

/// Resumen legible de una notificación de tarea del sistema; `None` si el texto es un mensaje normal.
pub fn classify_notification(raw: &str) -> Option<String> {
    let text = raw.trim();
    if !text.starts_with("<task-notification>") {
        return None;
    }
    let tag = |name: &str| -> String {
        let open = format!("<{name}>");
        let close = format!("</{name}>");
        text.split_once(&open).and_then(|(_, rest)| rest.split_once(&close)).map(|(inner, _)| inner.split_whitespace().collect::<Vec<_>>().join(" ")).unwrap_or_default()
    };
    let summary = tag("summary");
    let summary = if summary.is_empty() { tag("status") } else { summary };
    Some(if summary.is_empty() { "notificación de tarea".to_string() } else { summary })
}

/// Estado de una fase del plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum PlanStatus {
    Pending,
    InProgress,
    Completed,
}

/// Una tarea (fase) del plan que el orquestador publica en un bloque ```plan```.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct PlanItem {
    pub text: String,
    pub status: PlanStatus,
}

/// Quita los bloques ```plan``` de un texto (el plan se muestra en la caja PLAN, no en el chat).
pub fn strip_plan_block(text: &str) -> String {
    let mut out: Vec<&str> = Vec::new();
    let mut inside = false;
    for line in text.lines() {
        let trimmed = line.trim();
        if inside {
            inside = trimmed != "```";
        } else if trimmed == "```plan" {
            inside = true;
        } else {
            out.push(line);
        }
    }
    out.join("\n").trim().to_string()
}

/// Extrae el último bloque ```plan``` de un texto: líneas `- [ ] x` (pendiente), `- [~] x` (en curso), `- [x] x` (hecha).
pub fn parse_plan(text: &str) -> Option<Vec<PlanItem>> {
    let mut found: Option<Vec<PlanItem>> = None;
    let mut current: Option<Vec<PlanItem>> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(items) = current.as_mut() {
            if trimmed.starts_with("```") {
                found = current.take().filter(|v| !v.is_empty());
                continue;
            }
            let item = [("- [ ]", PlanStatus::Pending), ("- [~]", PlanStatus::InProgress), ("- [x]", PlanStatus::Completed), ("- [X]", PlanStatus::Completed)]
                .iter()
                .find_map(|(mark, status)| trimmed.strip_prefix(mark).map(|rest| PlanItem { text: rest.trim().to_string(), status: *status }));
            if let Some(i) = item.filter(|i| !i.text.is_empty()) {
                items.push(i);
            }
        } else if trimmed == "```plan" {
            current = Some(Vec::new());
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formatos_numericos() {
        assert_eq!(meter(50.0, 10, ('▓', '░')), "▓▓▓▓▓░░░░░");
        assert_eq!(meter(150.0, 2, ('▓', '░')), "▓▓▓▓");
        assert_eq!(meter(25.0, 4, ('#', '.')), "#...");
        assert_eq!(short_tokens(950), "950");
        assert_eq!(short_tokens(12_300), "12.3k");
        assert_eq!(short_tokens(120_400), "120k");
        assert_eq!(short_tokens(1_200_000), "1.2M");
        assert_eq!(elapsed(192), "3m12s");
        assert_eq!(long_elapsed(45_000), "45s");
        assert_eq!(long_elapsed(12 * 60_000), "12m");
        assert_eq!(long_elapsed(125 * 60_000), "2h05m");
    }

    #[test]
    fn rutas_cortas() {
        assert_eq!(short_path("/home/u/a/b/c/d", Some("/home/u")), "…/b/c/d");
        assert_eq!(short_path("/home/u/p", Some("/home/u")), "~/p");
        assert_eq!(short_path("/home/user2/x", Some("/home/u")), "/home/user2/x");
        assert_eq!(short_path("/x", None), "/x");
    }

    #[test]
    fn diff_y_alertas() {
        let d = diff_preview("a.rs", "uno\n\ndos", "tres");
        assert_eq!((d.removed, d.added), (3, 1));
        let long: String = (0..30).map(|i| format!("v{i}\n")).collect();
        let d = diff_preview("b.rs", "", &long);
        assert_eq!((d.lines.len(), d.hidden), (8, 22), "se recorta y se cuenta lo oculto");
        assert_eq!(context_alert(90.0, false), (true, true));
        assert_eq!(context_alert(90.0, true), (false, true));
        assert_eq!(context_alert(75.0, true), (false, true));
        assert_eq!(context_alert(50.0, true), (false, false));
    }

    #[test]
    fn relevo_dispara_al_superar_el_umbral_una_sola_vez() {
        assert_eq!(relay_decision(100_000, 200_000, 0, 3, false), (false, false), "bajo el umbral");
        assert_eq!(relay_decision(200_000, 200_000, 0, 3, false), (true, true), "en el umbral");
        assert_eq!(relay_decision(250_000, 200_000, 1, 3, false), (true, true), "sobre el umbral");
        assert_eq!(relay_decision(250_000, 200_000, 1, 3, true), (false, true), "ya armado: no repite");
    }

    #[test]
    fn relevo_respeta_desactivado_y_cadena_llena() {
        assert_eq!(relay_decision(900_000, 0, 0, 3, false), (false, false), "0 = desactivado");
        assert_eq!(relay_decision(900_000, 200_000, 3, 3, false), (false, false), "cadena llena");
        assert_eq!(relay_decision(900_000, 200_000, 0, 0, false), (false, false), "sin cadena permitida");
    }

    #[test]
    fn relevo_se_rearma_solo_tras_bajar_bien_del_umbral() {
        assert_eq!(relay_decision(190_000, 200_000, 0, 3, true), (false, true), "cerca del umbral sigue armado");
        assert_eq!(relay_decision(100_000, 200_000, 0, 3, true), (false, false), "tras compactar se rearma");
        assert_eq!(relay_decision(210_000, 200_000, 0, 3, false), (true, true));
    }

    #[test]
    fn el_aviso_de_contexto_usa_el_limite_efectivo_y_no_la_ventana() {
        assert_eq!(alert_percent(170_000, 1_000_000, 200_000), 85.0, "85 % del límite, no de 1M");
        assert_eq!(alert_percent(170_000, 1_000_000, 0), 17.0, "sin límite manda la ventana");
        assert_eq!(alert_percent(100_000, 128_000, 200_000), 100.0 * 100_000.0 / 128_000.0, "la ventana menor manda");
        assert_eq!(alert_percent(10, 0, 0), 0.0, "sin ventana no hay porcentaje");
        assert_eq!(alert_percent(500_000, 1_000_000, 200_000), 100.0, "tope en 100");
    }

    #[test]
    fn tecleo_revela_por_tramos() {
        let text = "x".repeat(100);
        assert!(typed_window(&text, 0, 10, "█")[0].ends_with('█'));
        assert_eq!(typing_progress(&text, 0, 10), "escribiendo 10%");
        assert_eq!(typing_progress(&text, 0, 3), "escribiendo 3%", "teletipo: más lento");
        assert_eq!(typing_progress(&text, 20, 10), "listo");
        assert!(!typed_window(&text, 20, 10, "█")[0].ends_with('█'));
        assert!(typed_window(&"a\n".repeat(50), 100, 10, "█").len() <= TYPING_ROWS);
        assert_eq!(typing_progress(&text, 0, 0), "listo", "cps 0: aparece entero");
        assert_eq!(typing_progress(&text, typing_steps(&text, 3), 3), "listo");
    }

    #[test]
    fn plegado_por_parrafos() {
        let f = fold_lines("a\nb\nc\nd", 2, 10);
        assert_eq!((f.visible.len(), f.hidden), (2, 2));
        assert_eq!(fold_lines("a\nb", 10, 10).hidden, 0);
        assert_eq!(fold_lines(&format!("{}\nb", "x".repeat(100)), 1, 10).hidden, 1);
    }

    #[test]
    fn notificaciones_del_sistema() {
        let n = "<task-notification><task-id>1</task-id><summary>Agente terminó\n bien</summary></task-notification>";
        assert_eq!(classify_notification(n).as_deref(), Some("Agente terminó bien"));
        assert_eq!(classify_notification("<task-notification></task-notification>").as_deref(), Some("notificación de tarea"));
        assert_eq!(classify_notification("hola"), None);
    }

    #[test]
    fn quita_el_bloque_plan_y_conserva_el_resto() {
        assert_eq!(strip_plan_block("hola\n```plan\n- [x] A\n```\nfin"), "hola\nfin");
        assert_eq!(strip_plan_block("```plan\n- [x] A\n```"), "");
        assert_eq!(strip_plan_block("```rust\nlet x = 1;\n```"), "```rust\nlet x = 1;\n```");
        assert_eq!(strip_plan_block("sin bloque"), "sin bloque");
    }

    #[test]
    fn plan_en_bloque() {
        let t = "texto\n```plan\n- [x] A\n- [~] B\n- [ ] C\nbasura\n```\nfin";
        let plan = parse_plan(t).expect("plan");
        assert_eq!(plan.iter().map(|p| p.status).collect::<Vec<_>>(), vec![PlanStatus::Completed, PlanStatus::InProgress, PlanStatus::Pending]);
        assert_eq!(parse_plan("sin plan"), None);
        assert_eq!(parse_plan("```plan\n```"), None);
        let dos = "```plan\n- [ ] viejo\n```\n```plan\n- [x] nuevo\n```";
        assert_eq!(parse_plan(dos).expect("plan")[0].text, "nuevo");
    }
}
