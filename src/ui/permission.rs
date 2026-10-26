//! Diálogo de permisos: permiso de herramienta, aprobación de plan (`ExitPlanMode`) y aviso del motivo de denegación.

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Clear, Paragraph};

use super::{SessionUi, diffview};
use crate::backend::BackendKind;
use crate::config::{APPROVE_MODES, Theme, mode_offered};
use crate::theme::Weight;
use crate::diff::{DiffLine, counts, hunks, line_diff};
use crate::markdown::{MdTheme, wrap_spans};
use crate::model::{PermissionRequest, State};

const DESCRIPTION_MAX_CHARS: usize = 300;
/// Ancho del diálogo: el mínimo con espacio y el máximo para que el diff se lea.
const PERMISSION_WIDTH: u16 = 76;
const PERMISSION_MAX_WIDTH: u16 = 120;
const PLAN_MARGIN: u16 = 4;
/// Filas fijas del diálogo de herramienta: bordes (2), título y blanco (2), blanco y dos de teclas (3).
const TOOL_CHROME_ROWS: u16 = 7;
/// Líneas iguales alrededor de cada cambio en el diff de una edición.
const EDIT_CONTEXT: usize = 2;

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

fn centered(area: Rect, w: u16, h: u16) -> Rect {
    let w = w.min(area.width);
    let h = h.min(area.height);
    Rect { x: area.x + (area.width - w) / 2, y: area.y + (area.height - h) / 2, width: w, height: h }
}

fn frame_block(t: &Theme, title: &str, color: ratatui::style::Color) -> Block<'static> {
    t.block(Weight::Modal, title, color, false)
}

fn field<'a>(input: &'a serde_json::Value, key: &str) -> &'a str {
    input[key].as_str().unwrap_or_default()
}

/// Diff de una o varias ediciones (`Edit`, `MultiEdit`) o el contenido nuevo de un `Write`, con su cabecera.
fn edit_lines(req: &PermissionRequest, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let input = &req.input;
    let file = crate::insights::short_path(field(input, "file_path"), std::env::var("HOME").ok().as_deref());
    let pairs: Vec<(&str, &str)> = match req.tool.as_str() {
        "Write" => vec![("", field(input, "content"))],
        "MultiEdit" => input["edits"].as_array().map(|e| e.iter().map(|x| (field(x, "old_string"), field(x, "new_string"))).collect()).unwrap_or_default(),
        _ => vec![(field(input, "old_string"), field(input, "new_string"))],
    };
    let diffs: Vec<Vec<DiffLine>> = pairs.iter().map(|(old, new)| line_diff(old, new)).collect();
    let (added, removed) = diffs.iter().map(|d| counts(d)).fold((0, 0), |(a, r), (x, y)| (a + x, r + y));
    let mut out = vec![diffview::header(&file, added, removed, t)];
    for (i, d) in diffs.iter().enumerate() {
        if i > 0 {
            out.push(Line::from(Span::styled("  ⋯", fg(t.border))));
        }
        let shown: Vec<Option<DiffLine>> = hunks(d, EDIT_CONTEXT).into_iter().map(|l| l.cloned()).collect();
        out.extend(diffview::body(&shown, 0, width, t));
    }
    out
}

/// Comando de shell como bloque de código completo (sin recortar), envuelto al ancho.
fn command_lines(command: &str, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let style = fg(t.accent).bg(t.code_bg);
    command
        .lines()
        .enumerate()
        .flat_map(|(i, l)| {
            let lead = if i == 0 { "$ " } else { "  " };
            wrap_spans(&[Span::styled(format!("{lead}{l}"), style)], width)
        })
        .collect()
}

/// Cuerpo del diálogo según la herramienta: diff, comando o los datos de entrada.
pub(crate) fn tool_body(req: &PermissionRequest, width: usize, t: &Theme) -> Vec<Line<'static>> {
    let input = &req.input;
    match req.tool.as_str() {
        "Edit" | "MultiEdit" | "Write" if input["file_path"].is_string() => edit_lines(req, width, t),
        "Bash" => command_lines(field(input, "command"), width, t),
        _ => {
            let picked = ["file_path", "path", "url", "pattern", "query"].iter().find_map(|k| input[*k].as_str());
            let text = picked.map(str::to_string).unwrap_or_else(|| serde_json::to_string_pretty(input).unwrap_or_default());
            text.lines().flat_map(|l| wrap_spans(&[Span::styled(l.to_string(), fg(t.muted))], width)).collect()
        }
    }
}

fn key_hint(key: &str, label: &str, color: ratatui::style::Color) -> Vec<Span<'static>> {
    vec![Span::styled(format!("[{key}]"), fg(color).add_modifier(Modifier::BOLD)), Span::styled(format!(" {label}   "), fg(color))]
}

/// Texto de la cola: « (+2 en cola)» o vacío.
fn queue_label(state: &State) -> String {
    let more = state.waiting_count().saturating_sub(1);
    if more == 0 { String::new() } else { format!(" (+{more} en cola)") }
}

/// Diálogo de permiso de una herramienta: el diff o el comando completo, desplazable con ↑↓ si no cabe.
fn draw_tool(f: &mut Frame, area: Rect, req: &PermissionRequest, state: &State, ui: &mut SessionUi, t: &Theme) {
    let width = (area.width * 7 / 10).clamp(PERMISSION_WIDTH, PERMISSION_MAX_WIDTH).min(area.width);
    let inner_w = width.saturating_sub(2).max(1) as usize;
    let mut body: Vec<Line<'static>> = Vec::new();
    if !req.description.is_empty() {
        let text: String = req.description.chars().take(DESCRIPTION_MAX_CHARS).collect();
        body.extend(wrap_spans(&[Span::styled(text, fg(t.info))], inner_w));
    }
    body.extend(tool_body(req, inner_w, t));
    let room = area.height.saturating_sub(TOOL_CHROME_ROWS + 2) as usize;
    let max_scroll = body.len().saturating_sub(room);
    ui.perm_scroll = ui.perm_scroll.min(max_scroll as u16);
    let hidden_below = max_scroll.saturating_sub(ui.perm_scroll as usize);
    let title = format!("!! PERMISO REQUERIDO · {}{}", req.tool, queue_label(state));
    let mut lines = vec![Line::from(Span::styled(title, fg(t.warn).add_modifier(Modifier::BOLD))), Line::from("")];
    lines.extend(body.into_iter().skip(ui.perm_scroll as usize).take(room));
    let more = match (ui.perm_scroll, hidden_below) {
        (0, 0) => String::new(),
        (_, 0) => format!("↑ {} líneas arriba", ui.perm_scroll),
        (_, n) => format!("↓ {n} líneas más · ↑↓ desplaza (revisa todo antes de permitir)"),
    };
    lines.push(Line::from(Span::styled(more, fg(t.warn).add_modifier(Modifier::BOLD))));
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
    let rect = centered(area, width, lines.len() as u16 + 2);
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(frame_block(t, "PERMISO", t.warn)), rect);
}

/// Diálogo de aprobación de plan; solo ofrece las teclas de los modos disponibles (`modes`).
fn draw_plan(f: &mut Frame, area: Rect, state: &State, backend: BackendKind, modes: &[String], ui: &mut SessionUi, themes: (&Theme, &MdTheme)) {
    let (t, md) = themes;
    let Some(req) = &state.pending else { return };
    let rect = Rect { x: area.x + PLAN_MARGIN, y: area.y + PLAN_MARGIN / 2, width: area.width.saturating_sub(PLAN_MARGIN * 2), height: area.height.saturating_sub(PLAN_MARGIN) };
    let inner_w = rect.width.saturating_sub(2).max(1) as usize;
    let body = super::memo::render_md(req.plan_text(), inner_w, md);
    // Bordes (2) + línea en blanco y dos de teclas (3).
    let visible = rect.height.saturating_sub(5) as usize;
    let max_scroll = body.len().saturating_sub(visible) as u16;
    ui.perm_scroll = ui.perm_scroll.min(max_scroll);
    let mut lines: Vec<Line<'static>> = body.iter().skip(ui.perm_scroll as usize).take(visible).cloned().collect();
    lines.resize(visible, Line::from(""));
    let can_approve = backend != BackendKind::Cursor && APPROVE_MODES.iter().any(|m| mode_offered(modes, m));
    let mut keys = if backend == BackendKind::Cursor {
        key_hint("Esc", "cerrar", t.dim)
    } else if can_approve {
        key_hint("y/Enter", "aprobar", t.accent)
    } else {
        key_hint("—", "ningún modo disponible para aprobar", t.warn)
    };
    if mode_offered(modes, "acceptEdits") {
        keys.extend(key_hint("e", "aprobar · acceptEdits", t.accent));
    }
    if mode_offered(modes, "default") {
        keys.extend(key_hint("m", "aprobar · manual", t.accent));
    }
    lines.push(Line::from(""));
    lines.push(Line::from(keys));
    let mut deny = if backend == BackendKind::Cursor {
        key_hint("n", "rechazar", t.error)
    } else {
        let mut d = key_hint("d", "pedir cambios", t.warn);
        d.extend(key_hint("n/Esc", "rechazar", t.error));
        d
    };
    deny.extend(key_hint("↑↓ PgUp/PgDn", "desplazar", t.dim));
    lines.push(Line::from(deny));
    let more = if max_scroll > 0 { format!(" · {}/{}", ui.perm_scroll, max_scroll) } else { String::new() };
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(lines).block(frame_block(t, &format!("PLAN PROPUESTO{}{more}", queue_label(state)), t.info)), rect);
}

fn draw_reason(f: &mut Frame, area: Rect, req: &PermissionRequest, t: &Theme) {
    let what = if req.is_plan() { "Qué cambiar del plan" } else { "Motivo para denegar" };
    let rect = Rect { x: area.x + 2, y: area.y + 2, width: PERMISSION_WIDTH.min(area.width.saturating_sub(4)), height: 3.min(area.height) };
    let line = Line::from(vec![Span::styled(format!("{what} · {}: ", req.tool), fg(t.warn).add_modifier(Modifier::BOLD)), Span::styled("escríbelo abajo · Enter envía · Esc vuelve", fg(t.dim))]);
    f.render_widget(Clear, rect);
    f.render_widget(Paragraph::new(line).block(frame_block(t, "RESPUESTA", t.warn)), rect);
}

/// Dibuja el diálogo de la petición visible, si la hay.
///
/// @param area pantalla completa.
/// @param state estado de la sesión activa.
/// @param modes modos de Claude disponibles (`claude.mode_cycle`), para las teclas de aprobar un plan.
/// @param ui estado de vista (desplazamiento del plan y modo «motivo»).
pub fn draw(f: &mut Frame, area: Rect, state: &State, backend: BackendKind, modes: &[String], ui: &mut SessionUi, themes: (&Theme, &MdTheme)) {
    let (t, _) = themes;
    let Some(req) = &state.pending else { return };
    if ui.deny_draft.is_some() {
        draw_reason(f, area, req, t);
    } else if req.is_plan() {
        draw_plan(f, area, state, backend, modes, ui, themes);
    } else {
        draw_tool(f, area, req, state, ui, t);
    }
}
