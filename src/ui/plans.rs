//! Visor de Markdown con scroll en casi toda la pantalla (planes guardados, historial del swarm).

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};

use crate::config::Theme;
use crate::markdown::render;

const MARGIN: u16 = 4;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Dibuja el texto y ajusta el desplazamiento al máximo posible.
///
/// @param title título completo de la ventana.
/// @param text Markdown a mostrar.
/// @param scroll desplazamiento en líneas; se recorta si se pasa del final.
/// @param action tecla y texto de la acción principal, si la hay.
/// @param back qué hace `Esc`.
pub fn draw(f: &mut Frame, title: &str, text: &str, scroll: &mut u16, action: Option<(&str, &str)>, back: &str, t: &Theme) {
    let area = f.area();
    let rect = Rect { x: area.x + MARGIN, y: area.y + MARGIN / 2, width: area.width.saturating_sub(MARGIN * 2), height: area.height.saturating_sub(MARGIN) };
    let body = render(text, rect.width.saturating_sub(2).max(1) as usize, &super::md_theme(t));
    // Bordes (2) + línea en blanco y una de teclas (2).
    let visible = rect.height.saturating_sub(4) as usize;
    let max_scroll = body.len().saturating_sub(visible) as u16;
    *scroll = (*scroll).min(max_scroll);
    let mut lines: Vec<Line<'static>> = body.into_iter().skip(*scroll as usize).take(visible).collect();
    lines.resize(visible, Line::from(""));
    lines.push(Line::from(""));
    let mut keys = Vec::new();
    if let Some((key, what)) = action {
        keys.push(Span::styled(format!("[{key}]"), fg(t.accent).add_modifier(Modifier::BOLD)));
        keys.push(Span::styled(format!(" {what}   "), fg(t.accent)));
    }
    keys.extend([
        Span::styled("[↑↓ PgUp/PgDn]", fg(t.dim).add_modifier(Modifier::BOLD)),
        Span::styled(" desplazar   ", fg(t.dim)),
        Span::styled("[Esc]", fg(t.dim).add_modifier(Modifier::BOLD)),
        Span::styled(format!(" {back}"), fg(t.dim)),
    ]);
    lines.push(Line::from(keys));
    let pos = if max_scroll > 0 { format!(" · {}/{}", *scroll, max_scroll) } else { String::new() };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Double).border_style(fg(t.info)).title(Span::styled(format!("┤ {title}{pos} ├"), fg(t.info)));
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(block), rect);
}
