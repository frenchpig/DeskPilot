//! Resumen de misiones y formularios (equipos, editar equipo, misión nueva).

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::Modifier;
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;

use super::{Hits, ago, fg, tone_color};
use crate::config::Theme;
use crate::missions::clip;
use crate::missions_view::client::Row;
use crate::missions_view::{Button, Hit, MissionsView, Page, derive, forms};
use crate::theme::Outline;
use crate::ui::panel::truncate_line;

/// Columnas fijas de una fila del resumen: estado, equipo, etapa, progreso, costo y antigüedad.
const COLS: [usize; 6] = [20, 14, 12, 16, 9, 6];

/// Botones de una línea, con sus zonas clicables.
fn buttons(area: Rect, items: &[(&str, Button)], t: &Theme, hits: &mut Hits) -> Line<'static> {
    let mut spans = Vec::new();
    let mut x = area.x;
    for (label, button) in items {
        let text = format!(" {label} ");
        let w = text.chars().count() as u16;
        hits.push((Rect::new(x, area.y, w, 1), Hit::Button(*button)));
        spans.push(Span::styled(text, fg(t.info).add_modifier(Modifier::BOLD | Modifier::REVERSED)));
        spans.push(Span::raw("  "));
        x += w + 2;
    }
    Line::from(spans)
}

/// Texto ajustado a `w` columnas (recortado o rellenado).
fn cell(text: &str, w: usize) -> String {
    format!("{:<w$}", clip(text, w.saturating_sub(1)))
}

/// Una fila del resumen.
fn summary_row(r: &Row, selected: bool, width: usize, now: u64, t: &Theme) -> Line<'static> {
    let (glyph, label, tone) = derive::attention_mark(r.attention);
    let objective_w = width.saturating_sub(COLS.iter().sum::<usize>() + 2).max(10);
    let pct = if r.total == 0 { 0.0 } else { r.done as f64 * 100.0 / r.total as f64 };
    let progress = format!("{} {}/{}", crate::insights::meter(pct, 6, t.look.glyphs.meter), r.done, r.total);
    let base = if selected { Modifier::REVERSED } else { Modifier::empty() };
    let line = Line::from(vec![
        Span::styled(if selected { "▸ " } else { "  " }.to_string(), fg(t.accent).add_modifier(base)),
        Span::styled(cell(&format!("{glyph} {label}"), COLS[0]), fg(tone_color(tone, t)).add_modifier(base)),
        Span::styled(cell(&r.team, COLS[1]), fg(t.dim).add_modifier(base)),
        Span::styled(cell(&r.objective, objective_w), fg(t.accent).add_modifier(base | Modifier::BOLD)),
        Span::styled(cell(r.stage.label(), COLS[2]), fg(t.magenta).add_modifier(base)),
        Span::styled(cell(&progress, COLS[3]), fg(t.info).add_modifier(base)),
        Span::styled(cell(&format!("${:.2}", r.cost_usd), COLS[4]), fg(t.dim).add_modifier(base)),
        Span::styled(cell(&ago(now, r.updated_at), COLS[5]), fg(t.muted).add_modifier(base)),
    ]);
    truncate_line(line, width)
}

/// Resumen de todas las misiones: botones, cabecera y una fila por misión (lo urgente primero).
pub fn summary(f: &mut Frame, area: Rect, v: &MissionsView, t: &Theme, outline: Outline, now: u64) -> Hits {
    let rows = &v.board.overview;
    let live = rows.iter().filter(|r| !matches!(r.attention, crate::missions::Attention::Done | crate::missions::Attention::Canceled)).count();
    let title = format!("MISIONES · {} · {live} en marcha", rows.len());
    let block = t.pane(outline, &title, t.border, fg(t.magenta).add_modifier(Modifier::BOLD));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let mut hits = Vec::new();
    let mut lines = vec![buttons(inner, &[("＋ nueva misión (n)", Button::NewMission), ("≡ equipos (e)", Button::Teams)], t, &mut hits), Line::from("")];
    if rows.is_empty() {
        lines.push(Line::from(Span::styled("No hay misiones todavía. Pulsa n para crear una: primero eliges o creas un equipo de proyectos y agentes.", fg(t.muted))));
        f.render_widget(Paragraph::new(lines), inner);
        return hits;
    }
    let width = inner.width as usize;
    let header = ["  estado", "equipo", "objetivo", "etapa", "progreso", "costo", "movida"];
    let objective_w = width.saturating_sub(COLS.iter().sum::<usize>() + 2).max(10);
    let widths = [COLS[0] + 2, COLS[1], objective_w, COLS[2], COLS[3], COLS[4], COLS[5]];
    let head: String = header.iter().zip(widths).map(|(h, w)| format!("{h:<w$}")).collect();
    lines.push(truncate_line(Line::from(Span::styled(head, fg(t.dim).add_modifier(Modifier::UNDERLINED))), width));
    let order = derive::summary_order(rows);
    let skip = (v.sel + lines.len() + 1).saturating_sub(inner.height as usize);
    for (pos, &i) in order.iter().enumerate().skip(skip) {
        let y = inner.y + lines.len() as u16;
        if y >= inner.y + inner.height {
            break;
        }
        hits.push((Rect::new(inner.x, y, inner.width, 1), Hit::Row(pos)));
        lines.push(summary_row(&rows[i], pos == v.sel, width, now, t));
    }
    f.render_widget(Paragraph::new(lines), inner);
    hits
}

/// Título, filas y ayuda del formulario abierto.
fn form_content(v: &MissionsView) -> (String, Vec<String>, &'static str) {
    match &v.page {
        Page::Teams => {
            let rows = v.teams.iter().map(|team| format!("{} · {} miembros: {}", team.name, team.members.len(), team.members.iter().map(|m| format!("{} ({})", m.label, m.agent.backend)).collect::<Vec<_>>().join(", "))).collect();
            ("EQUIPOS".to_string(), rows,"Un equipo reúne proyectos con su agente y modelo. Enter crea una misión con el equipo elegido.")
        }
        Page::TeamEdit(team) => (format!("EDITAR EQUIPO · {}", team.name), forms::team_rows(team), "Proyecto, agente y modelo se eligen de listas; nombres libres. s guarda."),
        Page::NewMission(team_id) => {
            let name = v.teams.iter().find(|x| &x.id == team_id).map(|x| x.name.clone()).unwrap_or_default();
            let rows = forms::START_FIELDS.iter().zip(v.draft.iter().chain(std::iter::repeat(&String::new()))).map(|(k, val)| format!("{k}: {val}")).collect();
            (format!("NUEVA MISIÓN · {name}"), rows, "El coordinador reparte, alinea los planes y te pide aprobación antes de ejecutar. s empieza.")
        }
        _ => (String::new(), Vec::new(), ""),
    }
}

/// Formularios: lista con selección y una línea de ayuda.
pub fn form(f: &mut Frame, area: Rect, v: &MissionsView, t: &Theme, outline: Outline) -> Hits {
    let (title, rows, help) = form_content(v);
    let block = t.pane(outline, &title, t.border, fg(t.magenta).add_modifier(Modifier::BOLD));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let width = inner.width as usize;
    let mut lines = vec![Line::from(Span::styled(help.to_string(), fg(t.muted))), Line::from("")];
    let mut hits = Vec::new();
    if rows.is_empty() {
        lines.push(Line::from(Span::styled("Sin equipos todavía: pulsa n para crear el primero.", fg(t.muted))));
    }
    let skip = (v.sel + lines.len() + 1).saturating_sub(inner.height as usize);
    for (i, text) in rows.iter().enumerate().skip(skip) {
        let y = inner.y + lines.len() as u16;
        if y >= inner.y + inner.height {
            break;
        }
        let style = if i == v.sel { fg(t.accent).add_modifier(Modifier::REVERSED | Modifier::BOLD) } else { fg(t.dim) };
        hits.push((Rect::new(inner.x, y, inner.width, 1), Hit::Row(i)));
        lines.push(truncate_line(Line::from(Span::styled(format!("{} {text}", if i == v.sel { "▸" } else { " " }), style)), width));
    }
    f.render_widget(Paragraph::new(lines), inner);
    hits
}
