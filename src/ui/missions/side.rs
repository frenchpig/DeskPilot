//! Panel derecho de una misión: tarjetas de permisos y preguntas, y debajo eventos, detalle de la tarea o plan.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::Modifier;
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;

use super::{Hits, ago, fg, tone_color};
use crate::config::Theme;
use crate::insights::{long_elapsed, short_tokens};
use crate::markdown::wrap_spans;
use crate::mission_actions::Action;
use crate::missions::{Class, Mission, Part, Task, clip};
use crate::missions_view::client::Pending;
use crate::missions_view::derive::{self, COORDINATOR};
use crate::missions_view::{Hit, MissionsView, Side};
use crate::theme::Outline;
use crate::ui::panel::truncate_line;

/// Filas como mucho para las tarjetas, para que siempre quede sitio para los eventos.
const CARDS_MAX_PCT: u16 = 60;
/// Mensajes del agente que muestra el detalle de una tarea.
const TASK_MESSAGES: usize = 4;
/// Caracteres del último resultado que muestra el detalle de una tarea.
const RESULT_CHARS: usize = 600;
/// Columnas del nombre del carril en el registro.
const WHO_COLS: usize = 12;

/// Dibuja tarjetas (si hay pendientes) y debajo el contenido elegido.
pub fn draw(f: &mut Frame, area: Rect, v: &MissionsView, m: &Mission, t: &Theme, outline: Outline, now: u64) -> Hits {
    let mut hits = Vec::new();
    let mut rest = area;
    if !v.board.pending.is_empty() {
        let wanted = card_lines(v, m, area.width.saturating_sub(2) as usize, t).len() as u16 + 2;
        let height = wanted.min(area.height * CARDS_MAX_PCT / 100).max(3);
        let cards = Rect { height, ..area };
        hits.extend(draw_cards(f, cards, v, m, t, outline));
        rest = Rect { y: area.y + height, height: area.height.saturating_sub(height), ..area };
    }
    if rest.height < 3 {
        return hits;
    }
    let width = rest.width.saturating_sub(2) as usize;
    let (title, lines) = match v.side {
        Side::Feed => (format!("EVENTOS{}", if v.tools { " · con herramientas (h)" } else { " · hitos (h herramientas)" }), feed_lines(v, m, width, now, t)),
        Side::Task => ("TAREA · Esc vuelve a eventos".to_string(), task_lines(v, m, width, now, t)),
        Side::Plan => (format!("PLAN v{} · Esc vuelve", m.version), plan_lines(m, width, t)),
    };
    let block = t.pane(outline, &title, t.border, fg(t.info).add_modifier(Modifier::BOLD));
    let inner = block.inner(rest);
    f.render_widget(block, rest);
    let max = lines.len().saturating_sub(inner.height as usize);
    let skip = (v.scroll as usize).min(max);
    f.render_widget(Paragraph::new(lines.into_iter().skip(skip).collect::<Vec<_>>()), inner);
    hits
}

/// Nombre del carril de una tarea.
fn lane_name(m: &Mission, task_id: &str) -> String {
    let Some(task) = m.tasks.iter().find(|x| x.id == task_id) else { return String::new() };
    if task.member_id == COORDINATOR {
        return "coordinador".into();
    }
    m.member(&task.member_id).map(|x| x.label.clone()).unwrap_or_default()
}

/// Cuerpo de una tarjeta: el diálogo de permisos de las pestañas o las preguntas con sus respuestas.
fn card_body(p: &Pending, v: &MissionsView, width: usize, t: &Theme) -> Vec<Line<'static>> {
    if !p.question {
        let req = crate::model::PermissionRequest { request_id: p.request_id.clone(), tool: p.tool.clone(), input: p.input.clone(), suggestions: Vec::new(), description: String::new() };
        let mut lines = crate::ui::permission::tool_body(&req, width, t);
        lines.push(Line::from(Span::styled("y permite · n deniega · d deniega con motivo".to_string(), fg(t.warn))));
        return lines;
    }
    let mut lines = Vec::new();
    for (i, q) in p.input["questions"].as_array().into_iter().flatten().enumerate() {
        let options: Vec<&str> = q["options"].as_array().into_iter().flatten().filter_map(|o| o["label"].as_str().or_else(|| o.as_str())).collect();
        lines.push(Line::from(Span::styled(format!("{}. {}", i + 1, q["question"].as_str().unwrap_or("?")), fg(t.accent))));
        if !options.is_empty() {
            lines.push(Line::from(Span::styled(format!("   opciones: {}", options.join(" / ")), fg(t.dim))));
        }
        if let Some(answer) = v.draft.get(i).filter(|_| matches!(v.typing, Some(crate::missions_view::Typing::Answer { .. }))) {
            lines.push(Line::from(Span::styled(format!("   → {answer}"), fg(t.info))));
        }
    }
    lines.push(Line::from(Span::styled("Enter responde una a una".to_string(), fg(t.warn))));
    lines
}

/// Líneas de todas las tarjetas: la elegida completa y el resto como cabecera.
fn card_lines(v: &MissionsView, m: &Mission, width: usize, t: &Theme) -> Vec<(Line<'static>, Option<usize>)> {
    let mut out = Vec::new();
    for (i, p) in v.board.pending.iter().enumerate() {
        let chosen = i == v.card;
        let what = if p.question { "pregunta".to_string() } else { p.tool.clone() };
        let style = if chosen { fg(t.warn).add_modifier(Modifier::BOLD | Modifier::REVERSED) } else { fg(t.warn) };
        out.push((Line::from(Span::styled(format!("{} {} · {what}", if p.question { "?" } else { "⚠" }, lane_name(m, &p.task_id)), style)), Some(i)));
        if chosen {
            out.extend(card_body(p, v, width, t).into_iter().map(|l| (l, None)));
        }
    }
    out
}

/// Tarjetas de permisos y preguntas pendientes, con la cabecera de cada una clicable.
fn draw_cards(f: &mut Frame, area: Rect, v: &MissionsView, m: &Mission, t: &Theme, outline: Outline) -> Hits {
    let title = format!("PERMISOS Y PREGUNTAS · {} · Tab otra", v.board.pending.len());
    let block = t.pane(outline, &title, t.warn, fg(t.warn).add_modifier(Modifier::BOLD));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let width = inner.width as usize;
    let mut hits = Vec::new();
    let mut lines = Vec::new();
    for (line, card) in card_lines(v, m, width, t).into_iter().take(inner.height as usize) {
        if let Some(i) = card {
            hits.push((Rect::new(inner.x, inner.y + lines.len() as u16, inner.width, 1), Hit::Card(i)));
        }
        lines.push(truncate_line(line, width));
    }
    f.render_widget(Paragraph::new(lines), inner);
    hits
}

/// Registro de eventos: `5m  api          ✔ implementar API: terminada`.
fn feed_lines(v: &MissionsView, m: &Mission, width: usize, now: u64, t: &Theme) -> Vec<Line<'static>> {
    let items = derive::feed(m, v.tools, &v.board.live, None);
    if items.is_empty() {
        return vec![Line::from(Span::styled("Sin eventos todavía.".to_string(), fg(t.muted)))];
    }
    items
        .into_iter()
        .map(|item| {
            let line = Line::from(vec![
                Span::styled(format!("{:>5} ", ago(now, item.at)), fg(t.muted)),
                Span::styled(format!("{:<WHO_COLS$} ", clip(&item.who, WHO_COLS)), fg(t.dim)),
                Span::styled(item.text, fg(tone_color(item.tone, t))),
            ]);
            truncate_line(line, width)
        })
        .collect()
}

/// Texto ajustado al ancho con un estilo.
fn wrapped(text: &str, style: ratatui::style::Style, width: usize) -> Vec<Line<'static>> {
    text.lines().flat_map(|l| wrap_spans(&[Span::styled(l.to_string(), style)], width)).collect()
}

/// Etiquetas de una lista de tareas por id.
fn task_names(m: &Mission, ids: &[&str]) -> String {
    let names: Vec<String> = ids.iter().filter_map(|id| m.tasks.iter().find(|x| x.id == *id)).map(|x| format!("{} {}", derive::state_glyph(&x.status.state), derive::task_label(x, 24))).collect();
    if names.is_empty() { "—".into() } else { names.join(" · ") }
}

/// Tiempos, turnos, tokens y costo de una tarea.
fn task_numbers(task: &Task, now: u64) -> String {
    let started = task.started_at.map(|s| format!("empezó {}", super::since(now, s))).unwrap_or_else(|| "sin empezar".into());
    let running = task.started_at.filter(|_| task.finished_at.is_none()).map(|s| format!(" · lleva {}", long_elapsed(now.saturating_sub(s) * 1000))).unwrap_or_default();
    let tokens = match (task.input_tokens, task.output_tokens) {
        (Some(i), Some(o)) => format!(" · {} entrada / {} salida", short_tokens(i), short_tokens(o)),
        _ => String::new(),
    };
    let duration = if task.duration_ms > 0 { format!(" · {} en {} turnos", long_elapsed(task.duration_ms), task.turns) } else { String::new() };
    format!("{started}{running}{duration}{tokens} · ${:.2}", task.cost_usd.unwrap_or(0.0))
}

/// Título de sección del detalle.
fn section(title: &str, t: &Theme) -> Line<'static> {
    Line::from(Span::styled(title.to_string(), fg(t.dim).add_modifier(Modifier::UNDERLINED)))
}

/// Por qué no avanza la tarea: causa, desde cuándo y el paso recomendado; o qué la bloquea.
fn why_lines(m: &Mission, task: &Task, width: usize, now: u64, t: &Theme) -> Vec<Line<'static>> {
    let mut lines = Vec::new();
    let stopped = task.needs_reconcile() || (task.status.state.class() == Class::Failed && task.resolution.is_none());
    if stopped {
        lines.push(Line::from(""));
        lines.push(Line::from(Span::styled("POR QUÉ ESTÁ PARADA".to_string(), fg(t.warn).add_modifier(Modifier::BOLD | Modifier::UNDERLINED))));
        let since = task.blocked_at.or(task.finished_at).map(|at| format!(" · desde {}", super::since(now, at))).unwrap_or_default();
        lines.extend(wrapped(&format!("{}{since}", derive::task_cause(task)), fg(t.warn), width));
        let waiting = derive::waiting_on(m, &task.id);
        if waiting > 0 {
            lines.extend(wrapped(&format!("{waiting} tareas esperan a que se resuelva"), fg(t.warn), width));
        }
        lines.extend(wrapped(&format!("→ {}", derive::task_hint(task)), fg(t.accent), width));
    }
    if let Some(b) = derive::blocked_by(m, task) {
        let why = match b {
            derive::Blocker::Dependency(_) => "bloqueada: depende de",
            derive::Blocker::Folder(_) => "bloqueada: su carpeta tiene sin conciliar",
        };
        let x = b.task();
        lines.extend(wrapped(&format!("◌ {why} «{}» ({}) · resuélvela primero", derive::task_label(x, 30), derive::task_state_label(m, x)), fg(t.warn), width));
    }
    if let Some(r) = &task.resolution {
        lines.extend(wrapped(&format!("✋ cerrada a mano · {}", clip(&r.summary, 200)), fg(t.warn), width));
    }
    lines
}

/// Acciones disponibles con su tecla y efecto, o por qué no hay.
fn action_lines(v: &MissionsView, task: &Task, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let keys = [(Action::Retry, "t"), (Action::Open, "o")];
    let mut lines = vec![Line::from(""), section("ACCIONES", t)];
    let menu = v.can(&task.id, Action::Retry);
    if menu.allowed {
        lines.extend(wrapped("a menú: reintentar con indicaciones o en sesión nueva, cambiar agente, marcar hecha, saltar", fg(t.warn), width));
    }
    for (action, key) in keys {
        let can = v.can(&task.id, action);
        let (text, color) = if can.allowed { (format!("{key} {} — {}", action.label(), action.effect()), t.warn) } else { (format!("{key} {}: {}", action.label(), can.why), t.muted) };
        lines.extend(wrapped(&text, fg(color), width));
    }
    lines
}

/// Último resultado del agente recortado, o un aviso explícito si no entregó nada.
fn result_lines(task: &Task, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let mut lines = vec![Line::from(""), section("RESULTADO", t)];
    let text = task.output();
    if text.trim().is_empty() {
        let error = if task.error.is_none() && task.block.is_none() { " · sin error registrado" } else { "" };
        lines.push(Line::from(Span::styled(format!("(vacío){error}"), fg(t.muted))));
    } else {
        lines.extend(wrapped(&clip(&text, RESULT_CHARS), fg(t.accent), width));
    }
    let artifacts: Vec<&str> = task.artifacts.iter().map(|a| a.name.as_str()).collect();
    if !artifacts.is_empty() {
        lines.push(Line::from(Span::styled(format!("artefactos: {}", artifacts.join(", ")), fg(t.dim))));
    }
    lines
}

/// Detalle de la tarea elegida, de lo más urgente a lo de contexto: estado, por qué está parada,
/// acciones, dependencias, números, encargo, mensajes y resultado.
fn task_lines(v: &MissionsView, m: &Mission, width: usize, now: u64, t: &Theme) -> Vec<Line<'static>> {
    let Some(task) = v.selected_task().and_then(|id| m.tasks.iter().find(|x| x.id == id)) else {
        return vec![Line::from(Span::styled("Elige una tarea con ↑↓←→ o con un clic.".to_string(), fg(t.muted)))];
    };
    let tone = tone_color(derive::state_tone(&task.status.state), t);
    let mut lines = vec![
        Line::from(vec![Span::styled(format!("{} {} ", derive::task_glyph(m, task), derive::task_label(task, 60)), fg(tone).add_modifier(Modifier::BOLD)), Span::styled(derive::task_state_label(m, task).to_string(), fg(tone))]),
        Line::from(Span::styled(format!("{} · {}", lane_name(m, &task.id), task.stage.label()), fg(t.dim))),
    ];
    lines.extend(why_lines(m, task, width, now, t));
    if v.board.active.contains(&task.id) {
        lines.push(Line::from(Span::styled("en marcha: las acciones se habilitan cuando termine".to_string(), fg(t.info))));
        for tool in v.board.live.get(&task.id).into_iter().flatten().rev().take(3) {
            lines.push(Line::from(Span::styled(format!("ahora · {}", tool.label), fg(t.info))));
        }
    } else {
        lines.extend(action_lines(v, task, width, t));
    }
    lines.push(Line::from(""));
    lines.extend(wrapped(&format!("depende de: {}", task_names(m, &derive::dependencies(m, &task.id))), fg(t.magenta), width));
    lines.extend(wrapped(&format!("la esperan: {}", task_names(m, &derive::dependents(m, &task.id))), fg(t.info), width));
    lines.extend(wrapped(&task_numbers(task, now), fg(t.muted), width));
    lines.push(Line::from(""));
    lines.push(section("ENCARGO", t));
    // El encargo puede ocupar varios KB: se convierte una vez y se reutiliza en cada cuadro.
    lines.extend(crate::ui::memo::render_md(&task.instruction, width, &crate::ui::md_theme(t)).iter().cloned());
    let messages: Vec<&str> = task.messages.iter().filter(|x| x.role == "agent").flat_map(|x| &x.parts).filter_map(|p| match p {
        Part::Text { text } => Some(text.as_str()),
        Part::Data { .. } => None,
    }).collect();
    if !messages.is_empty() {
        lines.push(Line::from(""));
        lines.push(section("ÚLTIMOS MENSAJES", t));
        for text in messages.iter().rev().take(TASK_MESSAGES).rev() {
            lines.extend(wrapped(&format!("» {text}"), fg(t.accent), width));
        }
    }
    lines.extend(result_lines(task, width, t));
    lines
}

/// Plan conjunto, tareas de ejecución e informe, en Markdown.
fn plan_lines(m: &Mission, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let mut text = if m.plan.trim().is_empty() { "_El coordinador aún no propuso un plan._".to_string() } else { m.plan.clone() };
    let tasks: Vec<String> = m.current_tasks().filter(|x| x.stage == crate::missions::Stage::Executing).map(|x| format!("- **{}**: {}", lane_name(m, &x.id), x.instruction)).collect();
    if !tasks.is_empty() {
        text.push_str(&format!("\n\n## Tareas\n\n{}", tasks.join("\n")));
    }
    if let Some(report) = &m.report {
        text.push_str(&format!("\n\n## Informe\n\n{report}"));
    }
    crate::ui::memo::render_md(&text, width, &crate::ui::md_theme(t)).as_ref().clone()
}
