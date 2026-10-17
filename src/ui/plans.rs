//! Visor de un plan guardado: Markdown con scroll en casi toda la pantalla.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};

use crate::config::Theme;
use crate::markdown::{MdTheme, render};

const MARGIN: u16 = 4;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Dibuja el plan y ajusta el desplazamiento al máximo posible.
///
/// @param title título del plan.
/// @param text Markdown del plan.
/// @param scroll desplazamiento en líneas; se recorta si se pasa del final.
pub fn draw(f: &mut Frame, title: &str, text: &str, scroll: &mut u16, t: &Theme, md: &MdTheme) {
    let area = f.area();
    let rect = Rect { x: area.x + MARGIN, y: area.y + MARGIN / 2, width: area.width.saturating_sub(MARGIN * 2), height: area.height.saturating_sub(MARGIN) };
    let body = render(text, rect.width.saturating_sub(2).max(1) as usize, md);
    // Bordes (2) + línea en blanco y una de teclas (2).
    let visible = rect.height.saturating_sub(4) as usize;
    let max_scroll = body.len().saturating_sub(visible) as u16;
    *scroll = (*scroll).min(max_scroll);
    let mut lines: Vec<Line<'static>> = body.into_iter().skip(*scroll as usize).take(visible).collect();
    lines.resize(visible, Line::from(""));
    lines.push(Line::from(""));
    lines.push(Line::from(vec![
        Span::styled("[i]", fg(t.accent).add_modifier(Modifier::BOLD)),
        Span::styled(" pedir que lo implemente   ", fg(t.accent)),
        Span::styled("[↑↓ PgUp/PgDn]", fg(t.dim).add_modifier(Modifier::BOLD)),
        Span::styled(" desplazar   ", fg(t.dim)),
        Span::styled("[Esc]", fg(t.dim).add_modifier(Modifier::BOLD)),
        Span::styled(" volver a la lista", fg(t.dim)),
    ]));
    let pos = if max_scroll > 0 { format!(" · {}/{}", *scroll, max_scroll) } else { String::new() };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Double).border_style(fg(t.info)).title(Span::styled(format!("┤ PLAN · {title}{pos} ├"), fg(t.info)));
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(block), rect);
}
