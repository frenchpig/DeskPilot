//! Lista de sugerencias (`/comando`, `@archivo`) que se abre justo encima de la entrada.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};
use unicode_width::UnicodeWidthStr;

use super::panel::truncate_line;
use crate::complete::{Kind, Popup};
use crate::config::Theme;

const MAX_WIDTH: u16 = 90;
const MIN_LABEL: usize = 18;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Dibuja la lista encima de `input` (la caja de entrada), alineada a su izquierda.
pub fn draw(f: &mut Frame, input: Rect, popup: &Popup, t: &Theme) {
    let rows = popup.items.len() as u16 + 3;
    let height = rows.min(input.y);
    let rect = Rect { x: input.x, y: input.y.saturating_sub(height), width: input.width.min(MAX_WIDTH), height };
    if height < 3 {
        return;
    }
    let inner_w = rect.width.saturating_sub(2) as usize;
    // `clamp` entra en pánico si el mínimo supera al máximo (ventanas estrechas).
    let label_w = popup.items.iter().map(|i| i.label.width()).max().unwrap_or(0).max(MIN_LABEL).min(inner_w / 2);
    let mut lines: Vec<Line<'static>> = popup
        .items
        .iter()
        .enumerate()
        .map(|(i, item)| {
            let chosen = i == popup.sel;
            let style = if chosen { fg(t.accent).add_modifier(Modifier::BOLD | Modifier::REVERSED) } else { fg(t.accent) };
            let pad = label_w.saturating_sub(item.label.width());
            let line = Line::from(vec![
                Span::styled(format!("{} {}{}", if chosen { "▶" } else { " " }, item.label, " ".repeat(pad)), style),
                Span::styled(format!("  {}", item.detail.lines().next().unwrap_or_default()), fg(t.dim)),
            ]);
            truncate_line(line, inner_w)
        })
        .collect();
    lines.push(Line::from(Span::styled("↑↓ elegir · Tab/Enter completar · Esc cerrar", fg(t.dim))));
    let title = match popup.kind {
        Kind::Command => "┤ COMANDOS ├",
        Kind::File => "┤ ARCHIVOS · @mención ├",
    };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Rounded).border_style(fg(t.info)).title(Span::styled(title, fg(t.info)));
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(block), rect);
}
