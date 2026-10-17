//! Ventana modal genérica: lista seleccionable y/o campo de texto (proyectos, sesiones, confirmaciones).

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};
use unicode_width::UnicodeWidthStr;

use crate::config::Theme;

const MAX_WIDTH: u16 = 90;
const MAX_ROWS: usize = 14;

/// Lo que la ventana muestra; la aplicación lo arma en cada cuadro.
#[derive(Debug, Clone, Default)]
pub struct ModalView {
    pub title: String,
    pub rows: Vec<String>,
    pub selected: Option<usize>,
    /// Texto de ayuda de teclas, última línea.
    pub hint: String,
    /// Campo de texto: (valor, posición del cursor en celdas).
    pub input: Option<(String, usize)>,
    /// Etiqueta delante del campo de texto (`buscar: `, `ruta: `…).
    pub input_label: String,
    pub error: Option<String>,
    pub message: Option<String>,
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Dibuja la ventana centrada y devuelve las zonas clicables de las filas.
pub fn draw(f: &mut Frame, view: &ModalView, t: &Theme) -> Vec<(Rect, usize)> {
    let area = f.area();
    let width = MAX_WIDTH.min(area.width.saturating_sub(4)).max(20);
    let shown_rows = view.rows.len().min(MAX_ROWS);
    let extra = usize::from(view.input.is_some()) * 2 + usize::from(view.error.is_some()) + usize::from(view.message.is_some()) * 2;
    let height = (shown_rows + extra + 4).min(area.height as usize) as u16;
    let rect = Rect { x: area.x + (area.width - width) / 2, y: area.y + (area.height.saturating_sub(height)) / 2, width, height };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Double).border_style(fg(t.accent)).title(Span::styled(format!("┤ {} ├", view.title), fg(t.accent).add_modifier(Modifier::BOLD)));
    let inner = block.inner(rect);
    f.render_widget(Clear, rect);
    f.render_widget(block, rect);
    let mut lines: Vec<Line> = Vec::new();
    if let Some(m) = &view.message {
        lines.push(Line::from(Span::styled(m.clone(), fg(t.warn))));
        lines.push(Line::from(""));
    }
    if let Some((value, _)) = &view.input {
        lines.push(Line::from(vec![Span::styled(view.input_label.clone(), fg(t.dim)), Span::raw(value.clone())]));
        lines.push(Line::from(""));
    }
    let start = view.selected.map_or(0, |s| s.saturating_sub(shown_rows.saturating_sub(1)));
    let mut hits = Vec::new();
    for (i, row) in view.rows.iter().enumerate().skip(start).take(shown_rows) {
        let selected = view.selected == Some(i);
        let style = if selected { fg(t.accent).add_modifier(Modifier::BOLD | Modifier::REVERSED) } else { fg(t.dim) };
        hits.push((Rect::new(inner.x, inner.y + lines.len() as u16, inner.width, 1), i));
        lines.push(Line::from(Span::styled(format!("{} {row}", if selected { "▶" } else { " " }), style)));
    }
    if let Some(e) = &view.error {
        lines.push(Line::from(Span::styled(e.clone(), fg(t.error))));
    }
    lines.push(Line::from(Span::styled(view.hint.clone(), fg(t.dim))));
    f.render_widget(Paragraph::new(lines), inner);
    if let Some((value, cursor)) = &view.input {
        let prefix = view.input_label.width() as u16;
        let x = inner.x + prefix + (*cursor).min(value.width()) as u16;
        let y = inner.y + u16::from(view.message.is_some()) * 2;
        if x < inner.x + inner.width && y < inner.y + inner.height {
            f.set_cursor_position((x, y));
        }
    }
    hits
}
