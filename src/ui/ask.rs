//! Ventana del formulario de preguntas del modelo (`AskUserQuestion`).

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Clear, Paragraph};

use crate::ask::{AskForm, Row};
use crate::config::Theme;
use crate::theme::Weight;
use crate::markdown::wrap_spans;

const MAX_WIDTH: u16 = 100;
const OTHER_OPTIONAL: &str = "✎ otra (opcional)";

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Añade `text` envuelto al ancho; si es una fila elegible, cada línea envuelta es clicable.
fn push_wrapped(lines: &mut Vec<Line<'static>>, hits: &mut Vec<(usize, usize)>, text: String, style: Style, width: usize, row: Option<usize>) {
    for line in wrap_spans(&[Span::styled(text, style)], width) {
        if let Some(r) = row {
            hits.push((lines.len(), r));
        }
        lines.push(line);
    }
}

/// Dibuja el formulario centrado y devuelve las zonas clicables de cada fila (índice en `AskForm::rows`).
///
/// Las preguntas y opciones largas se envuelven; si no cabe todo, se desplaza para que la fila elegida se vea.
pub fn draw(f: &mut Frame, form: &AskForm, t: &Theme) -> Vec<(Rect, usize)> {
    let full = f.area();
    let area = Rect { x: full.x, y: full.y, width: full.width, height: full.height.saturating_sub(1) };
    let width = MAX_WIDTH.min(area.width.saturating_sub(4)).max(24);
    let text_w = width.saturating_sub(2) as usize;
    let rows = form.rows();
    let mut lines: Vec<Line<'static>> = Vec::new();
    let mut hit_lines: Vec<(usize, usize)> = Vec::new();
    let mut row_index = 0;
    let total_q = form.questions.len();
    for (q, question) in form.questions.iter().enumerate() {
        if q > 0 {
            lines.push(Line::from(""));
        }
        if total_q > 1 {
            push_wrapped(&mut lines, &mut hit_lines, format!("Pregunta {}/{total_q}", q + 1), fg(t.dim), text_w, None);
        }
        let header = if question.header.is_empty() { String::new() } else { format!("[{}] ", question.header) };
        let multi = if question.multi { " · varias" } else { "" };
        push_wrapped(&mut lines, &mut hit_lines, format!("{header}{}{multi}", question.question), fg(t.accent).add_modifier(Modifier::BOLD), text_w, None);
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
            push_wrapped(&mut lines, &mut hit_lines, format!("  {mark} {}{desc}", option.label), style, text_w, Some(row_index));
            debug_assert_eq!(rows[row_index], Row::Option { q, o });
            row_index += 1;
        }
        let selected = form.cursor == row_index;
        let typing = if selected { "█" } else { "" };
        let style = if selected { fg(t.info).add_modifier(Modifier::REVERSED) } else { fg(t.info) };
        let answer = if question.secret { "•".repeat(form.others[q].chars().count()) } else { form.others[q].clone() };
        let other = if question.secret { "secreto" } else { OTHER_OPTIONAL };
        push_wrapped(&mut lines, &mut hit_lines, format!("  {other}: {answer}{typing}"), style, text_w, Some(row_index));
        row_index += 1;
    }
    lines.push(Line::from(""));
    let complete = form.is_complete();
    let send_style = if form.cursor == row_index { fg(if complete { t.accent } else { t.dim }).add_modifier(Modifier::REVERSED | Modifier::BOLD) } else { fg(if complete { t.accent } else { t.dim }).add_modifier(Modifier::BOLD) };
    hit_lines.push((lines.len(), row_index));
    lines.push(Line::from(vec![Span::styled("  [ ENVIAR ▶ ]", send_style), Span::styled(if complete { "" } else { "  (responde todas las preguntas)" }, fg(t.dim))]));
    lines.extend(wrap_spans(&[Span::styled("↑↓ mover · Enter/Espacio elegir · escribe en «otra» · Enter envía · Esc cancela", fg(t.dim))], text_w));

    let height = (lines.len() as u16 + 2).min(area.height);
    let rect = Rect { x: area.x + (area.width - width) / 2, y: area.y + area.height.saturating_sub(height) / 2, width, height };
    let block = t.block(Weight::Modal, "Pregunta", t.info, true);
    let inner = block.inner(rect);
    let offset = scroll_for_cursor(&hit_lines, form.cursor, inner.height as usize, lines.len());
    f.render_widget(Clear, rect);
    f.render_widget(block, rect);
    f.render_widget(Paragraph::new(lines.into_iter().skip(offset).collect::<Vec<_>>()), inner);
    hit_lines
        .into_iter()
        .filter(|(line, _)| *line >= offset && line - offset < inner.height as usize)
        .map(|(line, idx)| (Rect::new(inner.x, inner.y + (line - offset) as u16, inner.width.min(width), 1), idx))
        .collect()
}

/// Primera línea visible para que la fila elegida quepa en `room` líneas.
fn scroll_for_cursor(hits: &[(usize, usize)], cursor: usize, room: usize, total: usize) -> usize {
    let Some(last) = hits.iter().filter(|(_, r)| *r == cursor).map(|(l, _)| *l).max() else { return 0 };
    let max = total.saturating_sub(room);
    (last + 1).saturating_sub(room).min(max)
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
        for expected in ["Pregunta", "[Color] ¿Color?", "( ) Rojo — cálido", "( ) Azul", "✎ otra (opcional)", "ENVIAR"] {
            assert!(s.contains(expected), "falta {expected}");
        }
        assert_eq!(hits.len(), 4, "dos opciones, otra y enviar");
    }

    #[test]
    fn las_preguntas_secretas_no_muestran_el_texto_libre() {
        let mut form = AskForm::from_input("r", &json!({ "questions": [{ "id": "s", "question": "Dato", "isSecret": true }] })).unwrap();
        for c in "dato-privado".chars() { form.type_other(0, c); }
        let (screen, _) = render(&form);
        assert!(!screen.contains("dato-privado"));
        assert!(screen.contains("••••"));
        assert_eq!(form.answers()["s"], "dato-privado");
    }

    #[test]
    fn las_opciones_largas_se_envuelven_y_cada_linea_es_clicable() {
        let long = "una descripción muy larga ".repeat(8);
        let f = AskForm::from_input("r", &json!({"questions": [{"question": "¿Cuál?", "options": [{"label": "A", "description": long}, {"label": "B"}]}]})).expect("form");
        let (s, hits) = render(&f);
        assert!(s.contains("( ) B") && s.contains("ENVIAR"), "nada queda fuera: {s}");
        assert!(hits.iter().filter(|(_, row)| *row == 0).count() >= 2, "la opción envuelta ocupa varias líneas clicables");
    }

    #[test]
    fn con_muchas_opciones_la_elegida_siempre_se_ve() {
        let options: Vec<_> = (0..60).map(|i| json!({"label": format!("opción {i}")})).collect();
        let mut f = AskForm::from_input("r", &json!({"questions": [{"question": "¿Cuál?", "options": options}]})).expect("form");
        f.cursor = 55;
        let (s, hits) = render(&f);
        assert!(s.contains("opción 55") && hits.iter().any(|(_, row)| *row == 55), "{s}");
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
        assert!(s.contains("✎ otra (opcional): h█") && s.contains("( ) Azul"));
    }
}
