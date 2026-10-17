//! Diálogo de permisos: permiso de herramienta, aprobación de plan (`ExitPlanMode`) y aviso del motivo de denegación.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Clear, Paragraph, Wrap};

use super::SessionUi;
use crate::config::Theme;
use crate::markdown::{MdTheme, render};
use crate::model::{PermissionRequest, State};

const DETAIL_MAX_CHARS: usize = 600;
const DESCRIPTION_MAX_CHARS: usize = 300;
/// Filas de más por si el ajuste por palabras ocupa más que la estimación por ancho.
const WRAP_SLACK_ROWS: u16 = 2;
const PERMISSION_WIDTH: u16 = 76;
const PLAN_MARGIN: u16 = 4;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

fn centered(area: Rect, w: u16, h: u16) -> Rect {
    let w = w.min(area.width);
    let h = h.min(area.height);
    Rect { x: area.x + (area.width - w) / 2, y: area.y + (area.height - h) / 2, width: w, height: h }
}

fn frame_block(title: String, color: ratatui::style::Color) -> Block<'static> {
    Block::default().borders(Borders::ALL).border_type(BorderType::Double).border_style(fg(color)).title(Span::styled(format!("┤ {title} ├"), fg(color)))
}

/// Resumen legible de la entrada de la herramienta: el comando, la ruta o, si no, el JSON recortado.
fn input_summary(req: &PermissionRequest) -> String {
    let input = &req.input;
    let picked = ["command", "file_path", "path", "url", "pattern"].iter().find_map(|k| input[*k].as_str());
    let text = picked.map(str::to_string).unwrap_or_else(|| serde_json::to_string(input).unwrap_or_default());
    text.chars().take(DETAIL_MAX_CHARS).collect()
}

fn key_hint(key: &str, label: &str, color: ratatui::style::Color) -> Vec<Span<'static>> {
    vec![Span::styled(format!("[{key}]"), fg(color).add_modifier(Modifier::BOLD)), Span::styled(format!(" {label}   "), fg(color))]
}

/// Texto de la cola: « (+2 en cola)» o vacío.
fn queue_label(state: &State) -> String {
    let more = state.waiting_count().saturating_sub(1);
    if more == 0 { String::new() } else { format!(" (+{more} en cola)") }
}

fn draw_tool(f: &mut Frame, area: Rect, req: &PermissionRequest, state: &State, t: &Theme) {
    let mut lines = vec![Line::from(Span::styled(format!("!! PERMISO REQUERIDO · {}{}", req.tool, queue_label(state)), fg(t.warn).add_modifier(Modifier::BOLD))), Line::from("")];
    if !req.description.is_empty() {
        lines.push(Line::from(Span::styled(req.description.chars().take(DESCRIPTION_MAX_CHARS).collect::<String>(), fg(t.info))));
    }
    lines.push(Line::from(Span::styled(input_summary(req), fg(t.dim))));
    lines.push(Line::from(""));
    let mut keys = key_hint("y/Enter", "permitir", t.accent);
    if !req.rules_for(true).is_empty() {
        keys.extend(key_hint("s", "en esta sesión", t.accent));
    }
    if !req.rules_for(false).is_empty() {
        keys.extend(key_hint("a", "siempre aquí", t.accent));
    }
    lines.push(Line::from(keys));
    let mut deny = key_hint("n/Esc", "denegar", t.error);
    deny.extend(key_hint("d", "denegar con motivo", t.error));
    lines.push(Line::from(deny));
    let inner_w = PERMISSION_WIDTH.saturating_sub(2).max(1) as usize;
    let wrapped_rows: usize = lines.iter().map(|l| l.width().div_ceil(inner_w).max(1)).sum();
    let rect = centered(area, PERMISSION_WIDTH, wrapped_rows as u16 + 2 + WRAP_SLACK_ROWS);
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).wrap(Wrap { trim: true }).block(frame_block("PERMISO".into(), t.warn)), rect);
}

fn draw_plan(f: &mut Frame, area: Rect, req: &PermissionRequest, state: &State, ui: &mut SessionUi, t: &Theme, md: &MdTheme) {
    let rect = Rect { x: area.x + PLAN_MARGIN, y: area.y + PLAN_MARGIN / 2, width: area.width.saturating_sub(PLAN_MARGIN * 2), height: area.height.saturating_sub(PLAN_MARGIN) };
    let inner_w = rect.width.saturating_sub(2).max(1) as usize;
    let body = render(req.plan_text(), inner_w, md);
    // Bordes (2) + línea en blanco y dos de teclas (3).
    let visible = rect.height.saturating_sub(5) as usize;
    let max_scroll = body.len().saturating_sub(visible) as u16;
    ui.perm_scroll = ui.perm_scroll.min(max_scroll);
    let mut lines: Vec<Line<'static>> = body.into_iter().skip(ui.perm_scroll as usize).take(visible).collect();
    lines.resize(visible, Line::from(""));
    let mut keys = key_hint("y/Enter", "aprobar", t.accent);
    keys.extend(key_hint("e", "aprobar · acceptEdits", t.accent));
    keys.extend(key_hint("m", "aprobar · manual", t.accent));
    lines.push(Line::from(""));
    lines.push(Line::from(keys));
    let mut deny = key_hint("d", "pedir cambios", t.warn);
    deny.extend(key_hint("n/Esc", "rechazar", t.error));
    deny.extend(key_hint("↑↓ PgUp/PgDn", "desplazar", t.dim));
    lines.push(Line::from(deny));
    let more = if max_scroll > 0 { format!(" · {}/{}", ui.perm_scroll, max_scroll) } else { String::new() };
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(frame_block(format!("PLAN PROPUESTO{}{more}", queue_label(state)), t.info)), rect);
}

fn draw_reason(f: &mut Frame, area: Rect, req: &PermissionRequest, t: &Theme) {
    let what = if req.is_plan() { "Qué cambiar del plan" } else { "Motivo para denegar" };
    let rect = Rect { x: area.x + 2, y: area.y + 2, width: PERMISSION_WIDTH.min(area.width.saturating_sub(4)), height: 3.min(area.height) };
    let line = Line::from(vec![Span::styled(format!("{what} · {}: ", req.tool), fg(t.warn).add_modifier(Modifier::BOLD)), Span::styled("escríbelo abajo · Enter envía · Esc vuelve", fg(t.dim))]);
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(line).block(frame_block("RESPUESTA".into(), t.warn)), rect);
}

/// Dibuja el diálogo de la petición visible, si la hay.
///
/// @param area pantalla completa.
/// @param state estado de la sesión activa.
/// @param ui estado de vista (desplazamiento del plan y modo «motivo»).
pub fn draw(f: &mut Frame, area: Rect, state: &State, ui: &mut SessionUi, t: &Theme, md: &MdTheme) {
    let Some(req) = &state.pending else { return };
    if ui.deny_draft.is_some() {
        draw_reason(f, area, req, t);
    } else if req.is_plan() {
        draw_plan(f, area, req, state, ui, t, md);
    } else {
        draw_tool(f, area, req, state, t);
    }
}
