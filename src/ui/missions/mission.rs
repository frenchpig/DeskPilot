//! Una misión: cabecera, barra de etapas, franja de aprobación o pausa, carriles por agente y panel derecho.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;

use super::{Hits, ago, fg, side, since, tone_color};
use crate::config::Theme;
use crate::missions::{Mission, Stage, Task, clip};
use crate::mission_actions::{review_paused, Action};
use crate::missions_view::derive::{self, Lane};
use crate::missions_view::{Button, Hit, MissionsView};
use crate::theme::Outline;
use crate::ui::panel::truncate_line;

/// Parte del ancho que ocupan los carriles cuando hay sitio para el panel al lado.
const LANES_PCT: u16 = 60;
/// Caracteres de la etiqueta de una tarea en su chip.
const CHIP_CHARS: usize = 22;

/// Dibuja la misión abierta; si aún no llegó del servicio, un aviso de carga.
pub fn draw(f: &mut Frame, area: Rect, v: &MissionsView, t: &Theme, outline: Outline, now: u64, narrow_cols: u16) -> Hits {
    let Some(m) = v.mission() else {
        let block = t.pane(outline, "MISIÓN", t.border, fg(t.magenta));
        let inner = block.inner(area);
        f.render_widget(block, area);
        f.render_widget(Paragraph::new(Span::styled("cargando la misión del servicio…", fg(t.muted))), inner);
        return Vec::new();
    };
    let back = " ‹ resumen ";
    let mut hits = vec![(Rect::new(area.x, area.y, back.chars().count() as u16, 1), Hit::Button(Button::Summary))];
    let mut head = header(m, v, t, now);
    head.spans.insert(0, Span::styled(back.to_string(), fg(t.info).add_modifier(Modifier::REVERSED)));
    head.spans.insert(1, Span::raw(" "));
    let mut top = vec![head, stage_bar(m, t, now)];
    let band_y = area.y + top.len() as u16;
    top.extend(band(m, v, Rect::new(area.x, band_y, area.width, 1), t, &mut hits));
    let top_h = (top.len() as u16).min(area.height);
    f.render_widget(Paragraph::new(top.into_iter().map(|l| truncate_line(l, area.width as usize)).collect::<Vec<_>>()), Rect { height: top_h, ..area });
    let body = Rect { y: area.y + top_h, height: area.height.saturating_sub(top_h), ..area };
    if body.height < 3 {
        return hits;
    }
    if area.width < narrow_cols {
        if v.narrow_side {
            hits.extend(side::draw(f, body, v, m, t, outline, now));
        } else {
            hits.extend(lanes(f, body, v, m, t, outline, now, true));
        }
        return hits;
    }
    let left_w = body.width * LANES_PCT / 100;
    let left = Rect { width: left_w, ..body };
    let right = Rect { x: body.x + left_w, width: body.width - left_w, ..body };
    hits.extend(lanes(f, left, v, m, t, outline, now, false));
    hits.extend(side::draw(f, right, v, m, t, outline, now));
    hits
}

/// `◆ objetivo · equipo · etapa · $1.20 · hace 5m` y, si aplica, pausada o cancelada.
fn header(m: &Mission, v: &MissionsView, t: &Theme, now: u64) -> Line<'static> {
    let (glyph, label, tone) = derive::attention_mark(m.attention());
    let mut spans = vec![
        Span::styled(format!("{glyph} "), fg(tone_color(tone, t)).add_modifier(Modifier::BOLD)),
        Span::styled(clip(&m.objective, 70), fg(t.accent).add_modifier(Modifier::BOLD)),
        Span::styled(format!(" · {} · {label} · ${:.2} · movida {}", m.team.name, m.cost_usd(), since(now, m.updated_at.max(m.created_at))), fg(t.dim)),
    ];
    if !v.online() {
        spans.push(Span::styled(" · sin servicio".to_string(), fg(t.warn)));
    }
    Line::from(spans)
}

/// Barra de etapas: hechas con ✓, la actual resaltada con su antigüedad, las siguientes en gris.
fn stage_bar(m: &Mission, t: &Theme, now: u64) -> Line<'static> {
    let current = Stage::ALL.iter().position(|s| *s == m.stage).unwrap_or(0);
    let since = m.stage_log.iter().rev().find(|s| s.stage == m.stage).map(|s| format!(" {}", ago(now, s.at))).unwrap_or_default();
    let mut spans = Vec::new();
    for (i, stage) in Stage::ALL.iter().enumerate() {
        if i > 0 {
            spans.push(Span::styled(" ─ ".to_string(), fg(t.border)));
        }
        let (text, style) = match i.cmp(&current) {
            std::cmp::Ordering::Less => (format!("{} ✓", stage.label()), fg(t.dim)),
            std::cmp::Ordering::Equal => (format!("▶ {}{since}", stage.label()), fg(t.accent).add_modifier(Modifier::BOLD | Modifier::REVERSED)),
            std::cmp::Ordering::Greater => (format!("○ {}", stage.label()), fg(t.muted)),
        };
        spans.push(Span::styled(text, style));
    }
    Line::from(spans)
}

/// Franja bajo las etapas: aprobación con botones, una tarea detenida con sus salidas, o el motivo
/// de la pausa o el informe final.
fn band(m: &Mission, v: &MissionsView, at: Rect, t: &Theme, hits: &mut Hits) -> Vec<Line<'static>> {
    if m.stage == Stage::Approval && !m.paused && !m.canceled {
        let lead = Span::styled(format!(" ◇ El plan v{} espera tu aprobación  ", m.version), fg(t.warn).add_modifier(Modifier::BOLD));
        return vec![with_buttons(lead, &[("v ver plan", Button::Plan), ("y aprobar", Button::Approve), ("c pedir cambios", Button::Changes)], at, t, hits)];
    }
    if let Some(task) = derive::stuck_tasks(m).first().filter(|_| !m.canceled) {
        return vec![stuck_band(m, v, task, at, t, hits)];
    }
    if review_paused(m) && v.board.supports("followup") {
        let r = m.report.as_deref().unwrap_or("");
        let lead = Span::styled(format!(" ⏸ el coordinador pide más trabajo: {}  ", clip(r, 120)), fg(t.warn).add_modifier(Modifier::BOLD));
        return vec![with_buttons(
            lead,
            &[
                ("y aceptar y cerrar", Button::AcceptReview),
                ("c indicar al coordinador", Button::Followup),
                ("R replanificar", Button::Replan),
            ],
            at,
            t,
            hits,
        )];
    }
    let text = match (&m.report, m.paused, m.stage == Stage::Done) {
        (Some(r), _, true) => format!(" ✔ informe: {}", clip(r, 200)),
        (Some(r), true, _) if m.stage == Stage::Reviewing => format!(" ⏸ el coordinador pide más trabajo: {} · c replanifica (r volvería a pausar)", clip(r, 160)),
        (Some(r), true, _) => format!(" ⏸ pausada: {} · r reanuda", clip(r, 180)),
        (None, true, _) => " ⏸ pausada · r reanuda".to_string(),
        _ => return Vec::new(),
    };
    let color = if m.stage == Stage::Done { t.accent } else { t.warn };
    vec![Line::from(Span::styled(text, fg(color)))]
}

/// `⚠ «tarea» detenida: causa · N esperan  [a acciones] [t reintentar] [o sesión] [r reanudar]`.
fn stuck_band(m: &Mission, v: &MissionsView, task: &Task, at: Rect, t: &Theme, hits: &mut Hits) -> Line<'static> {
    let mut text = format!(" ⚠ «{}» {}: {}", derive::task_label(task, 30), derive::task_state_label(m, task), clip(&derive::task_cause(task), 90));
    let waiting = derive::waiting_on(m, &task.id);
    if waiting > 0 {
        text.push_str(&format!(" · {waiting} esperan"));
    }
    let others = derive::stuck_tasks(m).len() - 1;
    if others > 0 {
        text.push_str(&format!(" · +{others} detenidas"));
    }
    text.push_str("  ");
    let mut items = vec![("a acciones", Button::Actions)];
    if v.can(&task.id, Action::Retry).allowed {
        items.push(("t reintentar", Button::Retry));
    }
    if v.can(&task.id, Action::Open).allowed {
        items.push(("o abrir sesión", Button::Open));
    }
    if m.paused {
        items.push(("r reanudar misión", Button::Resume));
    }
    with_buttons(Span::styled(text, fg(t.warn).add_modifier(Modifier::BOLD)), &items, at, t, hits)
}

/// Línea con un texto inicial y botones clicables a continuación.
fn with_buttons(lead: Span<'static>, items: &[(&str, Button)], at: Rect, t: &Theme, hits: &mut Hits) -> Line<'static> {
    let mut x = at.x + lead.content.chars().count() as u16;
    let mut spans = vec![lead];
    for (label, button) in items {
        let text = format!(" {label} ");
        let w = text.chars().count() as u16;
        if x + w <= at.x + at.width {
            hits.push((Rect::new(x, at.y, w, 1), Hit::Button(*button)));
        }
        spans.push(Span::styled(text, fg(t.warn).add_modifier(Modifier::REVERSED | Modifier::BOLD)));
        spans.push(Span::raw("  "));
        x += w + 2;
    }
    Line::from(spans)
}

/// Relación de una tarea con la elegida, para resaltar dependencias.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Relation {
    Selected,
    Dependency,
    Dependent,
    None,
}

/// Estilo de una tarea según su estado y su relación con la elegida.
fn task_style(task: &Task, rel: Relation, t: &Theme) -> Style {
    match rel {
        Relation::Selected => fg(t.accent).add_modifier(Modifier::BOLD | Modifier::REVERSED),
        Relation::Dependency => fg(t.magenta).add_modifier(Modifier::BOLD),
        Relation::Dependent => fg(t.info).add_modifier(Modifier::BOLD),
        Relation::None => fg(tone_color(derive::state_tone(&task.status.state), t)),
    }
}

/// Contexto común para dibujar los carriles.
struct LaneCtx<'a> {
    m: &'a Mission,
    selected: Option<String>,
    deps: Vec<&'a str>,
    dependents: Vec<&'a str>,
    window: (u64, u64),
    now: u64,
    live: &'a [String],
}

impl LaneCtx<'_> {
    fn relation(&self, id: &str) -> Relation {
        if self.selected.as_deref() == Some(id) {
            Relation::Selected
        } else if self.deps.contains(&id) {
            Relation::Dependency
        } else if self.dependents.contains(&id) {
            Relation::Dependent
        } else {
            Relation::None
        }
    }
}

/// Cabecera de un carril: `▸ nombre · agente   ✔2 ▶1 ?1 ◌2 ○1  $0.42`.
fn lane_head(lane: &Lane, m: &Mission, chosen: bool, t: &Theme) -> Line<'static> {
    let c = lane.counts(m);
    let mark = if chosen { "▸ " } else { "  " };
    let title = if chosen { fg(t.accent).add_modifier(Modifier::BOLD) } else { fg(t.accent) };
    let mut spans = vec![Span::styled(format!("{mark}{}", lane.title), title), Span::styled(format!(" · {}  ", lane.agent), fg(t.dim))];
    let groups = [(c.done, "✔", t.accent), (c.busy, "▶", t.info), (c.asking, "⚠", t.warn), (c.stuck, "?", t.warn), (c.blocked, "◌", t.warn), (c.queued, "○", t.muted), (c.failed, "✖", t.error), (c.off, "⊘", t.muted)];
    for (n, glyph, color) in groups {
        if n > 0 {
            spans.push(Span::styled(format!("{glyph}{n} "), fg(color)));
        }
    }
    let cost = lane.cost();
    if cost > 0.0 {
        spans.push(Span::styled(format!(" ${cost:.2}"), fg(t.dim)));
    }
    Line::from(spans)
}

/// Línea de tiempo de un carril: cada tarea ocupa su tramo, coloreado por estado o relación con la elegida.
fn lane_bar(lane: &Lane, c: &LaneCtx, width: usize, t: &Theme) -> Line<'static> {
    let mut cells: Vec<(char, Style)> = vec![('·', fg(t.border)); width];
    for task in &lane.tasks {
        let Some((a, b)) = derive::segment(task, c.window, c.now, width) else { continue };
        let style = task_style(task, c.relation(&task.id), t).remove_modifier(Modifier::REVERSED);
        let glyph = if c.relation(&task.id) == Relation::Selected { '▓' } else { '█' };
        for cell in cells.iter_mut().take(b).skip(a) {
            *cell = (glyph, style);
        }
        if c.live.contains(&task.id) && b > 0 {
            cells[b - 1] = ('▶', fg(t.info).add_modifier(Modifier::BOLD));
        }
    }
    let mut spans = vec![Span::styled("  ▕".to_string(), fg(t.border))];
    spans.extend(cells.into_iter().map(|(ch, st)| Span::styled(ch.to_string(), st)));
    spans.push(Span::styled("▏".to_string(), fg(t.border)));
    Line::from(spans)
}

/// Chips de las tareas del carril, con su zona clicable; las que no caben se resumen en `…+N`.
fn lane_chips(lane: &Lane, index: usize, c: &LaneCtx, at: Rect, t: &Theme, hits: &mut Hits) -> Line<'static> {
    let mut spans = vec![Span::raw("    ")];
    let mut x = at.x + 4;
    let end = at.x + at.width;
    for (chip, task) in lane.tasks.iter().enumerate() {
        let rel = c.relation(&task.id);
        let arrow = match rel {
            Relation::Dependency => "←",
            Relation::Dependent => "→",
            _ => "",
        };
        let text = format!(" {arrow}{} {} ", derive::task_glyph(c.m, task), derive::task_label(task, CHIP_CHARS));
        let w = text.chars().count() as u16;
        if x + w > end {
            spans.push(Span::styled(format!("…+{}", lane.tasks.len() - chip), fg(t.dim)));
            break;
        }
        hits.push((Rect::new(x, at.y, w, 1), Hit::Task(index, chip)));
        spans.push(Span::styled(text, task_style(task, rel, t)));
        spans.push(Span::raw(" "));
        x += w + 1;
    }
    if lane.tasks.is_empty() {
        spans.push(Span::styled("sin tareas en esta ronda".to_string(), fg(t.muted)));
    }
    Line::from(spans)
}

/// Carriles: uno por agente con cabecera, línea de tiempo (si cabe) y chips de tareas.
#[allow(clippy::too_many_arguments)]
fn lanes(f: &mut Frame, area: Rect, v: &MissionsView, m: &Mission, t: &Theme, outline: Outline, now: u64, narrow: bool) -> Hits {
    let (done, total) = m.progress();
    let window = derive::window(m, now);
    let title = format!("CARRILES · {done}/{total} · desde {}", since(now, window.0));
    let block = t.pane(outline, &title, t.border, fg(t.accent).add_modifier(Modifier::BOLD));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let selected = v.selected_task();
    let ctx = LaneCtx {
        m,
        deps: selected.as_deref().map(|id| derive::dependencies(m, id)).unwrap_or_default(),
        dependents: selected.as_deref().map(|id| derive::dependents(m, id)).unwrap_or_default(),
        selected,
        window,
        now,
        live: &v.board.active,
    };
    let all = derive::lanes(ctx.m);
    let per = if narrow { 3 } else { 4 };
    let visible = (inner.height as usize / per).max(1);
    let first = (v.lane + 1).saturating_sub(visible);
    let mut lines = Vec::new();
    let mut hits = Vec::new();
    let bar_w = (inner.width as usize).saturating_sub(5);
    for (i, lane) in all.iter().enumerate().skip(first).take(visible) {
        lines.push(lane_head(lane, m, i == v.lane, t));
        if !narrow {
            lines.push(lane_bar(lane, &ctx, bar_w, t));
        }
        let y = inner.y + lines.len() as u16;
        lines.push(lane_chips(lane, i, &ctx, Rect::new(inner.x, y, inner.width, 1), t, &mut hits));
        lines.push(Line::from(""));
    }
    let width = inner.width as usize;
    f.render_widget(Paragraph::new(lines.into_iter().map(|l| truncate_line(l, width)).collect::<Vec<_>>()), inner);
    hits
}
