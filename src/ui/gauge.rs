//! Gráficas de texto: barras con resolución de 1/8 de celda, marcas de umbral y de ritmo,
//! franja temporal por tipo de acción y sparklines con etiqueta. Funciones puras: se calculan
//! al dibujar y no necesitan reloj propio.

use std::time::{Duration, Instant};

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::Span;

use crate::config::Theme;
use crate::model::{Kind, LogEntry};

/// Bloques de 1/8 a 8/8 de celda.
const EIGHTHS: [char; 8] = ['▏', '▎', '▍', '▌', '▋', '▊', '▉', '█'];
/// Lleno de las barras con bloques; un tema con otro nivel máximo dibuja celdas enteras.
const BLOCK: char = '█';
/// Marca de umbral (sobre la parte vacía) y de ritmo esperado.
const TICK: char = '┊';
const PACE: char = '┃';

fn fg(color: Color) -> Style {
    Style::default().fg(color)
}

/// Celdas de una barra al `percent` dado: celdas llenas, carácter parcial y celdas vacías.
///
/// @param percent 0-100 (se acota).
/// @param width celdas totales.
/// @returns (llenas, parcial opcional, vacías); siempre suman `width`.
pub fn cells(percent: f64, width: usize) -> (usize, Option<char>, usize) {
    let eighths = ((percent.clamp(0.0, 100.0) / 100.0) * (width * 8) as f64).round() as usize;
    let full = eighths / 8;
    let part = (eighths % 8).checked_sub(1).map(|i| EIGHTHS[i]);
    let used = full + usize::from(part.is_some());
    (full, part, width.saturating_sub(used))
}

/// Barra con resolución de 1/8 de celda y marcas en la parte vacía.
///
/// @param percent valor 0-100.
/// @param width celdas.
/// @param color color de lo lleno.
/// @param marks posiciones 0-100 donde dibujar una marca (umbrales o ritmo); la primera con `PACE`, el resto con `TICK`.
/// @param t tema (lo vacío y las marcas van en `border`/`muted`).
/// @returns spans listos para una línea.
pub fn bar(percent: f64, width: usize, color: Color, marks: &[(f64, bool)], t: &Theme) -> Vec<Span<'static>> {
    let g = t.look.glyphs;
    let fill = g.levels[7];
    let (full, part, empty) = if fill == BLOCK { cells(percent, width) } else { whole_cells(percent, width) };
    let mut chars: Vec<(char, Style)> = Vec::with_capacity(width);
    chars.extend(std::iter::repeat_n((fill, fg(color)), full));
    if let Some(p) = part {
        chars.push((p, fg(color)));
    }
    chars.extend(std::iter::repeat_n((g.empty, fg(t.border)), empty));
    for &(at, pace) in marks {
        let i = ((at.clamp(0.0, 100.0) / 100.0) * width as f64).floor() as usize;
        let i = i.min(width.saturating_sub(1));
        let Some(cell) = chars.get_mut(i) else { continue };
        // Sobre lo lleno, una marca de umbral no aporta; la de ritmo sí (se dibuja invertida).
        let filled = cell.0 != g.empty;
        *cell = match (pace, filled) {
            (true, true) => (PACE, fg(t.muted).add_modifier(Modifier::REVERSED)),
            (true, false) => (PACE, fg(t.muted).add_modifier(Modifier::BOLD)),
            (false, false) => (TICK, fg(t.muted)),
            (false, true) => *cell,
        };
    }
    group(chars)
}

/// Como `cells`, sin fracciones: para temas cuyas barras no son bloques.
fn whole_cells(percent: f64, width: usize) -> (usize, Option<char>, usize) {
    let full = ((percent.clamp(0.0, 100.0) / 100.0) * width as f64).round() as usize;
    (full.min(width), None, width.saturating_sub(full))
}

/// Une caracteres contiguos del mismo estilo en un solo span.
fn group(chars: Vec<(char, Style)>) -> Vec<Span<'static>> {
    let mut spans: Vec<Span<'static>> = Vec::new();
    let mut run = String::new();
    let mut style: Option<Style> = None;
    for (c, s) in chars {
        if style.is_some_and(|cur| cur != s) {
            spans.push(Span::styled(std::mem::take(&mut run), style.unwrap_or_default()));
        }
        style = Some(s);
        run.push(c);
    }
    if let Some(s) = style {
        spans.push(Span::styled(run, s));
    }
    spans
}

/// Porcentaje de una ventana de uso que ya transcurrió.
///
/// @param window_secs duración total de la ventana (5 h, 7 d).
/// @param resets_at epoch en segundos del reinicio (0 = desconocido).
/// @param now epoch actual en segundos.
/// @returns 0-100, o `None` si no se conoce el reinicio o ya pasó.
pub fn elapsed_pct(window_secs: u64, resets_at: u64, now: u64) -> Option<f64> {
    if resets_at == 0 || now >= resets_at || window_secs == 0 {
        return None;
    }
    let left = (resets_at - now).min(window_secs);
    Some((1.0 - left as f64 / window_secs as f64) * 100.0)
}

/// Diferencia entre lo usado y lo que tocaría usar a ritmo parejo (positivo = vas por encima).
///
/// @param used_pct porcentaje usado.
/// @param elapsed_pct porcentaje de la ventana transcurrido.
pub fn pace_delta(used_pct: f64, elapsed_pct: f64) -> f64 {
    used_pct - elapsed_pct
}

/// Sparkline escalada al máximo de la serie con los niveles del tema.
pub fn spark(values: &[f64], levels: &[char; 8]) -> String {
    let max = values.iter().copied().fold(0.0_f64, f64::max);
    if max <= 0.0 {
        return levels[0].to_string().repeat(values.len());
    }
    values.iter().map(|v| levels[((v / max) * 7.0).round().clamp(0.0, 7.0) as usize]).collect()
}

/// Color de cada clase de acción para la franja temporal.
fn kind_color(kind: Kind, t: &Theme) -> Color {
    match kind {
        Kind::Edit => t.warn,
        Kind::Shell | Kind::Web => t.info,
        Kind::Spawn => t.magenta,
        Kind::Search => t.accent,
        Kind::Other => t.muted,
    }
}

/// Franja temporal de las acciones recientes: una celda por tramo de tiempo, altura por cantidad y color por la clase más frecuente.
///
/// @param log eventos (el más reciente al final).
/// @param now instante de dibujo.
/// @param span ventana de tiempo que cubre la franja.
/// @param width celdas.
/// @param t tema.
/// @returns spans; los tramos sin actividad van como `·` tenue.
pub fn timeline(log: &[LogEntry], now: Instant, span: Duration, width: usize, t: &Theme) -> Vec<Span<'static>> {
    let width = width.max(1);
    let bucket = span.as_secs_f64() / width as f64;
    let mut counts: Vec<[u32; 6]> = vec![[0; 6]; width];
    for e in log.iter().rev() {
        let age = now.saturating_duration_since(e.at).as_secs_f64();
        if age >= span.as_secs_f64() {
            break;
        }
        let i = width - 1 - ((age / bucket) as usize).min(width - 1);
        counts[i][kind_index(e.kind)] += 1;
    }
    let peak = counts.iter().map(|c| c.iter().sum::<u32>()).max().unwrap_or(0).max(1);
    let chars = counts
        .iter()
        .map(|c| {
            let total: u32 = c.iter().sum();
            if total == 0 {
                return ('·', fg(t.border));
            }
            let level = ((f64::from(total) / f64::from(peak)) * 7.0).round().clamp(1.0, 7.0) as usize;
            let top = (0..6).max_by_key(|i| c[*i]).unwrap_or(5);
            (t.look.glyphs.levels[level], fg(kind_color(KINDS[top], t)))
        })
        .collect();
    group(chars)
}

const KINDS: [Kind; 6] = [Kind::Edit, Kind::Shell, Kind::Search, Kind::Spawn, Kind::Web, Kind::Other];

fn kind_index(kind: Kind) -> usize {
    KINDS.iter().position(|k| *k == kind).unwrap_or(5)
}

/// Barra de Gantt de texto: tramo `[start, end)` dentro de `[0, total)`.
///
/// @param start segundos desde el origen hasta el inicio.
/// @param end segundos hasta el fin (o hasta ahora si sigue).
/// @param total segundos que cubre el eje.
/// @param width celdas.
/// @param running si sigue en marcha (el final se marca con `▶`).
pub fn gantt(start: f64, end: f64, total: f64, width: usize, running: bool) -> String {
    let width = width.max(1);
    let total = total.max(1e-9);
    let a = ((start / total) * width as f64).floor().clamp(0.0, (width - 1) as f64) as usize;
    let b = ((end / total) * width as f64).ceil().clamp((a + 1) as f64, width as f64) as usize;
    let mut out = String::with_capacity(width * 3);
    for i in 0..width {
        out.push(match i {
            _ if i < a || i >= b => '·',
            _ if running && i + 1 == b => '▶',
            _ => '█',
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(spans: &[Span]) -> String {
        spans.iter().map(|s| s.content.as_ref()).collect()
    }

    #[test]
    fn la_barra_tiene_resolucion_de_octavos_y_ancho_fijo() {
        assert_eq!(cells(0.0, 10), (0, None, 10));
        assert_eq!(cells(100.0, 10), (10, None, 0));
        assert_eq!(cells(55.0, 10), (5, Some('▌'), 4), "5,5 celdas = 5 llenas y media");
        assert_eq!(cells(250.0, 4), (4, None, 0), "se acota");
        let t = Theme::mono();
        for pct in [0.0, 3.0, 49.9, 77.7, 100.0] {
            assert_eq!(text(&bar(pct, 17, t.accent, &[], &t)).chars().count(), 17, "{pct}");
        }
    }

    #[test]
    fn las_marcas_van_en_su_sitio_y_el_ritmo_se_ve_tambien_sobre_lo_lleno() {
        let t = Theme::mono();
        let s = text(&bar(20.0, 10, t.accent, &[(70.0, false), (85.0, false)], &t));
        assert_eq!(s, "██░░░░░┊┊░");
        let s = text(&bar(60.0, 10, t.accent, &[(30.0, true)], &t));
        assert_eq!(s.chars().nth(3), Some(PACE));
    }

    #[test]
    fn el_ritmo_compara_lo_usado_con_lo_transcurrido() {
        let week = 7 * 86_400;
        assert_eq!(elapsed_pct(week, 0, 100), None);
        assert_eq!(elapsed_pct(week, 100, 200), None, "ya reinició");
        let half = elapsed_pct(week, 1_000 + week / 2, 1_000).expect("conocido");
        assert!((half - 50.0).abs() < 0.01);
        assert!((pace_delta(62.0, half) - 12.0).abs() < 0.01);
    }

    #[test]
    fn sparkline_y_gantt() {
        let levels = Theme::mono().look.glyphs.levels;
        assert_eq!(spark(&[0.0, 0.0], &levels), "▁▁");
        assert_eq!(spark(&[1.0, 2.0, 4.0], &levels).chars().last(), Some('█'));
        assert_eq!(spark(&[0.0, 4.0], &[' ', '.', ':', '-', '=', '+', '*', '#']), " #", "niveles ASCII");
        assert_eq!(gantt(0.0, 5.0, 10.0, 10, false), "█████·····");
        assert_eq!(gantt(5.0, 10.0, 10.0, 10, true), "·····████▶");
        assert_eq!(gantt(9.99, 10.0, 10.0, 10, false).chars().filter(|c| *c == '█').count(), 1, "un tramo mínimo se ve");
    }

    #[test]
    fn la_franja_cuenta_por_tramo_y_colorea_por_clase() {
        let t = Theme::mono();
        let now = Instant::now();
        let at = |secs: u64| now - Duration::from_secs(secs);
        let entry = |kind: Kind, secs: u64| LogEntry { kind, label: String::new(), sub: false, at: at(secs) };
        let log = vec![entry(Kind::Search, 200), entry(Kind::Edit, 50), entry(Kind::Shell, 5), entry(Kind::Shell, 4)];
        let s = text(&timeline(&log, now, Duration::from_secs(60), 6, &t));
        assert_eq!(s.chars().count(), 6);
        assert_eq!(s.chars().last(), Some('█'), "el tramo más cargado llega arriba");
        assert_eq!(s.chars().next(), Some('▅'), "la edición de hace 50 s, a media altura");
        assert!(s.contains('·'), "tramos vacíos; lo de hace 200 s queda fuera");
    }
}
