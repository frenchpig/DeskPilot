//! Cajas del panel, portadas una a una del mod v1.0.

use std::time::Instant;

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};

use super::gauge;
use super::panel::{Action, BoxSpec, Chrome, button_line, button_rows, mini_box, truncate_line};
use crate::backend::BackendKind;
use crate::config::{Config, Theme};
use crate::insights::{PlanStatus, elapsed, fold_lines, long_elapsed, meter, short_path, short_tokens, typed_window, typing_progress, typing_steps};
use crate::markdown::{MdTheme, wrap_spans};
use crate::model::{FRESH, Kind, State};
use crate::robots::{Art, RobotStatus, action_art, activity_bar, mini_robot, noise, robot_art, status_label};
use crate::usage::{Limits, Window};
use crate::workflows::WorkflowRun;
use crate::worktrees::{self, Worktree};

const LOG_ROWS: usize = 8;
/// Cambios de worktrees que muestra la caja (el resto, en el detalle).
const WORKTREE_EVENTS_SHOWN: usize = 3;
const RECAP_SHOWN: usize = 5;
const RECAP_ASK_CHARS: usize = 60;
const RECAP_SAID_CHARS: usize = 110;
const SAID_FOLDED_MIN: usize = 10;
const SAID_FOLDED_MAX: usize = 40;
const FLOW_SAID_LINES: usize = 2;
const THOUGHT_MAX_LINES: usize = 3;
const ORIGIN_ROWS: usize = 4;
/// Columnas de etiqueta y porcentaje alrededor de una barra de la cabecera, y sus límites de ancho.
const GAUGE_LABEL_COLS: usize = 9;
const GAUGE_MIN: usize = 6;
const GAUGE_MAX: usize = 48;
/// Celdas de las barras de ACTIVIDAD.
const ACTIVITY_BAR: usize = 14;
/// Celdas de la barra de actividad y del ruido de la cabecera.
const HEADER_BAR: usize = 18;
const HEADER_NOISE: usize = 12;
const WEEK_SECS: u64 = 7 * 86_400;
const FIVE_HOURS_SECS: u64 = 5 * 3600;
/// Desvío del ritmo (puntos porcentuales) que no se considera ni adelanto ni atraso.
const PACE_SLACK: f64 = 5.0;
/// Segundos que cubre la franja temporal de ACTIVIDAD.
const TIMELINE_SECS: u64 = 60;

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
    pub usage: Option<&'a Limits>,
    pub backend: BackendKind,
    /// Contorno, hueco y margen de las cajas.
    pub chrome: Chrome,
    /// Cajas del panel, de arriba abajo.
    pub modules: &'a [&'a str],
    pub team: Option<&'a crate::team::TeamPanelView>,
    /// Worktrees del proyecto activo.
    pub worktrees: Option<&'a crate::worktrees::Watch>,
}

impl Ctx<'_> {
    fn inner(&self) -> usize {
        self.chrome.inner_width(self.width)
    }
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

fn spin(t: &Theme, frame: u64) -> &'static str {
    t.look.motion.spin(frame)
}

fn one(text: impl Into<String>, style: Style) -> Line<'static> {
    Line::from(Span::styled(text.into(), style))
}

/// Puntos del blink, o puntos suspensivos si el tema no anima.
fn blink_dots(t: &Theme, frame: u64) -> String {
    let m = t.look.motion;
    if m.blink { ".".repeat((m.step(frame) % 3) as usize + 1) } else { "…".to_string() }
}

fn wrapped(text: &str, style: Style, width: usize) -> Vec<Line<'static>> {
    wrap_spans(&[Span::styled(text.to_string(), style)], width)
}

/// Icono, etiqueta de cinco letras y color por tipo de acción.
pub fn kind_style(kind: Kind, t: &Theme) -> (&'static str, &'static str, ratatui::style::Color) {
    let k = &t.look.glyphs.kinds;
    match kind {
        Kind::Edit => (k[0], "EDIT ", t.warn),
        Kind::Shell => (k[1], "EXEC ", t.info),
        Kind::Spawn => (k[2], "SPAWN", t.magenta),
        Kind::Web => (k[3], "WEB  ", t.info),
        Kind::Search => (k[4], "SCAN ", t.accent),
        Kind::Other => (k[5], "SYS  ", t.dim),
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

/// Ancho de una barra de la cabecera: lo que deja la etiqueta (`CTX `) y el porcentaje (` 100%`).
fn gauge_width(inner: usize) -> usize {
    inner.saturating_sub(GAUGE_LABEL_COLS).clamp(GAUGE_MIN, GAUGE_MAX)
}

/// Fila de medidor: `CTX ████▌░░┊░ 42%`.
fn gauge_row(label: &str, pct: f64, color: Color, marks: &[(f64, bool)], c: &Ctx) -> Line<'static> {
    let mut spans = vec![Span::styled(format!("{label:<4}"), fg(color).add_modifier(Modifier::BOLD))];
    spans.extend(gauge::bar(pct, gauge_width(c.inner()), color, marks, c.theme));
    spans.push(Span::styled(format!(" {pct:>3.0}%"), fg(color).add_modifier(Modifier::BOLD)));
    Line::from(spans)
}

/// Contexto: barra con marcas en los umbrales de aviso y detalle de tokens y costo.
fn context_rows(c: &Ctx) -> Vec<Line<'static>> {
    let (s, t) = (c.state, c.theme);
    if s.context_window == 0 {
        return vec![one("CTX sin dato · este agente no informa la ventana de contexto", fg(t.muted))];
    }
    let pct = s.context_percent();
    let marks = [(c.cfg.ui.context_warn_pct, false), (c.cfg.ui.context_hot_pct, false)];
    let label = if s.context_inferred { "CTX~" } else { "CTX" };
    let mut detail = vec![Span::styled(format!("    {}/{} tokens", short_tokens(s.context_tokens), short_tokens(s.context_window)), fg(t.muted))];
    if s.context_inferred {
        detail.push(Span::styled(" · ventana estimada", fg(t.dim)));
    }
    if s.cost_usd > 0.0 {
        detail.push(Span::styled(format!(" · ${:.4}", s.cost_usd), fg(t.warn)));
    }
    if let Some(last) = s.recap.last().filter(|r| r.cost_usd > 0.0) {
        detail.push(Span::styled(format!(" · turno ${:.3}", last.cost_usd), fg(t.muted)));
    }
    vec![gauge_row(label, pct, context_color(pct, c.cfg, t), &marks, c), truncate_line(Line::from(detail), c.inner())]
}

/// Una ventana de uso de la cuenta: barra con la marca del ritmo parejo y, debajo, reinicio y desvío del ritmo.
///
/// @param label `SEM` o `5H`.
/// @param w ventana (porcentaje y reinicio).
/// @param window_secs duración de la ventana, para calcular el ritmo.
/// @param now epoch actual en segundos.
fn window_rows(label: &str, w: Window, window_secs: u64, now: u64, c: &Ctx) -> Vec<Line<'static>> {
    let t = c.theme;
    let pct = w.percent();
    let color = context_color(pct, c.cfg, t);
    let elapsed = gauge::elapsed_pct(window_secs, w.resets_at, now);
    let marks: Vec<(f64, bool)> = elapsed.map(|e| (e, true)).into_iter().collect();
    let mut detail = vec![Span::styled(format!("    ↻ {}", until(now, w.resets_at)), fg(t.muted))];
    if let Some(e) = elapsed {
        let delta = gauge::pace_delta(pct, e);
        let (text, tone) = match delta {
            d if d > PACE_SLACK => (format!(" · {d:+.0} % sobre ritmo"), t.warn),
            d if d < -PACE_SLACK => (format!(" · {d:+.0} % bajo ritmo"), t.accent),
            _ => (" · a ritmo".to_string(), t.muted),
        };
        detail.push(Span::styled(text, fg(tone)));
    }
    vec![gauge_row(label, pct, color, &marks, c), truncate_line(Line::from(detail), c.inner())]
}

/// Uso de la cuenta del agente de la pestaña (semana y 5 h); nada si aún no se conoce.
fn usage_rows(c: &Ctx, now: u64) -> Vec<Line<'static>> {
    let Some(u) = c.usage else {
        return vec![one("SEM sin dato · aún no hay lectura de límites para este agente", fg(c.theme.muted))];
    };
    let Some(week) = u.seven_day else {
        return vec![one("SEM sin dato · llega con el próximo mensaje (o /usage en Cursor)", fg(c.theme.muted))];
    };
    // Pasado el reinicio el porcentaje guardado ya no vale: sin dato hasta el próximo evento.
    if week.resets_at > 0 && now >= week.resets_at {
        return vec![one("SEM sin dato · la semana se reinició, llega con el próximo mensaje", fg(c.theme.muted))];
    }
    let mut rows = window_rows("SEM", week, WEEK_SECS, now, c);
    if let Some(five) = u.five_hour.filter(|w: &Window| w.resets_at == 0 || now < w.resets_at) {
        rows.extend(window_rows("5H", five, FIVE_HOURS_SECS, now, c));
    }
    rows
}

/// La cabecera va compacta (sin personaje ni ruido) si el tema no tiene personaje, si se pide o, en `auto`, si el panel es bajo.
fn is_compact(c: &Ctx, rows: usize) -> bool {
    if c.theme.look.motion.mascot.is_none() {
        return true;
    }
    match c.cfg.ui.compact.as_str() {
        "on" => true,
        "off" => false,
        _ => rows < c.theme.look.structure.compact_rows,
    }
}

/// Qué hace el orquestador ahora: texto y, si el tema tiene personaje, su figura.
fn activity_now(s: &State, t: &Theme) -> (Option<Art>, String) {
    let step = t.look.motion.step(s.frame);
    let (pose, label) = match s.current_action() {
        _ if s.pending_ask.is_some() => (None, "esperando tu respuesta".to_string()),
        _ if s.pending.is_some() => (None, "esperando tu permiso".to_string()),
        Some((kind, label)) => (Some(kind.pose()), label.to_string()),
        None if s.busy => (Some(crate::robots::Pose::Think), "pensando".to_string()),
        None => (Some(crate::robots::Pose::Ready), "esperando input".to_string()),
    };
    let art = t.look.motion.mascot.map(|m| match pose {
        Some(p) => action_art(m, p, step),
        None => robot_art(m, RobotStatus::Waiting, step),
    });
    (art, label)
}

/// Botones de modo, modelo y CONFIG, y de compactar, ship it e interrumpir.
fn header_buttons(c: &Ctx, first_row: usize) -> (Vec<Line<'static>>, Vec<super::panel::ButtonHit>) {
    let (s, t) = (c.state, c.theme);
    let g = t.look.glyphs;
    let ship = if s.ship_armed.is_some_and(|until| c.now <= until) { "⚠ ¿confirmar ship it?".to_string() } else { format!("{} ship it", g.ship) };
    let mode = if s.permission_mode.is_empty() { "…" } else { &s.permission_mode };
    let model = if s.model.is_empty() { "…" } else { s.model.strip_prefix("claude-").unwrap_or(&s.model) };
    let permission_label = if s.collaboration_mode.is_empty() { "modo" } else { "permisos" };
    let mut buttons = vec![(format!("{} {permission_label}: {mode}", g.mode), fg(mode_color(mode, t)).add_modifier(Modifier::BOLD), Action::CycleMode)];
    if !s.collaboration_mode.is_empty() {
        let label = if s.collaboration_mode == "plan" { "plan" } else { "normal" };
        buttons.push((format!("modo: {label}"), fg(t.info).add_modifier(Modifier::BOLD), Action::TogglePlan));
    }
    buttons.extend([(format!("{} {model}", g.model), fg(t.magenta), Action::CycleModel), (format!("{} config", g.config), fg(t.info), Action::Settings)]);
    let (mut rows, mut hits) = button_rows(first_row, &buttons, c.inner());
    let (action_rows, action_hits) = button_rows(
        first_row + rows.len(),
        &[("⇣ compactar".to_string(), fg(t.info), Action::Compact), (ship, fg(t.warn), Action::Ship), ("■ interrumpir".to_string(), fg(t.error), Action::Interrupt)],
        c.inner(),
    );
    rows.extend(action_rows);
    hits.extend(action_hits);
    (rows, hits)
}

/// Cabecera: estado (título, carpeta, contexto, límites), acciones y, si hay altura, el robot con su actividad.
///
/// @param rows alto del panel, para decidir el modo compacto.
pub fn header(c: &Ctx, rows: usize) -> BoxSpec {
    let (s, t) = (c.state, c.theme);
    let frame = s.frame;
    let live = s.busy || s.working_agents() > 0;
    let lead_color = if live { t.accent } else { t.info };
    let compact = is_compact(c, rows);
    let (art, label) = activity_now(s, t);
    let mut lines = vec![
        Line::from(vec![
            Span::styled(format!("{} ", t.look.brand), fg(lead_color).add_modifier(Modifier::BOLD)),
            Span::styled(if live { t.look.live } else { t.look.idle }, fg(if live { t.warn } else { t.muted })),
        ]),
        one(format!("{} {}", t.look.glyphs.folder, short_path(&s.cwd, c.home)), fg(t.muted)),
    ];
    lines.extend(context_rows(c));
    lines.extend(usage_rows(c, crate::store::now_secs()));
    if let Some(team) = c.team {
        lines.push(one(team.header_hint.clone(), fg(t.info)));
    }
    if let Some((text, _)) = &s.notice {
        lines.push(one(text.clone(), fg(t.warn).add_modifier(Modifier::BOLD)));
    }
    let (buttons, hits) = header_buttons(c, lines.len());
    lines.extend(buttons);
    let cursor = t.look.motion.cursor(frame);
    match art.filter(|_| !compact) {
        Some(art) => lines.extend(mascot_rows(c, art, &label, cursor, live)),
        None => {
            let icon = compact_icon(s, t, live);
            lines.push(truncate_line(Line::from(vec![Span::styled(format!("{icon} "), fg(lead_color)), Span::styled(format!("{label}{cursor}"), fg(t.accent))]), c.inner()));
        }
    }
    if s.busy && !s.thought.is_empty() {
        let mut thought = wrapped(&format!("{} {}", t.look.glyphs.thought, s.thought), fg(t.info), c.inner());
        thought.truncate(if compact { 1 } else { THOUGHT_MAX_LINES });
        lines.extend(thought);
    }
    let mut spec = BoxSpec::header("AGENT", lead_color, lines);
    spec.title = if s.model.is_empty() { "iniciando…".to_string() } else { s.model.clone() };
    spec.buttons = hits;
    spec
}

/// Icono de la cabecera compacta: personaje de una línea, indicador o reposo.
fn compact_icon(s: &State, t: &Theme, live: bool) -> String {
    let m = t.look.motion;
    match (live, m.mascot) {
        (false, _) => t.look.glyphs.idle.to_string(),
        (true, Some(mascot)) => mini_robot(mascot, m.step(s.frame), s.current_action().is_some()),
        (true, None) => m.spin(s.frame).to_string(),
    }
}

/// Personaje de tres líneas con prompt, barra de actividad y ruido del tema a su derecha.
fn mascot_rows(c: &Ctx, art: Art, label: &str, cursor: &str, live: bool) -> Vec<Line<'static>> {
    let (s, t) = (c.state, c.theme);
    let m = t.look.motion;
    let step = m.step(s.frame);
    let working = s.working_agents();
    let active = live || working > 0;
    let bar = activity_bar(&m.bar, step, HEADER_BAR, active);
    let right = [
        format!("{}{label}{cursor}", t.look.prompt),
        format!("{bar} {working}/{} nodos", s.agents.len()).trim_start().to_string(),
        m.noise.map(|n| if active { format!("{}{}", n.prefix, noise(n.alphabet, step, HEADER_NOISE)) } else { format!("{}{}", n.prefix, "·".repeat(HEADER_NOISE)) }).unwrap_or_default(),
    ];
    let lead = if live { t.accent } else { t.info };
    let styles = [fg(t.accent), fg(t.muted), fg(t.border)];
    art.into_iter().zip(right).zip(styles).map(|((a, r), st)| Line::from(vec![Span::styled(a, fg(lead)), Span::raw(" "), Span::styled(r, st)])).collect()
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
        Span::styled(format!("{} ", if a.done { t.look.glyphs.ok } else { spin(t, frame) }), fg(color)),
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
        if c.backend == BackendKind::Cursor {
            return Some(BoxSpec::new("PLAN", c.theme.dim, vec![one("F8 abre el plan · y aceptar · n rechaza (vuelve al agente)", fg(c.theme.dim))]));
        }
        return None;
    }
    let t = c.theme;
    let done = s.plan.iter().filter(|p| p.status == PlanStatus::Completed).count();
    let total = s.plan.len();
    let w = c.inner();
    let mut lines = Vec::new();
    if c.backend == BackendKind::Cursor {
        lines.push(one("Cursor: F8 ver plan · y aceptar · n rechazar", fg(t.dim)));
    }
    for (i, p) in s.phases.iter().enumerate() {
        let doing = p.status == PlanStatus::InProgress;
        let tone = if doing { t.warn } else if p.status == PlanStatus::Completed { t.info } else { t.dim };
        let icon = if doing { spin(t, s.frame) } else if p.status == PlanStatus::Completed { t.look.glyphs.ok } else { t.look.glyphs.todo };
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
            body.push(one(format!("{} {}", t.look.glyphs.kinds[0], names.join(" · ")), fg(t.warn)));
        }
        for a in &p.agents {
            body.extend(agent_rows(a, s.frame, w.saturating_sub(4), t));
        }
        lines.extend(mini_box(&title, tone, body, w, t.look.pane));
    }
    let title = format!("PLAN {done}/{total} {}", meter(done as f64 / total.max(1) as f64 * 100.0, 12, t.look.glyphs.meter));
    Some(BoxSpec::new(&title, t.dim, lines))
}

/// Última edición: diff con contexto, fondo tintado y recuento de líneas.
pub fn diff(c: &Ctx) -> Option<BoxSpec> {
    let d = c.state.diff.as_ref()?;
    let t = c.theme;
    let mut lines = vec![super::diffview::header(&d.file, d.added, d.removed, t)];
    lines.extend(super::diffview::body(&d.lines, d.hidden, c.inner(), t));
    Some(BoxSpec::new("DIFF", t.border, lines))
}

/// Simulador de tecleo del último código escrito.
pub fn code(c: &Ctx) -> Option<BoxSpec> {
    let ty = c.state.typing.as_ref()?;
    let m = c.theme.look.motion;
    // Sin animación no hay cuadros que avancen el tecleo: se muestra el texto completo.
    let frames = if c.cfg.ui.motion { m.step(c.state.frame.saturating_sub(ty.start_frame)) } else { typing_steps(&ty.text, m.typing_cps) };
    let lines = typed_window(&ty.text, frames, m.typing_cps, m.cursor[0]).into_iter().map(|l| one(l, fg(c.theme.accent))).collect();
    Some(BoxSpec::new(&format!("CODE ├ {} {} {}", c.theme.look.glyphs.kinds[0], ty.file, typing_progress(&ty.text, frames, m.typing_cps)), c.theme.dim, lines))
}

/// Solicitud original de la conversación; se oculta mientras coincide con el último mensaje.
pub fn origin(c: &Ctx) -> Option<BoxSpec> {
    let s = c.state;
    if s.origin.is_empty() || s.origin == s.asked {
        return None;
    }
    let mut lines = wrapped(&format!("{} {}", c.theme.look.glyphs.model, s.origin), fg(c.theme.dim), c.inner());
    if lines.len() > ORIGIN_ROWS {
        lines.truncate(ORIGIN_ROWS);
        lines.push(one("  …", fg(c.theme.dim)));
    }
    Some(BoxSpec::new("ORIGEN", c.theme.dim, lines))
}

/// Último mensaje real del usuario.
pub fn asked(c: &Ctx) -> Option<BoxSpec> {
    let s = c.state;
    (!s.asked.is_empty()).then(|| BoxSpec::new("usuario", c.theme.dim, wrapped(&format!("{} usuario :: {}", c.theme.look.user, s.asked), fg(c.theme.info), c.inner())))
}

/// Respuesta del orquestador: preview del stream mientras escribe; Markdown plegado al cerrar.
pub fn said(c: &Ctx, rows: usize) -> Option<BoxSpec> {
    let s = c.state;
    let t = c.theme;
    if s.said.is_empty() {
        if s.busy && !s.streaming.is_empty() {
            let folded_rows = (rows.saturating_sub(20)).clamp(SAID_FOLDED_MIN, SAID_FOLDED_MAX);
            let preview = fold_lines(&s.streaming, folded_rows, c.inner()).visible.join("\n");
            let mut lines = vec![one(format!("{} escribiendo…", t.look.assistant), fg(t.dim).add_modifier(Modifier::ITALIC))];
            lines.extend(super::memo::render_md(&preview, c.inner(), c.md).iter().cloned());
            lines.push(one(format!("{} aún no termina", blink_dots(t, s.frame)), fg(t.warn).add_modifier(Modifier::ITALIC)));
            return Some(BoxSpec::new("orquestador · en curso", t.warn, lines));
        }
        let dots = blink_dots(t, s.frame);
        return (s.busy && !s.asked.is_empty()).then(|| BoxSpec::new("orquestador", t.dim, vec![one(format!("{} respondiendo{dots}", t.look.assistant), fg(t.dim))]));
    }
    let folded_rows = (rows.saturating_sub(20)).clamp(SAID_FOLDED_MIN, SAID_FOLDED_MAX);
    let folded = fold_lines(&s.said, folded_rows, c.inner());
    let full = fold_lines(&s.said, usize::MAX, c.inner());
    let can_fold = folded.hidden > 0;
    let text = if c.said_open { s.said.clone() } else { folded.visible.join("\n") };
    let mut lines = vec![one(t.look.assistant, fg(t.accent).add_modifier(Modifier::BOLD))];
    lines.extend(super::memo::render_md(&text, c.inner(), c.md).iter().cloned());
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
                Span::styled(format!("{} {done}/{total} agentes · {}", meter(done as f64 / total.max(1) as f64 * 100.0, 12, t.look.glyphs.meter), long_elapsed(run.duration_ms)), fg(t.dim)),
            ])];
            let titles: Vec<String> = if run.phases.is_empty() { vec![String::new()] } else { run.phases.clone() };
            for (i, title) in titles.iter().enumerate() {
                let members: Vec<_> = run.agents.iter().filter(|a| a.phase_index == Some(i + 1) || (run.phases.is_empty() && a.phase_index.is_none())).collect();
                let running = members.iter().any(|a| a.state == "progress");
                let finished = !members.is_empty() && !running;
                let tone = if running { t.accent } else if finished { t.info } else { t.dim };
                let icon = if running { spin(t, c.state.frame) } else if finished { t.look.glyphs.ok } else { t.look.glyphs.todo };
                let head = format!("{icon} FASE {}{} {}/{}", i + 1, if title.is_empty() { String::new() } else { format!(" · {title}") }, members.iter().filter(|a| a.state == "done").count(), members.len());
                let mut body: Vec<Line> = Vec::new();
                if members.is_empty() {
                    body.push(one("// pendiente", fg(t.dim)));
                }
                for a in members {
                    let live = a.state == "progress";
                    body.push(Line::from(vec![
                        Span::styled(format!("{} #{} {}", if live { spin(t, c.state.frame) } else { t.look.glyphs.ok }, a.index, a.label), fg(if live { t.accent } else { t.info })),
                        Span::styled(format!(" [{}]", a.model.trim_start_matches("claude-")), fg(t.warn)),
                    ]));
                    if live && !a.last_tool.is_empty() {
                        body.push(one(format!("  {} {} {}", t.look.glyphs.branch, a.last_tool, a.last_summary), fg(t.dim)));
                    }
                }
                lines.extend(mini_box(&head, tone, body, w, t.look.pane));
            }
            BoxSpec::header(&format!("ULTRACODE · {}", run.name), if live { t.magenta } else { t.dim }, lines)
        })
        .collect()
}

/// Subagentes: mini-Gantt de la ronda, detalle solo de los activos.
pub fn swarm(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let w = c.inner();
    let working = s.working_agents();
    let total = s.agents.len();
    let done_here = total.saturating_sub(working);
    let (button, buttons) = button_line(0, &[(format!("≡ historial · rondas: {}", s.swarm_rounds()), fg(t.info), Action::SwarmHistory)]);
    let mut lines = vec![button];
    let live = working > 0;
    let border = if live { t.accent } else { t.dim };
    if s.agents.is_empty() {
        if s.past_rounds.is_empty() {
            lines.push(one("// sin nodos activos", fg(t.dim)));
        } else {
            lines.push(one(format!("// sin nodos activos · {} en historial (F12)", s.swarm_rounds()), fg(t.dim)));
        }
    } else {
        lines.extend(super::swarm::gantt_lines(&s.agents, c.now, w, t));
        if !lines.is_empty() {
            lines.push(Line::from(""));
        }
        let step = if c.cfg.ui.motion { t.look.motion.step(s.frame) } else { 0 };
        for a in s.agents.iter().filter(|a| a.done.is_none()).take(super::swarm::PANEL_ACTIVE_MAX) {
            let icon = t.look.motion.mascot.map(|m| match a.last_kind {
                Some(kind) => action_art(m, kind.pose(), step),
                None => robot_art(m, RobotStatus::Running, step),
            });
            let head = format!("{} {} · {}", spin(t, s.frame), a.kind, a.label);
            let tool = if a.last_tool.is_empty() { "arrancando…".to_string() } else { a.last_tool.clone() };
            let mut body = vec![one(format!("  {} {}", t.look.glyphs.branch, tool), fg(t.dim))];
            if let Some(art) = icon {
                body[0].spans.insert(0, Span::styled(format!("{} ", art[0]), fg(t.accent)));
            }
            lines.extend(mini_box(&head, t.accent, body, w, t.look.pane));
        }
        if done_here > 0 {
            lines.push(one(format!("✓ {done_here} terminado(s) en esta ronda · F12"), fg(t.info)));
        }
        if total > super::swarm::PANEL_ACTIVE_MAX + done_here {
            lines.push(one(format!("+{} nodos más en F12", total.saturating_sub(super::swarm::PANEL_ACTIVE_MAX)), fg(t.dim)));
        }
    }
    let round = if s.agents.is_empty() && s.past_rounds.is_empty() { String::new() } else { format!(" · ronda {}", s.swarm_round()) };
    let pct = if total > 0 { (working as f64 / total as f64) * 100.0 } else { 0.0 };
    let title = if total > 0 {
        format!("SWARM {working}/{total}{round} {}", meter(pct, 8, t.look.glyphs.meter))
    } else {
        format!("SWARM 0{round}")
    };
    let mut spec = if live { BoxSpec::header(&title, border, lines) } else { BoxSpec::new(&title, border, lines) };
    spec.buttons = buttons;
    spec
}

/// Actividad por tipo, archivos más tocados y líneas de código.
pub fn activity(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let max = s.stats.values().copied().max().unwrap_or(1).max(1);
    let mut lines = Vec::new();
    if !s.log.is_empty() {
        let label = format!("⏱ {}s ", TIMELINE_SECS);
        let mut spans = vec![Span::styled(label.clone(), fg(t.muted))];
        spans.extend(gauge::timeline(&s.log, c.now, std::time::Duration::from_secs(TIMELINE_SECS), c.inner().saturating_sub(label.chars().count() + 4), t));
        spans.push(Span::styled(" ahora", fg(t.muted)));
        lines.push(Line::from(spans));
    }
    for kind in [Kind::Edit, Kind::Shell, Kind::Search, Kind::Spawn, Kind::Web] {
        let n = s.stats.get(&kind).copied().unwrap_or(0);
        if n == 0 {
            continue;
        }
        let (icon, tag, color) = kind_style(kind, t);
        let filled = ((n as f64 / max as f64) * ACTIVITY_BAR as f64).ceil() as usize;
        let full = t.look.glyphs.levels[7].to_string();
        lines.push(Line::from(vec![
            Span::styled(format!("{icon} {tag} {}{} ", full.repeat(filled), t.look.glyphs.empty.to_string().repeat(ACTIVITY_BAR - filled)), fg(color)),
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
        lines.push(one(format!("{} archivos más tocados", t.look.glyphs.kinds[0]), fg(t.warn).add_modifier(Modifier::BOLD)));
    }
    for (name, n) in files.into_iter().take(5) {
        lines.push(Line::from(vec![Span::styled(format!("{n}× "), fg(t.warn)), Span::styled(name.clone(), fg(t.dim))]));
    }
    BoxSpec::new("ACTIVIDAD", t.dim, lines)
}

/// Tendencias de los últimos turnos: una sparkline por métrica con su último valor.
fn recap_trends(c: &Ctx) -> Vec<Line<'static>> {
    let (s, t) = (c.state, c.theme);
    let series = |f: &dyn Fn(&crate::model::Recap) -> f64| s.recap.iter().map(f).collect::<Vec<f64>>();
    let last = s.recap.last();
    let rows: [(&str, Vec<f64>, String, Color); 4] = [
        ("tiempo", series(&|r| r.ms as f64), last.map(|r| long_elapsed(r.ms)).unwrap_or_default(), t.info),
        ("tokens", series(&|r| (r.tokens_in + r.tokens_out) as f64), last.map(|r| short_tokens(r.tokens_in + r.tokens_out)).unwrap_or_default(), t.accent),
        ("tools ", series(&|r| r.tools as f64), last.map(|r| r.tools.to_string()).unwrap_or_default(), t.warn),
        ("costo ", series(&|r| r.cost_usd), last.filter(|r| r.cost_usd > 0.0).map(|r| format!("${:.3}", r.cost_usd)).unwrap_or_default(), t.magenta),
    ];
    rows.into_iter()
        .filter(|(_, values, _, _)| values.iter().any(|v| *v > 0.0))
        .map(|(label, values, now, color)| Line::from(vec![Span::styled(format!("{label} "), fg(t.muted)), Span::styled(gauge::spark(&values, &t.look.glyphs.levels), fg(color)), Span::styled(format!(" {now}"), fg(color).add_modifier(Modifier::BOLD))]))
        .collect()
}

/// Últimos turnos: tendencias de tiempo, tokens, herramientas y costo, y el resumen de cada turno.
const TEAM_LOG_ROWS: usize = 5;

/// Caja EQUIPO: miembros, misión y log A2A reciente.
pub fn team(c: &Ctx) -> BoxSpec {
    let t = c.theme;
    let Some(panel) = c.team else {
        return BoxSpec::new("EQUIPO", t.border, vec![one("sin equipo · Shift+F2 o /equipo", fg(t.muted))]);
    };
    let mut lines = vec![one(format!("{} ({})", panel.team_name, panel.team_id), fg(t.accent).add_modifier(Modifier::BOLD))];
    if let Some(m) = &panel.mission_id {
        lines.push(one(format!("misión {m}"), fg(t.muted)));
    }
    for m in &panel.members {
        let busy = if m.busy { "●" } else { "○" };
        let phase = m.phase.as_deref().map(|p| format!(" [~] {p}")).unwrap_or_default();
        lines.push(one(format!("{busy} {} · {} {}", m.label, m.tab_key, phase), fg(t.muted)));
    }
    if !panel.log.is_empty() {
        lines.push(one("A2A:", fg(t.dim)));
        for line in panel.log.iter().take(TEAM_LOG_ROWS) {
            lines.push(one(format!("  {line}"), fg(t.dim)));
        }
    }
    BoxSpec::new("EQUIPO", t.border, lines)
}

/// Fila de un worktree: marca, rama, cambios de archivos, distancia a la base y edad del último commit.
fn worktree_row(w: &Worktree, current: &str, now: u64, width: usize, t: &Theme) -> Line<'static> {
    let here = w.path == current || current.starts_with(&format!("{}/", w.path));
    let (mark, name_style) = match (w.prunable, here) {
        (true, _) => ("⚠", fg(t.warn)),
        (false, true) => ("▶", fg(t.accent).add_modifier(Modifier::BOLD)),
        (false, false) if w.main => ("◆", fg(t.info)),
        _ => ("·", fg(t.dim)),
    };
    let mut spans = vec![Span::styled(format!("{mark} {}", w.label()), name_style)];
    let dirty = worktrees::dirty_label(w);
    if !dirty.is_empty() {
        spans.push(Span::styled(format!("  {dirty}"), fg(if w.conflicts > 0 { t.error } else { t.warn })));
    }
    let distance = worktrees::distance_label(w);
    if !distance.is_empty() {
        spans.push(Span::styled(format!("  {distance}"), fg(t.magenta)));
    }
    if w.commit_ts > 0 {
        spans.push(Span::styled(format!("  {}", worktrees::ago(now, w.commit_ts)), fg(t.muted)));
    }
    truncate_line(Line::from(spans), width)
}

/// Caja WORKTREES: los worktrees del proyecto activo y sus últimos cambios; solo si hay más de uno o algo cambió.
pub fn worktrees(c: &Ctx) -> Option<BoxSpec> {
    let watch = c.worktrees?;
    if !watch.loaded || watch.error.is_some() || (watch.items.len() < 2 && watch.events.is_empty()) {
        return None;
    }
    let t = c.theme;
    let w = c.inner();
    let now = crate::store::now_secs();
    let (button, buttons) = button_line(0, &[("≡ detalle y cambios".to_string(), fg(t.info), Action::Worktrees)]);
    let mut lines = vec![button];
    lines.extend(watch.items.iter().map(|item| worktree_row(item, &watch.dir, now, w, t)));
    for e in watch.events.iter().rev().take(WORKTREE_EVENTS_SHOWN) {
        lines.push(truncate_line(one(format!("{} {}", worktrees::ago(now, e.at), e.text), fg(t.muted)), w));
    }
    let dirty = watch.items.iter().filter(|i| i.dirty() > 0).count();
    let title = if dirty > 0 { format!("WORKTREES {} · {dirty} con cambios", watch.items.len()) } else { format!("WORKTREES {}", watch.items.len()) };
    let mut spec = BoxSpec::new(&title, t.border, lines);
    spec.buttons = buttons;
    Some(spec)
}

pub fn recap(c: &Ctx) -> BoxSpec {
    let s = c.state;
    let t = c.theme;
    let w = c.inner();
    let mut lines = Vec::new();
    if s.recap.is_empty() {
        lines.push(one("// aún sin turnos", fg(t.dim)));
    } else {
        lines.extend(recap_trends(c));
        lines.push(Line::from(""));
    }
    for r in s.recap.iter().rev().take(RECAP_SHOWN) {
        let asked: String = r.asked.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(RECAP_ASK_CHARS).collect();
        let mark = if r.failed { Span::styled(format!("{} ", t.look.glyphs.fail), fg(t.error)) } else { Span::raw("") };
        lines.push(super::panel::truncate_line(Line::from(vec![Span::styled(format!("#{} {} ", r.n, t.look.user), fg(t.info)), mark, Span::styled(asked, fg(t.info))]), w));
        let said: String = r.said.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(RECAP_SAID_CHARS).collect();
        let cost = if r.cost_usd > 0.0 { format!(" · ${:.3}", r.cost_usd) } else { String::new() };
        lines.push(super::panel::truncate_line(
            Line::from(vec![
                Span::styled(format!("  {} {said} ", t.look.glyphs.zen), fg(t.dim)),
                Span::styled(format!("({} tools · {} · ↓{} ↑{}{cost})", r.tools, long_elapsed(r.ms), short_tokens(r.tokens_in), short_tokens(r.tokens_out)), fg(t.warn)),
            ]),
            w,
        ));
    }
    BoxSpec::new(&format!("RECAP · {} turnos", s.recap.len()), t.border, lines)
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
    // Un evento nuevo hace latir el borde en el color de acento (rojo queda para los errores).
    let pulse = if t.look.motion.lit(s.frame) { t.accent } else { t.border };
    let mut spec = BoxSpec::new(&format!("LOG ├ {total} eventos"), t.border, lines);
    spec.color = if fresh_any(s, c.now) { pulse } else { t.border };
    spec
}

fn fresh_any(s: &State, now: Instant) -> bool {
    s.log.last().is_some_and(|e| now.duration_since(e.at) < FRESH)
}

/// Todas las cajas del panel en el orden configurado.
pub fn side_boxes(c: &Ctx, rows: usize) -> Vec<BoxSpec> {
    let mut out = Vec::new();
    for name in c.modules {
        match *name {
            "header" => out.push(header(c, rows)),
            "plan" => out.extend(plan(c)),
            "team" => out.push(team(c)),
            "worktrees" => out.extend(worktrees(c)),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Theme;
    use crate::event::Event;
    use crate::markdown::MdTheme;
    use crate::theme::Outline;
    use crate::ui::panel::Chrome;

    fn spec_text(spec: &BoxSpec) -> String {
        spec.lines.iter().map(|l| l.spans.iter().map(|s| s.content.as_ref()).collect::<String>()).collect::<Vec<_>>().join("\n")
    }

    fn said_box(state: &State, rows: usize) -> Option<BoxSpec> {
        let cfg = Config::default();
        let theme = Theme::mono();
        let md = MdTheme::from_colors(theme.accent, theme.dim, theme.info, theme.warn);
        let chrome = Chrome::new(Outline::Box, &theme.look.structure);
        let ctx = Ctx {
            state,
            flows: &[],
            cfg: &cfg,
            theme: &theme,
            md: &md,
            width: 48,
            said_open: false,
            now: Instant::now(),
            home: None,
            usage: None,
            backend: BackendKind::Cursor,
            chrome,
            modules: &["said"],
            team: None,
            worktrees: None,
        };
        said(&ctx, rows)
    }

    #[test]
    fn said_con_streaming_muestra_preview_y_no_es_none() {
        let mut s = State::default();
        s.user_sent("hola");
        s.apply(Event::TextDelta { parent: None, text: "primer párrafo del stream".into() });
        let spec = said_box(&s, 30).expect("SAID con stream");
        let text = spec_text(&spec);
        assert_eq!(spec.title, "orquestador · en curso");
        assert_eq!(spec.color, Theme::mono().warn);
        assert!(text.contains("primer párrafo del stream"), "{text}");
        assert!(text.contains("escribiendo"), "{text}");
        assert!(text.contains("aún no termina"), "{text}");
        assert!(!text.contains("respondiendo"), "{text}");
    }

    #[test]
    fn said_tras_text_delta_y_turn_result_no_es_none() {
        let mut s = State::default();
        s.user_sent("hola");
        s.apply(Event::TextDelta { parent: None, text: "respuesta final".into() });
        s.apply(Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: "success".into(), duration_ms: 1, context_window: 0, usage: Default::default() });
        assert_eq!(s.said, "respuesta final");
        let spec = said_box(&s, 30).expect("SAID tras el turno");
        assert_eq!(spec.title, "orquestador");
        assert_eq!(spec.color, Theme::mono().accent);
        let text = spec_text(&spec);
        assert!(text.contains("respuesta final"), "{text}");
        assert!(!text.contains("en curso"), "{text}");
        assert!(!text.contains("aún no termina"), "{text}");
    }
}
