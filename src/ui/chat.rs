//! Chat de la sesión (columna izquierda) en tres modos, como `/chat` del mod v1.0.

use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};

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

/// Bienvenida de un chat vacío: con qué se habla, dónde y cómo empezar.
fn welcome(state: &State, t: &Theme) -> Vec<Line<'static>> {
    let model = if state.model.is_empty() { "iniciando…".to_string() } else { state.model.strip_prefix("claude-").unwrap_or(&state.model).to_string() };
    let tip = |key: &str, what: &str| vec![Span::styled(format!("  {key} "), fg(t.accent).add_modifier(Modifier::BOLD)), Span::styled(what.to_string(), fg(t.muted))];
    vec![
        Line::from(vec![Span::styled("◇ sesión lista · ", fg(t.accent)), Span::styled(model, fg(t.magenta).add_modifier(Modifier::BOLD)), Span::styled(format!(" · {}", state.cwd), fg(t.muted))]),
        Line::from(""),
        Line::from(tip("Enter", "envía · Ctrl+J salto de línea · ↑ repite lo anterior")),
        Line::from(tip("/", "comandos y skills de la sesión")),
        Line::from(tip("@", "menciona un archivo del proyecto")),
        Line::from(tip("📎", "arrastra o pega una imagen para adjuntarla")),
        Line::from(""),
    ]
}

/// Búsqueda en el chat abierta con `keys.search`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ChatSearch {
    pub query: String,
    /// Coincidencia elegida contando desde la más reciente (0 = la última).
    pub back: usize,
    /// Si hay que desplazar el chat hasta la coincidencia elegida en el próximo cuadro.
    pub jump: bool,
    /// Coincidencias del último cuadro (para el pie: «2/5»).
    pub total: usize,
}

/// Texto plano de una línea.
fn plain(line: &Line) -> String {
    line.spans.iter().map(|s| s.content.as_ref()).collect()
}

/// Índices de las líneas que contienen `query` (sin distinguir mayúsculas).
pub fn search_hits(lines: &[Line], query: &str) -> Vec<usize> {
    let wanted = query.trim().to_lowercase();
    if wanted.is_empty() {
        return Vec::new();
    }
    lines.iter().enumerate().filter(|(_, l)| plain(l).to_lowercase().contains(&wanted)).map(|(i, _)| i).collect()
}

/// Resalta las líneas que coinciden; la elegida, más fuerte.
///
/// @param hits líneas que coinciden, en orden.
/// @param current línea elegida.
pub fn highlight(lines: &mut [Line<'static>], hits: &[usize], current: Option<usize>, t: &Theme) {
    for &i in hits {
        let style = if Some(i) == current { Style::default().fg(t.warn).add_modifier(Modifier::REVERSED | Modifier::BOLD) } else { Style::default().add_modifier(Modifier::UNDERLINED) };
        if let Some(line) = lines.get_mut(i) {
            for span in &mut line.spans {
                span.style = span.style.patch(style);
            }
        }
    }
}

/// Respuestas ya convertidas a líneas, para no reinterpretar el Markdown en cada cuadro.
///
/// La clave es un hash del texto; se vacía si cambian el ancho o el modo y solo conserva las respuestas que siguen en el chat.
#[derive(Debug, Default)]
pub struct ChatCache {
    width: usize,
    mode: Option<ChatMode>,
    entries: HashMap<u64, Vec<Line<'static>>>,
}

impl ChatCache {
    fn hash(text: &str) -> u64 {
        let mut h = DefaultHasher::new();
        text.hash(&mut h);
        h.finish()
    }
}

/// Líneas del chat listas para dibujar.
///
/// @param state estado de la sesión.
/// @param mode modo del chat.
/// @param t colores.
/// @param md estilos de Markdown.
/// @param width ancho disponible.
/// @param cache respuestas ya convertidas; se actualiza.
pub fn lines(state: &State, mode: ChatMode, t: &Theme, md: &MdTheme, width: usize, cache: &mut ChatCache) -> Vec<Line<'static>> {
    let mut previous = std::mem::take(&mut cache.entries);
    if cache.width != width || cache.mode != Some(mode) {
        previous.clear();
        cache.width = width;
        cache.mode = Some(mode);
    }
    let mut out: Vec<Line<'static>> = Vec::new();
    if state.trimmed > 0 {
        out.push(Line::from(Span::styled(format!("· {} mensajes anteriores no se muestran (tope de {})", state.trimmed, crate::model::MAX_CHAT), fg(t.muted))));
    }
    if state.chat.is_empty() && state.streaming.is_empty() && !state.busy {
        out.extend(welcome(state, t));
    }
    for item in &state.chat {
        match item {
            ChatItem::User(text) => {
                out.extend(user_lines(text, t, width));
                out.push(Line::from(""));
            }
            ChatItem::Assistant(text) => {
                let key = ChatCache::hash(text);
                let rendered = match cache.entries.get(&key) {
                    Some(lines) => lines.clone(),
                    None => {
                        let lines = previous.remove(&key).unwrap_or_else(|| assistant(text, mode, t, md, width));
                        cache.entries.insert(key, lines.clone());
                        lines
                    }
                };
                out.extend(rendered);
                out.push(Line::from(""));
            }
            ChatItem::Tool { label, kind, status, detail, .. } => {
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
                for line in detail.lines() {
                    out.push(truncate_line(Line::from(vec![Span::styled("     ▏ ", fg(t.error)), Span::styled(line.to_string(), fg(t.dim))]), width));
                }
            }
            ChatItem::Note(text) => out.push(Line::from(Span::styled(format!("· {text}"), fg(t.warn)))),
            ChatItem::Error(text) => {
                for (i, line) in text.lines().enumerate() {
                    let lead = if i == 0 { "▌ ✗ " } else { "▌   " };
                    out.push(Line::from(vec![Span::styled(lead, fg(t.error)), Span::styled(line.to_string(), fg(t.error).add_modifier(Modifier::BOLD))]));
                }
            }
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

#[cfg(test)]
mod tests {
    use super::*;

    fn text_of(lines: &[Line]) -> String {
        lines.iter().map(|l| l.spans.iter().map(|s| s.content.as_ref()).collect::<String>()).collect::<Vec<_>>().join("\n")
    }

    #[test]
    fn la_cache_da_lo_mismo_se_poda_y_se_invalida_con_el_ancho() {
        let t = Theme::mono();
        let md = super::super::md_theme(&t);
        let mut s = State::default();
        for i in 0..300 {
            s.chat.push(ChatItem::Assistant(format!("## Respuesta {i}\n\n- **uno** `código`\n- dos\n\n```rust\nfn f() {{}}\n```")));
        }
        let mut cache = ChatCache::default();
        let start = std::time::Instant::now();
        let first = lines(&s, ChatMode::Hacker, &t, &md, 80, &mut cache);
        let cold = start.elapsed();
        let start = std::time::Instant::now();
        let second = lines(&s, ChatMode::Hacker, &t, &md, 80, &mut cache);
        let warm = start.elapsed();
        println!("en frío {cold:?} · con caché {warm:?}");
        assert_eq!(text_of(&first), text_of(&second));
        assert_eq!(cache.entries.len(), 300);
        s.chat.drain(..200);
        lines(&s, ChatMode::Hacker, &t, &md, 80, &mut cache);
        assert_eq!(cache.entries.len(), 100, "solo guarda lo que sigue en el chat");
        let narrow = lines(&s, ChatMode::Hacker, &t, &md, 40, &mut cache);
        assert_eq!(text_of(&narrow), text_of(&lines(&s, ChatMode::Hacker, &t, &md, 40, &mut ChatCache::default())));
    }
}
