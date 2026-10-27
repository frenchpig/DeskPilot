//! Dibujo de la vista de misiones en el área principal: resumen, formularios y la misión con carriles y panel.

mod lists;
mod mission;
mod side;

use ratatui::Frame;
use ratatui::layout::Rect;
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::Paragraph;

use crate::config::Theme;
use crate::missions_view::derive::Tone;
use crate::mission_actions::Action;
use crate::missions_view::{Hit, MissionsView, Page, Typing};
use crate::theme::Outline;

/// Zonas clicables que devuelve el dibujo.
pub type Hits = Vec<(Rect, Hit)>;

fn fg(color: Color) -> Style {
    Style::default().fg(color)
}

/// Color del tema para un tono.
pub fn tone_color(tone: Tone, t: &Theme) -> Color {
    match tone {
        Tone::Good => t.accent,
        Tone::Busy => t.info,
        Tone::Warn => t.warn,
        Tone::Bad => t.error,
        Tone::Info => t.magenta,
        Tone::Muted => t.muted,
    }
}

/// Tiempo relativo corto desde `then`.
fn ago(now: u64, then: u64) -> String {
    crate::worktrees::ago(now, then)
}

/// Tiempo relativo para frases: `ahora` o `hace 5m`.
fn since(now: u64, then: u64) -> String {
    match ago(now, then) {
        a if a == "ahora" => a,
        a => format!("hace {a}"),
    }
}

/// Dibuja la vista y devuelve sus zonas clicables.
///
/// @param area chat y panel unidos.
/// @param input fila de la entrada.
/// @param v estado de la vista.
/// @param outline contorno de las zonas según el tema.
/// @param narrow_cols ancho por debajo del cual carriles y panel se apilan.
pub fn draw(f: &mut Frame, area: Rect, input: Rect, v: &MissionsView, t: &Theme, outline: Outline, narrow_cols: u16) -> Hits {
    let now = crate::store::now_secs();
    let status = status_line(v, t);
    let body = if status.is_some() && area.height > 4 { Rect { height: area.height - 1, ..area } } else { area };
    let hits = match &v.page {
        Page::Summary => lists::summary(f, body, v, t, outline, now),
        Page::Mission(_) => mission::draw(f, body, v, t, outline, now, narrow_cols),
        Page::Teams | Page::TeamEdit(_) | Page::NewMission(_) => lists::form(f, body, v, t, outline),
    };
    if let Some(line) = status.filter(|_| body.height < area.height) {
        f.render_widget(Paragraph::new(line), Rect { y: area.y + area.height - 1, height: 1, ..area });
    }
    draw_input(f, input, v, t, outline);
    hits
}

/// Línea de estado: error, aviso, confirmación pendiente o falta de servicio.
fn status_line(v: &MissionsView, t: &Theme) -> Option<Line<'static>> {
    let (text, color) = if let Some(e) = &v.error {
        (format!("✖ {e}"), t.error)
    } else if let Some(n) = &v.notice {
        (n.clone(), t.warn)
    } else if v.busy() {
        ("enviando al servicio…".to_string(), t.info)
    } else if !v.online() {
        ("servicio de misiones detenido: se arranca al abrir, crear o actuar sobre una misión".to_string(), t.muted)
    } else if v.legacy() {
        ("servicio de una versión anterior: sin eventos ni herramientas en vivo · para tenerlos, `agent-claude service stop` cuando no haya turnos en marcha (pausa las misiones)".to_string(), t.muted)
    } else {
        return None;
    };
    Some(Line::from(Span::styled(format!(" {text}"), fg(color))))
}

/// Qué pide la línea de entrada mientras se escribe.
fn typing_label(v: &MissionsView, typing: Typing) -> String {
    match typing {
        Typing::Followup => Action::Followup.input_label().unwrap_or("indicación al coordinador").into(),
        Typing::Changes => Action::Message.input_label().unwrap_or("replanificar").into(),
        Typing::Field(_) => "valor".into(),
        Typing::Deny(_) => "motivo para denegar".into(),
        Typing::RetryText => "indicaciones para el reintento".into(),
        Typing::Resolve(crate::missions::Outcome::Completed) => "qué comprobaste para darla por hecha".into(),
        Typing::Resolve(crate::missions::Outcome::Skipped) => "por qué se salta".into(),
        Typing::Answer { card, question } => {
            let q = v.board.pending.get(card).and_then(|p| p.input["questions"].get(question).cloned()).unwrap_or_default();
            format!("respuesta a «{}»", q["question"].as_str().unwrap_or("pregunta"))
        }
    }
}

/// Entrada propia de la vista: lo que se escribe o una pista de cómo empezar.
fn draw_input(f: &mut Frame, area: Rect, v: &MissionsView, t: &Theme, outline: Outline) {
    let block = t.pane(outline, "MISIONES", t.border, fg(t.magenta));
    let inner = block.inner(area);
    f.render_widget(block, area);
    let line = match v.typing {
        Some(typing) => Line::from(vec![
            Span::styled(format!("{} {}: ", t.look.prompt, typing_label(v, typing)), fg(t.accent).add_modifier(Modifier::BOLD)),
            Span::raw(v.input.clone()),
            Span::styled("█", fg(t.accent)),
        ]),
        None => {
            let stuck = v.mission().is_some_and(|m| !crate::missions_view::derive::stuck_tasks(m).is_empty());
            let hint = match v.page {
                Page::Mission(_) if v.can_mission(Action::Followup).allowed => {
                    "c indica al coordinador · R replanifica · Enter detalle de la tarea · Esc vuelve al resumen"
                }
                Page::Mission(_) if stuck => "a acciones de la tarea detenida (reintentar, marcar hecha, saltar…) · t reintenta · o abre su sesión · R replanifica",
                Page::Mission(_) => "R replanifica · Enter detalle de la tarea · Esc vuelve al resumen",
                Page::Summary => "Enter abre la misión elegida · n nueva misión · e equipos",
                _ => "Enter elige o edita el campo · Esc vuelve",
            };
            Line::from(Span::styled(format!("{} {hint}", t.look.prompt), fg(t.muted)))
        }
    };
    f.render_widget(Paragraph::new(line), inner);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::missions::{Attention, EventKind, Stage, State};
    use crate::missions_view::client::{Board, Pending, Row};
    use ratatui::{Terminal, backend::TestBackend};

    fn render(v: &MissionsView, w: u16, h: u16) -> (String, Hits) {
        let theme = Theme::mono();
        let mut term = Terminal::new(TestBackend::new(w, h)).expect("terminal");
        let mut hits = Vec::new();
        term.draw(|f| {
            let area = Rect::new(0, 0, w, h - 3);
            hits = draw(f, area, Rect::new(0, h - 3, w, 3), v, &theme, Outline::Box, 100);
        })
        .expect("draw");
        let buf = term.backend().buffer();
        let text = (0..h).map(|y| (0..w).map(|x| buf[(x, y)].symbol().to_string()).collect::<String>()).collect::<Vec<_>>().join("\n");
        (text, hits)
    }

    fn row(id: &str, objective: &str, attention: Attention) -> Row {
        Row { id: id.into(), team: "Equipo".into(), objective: objective.into(), stage: Stage::Executing, paused: false, canceled: false, version: 1, done: 3, total: 7, cost_usd: 1.25, updated_at: crate::store::now_secs(), attention }
    }

    fn mission_view() -> MissionsView {
        let mut v = MissionsView::new();
        let mut m = crate::mission_flow::tests::planned();
        let now = crate::store::now_secs();
        for (i, t) in m.tasks.iter_mut().enumerate() {
            if t.stage != Stage::Executing {
                (t.started_at, t.finished_at) = (Some(now - 600 + i as u64 * 60), Some(now - 560 + i as u64 * 60));
            }
        }
        let api = m.tasks.iter().position(|t| t.instruction == "implementar API").expect("api");
        m.tasks[api].status.state = State::Working;
        m.tasks[api].started_at = Some(now - 100);
        let tid = m.tasks[api].id.clone();
        m.log(Some(&tid), EventKind::TaskState { state: State::Working }, now - 100);
        m.log(None, EventKind::Stage { stage: Stage::Approval }, now - 200);
        let id = m.id.clone();
        v.open_mission(&id);
        v.board = Board { mission: Some(m), overview: vec![row(&id, "integrar sistemas", Attention::Approval)], active: vec![tid], ..Board::default() };
        v
    }

    #[test]
    fn el_resumen_lista_las_misiones_con_lo_urgente_primero_y_sus_botones() {
        let mut v = MissionsView::new();
        v.board.overview = vec![row("a", "tranquila", Attention::Running), row("b", "urgente", Attention::Permission)];
        let (text, hits) = render(&v, 140, 20);
        assert!(text.contains("MISIONES") && text.contains("nueva misión") && text.contains("equipos"), "{text}");
        let urgent = text.find("urgente").expect("urgente");
        assert!(urgent < text.find("tranquila").expect("tranquila"), "lo urgente arriba");
        assert!(text.contains("pide permiso") && text.contains("3/7") && text.contains("$1.25"), "{text}");
        assert!(hits.iter().any(|(_, h)| *h == Hit::Row(0)) && hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::NewMission)));
        let (empty, _) = render(&MissionsView::new(), 100, 16);
        assert!(empty.contains("No hay misiones"), "{empty}");
    }

    #[test]
    fn la_mision_muestra_etapas_carriles_y_eventos() {
        let mut v = mission_view();
        v.lane = 1;
        v.chip = Some(0);
        let (text, hits) = render(&v, 150, 32);
        assert!(text.contains("$0.00") && text.contains("movida ahora"), "{text}");
        assert!(text.contains("integrar sistemas"), "{text}");
        assert!(text.contains("aprobación") && text.contains("ejecución"), "barra de etapas: {text}");
        assert!(text.contains("CARRILES") && text.contains("coordinador") && text.contains("codex · test"), "{text}");
        assert!(text.contains("implementar API") && text.contains("implementar cliente"), "chips de tareas: {text}");
        assert!(text.contains("EVENTOS") && text.contains("etapa → aprobación"), "{text}");
        assert!(text.contains("espera tu aprobación"), "franja de aprobación: {text}");
        assert!(hits.iter().any(|(_, h)| matches!(h, Hit::Task(1, _))));
        assert!(hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::Approve)));
    }

    #[test]
    fn el_detalle_y_las_tarjetas_de_permiso_van_en_el_panel() {
        let mut v = mission_view();
        v.lane = 1;
        v.chip = Some(1);
        v.side = crate::missions_view::Side::Task;
        let (text, _) = render(&v, 150, 36);
        assert!(text.contains("TAREA") && text.contains("en marcha") && text.contains("implementar API"), "{text}");
        assert!(text.contains("en marcha: las acciones se habilitan"), "acciones deshabilitadas: {text}");
        v.board.pending = vec![Pending { task_id: "t".into(), request_id: "r".into(), input: serde_json::json!({"command": "cargo test --all"}), question: false, tool: "Bash".into() }];
        let (text, hits) = render(&v, 150, 36);
        assert!(text.contains("PERMISO") && text.contains("cargo test --all") && text.contains("y permite"), "{text}");
        assert!(hits.iter().any(|(_, h)| *h == Hit::Card(0)));
    }

    #[test]
    fn una_tarea_detenida_muestra_su_causa_y_sus_salidas() {
        let mut v = mission_view();
        let m = v.board.mission.as_mut().expect("misión");
        m.approve(m.version, &m.fingerprint.clone()).expect("aprobada");
        let api = m.tasks.iter_mut().find(|t| t.instruction == "implementar API").expect("api");
        api.block(crate::missions::BlockReason::EmptyOutput { stop_reason: Some("end_turn".into()), last_tool: None }, State::InputRequired);
        let tid = api.id.clone();
        v.board.active.clear();
        v.board.features = vec!["block".into(), "resolve".into()];
        v.lane = 2;
        let (text, hits) = render(&v, 170, 40);
        assert!(text.contains("«implementar API» detenida") && text.contains("sin texto final") && text.contains("1 esperan"), "franja: {text}");
        assert!(hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::Actions)));
        assert!(hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::Retry)));
        assert!(text.contains("?1") && text.contains("◌1"), "contadores del carril: {text}");
        v.focus_task(&tid);
        let (text, _) = render(&v, 170, 48);
        assert!(text.contains("POR QUÉ ESTÁ PARADA") && text.contains("ACCIONES") && text.contains("RESULTADO") && text.contains("(vacío)"), "detalle: {text}");
    }

    #[test]
    fn en_pantalla_estrecha_los_carriles_y_el_panel_se_alternan() {
        let mut v = mission_view();
        let (text, _) = render(&v, 90, 30);
        assert!(text.contains("CARRILES") && !text.contains("EVENTOS"), "{text}");
        v.narrow_side = true;
        let (text, _) = render(&v, 90, 30);
        assert!(!text.contains("CARRILES") && text.contains("EVENTOS"), "{text}");
    }

    #[test]
    fn la_entrada_muestra_lo_que_se_escribe_y_el_estado_los_errores() {
        let mut v = mission_view();
        v.typing = Some(Typing::Changes);
        v.input = "añade tests".into();
        v.error = Some("pausa la misión".into());
        let (text, _) = render(&v, 120, 24);
        assert!(text.contains("replanificar (cancela pendientes)") && text.contains("añade tests"), "{text}");
        assert!(text.contains("✖ pausa la misión"), "{text}");
        v.typing = Some(Typing::Followup);
        v.input = "completa el contrato".into();
        let (text, _) = render(&v, 120, 24);
        assert!(text.contains("indicación al coordinador (no replanifica)") && text.contains("completa el contrato"), "{text}");
        assert!(!text.contains("c replanifica"), "{text}");
    }

    fn reviewing_view(features: &[&str]) -> MissionsView {
        let mut v = MissionsView::new();
        let m = crate::mission_flow::tests::reviewing_incomplete();
        let id = m.id.clone();
        v.open_mission(&id);
        v.board = Board {
            mission: Some(m),
            features: features.iter().map(|f| (*f).into()).collect(),
            ..Board::default()
        };
        v
    }

    #[test]
    fn revision_pausada_muestra_aceptar_indicar_y_replan_si_el_servicio_lo_anuncia() {
        let v = reviewing_view(&["followup"]);
        let (text, hits) = render(&v, 170, 32);
        assert!(text.contains("el coordinador pide más trabajo") && text.contains("falta comprobar contrato"), "{text}");
        assert!(text.contains("aceptar y cerrar") && text.contains("indicar al coordinador") && text.contains("replanificar"), "{text}");
        assert!(!text.contains("c replanifica"), "{text}");
        assert!(hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::AcceptReview)));
        assert!(hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::Followup)));
        assert!(hits.iter().any(|(_, h)| *h == Hit::Button(crate::missions_view::Button::Replan)));
        let legacy = reviewing_view(&[]);
        let (text, hits) = render(&legacy, 170, 32);
        assert!(text.contains("c replanifica (r volvería a pausar)"), "{text}");
        assert!(!hits.iter().any(|(_, h)| matches!(h, Hit::Button(crate::missions_view::Button::AcceptReview | crate::missions_view::Button::Followup | crate::missions_view::Button::Replan))));
    }
}
