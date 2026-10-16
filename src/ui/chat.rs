//! Chat de la sesión (columna izquierda) en tres modos, como `/chat` del mod v1.0.

use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};

use super::boxes::kind_style;
use super::panel::{mini_box, truncate_line};
use crate::config::Theme;
use crate::markdown::{MdTheme, render, wrap_spans};
use crate::model::{ChatItem, State, ToolStatus};
use crate::robots::mini_robot;

/// Cómo se dibuja el chat.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatMode {
    /// Respuestas plegadas a una línea y herramientas ocultas salvo errores.
    Zen,
    /// Respuestas enmarcadas y herramientas como insignias.
    Hacker,
    /// Texto corrido sin marcos.
    Original,
}

impl ChatMode {
    /// Lee el modo del config; un valor desconocido da `Hacker`.
    pub fn parse(name: &str) -> ChatMode {
        match name {
            "zen" => ChatMode::Zen,
            "original" => ChatMode::Original,
            _ => ChatMode::Hacker,
        }
    }

    /// Siguiente modo del ciclo zen → hacker → original.
    pub fn next(self) -> ChatMode {
        match self {
            ChatMode::Zen => ChatMode::Hacker,
            ChatMode::Hacker => ChatMode::Original,
            ChatMode::Original => ChatMode::Zen,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            ChatMode::Zen => "zen",
            ChatMode::Hacker => "hacker",
            ChatMode::Original => "original",
        }
    }
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

fn user_lines(text: &str, t: &Theme, width: usize) -> Vec<Line<'static>> {
    let spans = [Span::styled(format!("❯ {text}"), fg(t.info))];
    wrap_spans(&spans, width)
}

fn assistant(text: &str, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize) -> Vec<Line<'static>> {
    match mode {
        ChatMode::Zen => {
            let first = text.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
            let more = text.lines().filter(|l| !l.trim().is_empty()).count().saturating_sub(1);
            let suffix = if more > 0 { format!(" (+{more} líneas)") } else { String::new() };
            vec![truncate_line(Line::from(vec![Span::styled("◀ ", fg(t.accent)), Span::raw(first.to_string()), Span::styled(suffix, fg(t.dim))]), width)]
        }
        ChatMode::Hacker => mini_box("◀ orquestador ::", t.accent, render(text, width.saturating_sub(4), md), width),
        ChatMode::Original => render(text, width, md),
    }
}

/// Líneas del chat listas para dibujar.
///
/// @param state estado de la sesión.
/// @param mode modo del chat.
/// @param t colores.
/// @param md estilos de Markdown.
/// @param width ancho disponible.
pub fn lines(state: &State, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize) -> Vec<Line<'static>> {
    let mut out: Vec<Line<'static>> = Vec::new();
    for item in &state.chat {
        match item {
            ChatItem::User(text) => {
                out.extend(user_lines(text, t, width));
                out.push(Line::from(""));
            }
            ChatItem::Assistant(text) => {
                out.extend(assistant(text, mode, t, md, width));
                out.push(Line::from(""));
            }
            ChatItem::Tool { label, kind, status, .. } => {
                if mode == ChatMode::Zen && *status != ToolStatus::Failed && *status != ToolStatus::Running {
                    continue;
                }
                let (icon, tag, color) = kind_style(*kind, t);
                let mark = match status {
                    ToolStatus::Running => ("…", t.warn),
                    ToolStatus::Done => ("✔", t.dim),
                    ToolStatus::Failed => ("✗", t.error),
                };
                out.push(truncate_line(
                    Line::from(vec![Span::styled(format!("  [{icon} {tag}] "), fg(color)), Span::styled(label.clone(), fg(t.dim)), Span::styled(format!(" {}", mark.0), fg(mark.1))]),
                    width,
                ));
            }
            ChatItem::Note(text) => out.push(Line::from(Span::styled(format!("· {text}"), fg(t.warn)))),
        }
    }
    if !state.streaming.is_empty() {
        out.extend(assistant(&format!("{}█", state.streaming), if mode == ChatMode::Zen { ChatMode::Original } else { mode }, t, md, width));
    } else if state.busy {
        let robot = mini_robot(state.frame, state.current_action().is_some());
        out.push(Line::from(vec![Span::styled(format!("{robot} "), fg(t.accent)), Span::styled("trabajando…", fg(t.dim).add_modifier(Modifier::ITALIC))]));
    }
    out
}
