//! Pantalla de carga al arrancar: verificación de la instalación compartida con Codex y Cursor.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph};

use super::panel::truncate_line;
use crate::config::Theme;
use crate::startup::{Startup, Step};
use crate::sync::COMPONENTS;

const SPIN: [&str; 10] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const WIDTH: u16 = 72;
/// Detalles (ajenos, fallos, avisos) que se listan como mucho.
const MAX_DETAILS: usize = 8;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Fila de una parte: icono, nombre y estado.
fn step_line(name: &str, step: &Step, frame: u64, t: &Theme) -> Line<'static> {
    let (icon, color, status) = match step {
        Step::Pending => ("○".to_string(), t.border, "pendiente".to_string()),
        Step::Checking => (SPIN[(frame as usize) % SPIN.len()].to_string(), t.warn, "verificando…".to_string()),
        Step::Ok(0) => ("✓".to_string(), t.accent, "al día".to_string()),
        Step::Ok(n) => ("✓".to_string(), t.info, format!("sincronizado · {n} cambios")),
        Step::Issues { applied, foreign, errors } => ("!".to_string(), if errors.is_empty() { t.warn } else { t.error }, format!("{applied} cambios · {} ajenos · {} fallos", foreign.len(), errors.len())),
    };
    Line::from(vec![Span::styled(format!("  {icon} "), fg(color).add_modifier(Modifier::BOLD)), Span::styled(format!("{name:<16}"), fg(t.muted)), Span::styled(status, fg(color))])
}

/// Dibuja la pantalla de verificación centrada.
///
/// @param s estado de la verificación.
/// @param frame cuadro de animación (para el indicador).
pub fn draw(f: &mut Frame, s: &Startup, frame: u64, t: &Theme) {
    let area = f.area();
    let width = WIDTH.min(area.width.saturating_sub(2));
    let inner = width.saturating_sub(4) as usize;
    let mut lines = vec![
        Line::from(Span::styled("▓▒░ AGENT://TEAM ░▒▓", fg(t.accent).add_modifier(Modifier::BOLD))),
        Line::from(Span::styled("verificando la instalación compartida con Codex y Cursor", fg(t.muted))),
        Line::from(""),
    ];
    lines.extend(COMPONENTS.iter().zip(&s.steps).map(|(name, step)| step_line(name, step, frame, t)));
    let mut details: Vec<(String, ratatui::style::Color)> = Vec::new();
    for step in &s.steps {
        if let Step::Issues { foreign, errors, .. } = step {
            details.extend(foreign.iter().map(|d| (format!("~ ajeno, sin tocar: {d}"), t.warn)));
            details.extend(errors.iter().map(|e| (format!("✗ {e}"), t.error)));
        }
    }
    details.extend(s.notes.iter().map(|n| (format!("· {n}"), t.info)));
    if let Some(e) = &s.failed {
        details.push((format!("✗ {e}"), t.error));
    }
    if !details.is_empty() {
        lines.push(Line::from(""));
        let more = details.len().saturating_sub(MAX_DETAILS);
        lines.extend(details.into_iter().take(MAX_DETAILS).map(|(text, color)| truncate_line(Line::from(Span::styled(text, fg(color))), inner)));
        if more > 0 {
            lines.push(Line::from(Span::styled(format!("  … y {more} más (agent-claude sync --dry-run)"), fg(t.muted))));
        }
    }
    lines.push(Line::from(""));
    let hint = match (s.finished, s.has_news()) {
        (false, _) => "Esc oculta esta pantalla (la verificación sigue)",
        (true, true) => "cualquier tecla continúa · lo ajeno se aplica con `agent-claude sync --force`",
        (true, false) => "todo al día",
    };
    lines.push(Line::from(Span::styled(hint, fg(t.muted).add_modifier(Modifier::ITALIC))));
    let height = (lines.len() as u16 + 2).min(area.height);
    let rect = Rect { x: area.x + area.width.saturating_sub(width) / 2, y: area.y + area.height.saturating_sub(height) / 2, width, height };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Double).border_style(fg(t.accent)).title(Span::styled("┤ INICIO ├", fg(t.accent).add_modifier(Modifier::BOLD)));
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(block), rect);
}
