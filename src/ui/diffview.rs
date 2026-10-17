//! Dibujo de diffs: cabecera `@@ archivo +N −M` y líneas con fondo tintado a todo el ancho.

use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use unicode_width::UnicodeWidthStr;

use super::panel::truncate_line;
use crate::config::Theme;
use crate::diff::{DiffLine, Op};

/// Cabecera de un diff: `@@ archivo  +3 −1`.
pub fn header(file: &str, added: usize, removed: usize, t: &Theme) -> Line<'static> {
    Line::from(vec![
        Span::styled("@@ ", Style::default().fg(t.info)),
        Span::styled(file.to_string(), Style::default().fg(t.info).add_modifier(Modifier::BOLD)),
        Span::styled(format!("  +{added}"), Style::default().fg(t.accent)),
        Span::styled(format!(" −{removed}"), Style::default().fg(t.error)),
    ])
}

/// Una línea del diff con signo, color y fondo; el fondo se rellena hasta `width` para leerse como bloque.
fn row(line: &DiffLine, width: usize, t: &Theme) -> Line<'static> {
    let (sign, style) = match line.op {
        Op::Add => ("+ ", Style::default().fg(t.accent).bg(t.add_bg)),
        Op::Del => ("- ", Style::default().fg(t.error).bg(t.del_bg)),
        Op::Same => ("  ", Style::default().fg(t.muted)),
    };
    let text = format!("{sign}{}", line.text.replace('\t', "    "));
    let pad = width.saturating_sub(text.width());
    let full = if line.op == Op::Same { text } else { format!("{text}{}", " ".repeat(pad)) };
    truncate_line(Line::from(Span::styled(full, style)), width)
}

/// Líneas de un diff listas para dibujar.
///
/// @param lines líneas visibles (`None` = salto entre tramos, se dibuja `⋯`).
/// @param hidden líneas que no entraron; si hay, se añade `… +N líneas`.
/// @param width ancho disponible.
/// @param t tema.
pub fn body(lines: &[Option<DiffLine>], hidden: usize, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let mut out: Vec<Line<'static>> = lines
        .iter()
        .map(|l| match l {
            Some(l) => row(l, width, t),
            None => Line::from(Span::styled("  ⋯", Style::default().fg(t.border))),
        })
        .collect();
    if hidden > 0 {
        out.push(Line::from(Span::styled(format!("  … +{hidden} líneas"), Style::default().fg(t.muted))));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diff::line_diff;

    #[test]
    fn las_lineas_cambiadas_llenan_el_ancho_y_el_salto_se_ve() {
        let t = Theme::mono();
        let d: Vec<Option<DiffLine>> = line_diff("a\nb", "a\nc").into_iter().map(Some).chain([None]).collect();
        let out = body(&d, 3, 20, &t);
        let text: Vec<String> = out.iter().map(|l| l.spans.iter().map(|s| s.content.as_ref()).collect()).collect();
        assert_eq!(text[0], "  a");
        assert_eq!(text[1].width(), 20, "la quitada ocupa todo el ancho");
        assert!(text[1].starts_with("- b") && text[2].starts_with("+ c"));
        assert_eq!(text[3], "  ⋯");
        assert!(text[4].contains("+3 líneas"));
    }
}
