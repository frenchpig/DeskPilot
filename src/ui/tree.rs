//! Árbol lateral: proyectos plegables con sus sesiones, para cambiar de sesión sin recorrer pestañas.

use std::collections::BTreeSet;

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::Modifier;
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;

use super::panel::truncate_line;
use super::{Screen, TabInfo, TabStatus, ctx_span, fg, tab_marker};
use crate::config::{Layout as ScreenLayout, TreeMode};
use crate::missions::Attention;
use crate::missions_view::TreeMission;
use crate::theme::Outline;

/// Ancho total de pantalla desde el que `auto` muestra el árbol.
pub const TREE_MIN_TOTAL_COLS: u16 = 110;
/// Ancho mínimo que debe quedarle al chat junto al árbol y al panel; si no, el árbol se oculta aunque esté en `show`.
const CHAT_MIN_COLS: u16 = 30;
/// Sesiones a partir de las cuales `auto` muestra el árbol.
const AUTO_MIN_SESSIONS: usize = 2;

/// Clave de `folded` que indica que las misiones terminadas están desplegadas (por defecto van plegadas).
pub const MISSIONS_DONE_KEY: &str = "◆misiones-terminadas";

/// A qué apunta una fila clicable del árbol.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TreeTarget {
    /// Índice global de la sesión.
    Session(usize),
    /// Carpeta del proyecto (se pliega o despliega).
    Project(String),
    /// Cabecera de MISIONES: abre el resumen.
    MissionsHeader,
    /// Una misión por id.
    Mission(String),
    /// Fila de las terminadas (se pliega o despliega).
    MissionsDone,
}

/// Zona clicable de una fila del árbol.
pub type TreeHit = (Rect, TreeTarget);

/// Estado del árbol que guarda la aplicación.
#[derive(Debug, Clone, Copy)]
pub struct TreeView<'a> {
    pub folded: &'a BTreeSet<String>,
    /// Primera fila visible.
    pub scroll: usize,
    /// Si hay que desplazar para que se vea la sesión activa (cambió desde el último dibujo).
    pub follow: bool,
}

/// Una fila del árbol.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TreeRow {
    Project { group: String, title: String, count: usize, status: TabStatus, folded: bool },
    /// Índice global de la sesión.
    Session(usize),
    /// Cabecera de MISIONES: en marcha y cuántas necesitan a la persona.
    MissionsHeader { live: usize, urgent: usize },
    /// Índice en la lista de misiones.
    Mission(usize),
    /// Misiones terminadas o canceladas, plegadas por defecto.
    MissionsDone { count: usize, open: bool },
}

/// La misión ya no se mueve (lista o cancelada).
fn finished(m: &TreeMission) -> bool {
    matches!(m.attention, Attention::Done | Attention::Canceled)
}

/// Filas de la sección MISIONES: cabecera, misiones vivas y las terminadas (plegadas salvo que se desplieguen).
fn mission_rows(missions: &[TreeMission], folded: &BTreeSet<String>) -> Vec<TreeRow> {
    if missions.is_empty() {
        return Vec::new();
    }
    let live = missions.iter().filter(|m| !finished(m)).count();
    let urgent = missions.iter().filter(|m| crate::missions_view::derive::urgent(m.attention)).count();
    let mut rows = vec![TreeRow::MissionsHeader { live, urgent }];
    rows.extend((0..missions.len()).filter(|&i| !finished(&missions[i])).map(TreeRow::Mission));
    let done: Vec<usize> = (0..missions.len()).filter(|&i| finished(&missions[i])).collect();
    if !done.is_empty() {
        let open = folded.contains(MISSIONS_DONE_KEY);
        rows.push(TreeRow::MissionsDone { count: done.len(), open });
        if open {
            rows.extend(done.into_iter().map(TreeRow::Mission));
        }
    }
    rows
}

/// Columnas del árbol para esta pantalla; 0 = oculto.
///
/// @param layout disposición resuelta.
/// @param width ancho total de la pantalla.
/// @param side_cols ancho del panel lateral.
/// @param sessions sesiones abiertas.
pub fn tree_cols(layout: &ScreenLayout, width: u16, side_cols: u16, sessions: usize) -> u16 {
    let wanted = match layout.tree {
        TreeMode::Hide => false,
        TreeMode::Show => sessions > 0,
        TreeMode::Auto => sessions >= AUTO_MIN_SESSIONS && width >= TREE_MIN_TOTAL_COLS,
    };
    let fits = width >= side_cols + layout.tree_width + CHAT_MIN_COLS;
    if wanted && fits { layout.tree_width } else { 0 }
}

/// Filas del árbol: la sección MISIONES y, por cada proyecto, sus sesiones si no está plegado. La activa se ve siempre.
///
/// @param tabs pestañas ya agrupadas por carpeta.
/// @param folded carpetas plegadas (y la marca de misiones terminadas desplegadas).
/// @param active índice de la sesión activa.
/// @param missions misiones en el orden del resumen.
pub fn tree_rows(tabs: &[TabInfo], folded: &BTreeSet<String>, active: usize, missions: &[TreeMission]) -> Vec<TreeRow> {
    let groups: Vec<&str> = tabs.iter().map(|t| t.group.as_str()).collect();
    let starts = crate::grouping::project_starts(&groups);
    let mut rows = mission_rows(missions, folded);
    for (k, &start) in starts.iter().enumerate() {
        let end = starts.get(k + 1).copied().unwrap_or(tabs.len());
        let group = &tabs[start].group;
        let is_folded = folded.contains(group);
        let status = tabs[start..end].iter().map(|t| t.status).max_by_key(|s| s.urgency()).unwrap_or_default();
        rows.push(TreeRow::Project { group: group.clone(), title: tabs[start].project.clone(), count: end - start, status, folded: is_folded });
        rows.extend((start..end).filter(|&i| !is_folded || i == active).map(TreeRow::Session));
    }
    rows
}

/// Primera fila visible para que la fila `target` quepa en `height` filas.
///
/// @param target fila que debe verse.
/// @param height filas disponibles.
/// @param scroll desplazamiento actual.
/// @param total filas totales.
pub fn scroll_to_fit(target: usize, height: usize, scroll: usize, total: usize) -> usize {
    let max = total.saturating_sub(height);
    let fitted = if target < scroll {
        target
    } else if height > 0 && target >= scroll + height {
        target + 1 - height
    } else {
        scroll
    };
    fitted.min(max)
}

/// Línea de un proyecto: `▾ nombre (3) ●`.
fn project_line(title: &str, count: usize, status: TabStatus, folded: bool, s: &Screen) -> Line<'static> {
    let t = s.theme;
    let (mark, color) = tab_marker(status, s.state.frame, t);
    let arrow = if folded { "▸" } else { "▾" };
    Line::from(vec![
        Span::styled(format!("{arrow} {title}"), fg(t.accent).add_modifier(Modifier::BOLD)),
        Span::styled(format!(" ({count}) "), fg(t.muted)),
        Span::styled(mark.to_string(), fg(color)),
    ])
}

/// Línea de una sesión: `  ● 2 sesión 1 $0.12 ▃40%`; el número es el de ir-a-pestaña.
fn session_line(index: usize, tab: &TabInfo, active: bool, s: &Screen) -> Line<'static> {
    let t = s.theme;
    let (mark, color) = tab_marker(tab.status, s.state.frame, t);
    let base = if active { t.look.structure.tab_active } else { Modifier::empty() };
    let number = if index < 9 { format!("{} ", index + 1) } else { "  ".to_string() };
    let cost = if tab.cost_usd > 0.0 { format!(" ${:.2}", tab.cost_usd) } else { String::new() };
    let eq = if s.team_cwds.contains(&tab.group) { "◆ " } else { "" };
    Line::from(vec![
        Span::styled(format!("  {eq}{mark} "), fg(color).add_modifier(base)),
        Span::styled(number, fg(t.dim)),
        Span::styled(format!("{}{cost} ", tab.label), fg(if active { color } else { t.muted }).add_modifier(base)),
        ctx_span(tab, base, s),
    ])
}

/// Cabecera de misiones: `◆ MISIONES · 2 en marcha ⚠1`, resaltada si la vista está abierta.
fn missions_header_line(live: usize, urgent: usize, s: &Screen) -> Line<'static> {
    let t = s.theme;
    let base = fg(t.magenta).add_modifier(Modifier::BOLD);
    let title = if s.missions.is_some() { base.add_modifier(Modifier::REVERSED) } else { base };
    let mut spans = vec![Span::styled("◆ MISIONES".to_string(), title), Span::styled(format!(" · {live} en marcha"), fg(t.muted))];
    if urgent > 0 {
        spans.push(Span::styled(format!(" ⚠{urgent}"), fg(t.warn).add_modifier(Modifier::BOLD)));
    }
    Line::from(spans)
}

/// Línea de una misión: `  ⚠ objetivo 3/7`; la abierta va resaltada y la que pidió algo sin mirarse lleva `•`.
fn mission_line(m: &TreeMission, s: &Screen) -> Line<'static> {
    let t = s.theme;
    let (glyph, _, tone) = crate::missions_view::derive::attention_mark(m.attention);
    let color = super::missions::tone_color(tone, t);
    let open = s.missions.and_then(|v| v.open_id()) == Some(m.id.as_str());
    let title = if open { fg(t.accent).add_modifier(Modifier::BOLD) } else { fg(t.muted) };
    let mark = if m.marked { "•" } else { " " };
    Line::from(vec![
        Span::styled(format!(" {mark}{glyph} "), fg(color).add_modifier(Modifier::BOLD)),
        Span::styled(format!("{} ", m.title), title),
        Span::styled(format!("{}/{}", m.done, m.total), fg(t.dim)),
    ])
}

/// Fila de las misiones terminadas: `  ▸ 3 terminadas`.
fn missions_done_line(count: usize, open: bool, s: &Screen) -> Line<'static> {
    let arrow = if open { "▾" } else { "▸" };
    Line::from(Span::styled(format!("  {arrow} {count} terminadas"), fg(s.theme.dim)))
}

/// Línea y destino de una fila del árbol.
fn row_line(row: TreeRow, s: &Screen) -> (Line<'static>, TreeTarget) {
    match row {
        TreeRow::Project { group, title, count, status, folded } => (project_line(&title, count, status, folded, s), TreeTarget::Project(group)),
        TreeRow::Session(i) => (session_line(i, &s.tabs[i], i == s.active_tab && s.missions.is_none(), s), TreeTarget::Session(i)),
        TreeRow::MissionsHeader { live, urgent } => (missions_header_line(live, urgent, s), TreeTarget::MissionsHeader),
        TreeRow::Mission(i) => (mission_line(&s.missions_tree[i], s), TreeTarget::Mission(s.missions_tree[i].id.clone())),
        TreeRow::MissionsDone { count, open } => (missions_done_line(count, open, s), TreeTarget::MissionsDone),
    }
}

/// Dibuja el árbol y devuelve sus filas clicables y el desplazamiento usado.
///
/// @param area zona del árbol.
/// @param s pantalla (pestañas, sesión activa, tema).
/// @param view plegados y desplazamiento.
/// @param outline contorno de las zonas.
/// @returns filas clicables y primera fila visible.
pub fn draw(f: &mut Frame, area: Rect, s: &Screen, view: &TreeView, outline: Outline) -> (Vec<TreeHit>, usize) {
    let t = s.theme;
    let block = t.pane(outline, "PROYECTOS", t.border, fg(t.accent).add_modifier(Modifier::BOLD));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let rows = tree_rows(s.tabs, view.folded, s.active_tab, s.missions_tree);
    let height = inner.height as usize;
    let max = rows.len().saturating_sub(height);
    let active_row = rows.iter().position(|r| *r == TreeRow::Session(s.active_tab)).unwrap_or(0);
    let scroll = if view.follow { scroll_to_fit(active_row, height, view.scroll, rows.len()) } else { view.scroll.min(max) };
    let width = inner.width as usize;
    let mut lines = Vec::with_capacity(height);
    let mut hits = Vec::with_capacity(height);
    for (y, row) in rows.into_iter().skip(scroll).take(height).enumerate() {
        let rect = Rect::new(inner.x, inner.y + y as u16, inner.width, 1);
        let (line, target) = row_line(row, s);
        lines.push(truncate_line(line, width));
        hits.push((rect, target));
    }
    f.render_widget(Paragraph::new(lines), inner);
    (hits, scroll)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tab(group: &str, status: TabStatus) -> TabInfo {
        TabInfo { group: group.into(), project: group.into(), label: "s".into(), status, ..TabInfo::default() }
    }

    #[test]
    fn un_proyecto_plegado_solo_conserva_la_sesion_activa() {
        let tabs = [tab("a", TabStatus::Idle), tab("a", TabStatus::Busy), tab("b", TabStatus::Idle)];
        let folded = BTreeSet::from(["a".to_string()]);
        let rows = tree_rows(&tabs, &folded, 1, &[]);
        assert_eq!(rows.len(), 4, "a(plegado) + activa + b + su sesión");
        assert!(matches!(&rows[0], TreeRow::Project { count: 2, folded: true, status: TabStatus::Busy, .. }));
        assert_eq!(rows[1], TreeRow::Session(1));
        assert_eq!(rows[3], TreeRow::Session(2));
        assert!(tree_rows(&[], &folded, 0, &[]).is_empty());
    }

    #[test]
    fn la_marca_del_proyecto_es_la_mas_urgente() {
        let tabs = [tab("a", TabStatus::Done), tab("a", TabStatus::Permission), tab("a", TabStatus::Ended)];
        assert!(matches!(&tree_rows(&tabs, &BTreeSet::new(), 0, &[])[0], TreeRow::Project { status: TabStatus::Permission, .. }));
    }

    #[test]
    fn las_misiones_van_arriba_y_las_terminadas_plegadas() {
        let mission = |id: &str, attention: Attention| TreeMission { id: id.into(), title: id.into(), attention, done: 0, total: 1, marked: false };
        let missions = [mission("viva", Attention::Approval), mission("lista", Attention::Done), mission("otra", Attention::Running)];
        let tabs = [tab("a", TabStatus::Idle)];
        let mut folded = BTreeSet::new();
        let rows = tree_rows(&tabs, &folded, 0, &missions);
        assert_eq!(rows[0], TreeRow::MissionsHeader { live: 2, urgent: 1 });
        assert_eq!(&rows[1..4], &[TreeRow::Mission(0), TreeRow::Mission(2), TreeRow::MissionsDone { count: 1, open: false }]);
        assert!(matches!(rows[4], TreeRow::Project { .. }), "los proyectos siguen debajo");
        folded.insert(MISSIONS_DONE_KEY.to_string());
        assert!(tree_rows(&tabs, &folded, 0, &missions).contains(&TreeRow::Mission(1)), "desplegadas se ven");
        assert_eq!(tree_rows(&[], &folded, 0, &missions).len(), 5, "sin sesiones también hay árbol de misiones");
    }

    #[test]
    fn auto_se_oculta_si_no_cabe_o_hay_una_sola_sesion() {
        let structure = crate::config::Theme::mono().look.structure;
        let auto = crate::config::LayoutCfg::default();
        let show = crate::config::LayoutCfg { tree: "show".into(), ..crate::config::LayoutCfg::default() };
        let (auto, show) = (auto.resolve(structure), show.resolve(structure));
        assert_eq!(tree_cols(&auto, 140, 50, 2), crate::config::DEFAULT_TREE_WIDTH);
        assert_eq!(tree_cols(&auto, 100, 40, 2), 0, "estrecha");
        assert_eq!(tree_cols(&auto, 140, 50, 1), 0, "una sola sesión");
        assert_eq!(tree_cols(&show, 100, 40, 1), crate::config::DEFAULT_TREE_WIDTH);
        assert_eq!(tree_cols(&show, 80, 34, 1), 0, "sin sitio para el chat se oculta aunque esté en show");
        assert_eq!(tree_cols(&show, 140, 50, 0), 0, "sin sesiones no hay árbol");
    }

    #[test]
    fn el_desplazamiento_mantiene_la_fila_a_la_vista() {
        assert_eq!(scroll_to_fit(2, 5, 0, 10), 0);
        assert_eq!(scroll_to_fit(7, 5, 0, 10), 3);
        assert_eq!(scroll_to_fit(1, 5, 4, 10), 1);
        assert_eq!(scroll_to_fit(0, 5, 9, 3), 0, "no pasa del final");
    }
}
