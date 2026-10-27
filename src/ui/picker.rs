//! Ventana modal genérica: lista seleccionable y/o campo de texto (proyectos, sesiones, confirmaciones).

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Clear, Paragraph};
use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

use crate::config::Theme;
use crate::theme::Weight;
use crate::markdown::wrap_spans;

const MAX_WIDTH: u16 = 90;
const MAX_ROWS: usize = 14;
/// Líneas que se reservan para la ayuda, así la lista no salta al cambiar de fila.
const HELP_ROWS: usize = 2;

/// Papel de un trozo de texto; el color sale del tema.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Tone {
    #[default]
    Normal,
    Accent,
    Muted,
    Ok,
    Warn,
    Info,
}

/// Lo que la ventana muestra; la aplicación lo arma en cada cuadro.
#[derive(Debug, Clone, Default)]
pub struct ModalView {
    pub title: String,
    pub rows: Vec<String>,
    /// Filas con estilo por trozos; si existe la de una fila, se pinta en lugar de `rows`.
    pub cells: Vec<Vec<(String, Tone)>>,
    pub selected: Option<usize>,
    /// Texto de ayuda de teclas, última línea (si no hay `hints`).
    pub hint: String,
    /// Atajos `(tecla, acción)` en orden de importancia: se muestran los que caben.
    pub hints: Vec<(String, String)>,
    /// Campo de texto: (valor, posición del cursor en celdas).
    pub input: Option<(String, usize)>,
    /// Etiqueta delante del campo de texto (`buscar: `, `ruta: `…).
    pub input_label: String,
    pub error: Option<String>,
    /// Aviso arriba del todo.
    pub message: Option<String>,
    /// Ayuda de la fila seleccionada, bajo la lista y con altura fija.
    pub help: Option<String>,
    /// Resultado de la última acción.
    pub status: Option<(Tone, String)>,
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

fn tone(t: &Theme, tone: Tone) -> Style {
    fg(match tone {
        Tone::Normal | Tone::Muted => t.muted,
        Tone::Accent | Tone::Ok => t.accent,
        Tone::Warn => t.warn,
        Tone::Info => t.info,
    })
}

/// Texto ajustado al ancho en varias líneas.
fn wrapped(text: &str, style: Style, width: usize) -> Vec<Line<'static>> {
    if text.is_empty() {
        return Vec::new();
    }
    wrap_spans(&[Span::styled(text.to_string(), style)], width)
}

/// Recorta una fila al ancho y marca el corte con «…».
fn fit(spans: Vec<Span<'static>>, width: usize) -> Vec<Span<'static>> {
    let mut out = Vec::new();
    let mut used = 0;
    for span in spans {
        let w = span.content.width();
        if used + w <= width {
            used += w;
            out.push(span);
            continue;
        }
        let room = width.saturating_sub(used + 1);
        let mut text = String::new();
        let mut taken = 0;
        for c in span.content.chars() {
            let cw = c.width().unwrap_or(0);
            if taken + cw > room {
                break;
            }
            taken += cw;
            text.push(c);
        }
        text.push('…');
        out.push(Span::styled(text, span.style));
        break;
    }
    out
}

/// Primera fila visible: la selección queda hacia el centro, sin pasarse del final.
fn scroll_start(selected: Option<usize>, total: usize, shown: usize) -> usize {
    let sel = selected.unwrap_or(0);
    sel.saturating_sub(shown / 2).min(total.saturating_sub(shown))
}

/// Recorta el campo a `width` celdas y desplaza su inicio para conservar el cursor.
/// Recibe cursor en celdas; devuelve el texto visible y su cursor relativo.
fn input_window(value: &str, cursor: usize, width: usize) -> (String, usize) {
    let cursor = cursor.min(value.width());
    let target = cursor.saturating_sub(width.saturating_sub(1));
    let mut skipped = 0;
    let visible: String = value.chars().skip_while(|c| {
        if skipped >= target { return false; }
        skipped += c.width().unwrap_or(0);
        true
    }).collect();
    (visible, cursor.saturating_sub(skipped))
}

/// Dibuja la ventana centrada y devuelve las zonas clicables de las filas.
///
/// Error, estado y atajos tienen prioridad: si falta altura se muestran menos filas, nunca se cortan ellos.
pub fn draw(f: &mut Frame, view: &ModalView, t: &Theme) -> Vec<(Rect, usize)> {
    let area = f.area();
    let width = MAX_WIDTH.min(area.width.saturating_sub(4)).max(20);
    let inner_w = width.saturating_sub(2) as usize;
    let message = view.message.as_deref().map(|m| wrapped(m, fg(t.warn), inner_w)).unwrap_or_default();
    let mut help = view.help.as_deref().map(|h| wrapped(h, fg(t.muted), inner_w)).unwrap_or_default();
    if view.help.is_some() {
        help.resize(help.len().max(HELP_ROWS), Line::from(""));
    }
    let error = view.error.as_deref().map(|e| wrapped(e, fg(t.error), inner_w)).unwrap_or_default();
    let status = view.status.as_ref().map(|(tn, s)| wrapped(s, tone(t, *tn).add_modifier(Modifier::BOLD), inner_w)).unwrap_or_default();
    let hint = if view.hints.is_empty() { wrapped(&view.hint, fg(t.dim), inner_w) } else { vec![super::hints_line(&view.hints, inner_w, t)] };
    let top = if message.is_empty() { 0 } else { message.len() + 1 };
    let fixed = top + usize::from(view.input.is_some()) * 2 + help.len() + error.len() + status.len() + hint.len();
    let room = (area.height as usize).saturating_sub(fixed + 2);
    let shown_rows = view.rows.len().min(MAX_ROWS).min(room);
    let height = (shown_rows + fixed + 2).min(area.height as usize) as u16;
    let rect = Rect { x: area.x + (area.width - width) / 2, y: area.y + (area.height.saturating_sub(height)) / 2, width, height };
    let block = t.block(Weight::Modal, &view.title, t.accent, true);
    let inner = block.inner(rect);
    f.render_widget(Clear, rect);
    f.render_widget(block, rect);
    let mut lines: Vec<Line> = message;
    if top > 0 {
        lines.push(Line::from(""));
    }
    let input = view.input.as_ref().map(|(value, cursor)| input_window(value, *cursor, inner_w.saturating_sub(view.input_label.width())));
    if let Some((value, _)) = &input {
        lines.push(Line::from(vec![Span::styled(view.input_label.clone(), fg(t.dim)), Span::raw(value.clone())]));
        lines.push(Line::from(""));
    }
    let mut hits = Vec::new();
    for (i, row) in view.rows.iter().enumerate().skip(scroll_start(view.selected, view.rows.len(), shown_rows)).take(shown_rows) {
        let selected = view.selected == Some(i);
        hits.push((Rect::new(inner.x, inner.y + lines.len() as u16, inner.width, 1), i));
        lines.push(row_line(view, i, row, selected, inner_w, t));
    }
    lines.extend(help);
    lines.extend(error);
    lines.extend(status);
    lines.extend(hint);
    f.render_widget(Paragraph::new(lines), inner);
    if let Some((value, cursor)) = &input {
        let prefix = view.input_label.width() as u16;
        let x = inner.x + prefix + (*cursor).min(value.width()) as u16;
        let y = inner.y + top as u16;
        if x < inner.x + inner.width && y < inner.y + inner.height {
            f.set_cursor_position((x, y));
        }
    }
    hits
}

/// Una fila de la lista: con sus colores por trozo, o resaltada entera si está seleccionada.
fn row_line(view: &ModalView, i: usize, row: &str, selected: bool, width: usize, t: &Theme) -> Line<'static> {
    let marker = Span::raw(if selected { "▶ " } else { "  " });
    let mut spans = vec![marker];
    match view.cells.get(i) {
        Some(cells) if !selected => spans.extend(cells.iter().map(|(text, tn)| Span::styled(text.clone(), tone(t, *tn)))),
        _ => spans.push(Span::raw(row.to_string())),
    }
    let style = if selected { fg(t.accent).add_modifier(Modifier::BOLD | Modifier::REVERSED) } else if view.cells.get(i).is_some() { Style::default() } else { fg(t.dim) };
    Line::from(fit(spans, width)).style(style)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn campo_largo_conserva_el_cursor_visible() {
        assert_eq!(input_window("/ruta/larga/repo", 16, 8), ("ga/repo".into(), 7));
        assert_eq!(input_window("界界repo", 8, 5), ("repo".into(), 4));
        assert_eq!(input_window("/ruta/larga/repo", 2, 8).1, 2);
    }

    #[test]
    fn recorta_con_puntos_suspensivos() {
        let spans = fit(vec![Span::raw("abc"), Span::raw("defgh")], 6);
        let text: String = spans.iter().map(|s| s.content.to_string()).collect();
        assert_eq!(text, "abcde…");
        let spans = fit(vec![Span::raw("abc")], 6);
        assert_eq!(spans.len(), 1, "lo que cabe no se toca");
    }

    #[test]
    fn la_seleccion_queda_visible_hacia_el_centro() {
        assert_eq!(scroll_start(Some(0), 50, 10), 0);
        assert_eq!(scroll_start(Some(20), 50, 10), 15);
        assert_eq!(scroll_start(Some(49), 50, 10), 40);
        assert_eq!(scroll_start(Some(3), 5, 10), 0);
    }

    #[test]
    fn en_poca_altura_se_ven_error_y_atajos() {
        let view = ModalView {
            title: "T".into(),
            rows: (0..40).map(|i| format!("fila {i}")).collect(),
            selected: Some(0),
            error: Some("algo falló".into()),
            hints: vec![("Esc".into(), "cerrar".into())],
            help: Some("ayuda".into()),
            input: Some((String::new(), 0)),
            ..ModalView::default()
        };
        let mut term = ratatui::Terminal::new(ratatui::backend::TestBackend::new(80, 14)).expect("terminal");
        term.draw(|f| {
            draw(f, &view, &Theme::mono());
        })
        .expect("dibuja");
        let screen: String = term.backend().buffer().content().iter().map(|c| c.symbol()).collect();
        assert!(screen.contains("algo falló") && screen.contains("Esc cerrar") && screen.contains("fila 0"), "{screen}");
    }
}
