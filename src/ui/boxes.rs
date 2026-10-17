//! Cajas del panel, portadas una a una del mod v1.0.

use std::time::Instant;

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};

use super::panel::{Action, BoxSpec, button_line, inner_width, mini_box};
use crate::config::{Config, Theme};
use crate::insights::{PlanStatus, elapsed, fold_lines, long_elapsed, meter, short_path, short_tokens, sparkline, typed_window, typing_progress};
use crate::markdown::{MdTheme, render, wrap_spans};
use crate::model::{FRESH, Kind, State};
use crate::robots::{RobotStatus, action_art, activity_bar, noise, robot_art, status_label};
use crate::usage::{AccountUsage, Window};
use crate::workflows::WorkflowRun;

const SPIN: [&str; 10] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const LOG_ROWS: usize = 8;
const RECAP_SHOWN: usize = 5;
const RECAP_ASK_CHARS: usize = 60;
const RECAP_SAID_CHARS: usize = 110;
const SAID_FOLDED_MIN: usize = 10;
const SAID_FOLDED_MAX: usize = 40;
const FLOW_SAID_LINES: usize = 2;
const THOUGHT_MAX_LINES: usize = 3;
const SWARM_SHOWN: usize = 12;
const BAR_WIDTH: usize = 20;
const ORIGIN_ROWS: usize = 4;

/// Todo lo que las cajas necesitan para dibujarse.
pub struct Ctx<'a> {
    pub state: &'a State,
    pub flows: &'a [WorkflowRun],
    pub cfg: &'a Config,
    pub theme: &'a Theme,
    pub md: &'a MdTheme,
    pub width: u16,
    pub said_open: bool,
    pub now: Instant,
    pub home: Option<&'a str>,
    pub usage: &'a AccountUsage,
}

impl Ctx<'_> {
    fn inner(&self) -> usize {
        inner_width(self.width)
    }
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

fn spin(frame: u64) -> &'static str {
    SPIN[(frame as usize) % SPIN.len()]
}

fn one(text: impl Into<String>, style: Style) -> Line<'static> {
    Line::from(Span::styled(text.into(), style))
}

fn wrapped(text: &str, style: Style, width: usize) -> Vec<Line<'static>> {
    wrap_spans(&[Span::styled(text.to_string(), style)], width)
}

/// Icono, etiqueta de cinco letras y color por tipo de acción.
pub fn kind_style(kind: Kind, t: &Theme) -> (&'static str, &'static str, ratatui::style::Color) {
    match kind {
        Kind::Edit => ("✎", "EDIT ", t.warn),
        Kind::Shell => ("▶", "EXEC ", t.info),
        Kind::Spawn => ("⚡", "SPAWN", t.magenta),
        Kind::Web => ("◎", "WEB  ", t.info),
        Kind::Search => ("⌕", "SCAN ", t.accent),
        Kind::Other => ("⚙", "SYS  ", t.dim),
    }
}

fn context_color(pct: f64, cfg: &Config, t: &Theme) -> ratatui::style::Color {
    if pct >= cfg.ui.context_hot_pct {
        t.error
    } else if pct >= cfg.ui.context_warn_pct {
        t.warn
    } else {
        t.accent
    }
}

/// Tiempo hasta `then` en forma corta: `2 d 5 h`, `3 h 10 min`, `12 min`.
fn until(now: u64, then: u64) -> String {
    let secs = then.saturating_sub(now);
    match secs {
        0..=59 => "ya".to_string(),
        60..=3599 => format!("{} min", secs / 60),
        3600..=86_399 => format!("{} h {} min", secs / 3600, secs % 3600 / 60),
        _ => format!("{} d {} h", secs / 86_400, secs % 86_400 / 3600),
    }
}

/// Línea de uso de la cuenta: `SEM ▓▓░ 74% · reinicia en 1 d 3 h · 5H 29%`; nada si aún no se conoce.
///
/// @param u uso de la cuenta.
/// @param now epoch actual en segundos.
/// @returns cero o una línea.
fn usage_line(u: &AccountUsage, now: u64, cfg: &Config, t: &Theme) -> Option<Line<'static>> {
    let week = u.seven_day?;
    // Pasado el reinicio el porcentaje guardado ya no vale: sin dato hasta el próximo evento.
    if week.resets_at > 0 && now >= week.resets_at {
        return Some(one("SEM sin dato · la semana se reinició, llega con el próximo mensaje", fg(t.dim)));
    }
    let pct = week.percent();
    let mut spans = vec![Span::styled(format!("SEM {} {pct:.0}% ", meter(pct, BAR_WIDTH)), fg(context_color(pct, cfg, t)))];
    if week.resets_at > 0 {
        spans.push(Span::styled(format!("· reinicia en {} ", until(now, week.resets_at)), fg(t.dim)));
    }
    if let Some(five) = u.five_hour.filter(|w: &Window| w.resets_at == 0 || now < w.resets_at) {
        let p = five.percent();
        spans.push(Span::styled(format!("· 5H {p:.0}%"), fg(context_color(p, cfg, t))));
    }
    Some(Line::from(spans))
}

/// Cabecera: título, carpeta, robot, prompt, barra, comentario, contexto y botones.
pub fn header(c: &Ctx) -> BoxSpec {
    let (s, t) = (c.state, c.theme);
    let frame = s.frame;
    let live = s.busy || s.working_agents() > 0;
    let lead_color = if live { t.accent } else { t.info };
    let action = s.current_action();
    let (art, label) = match action {
        _ if s.pending.is_some() => (robot_art(RobotStatus::Waiting, frame), "esperando tu permiso".to_string()),
        Some((kind, label)) => (action_art(kind.pose(), frame), label.to_string()),
        None if s.busy => (action_art(crate::robots::Pose::Think, frame), "pensando".to_string()),
        None => (action_art(crate::robots::Pose::Ready, frame), "esperando input".to_string()),
    };
    let cursor = if frame.is_multiple_of(2) { "█" } else { " " };
    let working = s.working_agents();
    let right = [
        format!("root@orquestador:~$ {label}{cursor}"),
        format!("{} {working}/{} nodos", activity_bar(frame, 18, live || working > 0), s.agents.len()),
        if live || working > 0 { format!("0x{}", noise(frame, 12)) } else { "0x············".to_string() },
    ];
    let mut lines = vec![
        Line::from(vec![
            Span::styled("▓▒░ AGENT://TEAM ░▒▓ ", fg(lead_color).add_modifier(Modifier::BOLD)),
            Span::styled(if live { "[ACTIVE]" } else { "[STANDBY]" }, fg(if live { t.warn } else { t.dim })),
        ]),
        one(format!("📁 {}", short_path(&s.cwd, c.home)), fg(t.dim)),
    ];
    let styles = [fg(t.accent), fg(t.dim), fg(t.dim)];
    for i in 0..3 {
        lines.push(Line::from(vec![Span::styled(art[i].clone(), fg(lead_color)), Span::raw(" "), Span::styled(right[i].clone(), styles[i])]));
    }
    if s.busy && !s.thought.is_empty() {
        let mut thought = wrapped(&format!("💭 {}", s.thought), fg(t.info), c.inner());
        thought.truncate(THOUGHT_MAX_LINES);
        lines.extend(thought);
    }
    let pct = s.context_percent();
    let color = context_color(pct, c.cfg, t);
    lines.push(Line::from(vec![
        Span::styled(format!("CTX {} {pct:.0}% ", meter(pct, BAR_WIDTH)), fg(color)),
        Span::styled(format!("({}/{}) ", short_tokens(s.context_tokens), short_tokens(s.context_window)), fg(t.dim)),
        Span::styled(format!("${:.4}", s.cost_usd), fg(t.warn)),
    ]));
    lines.extend(usage_line(c.usage, crate::store::now_secs(), c.cfg, t));
    if let Some((text, _)) = &s.notice {
        lines.push(one(text.clone(), fg(t.warn).add_modifier(Modifier::BOLD)));
    }
    let ship = if s.ship_armed.is_some_and(|until| c.now <= until) { "⚠ ¿confirmar ship it?" } else { "🚀 ship it" };
    let mode = if s.permission_mode.is_empty() { "…" } else { &s.permission_mode };
    let model = if s.model.is_empty() { "…" } else { s.model.strip_prefix("claude-").unwrap_or(&s.model) };
    let (mode_row, mut hits) = button_line(
        lines.len(),
        &[(format!("⇄ modo: {mode}"), fg(mode_color(mode, t)).add_modifier(Modifier::BOLD), Action::CycleMode), (format!("◆ {model}"), fg(t.magenta), Action::CycleModel), ("⚙ config".to_string(), fg(t.info), Action::Settings)],
    );
    lines.push(mode_row);
    let (button_row, action_hits) = button_line(
        lines.len(),
        &[("⇣ compactar".to_string(), fg(t.info), Action::Compact), (ship.to_string(), fg(t.warn), Action::Ship), ("■ interrumpir".to_string(), fg(t.error), Action::Interrupt)],
    );
    lines.push(button_row);
    hits.extend(action_hits);
    let mut spec = BoxSpec::double("AGENT", lead_color, lines);
    spec.title = if s.model.is_empty() { "iniciando…".to_string() } else { s.model.clone() };
    spec.buttons = hits;
    spec
}

/// Color del modo de permisos: cuanto más autonomía, más llamativo.
fn mode_color(mode: &str, t: &Theme) -> Color {
    match mode {
        "plan" => t.info,
        "acceptEdits" | "auto" => t.warn,
        "bypassPermissions" | "dontAsk" => t.error,
        _ => t.accent,
    }
}

fn agent_rows(a: &crate::model::PhaseAgent, frame: u64, w: usize, t: &Theme) -> Vec<Line<'static>> {
    let color = if a.done { t.info } else { t.accent };
    let mut rows = vec![Line::from(vec![
        Span::styled(format!("{} ", if a.done { "✔" } else { spin(frame) }), fg(color)),
        Span::styled(a.label.clone(), fg(color)),
        Span::styled(format!(" [{}]", a.model), fg(t.warn)),
    ])];
    if a.done && !a.said.is_empty() {
        let said = a.said.lines().filter(|l| !l.trim().is_empty()).take(FLOW_SAID_LINES).collect::<Vec<_>>().join(" ⏎ ");
        rows.extend(wrapped(&format!("  “{said}”"), fg(t.dim), w).into_iter().take(FLOW_SAID_LINES));
    }
    rows
}

/// Plan por fases con el trabajo atribuido a cada una.
pub fn plan(c: &Ctx) -> Option<BoxSpec> {
    let s = c.state;
    if s.plan.is_empty() {
        return None;
    }
    let t = c.theme;
    let done = s.plan.iter().filter(|p| p.status == PlanStatus::Completed).count();
    let total = s.plan.len();
    let w = c.inner();
    let mut lines = Vec::new();
    for (i, p) in s.phases.iter().enumerate() {
        let doing = p.status == PlanStatus::InProgress;
        let tone = if doing { t.warn } else if p.status == PlanStatus::Completed { t.info } else { t.dim };
        let icon = if doing { spin(s.frame) } else if p.status == PlanStatus::Completed { "✔" } else { "○" };
        let span = p.started.map(|st| elapsed(p.ended.unwrap_or(c.now).duration_since(st).as_secs())).unwrap_or_default();
        let title = format!("{icon} FASE {} · {} {span}", i + 1, p.title);
        if p.tools == 0 && p.agents.is_empty() && !doing {
            lines.push(one(title, fg(tone)));
            continue;
        }
        let mut body = Vec::new();
        let chips: Vec<String> = [Kind::Edit, Kind::Shell, Kind::Search, Kind::Spawn, Kind::Web]
            .iter()
            .filter_map(|k| p.kinds.get(k).map(|n| format!("{} {n}", kind_style(*k, t).0)))
            .collect();
        let delta = if p.added + p.removed > 0 { format!("   Δ +{} −{}", p.added, p.removed) } else { String::new() };
        body.push(one(if p.tools == 0 { "sin actividad aún".to_string() } else { format!("{}{delta}", chips.join("  ")) }, fg(t.dim)));
        let mut files: Vec<(&String, &u64)> = p.files.iter().collect();
        files.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
        if !files.is_empty() {
            let names: Vec<String> = files.iter().take(3).map(|(n, k)| if **k > 1 { format!("{n}×{k}") } else { (*n).clone() }).collect();
            body.push(one(format!("✎ {}", names.join(" · ")), fg(t.warn)));
        }
        for a in &p.agents {
            body.extend(agent_rows(a, s.frame, w.saturating_sub(4), t));
        }
        lines.extend(mini_box(&title, tone, body, w));
    }
    let title = format!("PLAN {done}/{total} {}", meter(done as f64 / total.max(1) as f64 * 100.0, 12));
    Some(BoxSpec::new(&title, t.dim, lines))
}

/// Última edición: líneas quitadas y añadidas.
pub fn diff(c: &Ctx) -> Option<BoxSpec> {
    let d = c.state.diff.as_ref()?;
    let t = c.theme;
    let mut lines: Vec<Line> = d.minus.iter().map(|l| one(format!("- {l}"), fg(t.error))).collect();
    lines.extend(d.plus.iter().map(|l| one(format!("+ {l}"), fg(t.accent))));
    Some(BoxSpec::new(&format!("DIFF ├ ✎ {}", d.file), t.dim, lines))
}

/// Simulador de tecleo del último código escrito.
pub fn code(c: &Ctx) -> Option<BoxSpec> {
    let ty = c.state.typing.as_ref()?;
    let frames = c.state.frame.saturating_sub(ty.start_frame);
    let lines = typed_window(&ty.text, frames).into_iter().map(|l| one(l, fg(c.theme.accent))).collect();
    Some(BoxSpec::new(&format!("CODE ├ ✎ {} {}", ty.file, typing_progress(&ty.text, frames)), c.theme.dim, lines))
}

/// Solicitud original de la conversación; se oculta mientras coincide con el último mensaje.
pub fn origin(c: &Ctx) -> Option<BoxSpec> {
    let s = c.state;
    if s.origin.is_empty() || s.origin == s.asked {
        return None;
    }
    let mut lines = wrapped(&format!("◆ {}", s.origin), fg(c.theme.dim), c.inner());
    if lines.len() > ORIGIN_ROWS {
        lines.truncate(ORIGIN_ROWS);
        lines.push(one("  …", fg(c.theme.dim)));
    }
    Some(BoxSpec::new("ORIGEN", c.theme.dim, lines))
}

/// Último mensaje real del usuario.
pub fn asked(c: &Ctx) -> Option<BoxSpec> {
    let s = c.state;
    (!s.asked.is_empty()).then(|| BoxSpec::new("usuario", c.theme.dim, wrapped(&format!("❯ usuario :: {}", s.asked), fg(c.theme.info), c.inner())))
}

/// Respuesta final del orquestador con Markdown, plegada por párrafos.
pub fn said(c: &Ctx, rows: usize) -> Option<BoxSpec> {
    let s = c.state;
    let t = c.theme;
    if s.said.is_empty() {
        let dots = ".".repeat((s.frame % 3) as usize + 1);
        return (s.busy && !s.asked.is_empty()).then(|| BoxSpec::new("orquestador", t.dim, vec![one(format!("◀ orquestador :: respondiendo{dots}"), fg(t.dim))]));
    }
    let folded_rows = (rows.saturating_sub(20)).clamp(SAID_FOLDED_MIN, SAID_FOLDED_MAX);
    let folded = fold_lines(&s.said, folded_rows, c.inner());
    let full = fold_lines(&s.said, usize::MAX, c.inner());
    let can_fold = folded.hidden > 0;
    let text = if c.said_open { s.said.clone() } else { folded.visible.join("\n") };
    let mut lines = vec![one("◀ orquestador ::", fg(t.accent).add_modifier(Modifier::BOLD))];
    lines.extend(render(&text, c.inner(), c.md));
    let mut buttons = Vec::new();
    if !c.said_open && can_fold {
        let (row, hits) = button_line(lines.len(), &[(format!("▼ ver completo (+{} líneas)", folded.hidden), fg(t.info), Action::ToggleSaid)]);
        lines.push(row);
        buttons = hits;
    } else if c.said_open && full.hidden == 0 && fold_lines(&s.said, folded_rows, c.inner()).hidden > 0 {
        let (row, hits) = button_line(lines.len(), &[("▲ contraer".to_string(), fg(t.info), Action::ToggleSaid)]);
        lines.push(row);
        buttons = hits;
    }
    let mut spec = BoxSpec::new("orquestador", t.accent, lines);
    spec.buttons = buttons;
    Some(spec)
}

/// Workflows (ultracode): una caja por ejecución con sus fases y agentes.
pub fn flows(c: &Ctx) -> Vec<BoxSpec> {
    let t = c.theme;
    let w = c.inner();
    c.flows
        .iter()
        .rev()
        .take(2)
        .map(|run| {
            let live = run.status == "running" || run.agents.iter().any(|a| a.state == "progress");
            let done = run.agents.iter().filter(|a| a.state == "done").count();
            let total = run.agents.len();
            let mut lines = vec![Line::from(vec![
                Span::styled(if live { "EN CURSO " } else { "TERMINADO " }, fg(if live { t.warn } else { t.info })),
                Span::styled(format!("{} {done}/{total} agentes · {}", meter(done as f64 / total.max(1) as f64 * 100.0, 12), long_elapsed(run.duration_ms)), fg(t.dim)),
            ])];
            let titles: Vec<String> = if run.phases.is_empty() { vec![String::new()] } else { run.phases.clone() };
            for (i, title) in titles.iter().enumerate() {
                let members: Vec<_> = run.agents.iter().filter(|a| a.phase_index == Some(i + 1) || (run.phases.is_empty() && a.phase_index.is_none())).collect();
                let running = members.iter().any(|a| a.state == "progress");
                let finished = !members.is_empty() && !running;
                let tone = if running { t.accent } else if finished { t.info } else { t.dim };
                let icon = if running { spin(c.state.frame) } else if finished { "✔" } else { "○" };
                let head = format!("{icon} FASE {}{} {}/{}", i + 1, if title.is_empty() { String::new() } else { format!(" · {title}") }, members.iter().filter(|a| a.state == "done").count(), members.len());
                let mut body: Vec<Line> = Vec::new();
                if members.is_empty() {
                    body.push(one("// pendiente", fg(t.dim)));
                }
                for a in members {
                    let live = a.state == "progress";
                    body.push(Line::from(vec![
                        Span::styled(format!("{} #{} {}", if live { spin(c.state.frame) } else { "✔" }, a.index, a.label), fg(if live { t.accent } else { t.info })),
                        Span::styled(format!(" [{}]", a.model.trim_start_matches("claude-")), fg(t.warn)),
                    ]));
                    if live && !a.last_tool.is_empty() {
                        body.push(one(format!("  ↳ {} {}", a.last_tool, a.last_summary), fg(t.dim)));
                    }
                }
                lines.extend(mini_box(&head, tone, body, w));
            }
            BoxSpec::double(&format!("ULTRACODE ├ {}", run.name), if live { t.magenta } else { t.dim }, lines)
        })
        .collect()
}

/// Subagentes con su robot, estado, acción y tiempo.
pub fn swarm(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let (button, buttons) = button_line(0, &[(format!("≡ ver historial · rondas: {}", s.swarm_rounds()),fg(t.info), Action::SwarmHistory)]);
    let mut lines = vec![button, Line::from("")];
    if s.agents.is_empty() {
        lines.push(one("// sin nodos activos", fg(t.dim)));
    }
    for a in s.agents.iter().rev().take(SWARM_SHOWN) {
        let running = a.done.is_none();
        let status = a.status();
        let color = match status {
            RobotStatus::Running | RobotStatus::Waiting => t.accent,
            RobotStatus::Completed => t.info,
            RobotStatus::Killed => t.dim,
            RobotStatus::Failed => t.error,
        };
        let art = match (running, a.last_kind) {
            (true, Some(kind)) => action_art(kind.pose(), s.frame),
            _ => robot_art(status, s.frame),
        };
        let secs = a.ended.unwrap_or(c.now).duration_since(a.started).as_secs();
        let detail = if running { format!("↳ {}", if a.last_tool.is_empty() { "arrancando…" } else { &a.last_tool }) } else { format!("“{}”", a.summary) };
        let info = [format!("{} {}", a.kind, a.label), format!("{} · {} · {} tools · {}", status_label(status), elapsed(secs), a.tools, short_tokens(a.tokens)), detail];
        let styles = [fg(color), fg(t.dim), fg(t.dim)];
        for i in 0..3 {
            let room = c.inner().saturating_sub(10);
            lines.push(super::panel::truncate_line(Line::from(vec![Span::styled(art[i].clone(), fg(color)), Span::raw(" "), Span::styled(info[i].clone(), styles[i])]), room + 10));
        }
        lines.push(Line::from(""));
    }
    lines.pop_if(|l| l.spans.iter().all(|sp| sp.content.is_empty()));
    let running = s.working_agents();
    let round = if s.past_rounds.is_empty() { String::new() } else { format!(" · ronda {}", s.swarm_round()) };
    let mut spec = BoxSpec::new(&format!("SWARM {running}/{}{round}", s.agents.len()), t.dim, lines);
    spec.buttons = buttons;
    spec
}

/// Actividad por tipo, archivos más tocados y líneas de código.
pub fn activity(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let max = s.stats.values().copied().max().unwrap_or(1).max(1);
    let mut lines = Vec::new();
    for kind in [Kind::Edit, Kind::Shell, Kind::Search, Kind::Spawn, Kind::Web] {
        let n = s.stats.get(&kind).copied().unwrap_or(0);
        if n == 0 {
            continue;
        }
        let (icon, tag, color) = kind_style(kind, t);
        let filled = ((n as f64 / max as f64) * 14.0).ceil() as usize;
        lines.push(Line::from(vec![
            Span::styled(format!("{icon} {tag} {}{} ", "█".repeat(filled), "░".repeat(14 - filled)), fg(color)),
            Span::styled(n.to_string(), fg(color).add_modifier(Modifier::BOLD)),
        ]));
    }
    if lines.is_empty() {
        lines.push(one("// sin llamadas aún", fg(t.dim)));
    }
    lines.push(Line::from(vec![
        Span::styled("Δ código ", fg(t.warn).add_modifier(Modifier::BOLD)),
        Span::styled(format!("+{}", s.added), fg(t.accent)),
        Span::styled(format!(" −{}", s.removed), fg(t.error)),
    ]));
    let mut files: Vec<(&String, &u64)> = s.files.iter().collect();
    files.sort_by(|a, b| b.1.cmp(a.1).then(a.0.cmp(b.0)));
    if !files.is_empty() {
        lines.push(one("✎ archivos más tocados", fg(t.warn).add_modifier(Modifier::BOLD)));
    }
    for (name, n) in files.into_iter().take(5) {
        lines.push(Line::from(vec![Span::styled(format!("{n}× "), fg(t.warn)), Span::styled(name.clone(), fg(t.dim))]));
    }
    BoxSpec::new("ACTIVIDAD", t.dim, lines)
}

/// Últimos turnos con sparkline de duración, herramientas y tokens.
pub fn recap(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let w = c.inner();
    let durations: Vec<u64> = s.recap.iter().map(|r| r.ms).collect();
    let mut lines = Vec::new();
    if s.recap.is_empty() {
        lines.push(one("// aún sin turnos", fg(t.dim)));
    }
    for r in s.recap.iter().rev().take(RECAP_SHOWN) {
        let asked: String = r.asked.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(RECAP_ASK_CHARS).collect();
        let mark = if r.failed { Span::styled("✗ ", fg(t.error)) } else { Span::raw("") };
        lines.push(super::panel::truncate_line(Line::from(vec![Span::styled(format!("#{} ❯ ", r.n), fg(t.info)), mark, Span::styled(asked, fg(t.info))]), w));
        let said: String = r.said.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(RECAP_SAID_CHARS).collect();
        let cost = if r.cost_usd > 0.0 { format!(" · ${:.3}", r.cost_usd) } else { String::new() };
        lines.push(super::panel::truncate_line(
            Line::from(vec![
                Span::styled(format!("  ◀ {said} "), fg(t.dim)),
                Span::styled(format!("({} tools · {} · ↓{} ↑{}{cost})", r.tools, long_elapsed(r.ms), short_tokens(r.tokens_in), short_tokens(r.tokens_out)), fg(t.warn)),
            ]),
            w,
        ));
    }
    BoxSpec::new(&format!("RECAP ├ {} duración de los últimos {} turnos", sparkline(&durations), s.recap.len()), t.dim, lines)
}

/// Eventos recientes con icono y etiqueta; los de los últimos segundos se destacan.
pub fn log(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let total: u64 = s.stats.values().sum();
    let w = c.inner();
    let mut lines = Vec::new();
    if s.log.is_empty() {
        lines.push(one("// sin eventos", fg(t.dim)));
    }
    for e in s.log.iter().rev().take(LOG_ROWS) {
        let (icon, tag, color) = kind_style(e.kind, t);
        let fresh = c.now.duration_since(e.at) < FRESH;
        let mut body = fg(t.dim);
        if fresh {
            body = body.fg(t.accent).add_modifier(Modifier::BOLD);
        }
        lines.push(super::panel::truncate_line(
            Line::from(vec![
                Span::styled(format!("{icon} {tag} "), fg(color)),
                Span::styled(if e.sub { "sub " } else { "root " }, fg(t.dim)),
                Span::styled(e.label.clone(), body),
            ]),
            w,
        ));
    }
    let dot = if s.frame.is_multiple_of(2) { t.error } else { t.dim };
    let mut spec = BoxSpec::new(&format!("LOG ├ {total} eventos"), t.dim, lines);
    spec.color = if fresh_any(s, c.now) { dot } else { t.dim };
    spec
}

fn fresh_any(s: &State, now: Instant) -> bool {
    s.log.last().is_some_and(|e| now.duration_since(e.at) < FRESH)
}

/// Todas las cajas del panel en el orden configurado.
pub fn side_boxes(c: &Ctx, rows: usize) -> Vec<BoxSpec> {
    let mut out = Vec::new();
    for name in &c.cfg.layout.modules {
        match name.as_str() {
            "header" => out.push(header(c)),
            "plan" => out.extend(plan(c)),
            "diff" => out.extend(diff(c)),
            "code" => out.extend(code(c)),
            "origin" => out.extend(origin(c)),
            "asked" => out.extend(asked(c)),
            "said" => out.extend(said(c, rows)),
            "flows" => out.extend(flows(c)),
            "swarm" => out.push(swarm(c)),
            "activity" => out.push(activity(c)),
            "recap" => out.push(recap(c)),
            "log" => out.push(log(c)),
            _ => {}
        }
    }
    out
}
