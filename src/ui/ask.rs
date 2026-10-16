//! Ventana del formulario de preguntas del modelo (`AskUserQuestion`).

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};

use crate::ask::{AskForm, Row};
use crate::config::Theme;

const MAX_WIDTH: u16 = 100;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Dibuja el formulario centrado y devuelve las zonas clicables de cada fila (índice en `AskForm::rows`).
pub fn draw(f: &mut Frame, form: &AskForm, t: &Theme) -> Vec<(Rect, usize)> {
    let area = f.area();
    let width = MAX_WIDTH.min(area.width.saturating_sub(4)).max(24);
    let rows = form.rows();
    let mut lines: Vec<Line> = Vec::new();
    let mut hit_lines: Vec<(usize, usize)> = Vec::new();
    let mut row_index = 0;
    for (q, question) in form.questions.iter().enumerate() {
        if q > 0 {
            lines.push(Line::from(""));
        }
        let header = if question.header.is_empty() { String::new() } else { format!("[{}] ", question.header) };
        lines.push(Line::from(Span::styled(format!("{header}{}", question.question), fg(t.accent).add_modifier(Modifier::BOLD))));
        for (o, option) in question.options.iter().enumerate() {
            let on = form.picks[q].contains(&option.label);
            let mark = match (question.multi, on) {
                (true, true) => "[x]",
                (true, false) => "[ ]",
                (false, true) => "(●)",
                (false, false) => "( )",
            };
            let selected = form.cursor == row_index;
            let style = if selected { fg(t.accent).add_modifier(Modifier::REVERSED | Modifier::BOLD) } else if on { fg(t.accent) } else { fg(t.dim) };
            let desc = if option.description.is_empty() { String::new() } else { format!(" — {}", option.description) };
            hit_lines.push((lines.len(), row_index));
            lines.push(Line::from(Span::styled(format!("  {mark} {}{desc}", option.label), style)));
            debug_assert_eq!(rows[row_index], Row::Option { q, o });
            row_index += 1;
        }
        let selected = form.cursor == row_index;
        let typing = if selected { "█" } else { "" };
        let style = if selected { fg(t.info).add_modifier(Modifier::REVERSED) } else { fg(t.info) };
        hit_lines.push((lines.len(), row_index));
        lines.push(Line::from(Span::styled(format!("  {}: {}{typing}", AskForm::other_label(), form.others[q]), style)));
        row_index += 1;
    }
    lines.push(Line::from(""));
    let complete = form.is_complete();
    let send_style = if form.cursor == row_index { fg(if complete { t.accent } else { t.dim }).add_modifier(Modifier::REVERSED | Modifier::BOLD) } else { fg(if complete { t.accent } else { t.dim }).add_modifier(Modifier::BOLD) };
    hit_lines.push((lines.len(), row_index));
    lines.push(Line::from(vec![Span::styled("  [ ENVIAR ▶ ]", send_style), Span::styled(if complete { "" } else { "  (responde todas las preguntas)" }, fg(t.dim))]));
    lines.push(Line::from(Span::styled("↑↓ mover · Enter/Espacio elegir · escribe en «otra» · Enter envía · Esc cancela", fg(t.dim))));

    let height = (lines.len() as u16 + 2).min(area.height);
    let rect = Rect { x: area.x + (area.width - width) / 2, y: area.y + area.height.saturating_sub(height) / 2, width, height };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Double).border_style(fg(t.warn)).title(Span::styled("┤ !! INPUT REQUERIDO ├", fg(t.warn).add_modifier(Modifier::BOLD)));
    let inner = block.inner(rect);
    f.render_widget(Clear, rect);
    f.render_widget(block, rect);
    f.render_widget(Paragraph::new(lines), inner);
    hit_lines
        .into_iter()
        .filter(|(line, _)| (*line as u16) < inner.height)
        .map(|(line, idx)| (Rect::new(inner.x, inner.y + line as u16, inner.width.min(width), 1), idx))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use ratatui::{Terminal, backend::TestBackend};
    use serde_json::json;

    fn form() -> AskForm {
        AskForm::from_input("r", &json!({"questions": [{"question": "¿Color?", "header": "Color", "options": [{"label": "Rojo", "description": "cálido"}, {"label": "Azul"}]}]})).expect("form")
    }

    fn render(form: &AskForm) -> (String, Vec<(Rect, usize)>) {
        let mut t = Terminal::new(TestBackend::new(100, 30)).expect("terminal");
        let mut hits = Vec::new();
        t.draw(|f| hits = draw(f, form, &Theme::mono())).expect("draw");
        (t.backend().buffer().content().iter().map(|c| c.symbol()).collect(), hits)
    }

    #[test]
    fn dibuja_preguntas_opciones_otra_y_enviar() {
        let (s, hits) = render(&form());
        for expected in ["INPUT REQUERIDO", "[Color] ¿Color?", "( ) Rojo — cálido", "( ) Azul", "✎ otra", "ENVIAR"] {
            assert!(s.contains(expected), "falta {expected}");
        }
        assert_eq!(hits.len(), 4, "dos opciones, otra y enviar");
    }

    #[test]
    fn marca_la_eleccion_y_muestra_el_texto_libre() {
        let mut f = form();
        f.toggle(0, 1);
        let (s, _) = render(&f);
        assert!(s.contains("(●) Azul"));
        f.cursor = 2;
        f.type_other(0, 'h');
        let (s, _) = render(&f);
        assert!(s.contains("✎ otra: h█") && s.contains("( ) Azul"));
    }
}
