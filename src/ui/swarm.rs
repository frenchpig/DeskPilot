//! Historial del swarm: todas las rondas de subagentes de la conversación, en Markdown para el visor.

use std::time::Instant;

use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};

use super::gauge;
use crate::config::Theme;
use crate::insights::{elapsed, short_tokens};
use crate::model::{Agent, State};
use crate::robots::{RobotStatus, status_label};

/// Celdas del eje de tiempo del diagrama de una ronda.
pub const GANTT_COLS: usize = 32;
/// Máximo de agentes activos con detalle en la caja SWARM del panel.
pub const PANEL_ACTIVE_MAX: usize = 6;

/// Ficha de un subagente: título, métricas y lo último que hizo o dijo.
fn agent_md(a: &Agent, now: Instant) -> String {
    let status = a.status();
    let mark = match status {
        RobotStatus::Running | RobotStatus::Waiting => "◐",
        RobotStatus::Completed => "✓",
        RobotStatus::Killed => "■",
        RobotStatus::Failed => "✗",
    };
    let secs = a.ended.unwrap_or(now).duration_since(a.started).as_secs();
    let mut out = format!("### {mark} {} · {}\n\n{} · {} · {} tools · {} tokens\n\n", a.kind, a.label, status_label(status), elapsed(secs), a.tools, short_tokens(a.tokens));
    let detail = if status == RobotStatus::Running { format!("↳ {}", if a.last_tool.is_empty() { "arrancando…" } else { &a.last_tool }) } else { a.summary.trim().to_string() };
    if !detail.is_empty() {
        for line in detail.lines() {
            out.push_str(&format!("> {line}\n"));
        }
        out.push('\n');
    }
    out
}

/// Diagrama de Gantt de la ronda: una barra por subagente sobre el mismo eje de tiempo.
fn gantt_md(agents: &[Agent], now: Instant) -> String {
    let Some(origin) = agents.iter().map(|a| a.started).min() else { return String::new() };
    let end = agents.iter().map(|a| a.ended.unwrap_or(now)).max().unwrap_or(now);
    let total = end.duration_since(origin).as_secs_f64().max(1.0);
    let name_w = agents.iter().map(|a| a.label.chars().count().min(18)).max().unwrap_or(0);
    let mut out = String::from("```\n");
    for a in agents {
        let start = a.started.duration_since(origin).as_secs_f64();
        let stop = a.ended.unwrap_or(now).duration_since(origin).as_secs_f64();
        let name: String = a.label.chars().take(18).collect();
        let bar = gauge::gantt(start, stop, total, GANTT_COLS, a.done.is_none());
        out.push_str(&format!("{name:<name_w$} {bar} {}\n", elapsed((stop - start) as u64)));
    }
    out.push_str(&format!("{:<name_w$} 0{:>w$}\n```\n\n", "", elapsed(total as u64), w = GANTT_COLS));
    out
}

/// Barras Gantt como líneas ratatui para la caja SWARM del panel.
pub fn gantt_lines(agents: &[Agent], now: Instant, width: usize, t: &Theme) -> Vec<Line<'static>> {
    if agents.is_empty() {
        return Vec::new();
    }
    let cols = width.min(GANTT_COLS).max(8);
    let Some(origin) = agents.iter().map(|a| a.started).min() else { return Vec::new() };
    let end = agents.iter().map(|a| a.ended.unwrap_or(now)).max().unwrap_or(now);
    let total = end.duration_since(origin).as_secs_f64().max(1.0);
    let name_w = agents.iter().map(|a| a.label.chars().count().min(12)).max().unwrap_or(0).min(12);
    let mut lines = Vec::new();
    for a in agents.iter().take(PANEL_ACTIVE_MAX + 4) {
        let start = a.started.duration_since(origin).as_secs_f64();
        let stop = a.ended.unwrap_or(now).duration_since(origin).as_secs_f64();
        let name: String = a.label.chars().take(name_w).collect();
        let bar = gauge::gantt(start, stop, total, cols, a.done.is_none());
        let tone = if a.done.is_none() { t.accent } else { t.dim };
        lines.push(Line::from(vec![
            Span::styled(format!("{name:<name_w$} "), Style::default().fg(tone)),
            Span::styled(bar, Style::default().fg(tone)),
        ]));
    }
    lines
}

/// Encabezado de una ronda con su número y cuántos agentes tuvo o tiene trabajando.
fn round_md(number: usize, agents: &[Agent], now: Instant) -> String {
    let working = agents.iter().filter(|a| a.done.is_none()).count();
    let state = if working > 0 { format!("en curso · {working}/{} trabajando", agents.len()) } else { format!("{} agente{}", agents.len(), if agents.len() == 1 { "" } else { "s" }) };
    let mut out = format!("## Ronda {number} · {state}\n\n");
    out.push_str(&gantt_md(agents, now));
    for a in agents {
        out.push_str(&agent_md(a, now));
    }
    out
}

/// Huella para cachear el historial del modal F12 (segundos redondeados en nodos activos).
pub fn history_stamp(state: &State, now: Instant) -> u64 {
    let mut h = state.swarm_rounds() as u64;
    h = h.wrapping_mul(31).wrapping_add(state.rounds_dropped as u64);
    h = h.wrapping_mul(31).wrapping_add(state.past_rounds.len() as u64);
    for a in &state.agents {
        h = h.wrapping_mul(31).wrapping_add(a.task_id.len() as u64);
        h = h.wrapping_mul(31).wrapping_add(a.done.is_some() as u64);
        h = h.wrapping_mul(31).wrapping_add(a.tools);
        let tick = if a.done.is_none() {
            now.duration_since(a.started).as_secs() / 2
        } else {
            0
        };
        h = h.wrapping_mul(31).wrapping_add(tick);
    }
    for round in &state.past_rounds {
        h = h.wrapping_mul(31).wrapping_add(round.len() as u64);
    }
    h
}

/// Todas las rondas de la conversación, la más reciente primero.
///
/// @param state estado de la sesión.
/// @param now instante para calcular la duración de los que siguen trabajando.
/// @returns Markdown listo para el visor; un aviso si aún no hubo subagentes.
pub fn history_md(state: &State, now: Instant) -> String {
    if state.agents.is_empty() && state.past_rounds.is_empty() {
        return "_Aún no se lanzaron subagentes en esta conversación._".to_string();
    }
    let mut out = String::new();
    if state.rounds_dropped > 0 {
        out.push_str(&format!("_{} rondas antiguas no se muestran (tope 40)._\n\n", state.rounds_dropped));
    }
    if !state.agents.is_empty() {
        out.push_str(&round_md(state.swarm_round(), &state.agents, now));
    }
    for (i, round) in state.past_rounds.iter().enumerate().rev() {
        let n = state.rounds_dropped + state.past_rounds.len() - i;
        out.push_str(&round_md(n, round, now));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::event::Event;

    #[test]
    fn el_historial_lista_las_rondas_de_la_mas_nueva_a_la_mas_vieja() {
        let mut s = State::default();
        assert!(history_md(&s, Instant::now()).contains("Aún no"));
        let start = |id: &str| Event::TaskStarted { task_id: id.into(), tool_use_id: format!("tu-{id}"), description: format!("tarea {id}"), agent_type: "Explore".into() };
        s.apply(start("a"));
        s.apply(Event::TaskDone { task_id: "a".into(), status: "completed".into(), summary: "hallé\nalgo".into() });
        s.apply(start("b"));
        let md = history_md(&s, Instant::now());
        let (new, old) = (md.find("## Ronda 2 · en curso").unwrap(), md.find("## Ronda 1 · 1 agente\n").unwrap());
        assert!(new < old);
        assert!(md.contains("> hallé\n> algo"));
        assert!(md.contains("↳ arrancando…"));
        assert!(md.contains("tarea b") && md.contains('▶'), "el diagrama marca al que sigue en marcha");
    }

    #[test]
    fn historial_con_solo_rondas_archivadas() {
        let start = |id: &str| Event::TaskStarted { task_id: id.into(), tool_use_id: format!("tu-{id}"), description: id.into(), agent_type: "Explore".into() };
        let done = |id: &str| Event::TaskDone { task_id: id.into(), status: "completed".into(), summary: "ok".into() };
        let mut s = State::default();
        s.apply(start("a"));
        s.apply(done("a"));
        assert!(s.agents.is_empty());
        let md = history_md(&s, Instant::now());
        assert!(md.contains("## Ronda 1"));
        assert!(!md.contains("Aún no"));
    }
}
