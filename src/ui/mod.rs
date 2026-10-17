//! Dibujo con ratatui: pestañas, chat, panel lateral de cajas, entrada y modal de permisos.

pub mod ask;
pub mod boxes;
pub mod chat;
pub mod panel;
mod permission;
pub mod picker;
pub mod plans;
mod popup;
pub mod swarm;

use std::time::Instant;

use ratatui::Frame;
use ratatui::layout::{Constraint, Direction, Layout, Rect};
use ratatui::style::{Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Paragraph, Scrollbar, ScrollbarOrientation, ScrollbarState};
use unicode_width::UnicodeWidthStr;

use crate::attach::Attachment;
use crate::config::{Config, Theme};
use crate::input::Editor;
use crate::markdown::MdTheme;
use crate::model::State;
use crate::usage::AccountUsage;
use crate::workflows::WorkflowRun;
use boxes::Ctx;
use panel::truncate_line;
pub use chat::ChatMode;
pub use panel::Action;

const PROMPT: &str = "root@orquestador:~$ ";
const INPUT_MAX_ROWS: usize = 6;
const MIN_SIDE_COLS: u16 = 34;

/// Estado de interfaz propio de cada sesión.
#[derive(Debug)]
pub struct SessionUi {
    pub panel_scroll: usize,
    pub chat_scroll: usize,
    pub said_open: bool,
    pub chat_mode: ChatMode,
    /// Zonas clicables del último cuadro (coordenadas de pantalla).
    pub hits: Vec<(Rect, Action)>,
    /// Zona del panel y del chat, para dirigir la rueda del ratón.
    pub panel_area: Rect,
    pub chat_area: Rect,
    /// `Some(borrador)` mientras se escribe el motivo de una denegación en el editor (guarda lo que había escrito).
    pub deny_draft: Option<String>,
    /// Desplazamiento del plan en el diálogo de aprobación.
    pub perm_scroll: u16,
    /// Respuestas del chat ya convertidas a líneas.
    pub chat_cache: chat::ChatCache,
    /// Sugerencias de `/comando` o `@archivo` abiertas sobre la entrada.
    pub popup: Option<crate::complete::Popup>,
    /// Palabra cuyas sugerencias se cerraron con Esc: `(fila, inicio, palabra)`.
    pub popup_dismissed: Option<(usize, usize, String)>,
    /// Búsqueda en el chat, si está abierta.
    pub search: Option<chat::ChatSearch>,
}

impl SessionUi {
    pub fn new(mode: ChatMode) -> SessionUi {
        SessionUi {
            panel_scroll: 0,
            chat_scroll: 0,
            said_open: false,
            chat_mode: mode,
            hits: Vec::new(),
            panel_area: Rect::default(),
            chat_area: Rect::default(),
            deny_draft: None,
            perm_scroll: 0,
            chat_cache: chat::ChatCache::default(),
            popup: None,
            popup_dismissed: None,
            search: None,
        }
    }
}

/// Estado visible de una pestaña.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TabStatus {
    Idle,
    Busy,
    Permission,
    Ended,
}

/// Datos de una pestaña para la barra superior.
#[derive(Debug, Clone)]
pub struct TabInfo {
    pub title: String,
    pub status: TabStatus,
    pub cost_usd: f64,
    pub ctx_percent: f64,
}

/// Zona clicable de una pestaña.
pub type TabHit = (Rect, usize);

/// Todo lo que `draw` necesita de la aplicación.
pub struct Screen<'a> {
    pub state: &'a State,
    pub flows: &'a [WorkflowRun],
    pub editor: &'a Editor,
    /// Imágenes que saldrán con el próximo mensaje.
    pub attachments: &'a [Attachment],
    pub cfg: &'a Config,
    pub theme: &'a Theme,
    pub tabs: &'a [TabInfo],
    pub active_tab: usize,
    pub footer: &'a str,
    pub home: Option<&'a str>,
    /// Uso de la cuenta (límites de 5 h y semanal).
    pub usage: &'a AccountUsage,
}

fn fg(color: ratatui::style::Color) -> Style {
    Style::default().fg(color)
}

/// Estilos de Markdown derivados del tema.
pub fn md_theme(t: &Theme) -> MdTheme {
    MdTheme::from_colors(t.accent, t.dim, t.info, t.warn)
}

fn tab_marker(status: TabStatus, frame: u64, t: &Theme) -> (&'static str, ratatui::style::Color) {
    match status {
        TabStatus::Busy => (if frame.is_multiple_of(2) { "◉" } else { "◎" }, t.warn),
        TabStatus::Permission => (if frame.is_multiple_of(2) { "⚠" } else { " " }, t.error),
        TabStatus::Ended => ("✗", t.dim),
        TabStatus::Idle => ("●", t.accent),
    }
}

fn draw_tabs(f: &mut Frame, area: Rect, s: &Screen) -> Vec<TabHit> {
    let t = s.theme;
    let mut spans: Vec<Span> = Vec::new();
    let mut hits = Vec::new();
    let mut x = area.x;
    for (i, tab) in s.tabs.iter().enumerate() {
        let (mark, color) = tab_marker(tab.status, s.state.frame, t);
        let label = format!(" {mark} {}  ${:.2} · {}% ", tab.title, tab.cost_usd, tab.ctx_percent.round());
        let w = label.width() as u16;
        let style = if i == s.active_tab { fg(color).add_modifier(Modifier::BOLD | Modifier::REVERSED) } else { fg(color) };
        if x + w > area.x + area.width {
            break;
        }
        hits.push((Rect::new(x, area.y, w, 1), i));
        spans.push(Span::styled(label, style));
        spans.push(Span::raw(" "));
        x += w + 1;
    }
    if s.tabs.is_empty() {
        spans.push(Span::styled("AGENT://TEAM · sin sesiones (Ctrl+N abre una)", fg(t.dim)));
    }
    f.render_widget(Paragraph::new(Line::from(spans)), area);
    hits
}

fn draw_chat(f: &mut Frame, area: Rect, s: &Screen, ui: &mut SessionUi, md: &MdTheme) {
    let t = s.theme;
    let block = Block::default()
        .borders(Borders::ALL)
        .border_type(BorderType::Rounded)
        .border_style(fg(t.dim))
        .title(Span::styled(format!("┤ CHAT · {} ├", ui.chat_mode.label()), fg(t.accent).add_modifier(Modifier::BOLD)));
    let inner = block.inner(area);
    let mut lines = chat::lines(s.state, ui.chat_mode, t, md, inner.width as usize, &mut ui.chat_cache);
    let height = inner.height as usize;
    let max_scroll = lines.len().saturating_sub(height);
    if let Some(search) = ui.search.as_mut() {
        let hits = chat::search_hits(&lines, &search.query);
        search.total = hits.len();
        search.back = search.back.min(hits.len().saturating_sub(1));
        let current = hits.len().checked_sub(search.back + 1).map(|i| hits[i]);
        if let Some(line) = current.filter(|_| search.jump) {
            // Deja la coincidencia a media altura.
            ui.chat_scroll = (lines.len() + height / 2).saturating_sub(line + height).min(max_scroll);
            search.jump = false;
        }
        chat::highlight(&mut lines, &hits, current, t);
    }
    let scroll = ui.chat_scroll.min(max_scroll);
    let start = lines.len().saturating_sub(height + scroll);
    let shown: Vec<Line> = lines.into_iter().skip(start).take(height).collect();
    f.render_widget(block, area);
    f.render_widget(Paragraph::new(shown), inner);
    if max_scroll > 0 {
        let mut sb = ScrollbarState::new(max_scroll).position(max_scroll - scroll);
        f.render_stateful_widget(Scrollbar::new(ScrollbarOrientation::VerticalRight).style(fg(t.dim)), area, &mut sb);
    }
}

/// Pie mientras se busca: `buscar en el chat: texto█ · 2/5 · …`.
fn search_footer(search: &chat::ChatSearch) -> String {
    let pos = if search.total == 0 { "sin coincidencias".to_string() } else { format!("{}/{}", search.total - search.back.min(search.total - 1), search.total) };
    format!("buscar en el chat: {}█ · {pos} · ↑/Enter anterior · ↓ siguiente · Esc cierra", search.query)
}

fn draw_panel(f: &mut Frame, area: Rect, s: &Screen, ui: &mut SessionUi, md: &MdTheme) {
    let t = s.theme;
    let ctx = Ctx { state: s.state, flows: s.flows, cfg: s.cfg, theme: t, md, width: area.width.saturating_sub(1), said_open: ui.said_open, now: Instant::now(), home: s.home, usage: s.usage };
    let specs = boxes::side_boxes(&ctx, area.height as usize);
    let title_style = fg(t.accent).add_modifier(Modifier::BOLD);
    let stack = panel::build(&specs, area.width.saturating_sub(1), title_style);
    let max_scroll = stack.height().saturating_sub(area.height as usize);
    ui.panel_scroll = ui.panel_scroll.min(max_scroll);
    ui.hits = panel::blit(&stack, f.buffer_mut(), Rect::new(area.x, area.y, area.width.saturating_sub(1), area.height), ui.panel_scroll);
    if max_scroll > 0 {
        let mut sb = ScrollbarState::new(max_scroll).position(ui.panel_scroll);
        f.render_stateful_widget(Scrollbar::new(ScrollbarOrientation::VerticalRight).style(fg(t.dim)), area, &mut sb);
    }
}

fn draw_input(f: &mut Frame, area: Rect, s: &Screen) {
    let t = s.theme;
    let color = if s.state.busy { t.warn } else { t.accent };
    let block = Block::default().borders(Borders::ALL).border_type(BorderType::Rounded).border_style(fg(color)).title(Span::styled("┤ ENTRADA ├", fg(t.accent).add_modifier(Modifier::BOLD)));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let prompt_w = PROMPT.width();
    let chip_rows = u16::from(!s.attachments.is_empty());
    let layout = s.editor.layout((inner.width as usize).saturating_sub(prompt_w), inner.height.saturating_sub(chip_rows) as usize);
    let mut lines: Vec<Line> = Vec::new();
    if chip_rows > 0 {
        let chips = s.attachments.iter().map(|a| format!("[📎 {}]", a.label())).collect::<Vec<_>>().join(" ");
        lines.push(truncate_line(Line::from(vec![Span::styled(format!("{chips} "), fg(t.magenta)), Span::styled("Retroceso con la entrada vacía quita la última", fg(t.dim))]), inner.width as usize));
    }
    lines.extend(
        layout.rows.iter().enumerate().map(|(i, row)| Line::from(vec![Span::styled(if i == 0 { PROMPT.to_string() } else { " ".repeat(prompt_w) }, fg(color)), Span::raw(row.clone())])),
    );
    f.render_widget(Paragraph::new(lines), inner);
    let cx = inner.x + (prompt_w + layout.cursor_col) as u16;
    let cy = inner.y + chip_rows + layout.cursor_row as u16;
    if cx < inner.x + inner.width && cy < inner.y + inner.height {
        f.set_cursor_position((cx, cy));
    }
}

/// Dibuja toda la pantalla de la sesión activa y devuelve las zonas clicables de las pestañas.
pub fn draw(f: &mut Frame, s: &Screen, ui: &mut SessionUi) -> Vec<TabHit> {
    let md = md_theme(s.theme);
    let area = f.area();
    let input_rows = s.editor.layout((area.width as usize).saturating_sub(PROMPT.width() + 2), INPUT_MAX_ROWS).rows.len().max(1) as u16 + u16::from(!s.attachments.is_empty());
    let rows = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(1), Constraint::Min(4), Constraint::Length(input_rows + 2), Constraint::Length(1)])
        .split(area);
    let tab_hits = draw_tabs(f, rows[0], s);
    let side_cols = (area.width as u32 * s.cfg.layout.side_width_pct as u32 / 100) as u16;
    let side_cols = side_cols.max(MIN_SIDE_COLS).min(area.width.saturating_sub(20));
    let cols = Layout::default().direction(Direction::Horizontal).constraints([Constraint::Min(10), Constraint::Length(side_cols)]).split(rows[1]);
    ui.chat_area = cols[0];
    ui.panel_area = cols[1];
    draw_chat(f, cols[0], s, ui, &md);
    draw_panel(f, cols[1], s, ui, &md);
    draw_input(f, rows[2], s);
    if let Some(p) = &ui.popup {
        popup::draw(f, rows[2], p, s.theme);
    }
    // La búsqueda va después del chat: así el pie ya sabe cuántas coincidencias hay.
    let footer = match &ui.search {
        Some(search) => Span::styled(search_footer(search), fg(s.theme.warn)),
        None => Span::styled(s.footer.to_string(), fg(s.theme.dim)),
    };
    f.render_widget(Paragraph::new(footer), rows[3]);
    permission::draw(f, area, s.state, ui, s.theme, &md);
    tab_hits
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::event::{Event, ToolUse, Usage};
    use crate::workflows::parse_run;
    use ratatui::{Terminal, backend::TestBackend};

    fn tool(name: &str, input: serde_json::Value) -> Event {
        Event::ToolUse { parent: None, tool: ToolUse { id: format!("id-{name}"), name: name.into(), input } }
    }

    /// Estado con plan, edición, subagente, turno completo y notificación, como tras una sesión real.
    fn busy_state() -> State {
        let mut s = State::new("/home/u/proyecto");
        s.user_sent("construye algo");
        s.apply(Event::AssistantText { parent: None, text: "```plan\n- [~] Construir\n- [ ] Probar\n```\nvoy a trabajar".into() });
        s.apply(tool("Edit", serde_json::json!({"file_path": "/x/a.rs", "old_string": "viejo", "new_string": "nuevo\nmas"})));
        s.apply(tool("Bash", serde_json::json!({"command": "cargo test"})));
        s.apply(tool("Agent", serde_json::json!({"description": "revisar", "subagent_type": "Explore", "model": "haiku"})));
        s.apply(Event::TaskStarted { task_id: "t1".into(), tool_use_id: "id-Agent".into(), description: "revisar".into(), agent_type: "Explore".into() });
        s.apply(Event::TaskDone { task_id: "t1".into(), status: "completed".into(), summary: "todo bien".into() });
        s.apply(Event::AssistantUsage { parent: None, usage: Usage { input: 1000, cache_read: 150_000, cache_create: 0, output: 50 } });
        s.apply(Event::TurnResult { cost_usd: 0.05, is_error: false, stop_reason: "end_turn".into(), duration_ms: 12_000, context_window: 200_000, usage: Usage { input: 5, cache_read: 0, cache_create: 0, output: 300 } });
        s.frame = 3;
        s
    }

    fn render(state: &State, flows: &[WorkflowRun], w: u16, h: u16) -> String {
        let cfg = Config::default();
        let theme = Theme::mono();
        let editor = Editor::new();
        let mut usage = AccountUsage::default();
        let later = crate::store::now_secs() + 3 * 86_400;
        usage.update(crate::usage::RateLimit { five_hour: Some(crate::usage::Window { utilization: 0.29, resets_at: later }), seven_day: Some(crate::usage::Window { utilization: 0.74, resets_at: later }) }, 0);
        let tabs = [TabInfo { title: "proyecto · sesión 1".into(), status: TabStatus::Busy, cost_usd: state.cost_usd, ctx_percent: state.context_percent() }];
        let screen = Screen { state, flows, editor: &editor, attachments: &[], cfg: &cfg, theme: &theme, tabs: &tabs, active_tab: 0, footer: "pie", home: Some("/home/u"), usage: &usage };
        let mut ui = SessionUi::new(ChatMode::Hacker);
        ui.panel_scroll = 0;
        let mut t = Terminal::new(TestBackend::new(w, h)).expect("terminal");
        t.draw(|f| {
            draw(f, &screen, &mut ui);
        })
        .expect("draw");
        t.backend().buffer().content().iter().map(|c| c.symbol()).collect()
    }

    /// Todas las cajas del panel, en un terminal alto para que quepan sin scroll.
    fn panel_text(state: &State, flows: &[WorkflowRun]) -> String {
        render(state, flows, 170, 130)
    }

    fn with_request(tool: &str, input: serde_json::Value, suggestions: Vec<serde_json::Value>) -> State {
        let mut s = busy_state();
        s.apply(crate::event::Event::Permission { request_id: "r1".into(), tool: tool.into(), input: input.clone(), suggestions: suggestions.clone(), description: String::new() });
        s.apply(crate::event::Event::Permission { request_id: "r2".into(), tool: tool.into(), input, suggestions, description: String::new() });
        s
    }

    #[test]
    fn el_plan_propuesto_se_ve_con_markdown_y_sus_teclas() {
        let s = render(&with_request("ExitPlanMode", serde_json::json!({"plan": "## Fase uno\n- **crear** módulo"}), Vec::new()), &[], 140, 40);
        assert!(s.contains("PLAN PROPUESTO (+1 en cola)") && s.contains("Fase uno") && s.contains("crear módulo"), "{s}");
        assert!(s.contains("pedir cambios") && s.contains("acceptEdits"));
    }

    #[test]
    fn el_permiso_muestra_el_comando_y_solo_las_reglas_disponibles() {
        let rule = serde_json::json!({"type": "addRules", "destination": "localSettings"});
        let s = render(&with_request("Bash", serde_json::json!({"command": "cargo test"}), vec![rule]), &[], 140, 40);
        assert!(s.contains("cargo test") && s.contains("siempre aquí") && !s.contains("en esta sesión"), "{s}");
        assert!(s.contains("denegar con motivo"));
    }

    #[test]
    fn el_panel_tiene_todas_las_cajas_del_mod_v1() {
        let run = parse_run(&std::fs::read_to_string("tests/fixtures/wf_ejemplo_killed.json").expect("fixture")).expect("run");
        let s = panel_text(&busy_state(), std::slice::from_ref(&run));
        for expected in [
            "AGENT://TEAM", "[STANDBY]", "~/proyecto", "CTX", "SEM", "74%", "5H 29%", "reinicia en", "modo:", "compactar", "ship it", "interrumpir", "PLAN 0/2", "FASE 1", "Δ +2 −1", "DIFF", "- viejo", "+ nuevo", "CODE", "usuario ::", "orquestador", "ULTRACODE", "SWARM", "ver historial", "revisar", "ACTIVIDAD", "archivos más tocados", "RECAP", "LOG", "EDIT", "EXEC", "SPAWN",
        ] {
            assert!(s.contains(expected), "falta {expected}");
        }
    }

    #[test]
    fn origen_solo_aparece_cuando_difiere_del_ultimo_mensaje() {
        let mut s = busy_state();
        assert!(!panel_text(&s, &[]).contains("ORIGEN"));
        s.user_sent("ahora los tests");
        let text = panel_text(&s, &[]);
        assert!(text.contains("ORIGEN") && text.contains("construye algo"), "{text}");
    }

    #[test]
    fn el_chat_y_las_pestanas_se_ven() {
        let s = render(&busy_state(), &[], 140, 40);
        assert!(s.contains("proyecto · sesión 1") && s.contains("CHAT · hacker") && s.contains("voy a trabajar") && s.contains("ENTRADA"));
        assert!(!s.contains("```plan"), "el bloque plan no se ve en el chat");
    }

    #[test]
    fn sobrevive_a_terminales_diminutas_y_estrechas() {
        for (w, h) in [(1, 1), (10, 3), (30, 8), (60, 20), (80, 24), (200, 6)] {
            render(&busy_state(), &[], w, h);
        }
    }

    #[test]
    fn en_un_panel_estrecho_de_zellij_la_cabecera_sigue_legible() {
        let s = render(&busy_state(), &[], 62, 30);
        assert!(s.contains("AGENT://TEAM"));
    }
}
