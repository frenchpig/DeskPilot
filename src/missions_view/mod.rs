//! Vista de misiones: estado, conexión con el servicio y avisos. El teclado está en `keys.rs` y el dibujo en `ui::missions`.

pub mod client;
pub mod derive;
pub mod forms;
mod keys;

use std::collections::{BTreeMap, BTreeSet};
use std::time::Instant;

use serde_json::Value;

use crate::backend::BackendKind;
use crate::mission_actions::{Action, mission_action, task_action};
use crate::missions::{Attention, Mission, Outcome as Closing, Stage, Team, clip};
use client::{Actions, Board, Watcher};
use forms::{Catalog, Choice};

/// Caracteres del objetivo en avisos y filas del árbol.
const TITLE_CHARS: usize = 40;

/// Pantalla de la vista.
#[derive(Debug, Clone, PartialEq)]
pub enum Page {
    /// Todas las misiones.
    Summary,
    /// Una misión por id.
    Mission(String),
    Teams,
    TeamEdit(Team),
    /// Misión nueva para el equipo indicado.
    NewMission(String),
}

/// Contenido del panel derecho de una misión.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Feed,
    Task,
    Plan,
}

/// Qué se está escribiendo en la línea de entrada.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Typing {
    /// Indicación al coordinador en revisión (`mission_followup`).
    Followup,
    /// Cambios para el coordinador (replanifica).
    Changes,
    /// Campo de texto libre de un formulario.
    Field(usize),
    /// Respuesta a una pregunta de una tarjeta.
    Answer { card: usize, question: usize },
    /// Motivo para denegar el permiso de una tarjeta.
    Deny(usize),
    /// Indicaciones para reintentar la tarea de `MissionsView::target`.
    RetryText,
    /// Resumen para cerrar a mano la tarea de `MissionsView::target`.
    Resolve(Closing),
}

/// Botones clicables de la vista.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Button {
    NewMission,
    Teams,
    Summary,
    Approve,
    Changes,
    /// Aceptar el informe de revisión y cerrar.
    AcceptReview,
    /// Indicar al coordinador en revisión.
    Followup,
    /// Replanificar con confirmación.
    Replan,
    Plan,
    /// Menú de acciones de la tarea detenida.
    Actions,
    Retry,
    Open,
    Resume,
}

/// Zona clicable de la vista.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Hit {
    /// Fila de una lista (resumen, equipos o formulario).
    Row(usize),
    /// Tarea de un carril: (carril, posición en el carril).
    Task(usize, usize),
    Card(usize),
    Button(Button),
}

/// Algo que la vista pide a la aplicación.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Outcome {
    None,
    /// Abrir la sesión de un agente de la misión en una pestaña.
    OpenSession { backend: BackendKind, project: String, name: String, cwd: String, resume: String },
}

/// Fila de una misión en el árbol lateral.
#[derive(Debug, Clone, PartialEq)]
pub struct TreeMission {
    pub id: String,
    pub title: String,
    pub attention: Attention,
    pub done: usize,
    pub total: usize,
    /// Pidió algo mientras no se miraba.
    pub marked: bool,
}

/// Estado completo de la vista de misiones.
pub struct MissionsView {
    pub page: Page,
    pub board: Board,
    pub teams: Vec<Team>,
    pub catalog: Catalog,
    watcher: Watcher,
    actions: Actions,
    /// Fila elegida en listas y formularios.
    pub sel: usize,
    /// Carril y tarea elegidos en una misión.
    pub lane: usize,
    pub chip: Option<usize>,
    pub side: Side,
    /// El registro muestra también cada herramienta.
    pub tools: bool,
    pub scroll: u16,
    pub card: usize,
    pub typing: Option<Typing>,
    pub input: String,
    /// Borrador del formulario de misión nueva o respuestas a preguntas.
    pub draft: Vec<String>,
    pub choice: Option<Choice>,
    pub notice: Option<String>,
    pub error: Option<String>,
    /// En pantallas estrechas, el panel derecho ocupa el sitio de los carriles.
    pub narrow_side: bool,
    /// Tecla de una acción destructiva que espera confirmación (`x` cancelar, `t` reintentar, `y` cierre manual).
    pub confirm: Option<char>,
    /// Tarea sobre la que actúan el menú de acciones y lo que se escribe para ella.
    pub target: Option<String>,
    /// Cierre manual escrito que espera la confirmación final: (tarea, resultado, resumen).
    pub resolving: Option<(String, Closing, String)>,
    seen: BTreeMap<String, Attention>,
    marked: BTreeSet<String>,
}

impl MissionsView {
    pub fn new() -> MissionsView {
        MissionsView {
            page: Page::Summary,
            board: Board::default(),
            teams: Vec::new(),
            catalog: Catalog::default(),
            watcher: Watcher::new(),
            actions: Actions::new(),
            sel: 0,
            lane: 0,
            chip: None,
            side: Side::Feed,
            tools: false,
            scroll: 0,
            card: 0,
            typing: None,
            input: String::new(),
            draft: Vec::new(),
            choice: None,
            notice: None,
            error: None,
            narrow_side: false,
            confirm: None,
            target: None,
            resolving: None,
            seen: BTreeMap::new(),
            marked: BTreeSet::new(),
        }
    }

    /// Abre el resumen de todas las misiones (y arranca el servicio si hace falta).
    pub fn open_summary(&mut self) {
        self.go(Page::Summary);
        self.watcher.start = true;
        self.watcher.follow(None);
    }

    /// Abre una misión y quita su marca de aviso.
    pub fn open_mission(&mut self, id: &str) {
        self.go(Page::Mission(id.to_string()));
        (self.lane, self.chip, self.side, self.card) = (0, None, Side::Feed, 0);
        self.marked.remove(id);
        self.watcher.start = true;
        self.watcher.follow(Some(id));
    }

    /// Cambia de pantalla limpiando selección, entrada y avisos.
    fn go(&mut self, page: Page) {
        self.page = page;
        (self.sel, self.scroll, self.typing, self.choice, self.confirm, self.error) = (0, 0, None, None, None, None);
        (self.target, self.resolving) = (None, None);
        self.input.clear();
    }

    /// Id de la misión abierta.
    pub fn open_id(&self) -> Option<&str> {
        match &self.page {
            Page::Mission(id) => Some(id),
            _ => None,
        }
    }

    /// La misión abierta, si ya llegó del servicio.
    pub fn mission(&self) -> Option<&Mission> {
        let id = self.open_id()?;
        self.board.mission.as_ref().filter(|m| m.id == id)
    }

    /// Id de la tarea elegida en los carriles.
    pub fn selected_task(&self) -> Option<String> {
        let m = self.mission()?;
        let lanes = derive::lanes(m);
        lanes.get(self.lane)?.tasks.get(self.chip?).map(|t| t.id.clone())
    }

    /// Elige en los carriles la tarea `tid` y abre su detalle.
    pub fn focus_task(&mut self, tid: &str) {
        let Some(m) = self.mission() else { return };
        let found = derive::lanes(m).iter().enumerate().find_map(|(lane, l)| l.tasks.iter().position(|t| t.id == tid).map(|chip| (lane, chip)));
        if let Some((lane, chip)) = found {
            (self.lane, self.chip, self.side, self.scroll) = (lane, Some(chip), Side::Task, 0);
        }
    }

    /// La tarea elegida o, si no hay, la primera detenida de la misión: sobre ella actúan `t`, `a` y `o`.
    pub fn acting_task(&self) -> Option<String> {
        self.selected_task().or_else(|| self.mission().and_then(|m| derive::stuck_tasks(m).first().map(|t| t.id.clone())))
    }

    /// Disponibilidad de una acción sobre una tarea de la misión abierta, con lo que sabe la vista.
    ///
    /// Con un servicio que no anuncia cierres manuales ni reintentos ampliados, esas acciones se ocultan.
    pub fn can(&self, tid: &str, action: Action) -> crate::mission_actions::Availability {
        let unsupported = crate::mission_actions::Availability { allowed: false, why: "actualiza el servicio para usar esta acción (`agent-claude service stop`)" };
        let Some(m) = self.mission() else { return unsupported };
        let Some(t) = m.tasks.iter().find(|t| t.id == tid) else { return unsupported };
        let extended = matches!(action, Action::Resolve | Action::Skip | Action::RetryWith | Action::RetryFresh);
        if extended && !self.board.supports("resolve") {
            return unsupported;
        }
        task_action(m, t, action, self.board.active.iter().any(|a| a == tid))
    }

    /// Disponibilidad de una acción de misión, con lo que sabe la vista.
    ///
    /// Sin `followup` en el servicio, aceptar e indicar se ocultan.
    pub fn can_mission(&self, action: Action) -> crate::mission_actions::Availability {
        let unsupported = crate::mission_actions::Availability {
            allowed: false,
            why: "actualiza el servicio para usar esta acción (`agent-claude service stop`)",
        };
        let Some(m) = self.mission() else { return unsupported };
        if matches!(action, Action::AcceptReview | Action::Followup) && !self.board.supports("followup") {
            return unsupported;
        }
        mission_action(m, action, !self.board.active.is_empty())
    }

    /// Recoge respuestas del servicio.
    ///
    /// @param now instante actual.
    /// @param visible la vista se está mostrando.
    /// @returns si hay que redibujar y los avisos de misiones que pasaron a necesitar a la persona.
    pub fn tick(&mut self, now: Instant, visible: bool) -> (bool, Vec<String>) {
        let mut changed = false;
        let mut alerts = Vec::new();
        match self.watcher.tick(now) {
            Some(Ok(board)) => {
                alerts = self.absorb(board, visible);
                changed = true;
            }
            Some(Err(e)) if visible => {
                self.error = Some(e);
                changed = true;
            }
            _ => {}
        }
        if let Some((method, result)) = self.actions.tick() {
            self.acted(&method, result);
            changed = true;
        }
        (changed, alerts)
    }

    /// Incorpora un tablero y detecta misiones que pasaron a necesitar a la persona.
    fn absorb(&mut self, board: Board, visible: bool) -> Vec<String> {
        let mut alerts = Vec::new();
        for row in &board.overview {
            let before = self.seen.insert(row.id.clone(), row.attention);
            let looking = visible && self.open_id() == Some(row.id.as_str());
            let fresh = before.is_some_and(|b| b != row.attention) && (derive::urgent(row.attention) || row.attention == Attention::Done);
            if fresh && !looking {
                self.marked.insert(row.id.clone());
                alerts.push(format!("misión «{}»: {}", clip(&row.objective, TITLE_CHARS), derive::attention_mark(row.attention).1));
            }
        }
        if board.mission.is_some() || self.open_id().is_none() {
            self.error = None;
        }
        let keep_mission = board.mission.is_none() && self.board.mission.as_ref().is_some_and(|m| Some(m.id.as_str()) == self.open_id());
        if board.mission_unchanged && !keep_mission {
            // El servicio cree que ya la tenemos: pedirla de nuevo completa.
            self.watcher.forget_mission();
        }
        let previous = std::mem::replace(&mut self.board, board);
        if keep_mission {
            self.board.mission = previous.mission;
        }
        self.card = self.card.min(self.board.pending.len().saturating_sub(1));
        alerts
    }

    /// Resultado de una orden al servicio: aviso, error o cambio de pantalla.
    fn acted(&mut self, method: &str, result: Result<Value, String>) {
        let value = match result {
            Ok(v) => v,
            Err(e) => {
                self.error = Some(e);
                return;
            }
        };
        self.error = None;
        match method {
            "team_list" => self.teams = serde_json::from_value(value).unwrap_or_default(),
            "team_put" => {
                self.go(Page::Teams);
                self.send("team_list", serde_json::json!({}));
            }
            "mission_start" => {
                if let Some(mid) = value["mission_id"].as_str() {
                    self.open_mission(mid);
                }
            }
            // Reintentar es decisión de la persona: si la misión estaba en pausa, se reanuda también.
            "mission_retry" if value["paused"] == true => {
                if let Some(mid) = value["mission_id"].as_str().map(str::to_string) {
                    self.send("mission_resume", serde_json::json!({ "mission_id": mid }));
                }
                self.notice = Some("reintento encolado; reanudando la misión".into());
            }
            other => self.notice = Some(format!("{} hecho", action_label(other))),
        }
        self.watcher.refresh();
    }

    /// Envía una orden al servicio; avisa si había otra en curso.
    fn send(&mut self, method: &str, params: Value) {
        self.confirm = None;
        if !self.actions.send(method, params) {
            self.notice = Some("espera a que termine la orden anterior".into());
        }
    }

    /// Filas de misiones para el árbol, en el orden del resumen.
    pub fn tree(&self) -> Vec<TreeMission> {
        derive::summary_order(&self.board.overview)
            .into_iter()
            .map(|i| &self.board.overview[i])
            .map(|r| TreeMission { id: r.id.clone(), title: clip(&r.objective, TITLE_CHARS), attention: r.attention, done: r.done, total: r.total, marked: self.marked.contains(&r.id) })
            .collect()
    }

    /// Pega texto en la búsqueda del selector o en la entrada.
    pub fn paste(&mut self, text: &str) {
        if let Some(choice) = self.choice.as_mut() {
            choice.query.push_str(text);
            choice.selected = 0;
        } else if self.typing.is_some() {
            self.input.push_str(text);
        }
    }

    /// Hay una orden en curso.
    pub fn busy(&self) -> bool {
        self.actions.busy()
    }

    /// La última respuesta vino del servicio en marcha (no del archivo de estado).
    pub fn online(&self) -> bool {
        self.watcher.source != client::Source::File
    }

    /// El servicio en marcha es de una versión anterior: funciona sin eventos en vivo hasta reiniciarlo.
    pub fn legacy(&self) -> bool {
        self.watcher.source == client::Source::Legacy
    }

    /// Selector abierto de un formulario, como lista con buscador.
    pub fn choice_view(&self) -> Option<crate::ui::picker::ModalView> {
        let choice = self.choice.as_ref()?;
        let rows: Vec<String> = choice.matches().iter().map(|(label, _)| label.clone()).collect();
        Some(crate::ui::picker::ModalView {
            title: choice.title.clone(),
            selected: (!rows.is_empty()).then_some(choice.selected),
            message: rows.is_empty().then(|| "No hay opciones que coincidan.".into()),
            rows,
            input: Some((choice.query.clone(), choice.query.chars().count())),
            input_label: "buscar: ".into(),
            hint: "↑↓ elegir · Enter seleccionar · Esc cancelar".into(),
            help: Some(choice.hint.clone()),
            ..crate::ui::picker::ModalView::default()
        })
    }

    /// Atajos del pie para la pantalla actual, del más útil al menos.
    pub fn hints(&self) -> Vec<(String, String)> {
        let pairs: &[(&str, &str)] = match (&self.page, self.typing) {
            (_, Some(_)) => &[("Enter", "envía"), ("Esc", "descarta")],
            (Page::Summary, _) => &[("Enter", "abre"), ("n", "nueva misión"), ("e", "equipos")],
            (Page::Teams, _) => &[("Enter", "misión con este equipo"), ("n", "crea"), ("e", "edita"), ("Esc", "resumen")],
            (Page::TeamEdit(_), _) => &[("Enter", "elige / edita"), ("a", "añade miembro"), ("Supr", "quita"), ("s", "guarda"), ("Esc", "equipos")],
            (Page::NewMission(_), _) => &[("Enter", "elige / edita"), ("s", "empieza a planificar"), ("Esc", "equipos")],
            (Page::Mission(_), _) if self.resolving.is_some() => &[("y", "confirma el cierre manual"), ("otra tecla", "lo anula")],
            (Page::Mission(_), _) if !self.board.pending.is_empty() => &[("y", "permite"), ("n", "deniega"), ("d", "deniega con motivo"), ("Enter", "responde"), ("Tab", "otra tarjeta")],
            (Page::Mission(_), _) if self.mission().is_some_and(|m| m.stage == Stage::Approval) => &[("y", "aprueba"), ("v", "plan"), ("c", "pide cambios"), ("Esc", "resumen")],
            (Page::Mission(_), _) => return self.mission_hints(),
        };
        pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    /// Atajos de una misión según la tarea sobre la que se actuaría y el estado de la misión.
    fn mission_hints(&self) -> Vec<(String, String)> {
        let mut out: Vec<(&str, String)> = vec![("↑↓←→", "tareas".into()), ("Enter", "detalle".into())];
        if let Some(tid) = self.acting_task() {
            for (key, action) in [("a", Action::Retry), ("t", Action::Retry), ("o", Action::Open)] {
                if self.can(&tid, action).allowed {
                    out.push((key, if key == "a" { "acciones".into() } else { action.label().into() }));
                }
            }
        }
        if self.can_mission(Action::AcceptReview).allowed {
            out.push(("y", Action::AcceptReview.label().into()));
        }
        if self.can_mission(Action::Followup).allowed {
            out.push(("c", Action::Followup.label().into()));
        }
        let m = self.mission();
        match m.map(|m| (m.paused, m.canceled)) {
            Some((true, false)) => out.push(("r", "reanuda".into())),
            Some((false, false)) => out.push(("p", "pausa".into())),
            _ => {}
        }
        out.extend([("v", "plan".into()), ("h", "herramientas".into())]);
        if self.can_mission(Action::Message).allowed {
            out.push(("R", "replanifica".into()));
        }
        out.extend([("x", "cancela".into()), ("Esc", "resumen".into())]);
        out.into_iter().map(|(k, v)| (k.to_string(), v)).collect()
    }
}

/// Nombre en español de una orden, para los avisos.
fn action_label(method: &str) -> &'static str {
    match method {
        "mission_approve" => "plan aprobado:",
        "mission_pause" => "pausa:",
        "mission_resume" => "reanudación:",
        "mission_cancel" => "cancelación:",
        "mission_retry" => "reintento:",
        "mission_resolve" => "cierre manual:",
        "mission_message" => "cambios enviados:",
        "mission_accept" => "informe aceptado:",
        "mission_followup" => "indicación enviada:",
        "mission_answer" => "respuesta enviada:",
        _ => "orden:",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use client::Row;
    use crate::missions::Stage;

    fn row(id: &str, attention: Attention) -> Row {
        Row { id: id.into(), team: "T".into(), objective: format!("objetivo {id}"), stage: Stage::Executing, paused: false, canceled: false, version: 0, done: 1, total: 2, cost_usd: 0.0, updated_at: 0, attention }
    }

    fn board(rows: Vec<Row>) -> Board {
        Board { overview: rows, ..Board::default() }
    }

    #[test]
    fn avisa_una_vez_cuando_una_mision_pasa_a_necesitar_a_la_persona() {
        let mut v = MissionsView::new();
        assert!(v.absorb(board(vec![row("a", Attention::Running)]), false).is_empty(), "la primera lectura no avisa");
        let alerts = v.absorb(board(vec![row("a", Attention::Approval)]), false);
        assert_eq!(alerts, vec!["misión «objetivo a»: espera aprobación"]);
        assert!(v.tree()[0].marked);
        assert!(v.absorb(board(vec![row("a", Attention::Approval)]), false).is_empty(), "sin cambio no repite");
        v.open_mission("a");
        assert!(!v.tree()[0].marked, "abrirla quita la marca");
        assert!(v.absorb(board(vec![row("a", Attention::Permission)]), true).is_empty(), "si la estás mirando no avisa");
    }

    #[test]
    fn el_arbol_ordena_por_urgencia_y_conserva_la_mision_abierta_entre_resumenes() {
        let mut v = MissionsView::new();
        v.absorb(board(vec![row("tranquila", Attention::Running), row("urgente", Attention::Question)]), false);
        assert_eq!(v.tree().iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["urgente", "tranquila"]);
        let mission = crate::mission_flow::tests::planned();
        let id = mission.id.clone();
        v.open_mission(&id);
        v.absorb(Board { mission: Some(mission), ..Board::default() }, true);
        assert!(v.mission().is_some());
        v.absorb(board(vec![]), true);
        assert!(v.mission().is_some(), "un tablero sin la misión (sin servicio) no la borra");
    }
}
