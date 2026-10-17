//! Historial del swarm: todas las rondas de subagentes de la conversación, en Markdown para el visor.

use std::time::Instant;

use crate::insights::{elapsed, short_tokens};
use crate::model::{Agent, State};
use crate::robots::{RobotStatus, status_label};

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

/// Encabezado de una ronda con su número y cuántos agentes tuvo o tiene trabajando.
fn round_md(number: usize, agents: &[Agent], now: Instant) -> String {
    let working = agents.iter().filter(|a| a.done.is_none()).count();
    let state = if working > 0 { format!("en curso · {working}/{} trabajando", agents.len()) } else { format!("{} agente{}", agents.len(), if agents.len() == 1 { "" } else { "s" }) };
    let mut out = format!("## Ronda {number} · {state}\n\n");
    for a in agents {
        out.push_str(&agent_md(a, now));
    }
    out
}

/// Todas las rondas de la conversación, la más reciente primero.
///
/// @param state estado de la sesión.
/// @param now instante para calcular la duración de los que siguen trabajando.
/// @returns Markdown listo para el visor; un aviso si aún no hubo subagentes.
pub fn history_md(state: &State, now: Instant) -> String {
    if state.agents.is_empty() {
        return "_Aún no se lanzaron subagentes en esta conversación._".to_string();
    }
    let mut out = round_md(state.swarm_round(), &state.agents, now);
    for (i, round) in state.past_rounds.iter().enumerate().rev() {
        out.push_str(&round_md(i + 1, round, now));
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
    }
}
