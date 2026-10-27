//! Teclado y ratón de la vista de misiones, por pantalla.

use crossterm::event::{KeyCode, KeyEvent};
use serde_json::{Map, Value, json};

use super::derive::{self, COORDINATOR};
use super::forms::{self, Choice, Pick};
use super::{Button, Hit, MissionsView, Outcome, Page, Side, Typing};
use crate::backend::BackendKind;
use crate::input::edit_query;
use crate::mission_actions::{replan_pending_count, Action, TASK_ACTIONS};
use crate::missions::{Agent, Outcome as Resolution, Stage, Team};

/// Filas que salta RePág/AvPág en el panel.
const PAGE: u16 = 10;

impl MissionsView {
    /// Atiende una tecla de la vista.
    ///
    /// @returns lo que la aplicación tiene que hacer (abrir una sesión), si algo.
    pub fn key(&mut self, key: KeyEvent) -> Outcome {
        self.notice = None;
        if self.choice.is_some() {
            return self.choose(key);
        }
        if let Some(typing) = self.typing {
            self.type_key(key, typing);
            return Outcome::None;
        }
        match self.page.clone() {
            Page::Summary => self.summary_key(key),
            Page::Mission(mid) => return self.mission_key(key, &mid),
            Page::Teams => self.teams_key(key),
            Page::TeamEdit(team) => self.team_edit_key(key, team),
            Page::NewMission(team_id) => self.new_mission_key(key, &team_id),
        }
        Outcome::None
    }

    /// Atiende un clic sobre una zona de la vista.
    pub fn click(&mut self, hit: Hit) -> Outcome {
        self.notice = None;
        match hit {
            Hit::Row(i) => {
                self.sel = i;
                let enter = KeyEvent::from(KeyCode::Enter);
                return self.key(enter);
            }
            Hit::Task(lane, chip) => {
                (self.lane, self.chip, self.side, self.scroll) = (lane, Some(chip), Side::Task, 0);
            }
            Hit::Card(i) => self.card = i,
            Hit::Button(Button::Open) => return self.open_session(),
            Hit::Button(b) => self.button(b),
        }
        Outcome::None
    }

    /// Rueda del ratón sobre la vista: desplaza el panel o la lista.
    pub fn wheel(&mut self, down: bool) {
        self.scroll = if down { self.scroll.saturating_add(3) } else { self.scroll.saturating_sub(3) };
    }

    fn button(&mut self, b: Button) {
        match b {
            Button::NewMission => {
                self.go_teams();
                self.notice = Some("elige un equipo y pulsa Enter para crear la misión".into());
            }
            Button::Teams => self.go_teams(),
            Button::Summary => self.open_summary(),
            Button::Approve => self.approve(),
            Button::Changes => self.start_typing(Typing::Changes),
            Button::AcceptReview => {
                if let Some(mid) = self.open_id().map(str::to_string) {
                    self.send_action(Action::AcceptReview, json!({ "mission_id": mid }));
                }
            }
            Button::Followup => self.start_compose(),
            Button::Replan => {
                let confirm = self.confirm.take();
                self.start_replan(confirm);
            }
            Button::Plan => (self.side, self.scroll) = (Side::Plan, 0),
            Button::Actions => self.open_actions(),
            Button::Retry => {
                let confirm = self.confirm.take();
                self.retry(confirm);
            }
            Button::Resume => {
                if let Some(mid) = self.open_id().map(str::to_string) {
                    self.send_action(Action::Resume, json!({ "mission_id": mid }));
                }
            }
            Button::Open => {}
        }
    }

    fn go_teams(&mut self) {
        self.go(Page::Teams);
        self.send("team_list", json!({}));
    }

    fn start_typing(&mut self, typing: Typing) {
        self.typing = Some(typing);
        self.input.clear();
    }

    /// Lista con selección: ↑↓ y RePág/AvPág.
    fn move_sel(&mut self, key: KeyEvent, len: usize) -> bool {
        let last = len.saturating_sub(1);
        self.sel = match key.code {
            KeyCode::Up => self.sel.saturating_sub(1),
            KeyCode::Down => (self.sel + 1).min(last),
            KeyCode::PageUp => self.sel.saturating_sub(PAGE as usize),
            KeyCode::PageDown => (self.sel + PAGE as usize).min(last),
            _ => return false,
        };
        true
    }

    fn summary_key(&mut self, key: KeyEvent) {
        if self.move_sel(key, self.board.overview.len()) {
            return;
        }
        match key.code {
            KeyCode::Enter => {
                let order = derive::summary_order(&self.board.overview);
                if let Some(id) = order.get(self.sel).map(|&i| self.board.overview[i].id.clone()) {
                    self.open_mission(&id);
                }
            }
            KeyCode::Char('n') => self.button(Button::NewMission),
            KeyCode::Char('e') => self.go_teams(),
            _ => {}
        }
    }

    fn teams_key(&mut self, key: KeyEvent) {
        if self.move_sel(key, self.teams.len()) {
            return;
        }
        match key.code {
            KeyCode::Esc => self.open_summary(),
            KeyCode::Char('n') => match forms::new_team() {
                Ok(team) => self.go(Page::TeamEdit(team)),
                Err(e) => self.error = Some(e),
            },
            KeyCode::Char('e') => {
                if let Some(team) = self.teams.get(self.sel).cloned() {
                    self.go(Page::TeamEdit(team));
                }
            }
            KeyCode::Enter => {
                if let Some(id) = self.teams.get(self.sel).map(|t| t.id.clone()) {
                    self.go(Page::NewMission(id));
                    self.draft = vec![String::new(); forms::START_FIELDS.len()];
                }
            }
            _ => {}
        }
    }

    fn team_edit_key(&mut self, key: KeyEvent, mut team: Team) {
        if self.move_sel(key, forms::team_rows(&team).len()) {
            return;
        }
        match key.code {
            KeyCode::Esc => self.go_teams(),
            KeyCode::Enter => self.begin_field(self.sel, forms::team_field(&team, self.sel)),
            KeyCode::Char('a') => match forms::new_member() {
                Ok(member) => {
                    team.members.push(member);
                    self.page = Page::TeamEdit(team);
                }
                Err(e) => self.error = Some(e),
            },
            KeyCode::Delete if self.sel > 0 && (self.sel - 1) / 4 < team.members.len() => {
                team.members.remove((self.sel - 1) / 4);
                self.page = Page::TeamEdit(team);
                self.sel = 0;
            }
            KeyCode::Char('s') => match self.catalog.validate_team(&team) {
                Ok(()) => self.send("team_put", json!({ "team": team })),
                Err(e) => self.error = Some(e),
            },
            _ => {}
        }
    }

    fn new_mission_key(&mut self, key: KeyEvent, team_id: &str) {
        if self.move_sel(key, forms::START_FIELDS.len()) {
            return;
        }
        match key.code {
            KeyCode::Esc => self.go_teams(),
            KeyCode::Enter => self.begin_field(self.sel, self.draft.get(self.sel).cloned().unwrap_or_default()),
            KeyCode::Char('s') => self.start_mission(team_id),
            _ => {}
        }
    }

    /// Valida el borrador y pide al servicio que empiece la planificación.
    fn start_mission(&mut self, team_id: &str) {
        let agent = Agent { backend: self.draft[0].clone(), model: self.draft[1].clone() };
        if let Err(e) = self.catalog.validate_agent(&agent) {
            self.error = Some(e);
            return;
        }
        let team = self.teams.iter().find(|t| t.id == team_id);
        let valid = team.ok_or_else(|| "Vuelve a equipos y elige uno.".to_string()).and_then(|t| self.catalog.validate_team(t));
        if let Err(e) = valid {
            self.error = Some(e);
            return;
        }
        if self.draft[2].trim().is_empty() {
            self.error = Some("Escribe el objetivo de la misión.".into());
            return;
        }
        match crate::missions::id() {
            Ok(request_id) => self.send("mission_start", json!({"request_id": request_id, "team_id": team_id, "coordinator": agent, "objective": self.draft[2]})),
            Err(e) => self.error = Some(e),
        }
    }

    /// Abre el selector de un campo cerrado (proyecto, agente, modelo) o la entrada de un campo libre.
    fn begin_field(&mut self, field: usize, current: String) {
        let (kind, backend) = match &self.page {
            Page::TeamEdit(team) => (forms::team_field_kind(field), team.members.get(field.saturating_sub(1) / 4).map(|m| m.agent.backend.clone()).unwrap_or_default()),
            Page::NewMission(_) if field < 2 => (field + 2, self.draft[0].clone()),
            _ => (0, String::new()),
        };
        let Some((title, hint, options)) = self.catalog.options(kind, &backend) else {
            self.typing = Some(Typing::Field(field));
            self.input = current;
            return;
        };
        let selected = options.iter().position(|(_, value)| *value == current).unwrap_or(0);
        self.error = None;
        self.choice = Some(Choice { pick: Pick::Field(field), title: title.into(), hint: hint.into(), options, query: String::new(), selected });
    }

    /// Selector: Enter acepta solo una opción existente y Esc conserva el valor anterior.
    fn choose(&mut self, key: KeyEvent) -> Outcome {
        let Some(choice) = self.choice.as_mut() else { return Outcome::None };
        match key.code {
            KeyCode::Esc => self.choice = None,
            KeyCode::Up => choice.selected = choice.selected.saturating_sub(1),
            KeyCode::Down => choice.selected = (choice.selected + 1).min(choice.matches().len().saturating_sub(1)),
            KeyCode::Enter => {
                let value = choice.matches().get(choice.selected).map(|(_, value)| value.clone());
                let pick = choice.pick;
                if let Some(value) = value {
                    self.choice = None;
                    return self.picked(pick, value);
                }
            }
            _ => {
                edit_query(&mut choice.query, &key);
                choice.selected = 0;
            }
        }
        Outcome::None
    }

    /// Valor elegido en un selector, según para qué se abrió.
    fn picked(&mut self, pick: Pick, value: String) -> Outcome {
        match pick {
            Pick::Field(field) => self.set_field(field, value),
            Pick::TaskAction => return self.run_action(&value),
            Pick::Agent => self.pick_model(value),
            Pick::Model => {
                let backend = self.draft.first().cloned().unwrap_or_default();
                self.send_retry(json!({ "agent": { "backend": backend, "model": value } }));
            }
        }
        Outcome::None
    }

    /// `a`: menú de acciones de la tarea elegida (o de la primera detenida), con el efecto de cada una.
    fn open_actions(&mut self) {
        let Some(tid) = self.acting_task() else {
            self.notice = Some("elige una tarea con ←→ para ver sus acciones".into());
            return;
        };
        let options: Vec<(String, String)> = TASK_ACTIONS.iter().filter(|a| self.can(&tid, **a).allowed).map(|a| (format!("{} — {}", a.label(), a.effect()), format!("{a:?}"))).collect();
        if options.is_empty() {
            self.notice = Some(format!("sin acciones para esta tarea: {}", self.can(&tid, Action::Retry).why));
            return;
        }
        let (title, cause) = self.mission().and_then(|m| m.tasks.iter().find(|t| t.id == tid)).map(|t| (derive::task_label(t, 40), derive::task_cause(t))).unwrap_or_default();
        self.focus_task(&tid);
        self.target = Some(tid);
        self.choice = Some(Choice { pick: Pick::TaskAction, title: format!("ACCIONES · {title}"), hint: format!("Por qué está parada: {cause}"), options, query: String::new(), selected: 0 });
    }

    /// Ejecuta la acción elegida en el menú sobre `target`.
    fn run_action(&mut self, code: &str) -> Outcome {
        let Some(action) = TASK_ACTIONS.iter().copied().find(|a| format!("{a:?}") == code) else { return Outcome::None };
        match action {
            Action::Retry => self.send_retry(json!({})),
            Action::RetryFresh => self.send_retry(json!({ "fresh": true })),
            Action::RetryWith => self.start_typing(Typing::RetryText),
            Action::SwitchAgent => self.pick_agent(),
            Action::Resolve => self.start_typing(Typing::Resolve(Resolution::Completed)),
            Action::Skip => self.start_typing(Typing::Resolve(Resolution::Skipped)),
            Action::Open => return self.open_session(),
            _ => {}
        }
        Outcome::None
    }

    /// Reintenta `target` tras conciliar, con parámetros extra (indicaciones, sesión nueva o agente).
    fn send_retry(&mut self, extra: Value) {
        let (Some(mid), Some(tid)) = (self.open_id().map(str::to_string), self.target.clone()) else { return };
        let mut params = json!({ "mission_id": mid, "task_id": tid, "reconciled": true });
        if let (Some(p), Some(e)) = (params.as_object_mut(), extra.as_object()) {
            p.extend(e.clone());
        }
        self.send_action(Action::Retry, params);
    }

    /// Envía la orden del servicio que ejecuta una acción.
    fn send_action(&mut self, action: Action, params: Value) {
        if let Some(method) = action.method() {
            self.send(method, params);
        }
    }

    /// Selector de proveedor para reintentar con otro agente.
    fn pick_agent(&mut self) {
        let Some((title, hint, options)) = self.catalog.options(2, "").filter(|o| !o.2.is_empty()) else {
            self.error = Some("no hay agentes instalados en la configuración".into());
            return;
        };
        self.choice = Some(Choice { pick: Pick::Agent, title: title.into(), hint: hint.into(), options, query: String::new(), selected: 0 });
    }

    /// Selector de modelo del proveedor elegido.
    fn pick_model(&mut self, backend: String) {
        let Some((title, hint, options)) = self.catalog.options(3, &backend) else { return };
        if options.is_empty() {
            self.error = Some(hint.into());
            return;
        }
        self.draft = vec![backend];
        self.choice = Some(Choice { pick: Pick::Model, title: title.into(), hint: hint.into(), options, query: String::new(), selected: 0 });
    }

    /// Guarda el valor de un campo del formulario abierto.
    fn set_field(&mut self, field: usize, value: String) {
        match &mut self.page {
            Page::TeamEdit(team) => forms::set_team_field(team, field, value, &self.catalog),
            Page::NewMission(_) => {
                if field == 0 && self.draft[0] != value {
                    self.draft[1].clear();
                }
                if let Some(slot) = self.draft.get_mut(field) {
                    *slot = value;
                }
            }
            _ => {}
        }
    }

    /// Línea de entrada: Enter confirma, Esc descarta y el resto edita.
    fn type_key(&mut self, key: KeyEvent, typing: Typing) {
        match key.code {
            KeyCode::Esc => {
                self.typing = None;
                self.input.clear();
            }
            KeyCode::Enter => {
                let text = std::mem::take(&mut self.input);
                self.typing = None;
                self.submit(typing, text);
            }
            _ => {
                edit_query(&mut self.input, &key);
            }
        }
    }

    /// Envía lo escrito según para qué era.
    fn submit(&mut self, typing: Typing, text: String) {
        let mid = self.open_id().map(str::to_string);
        match (typing, mid) {
            (Typing::Field(field), _) => self.set_field(field, text),
            (Typing::Followup, Some(mid)) if !text.trim().is_empty() => self.send("mission_followup", json!({"mission_id": mid, "text": text})),
            (Typing::Changes, Some(mid)) if !text.trim().is_empty() => self.send("mission_message", json!({"mission_id": mid, "text": text})),
            (Typing::Deny(card), Some(_)) => self.answer(card, false, (!text.trim().is_empty()).then_some(text)),
            (Typing::Answer { card, question }, Some(_)) => self.answer_question(card, question, text),
            (Typing::RetryText, Some(_)) if !text.trim().is_empty() => self.send_retry(json!({ "text": text })),
            (Typing::Resolve(outcome), Some(_)) => self.ask_resolve(outcome, text),
            _ => {}
        }
    }

    /// Guarda el cierre manual escrito y pide la confirmación final con `y`.
    fn ask_resolve(&mut self, outcome: Resolution, summary: String) {
        let Some(tid) = self.target.clone() else { return };
        if summary.trim().is_empty() {
            self.error = Some("escribe qué comprobaste antes de cerrar la tarea a mano".into());
            return;
        }
        let what = if outcome == Resolution::Completed { "darla por hecha" } else { "saltarla (sus dependientes arrancan sin su resultado)" };
        self.notice = Some(format!("pulsa y para {what}; cualquier otra tecla lo anula"));
        self.resolving = Some((tid, outcome, summary));
    }

    /// Segunda pulsación del cierre manual: `y` lo envía, otra tecla lo anula.
    fn confirm_resolve(&mut self, key: KeyEvent, mid: &str) {
        let Some((tid, outcome, summary)) = self.resolving.take() else { return };
        if key.code != KeyCode::Char('y') {
            self.notice = Some("cierre manual anulado".into());
            return;
        }
        let (outcome, action) = if outcome == Resolution::Completed { ("completed", Action::Resolve) } else { ("skipped", Action::Skip) };
        self.send_action(action, json!({ "mission_id": mid, "task_id": tid, "outcome": outcome, "summary": summary, "confirm": tid }));
    }

    fn mission_key(&mut self, key: KeyEvent, mid: &str) -> Outcome {
        let confirm = self.confirm.take();
        if self.resolving.is_some() {
            self.confirm_resolve(key, mid);
            return Outcome::None;
        }
        match key.code {
            KeyCode::Esc if self.side != Side::Feed => (self.side, self.scroll) = (Side::Feed, 0),
            KeyCode::Esc => self.open_summary(),
            KeyCode::Up | KeyCode::Down | KeyCode::Left | KeyCode::Right => self.lane_nav(key.code),
            KeyCode::PageUp => self.scroll = self.scroll.saturating_sub(PAGE),
            KeyCode::PageDown => self.scroll = self.scroll.saturating_add(PAGE),
            KeyCode::Tab => self.tab(),
            KeyCode::Enter => self.enter(),
            KeyCode::Char('i' | 'c') => self.start_compose(),
            KeyCode::Char('R') => self.start_replan(confirm),
            KeyCode::Char('v') => (self.side, self.scroll) = (Side::Plan, 0),
            KeyCode::Char('h') => self.tools = !self.tools,
            KeyCode::Char('y') => self.yes(),
            KeyCode::Char('n') => self.answer(self.card, false, None),
            KeyCode::Char('d') if self.card_pending(false) => self.start_typing(Typing::Deny(self.card)),
            KeyCode::Char('p') => self.send_action(Action::Pause, json!({ "mission_id": mid })),
            KeyCode::Char('r') => self.send_action(Action::Resume, json!({ "mission_id": mid })),
            KeyCode::Char('x') => self.confirmed('x', confirm, "pulsa x otra vez para cancelar la misión (los cambios hechos se conservan)", |v| v.send_action(Action::Cancel, json!({ "mission_id": mid }))),
            KeyCode::Char('t') => self.retry(confirm),
            KeyCode::Char('a') => self.open_actions(),
            KeyCode::Char('o') => return self.open_session(),
            _ => {}
        }
        Outcome::None
    }

    /// Acción destructiva en dos pulsaciones.
    fn confirmed(&mut self, key: char, previous: Option<char>, ask: &str, act: impl FnOnce(&mut Self)) {
        if previous == Some(key) {
            act(self);
        } else {
            self.confirm = Some(key);
            self.notice = Some(ask.into());
        }
    }

    /// `t`: reintenta la tarea elegida (o la primera detenida) en dos pulsaciones, explicando si no se puede.
    fn retry(&mut self, confirm: Option<char>) {
        let Some(tid) = self.acting_task() else {
            self.notice = Some("elige una tarea con ←→ para reintentarla".into());
            return;
        };
        let can = self.can(&tid, Action::Retry);
        if !can.allowed {
            self.notice = Some(format!("no se puede reintentar: {}", can.why));
            return;
        }
        let label = self.mission().and_then(|m| m.tasks.iter().find(|t| t.id == tid)).map(|t| derive::task_label(t, 30)).unwrap_or_default();
        self.target = Some(tid);
        let ask = format!("revisa los cambios del intento anterior de «{label}» y pulsa t otra vez para reintentarla");
        self.confirmed('t', confirm, &ask, |v| v.send_retry(json!({})));
    }

    /// Mueve la selección entre carriles (↑↓) y tareas del carril (←→).
    fn lane_nav(&mut self, code: KeyCode) {
        let Some(m) = self.mission() else { return };
        let sizes: Vec<usize> = derive::lanes(m).iter().map(|l| l.tasks.len()).collect();
        if sizes.is_empty() {
            return;
        }
        let lane = match code {
            KeyCode::Up => self.lane.saturating_sub(1),
            KeyCode::Down => (self.lane + 1).min(sizes.len() - 1),
            _ => self.lane.min(sizes.len() - 1),
        };
        let len = sizes[lane];
        let chip = match (code, self.chip) {
            _ if len == 0 => None,
            (KeyCode::Left, Some(c)) => Some(c.saturating_sub(1)),
            (KeyCode::Right, Some(c)) => Some((c + 1).min(len - 1)),
            (KeyCode::Left | KeyCode::Right, None) => Some(len - 1),
            (_, c) => c.map(|c| c.min(len - 1)),
        };
        (self.lane, self.chip) = (lane, chip);
        if self.side == Side::Task {
            self.scroll = 0;
        }
    }

    fn tab(&mut self) {
        if self.board.pending.len() > 1 {
            self.card = (self.card + 1) % self.board.pending.len();
        }
        self.narrow_side = !self.narrow_side;
    }

    /// Enter: responde la pregunta pendiente, abre el detalle de la tarea elegida o escribe cambios.
    fn enter(&mut self) {
        if self.card_pending(true) {
            self.start_typing(Typing::Answer { card: self.card, question: 0 });
            self.draft.clear();
        } else if self.chip.is_some() {
            (self.side, self.scroll) = (Side::Task, 0);
        } else {
            self.start_compose();
        }
    }

    /// `c`/Enter: indicación en revisión si el servicio lo admite; si no, replan.
    fn start_compose(&mut self) {
        if self.can_mission(Action::Followup).allowed {
            self.start_typing(Typing::Followup);
        } else {
            self.start_typing(Typing::Changes);
        }
    }

    /// `R`: pide confirmación y recuenta las tareas que `revise()` cancelaría.
    fn start_replan(&mut self, confirm: Option<char>) {
        let Some(m) = self.mission() else { return };
        let can = self.can_mission(Action::Message);
        if !can.allowed {
            self.notice = Some(format!("no se puede replanificar: {}", can.why));
            return;
        }
        let n = replan_pending_count(m);
        let ask = format!("pulsa R otra vez para replanificar: cancelará {n} tareas pendientes");
        self.confirmed('R', confirm, &ask, |v| v.start_typing(Typing::Changes));
    }

    /// La tarjeta elegida existe y es una pregunta (`true`) o un permiso (`false`).
    fn card_pending(&self, question: bool) -> bool {
        self.board.pending.get(self.card).is_some_and(|p| p.question == question)
    }

    /// `y`: permite el permiso pendiente o, si no hay, aprueba el plan.
    fn yes(&mut self) {
        if self.card_pending(false) {
            self.answer(self.card, true, None);
        } else if self.can_mission(Action::AcceptReview).allowed {
            if let Some(mid) = self.open_id().map(str::to_string) {
                self.send_action(Action::AcceptReview, json!({ "mission_id": mid }));
            }
        } else {
            self.approve();
        }
    }

    fn approve(&mut self) {
        let Some(m) = self.mission() else { return };
        if m.stage != Stage::Approval {
            self.notice = Some("la misión no espera aprobación".into());
            return;
        }
        let params = json!({"mission_id": m.id, "version": m.version, "fingerprint": m.fingerprint});
        self.send("mission_approve", params);
    }

    /// Permite o deniega el permiso de una tarjeta.
    fn answer(&mut self, card: usize, allow: bool, reason: Option<String>) {
        let (Some(mid), Some(p)) = (self.open_id().map(str::to_string), self.board.pending.get(card).cloned()) else { return };
        if p.question {
            return;
        }
        self.send("mission_answer", json!({"mission_id": mid, "task_id": p.task_id, "request_id": p.request_id, "allow": allow, "reason": reason}));
    }

    /// Guarda la respuesta a una pregunta y pasa a la siguiente; con la última, envía todas.
    fn answer_question(&mut self, card: usize, question: usize, text: String) {
        let Some(p) = self.board.pending.get(card).cloned() else { return };
        let questions: Vec<Value> = p.input["questions"].as_array().cloned().unwrap_or_default();
        self.draft.truncate(question);
        self.draft.push(text);
        if question + 1 < questions.len() {
            self.start_typing(Typing::Answer { card, question: question + 1 });
            return;
        }
        let mut answers = Map::new();
        for (q, a) in questions.iter().zip(&self.draft) {
            if let Some(key) = q["id"].as_str().or_else(|| q["question"].as_str()) {
                answers.insert(key.into(), json!(a));
            }
        }
        let mid = self.open_id().unwrap_or_default().to_string();
        self.send("mission_answer", json!({"mission_id": mid, "task_id": p.task_id, "request_id": p.request_id, "answer": {"answers": answers}}));
    }

    /// `o`: abre la sesión del agente de la tarea elegida (o de la detenida), si ya no está en marcha.
    fn open_session(&mut self) -> Outcome {
        let (Some(m), Some(tid)) = (self.mission(), self.acting_task()) else {
            self.notice = Some("elige una tarea con ←→ para abrir su sesión".into());
            return Outcome::None;
        };
        let Some(task) = m.tasks.iter().find(|t| t.id == tid) else { return Outcome::None };
        let blocked = if self.board.active.contains(&tid) {
            Some("la tarea está en marcha: espera a que termine para abrir su sesión")
        } else if task.provider_session.is_none() {
            Some("esta tarea aún no tiene sesión del agente")
        } else {
            None
        };
        if let Some(why) = blocked {
            self.notice = Some(why.into());
            return Outcome::None;
        }
        let (agent, project, cwd) = if task.member_id == COORDINATOR {
            (&m.coordinator, "coordinador".to_string(), m.team.members.first().map(|x| x.path.clone()).unwrap_or_default())
        } else {
            let Ok(member) = m.member(&task.member_id) else { return Outcome::None };
            (&member.agent, member.label.clone(), member.path.clone())
        };
        let Some(backend) = BackendKind::from_name(&agent.backend) else { return Outcome::None };
        Outcome::OpenSession { backend, project, name: derive::task_label(task, 24), cwd, resume: task.provider_session.clone().unwrap_or_default() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::missions_view::client::{Board, Pending};
    use crossterm::event::KeyModifiers;

    fn key(code: KeyCode) -> KeyEvent {
        KeyEvent::new(code, KeyModifiers::NONE)
    }

    fn with_mission() -> (MissionsView, String) {
        let mut v = MissionsView::new();
        let m = crate::mission_flow::tests::planned();
        let id = m.id.clone();
        v.open_mission(&id);
        v.board = Board { mission: Some(m), ..Board::default() };
        (v, id)
    }

    #[test]
    fn flechas_recorren_carriles_y_tareas_y_enter_abre_el_detalle() {
        let (mut v, _) = with_mission();
        v.key(key(KeyCode::Down));
        assert_eq!((v.lane, v.chip), (1, None));
        v.key(key(KeyCode::Right));
        assert_eq!(v.chip, Some(1), "→ sin tarea elegida va a la última");
        v.key(key(KeyCode::Left));
        v.key(key(KeyCode::Left));
        assert_eq!(v.chip, Some(0), "no pasa del principio");
        v.key(key(KeyCode::Enter));
        assert_eq!(v.side, Side::Task);
        let tid = v.selected_task().expect("tarea");
        assert_eq!(v.mission().unwrap().tasks.iter().find(|t| t.id == tid).map(|t| t.member_id.as_str()), Some("a"));
        v.key(key(KeyCode::Esc));
        assert_eq!(v.side, Side::Feed);
        v.key(key(KeyCode::Esc));
        assert_eq!(v.page, Page::Summary, "Esc desde el registro vuelve al resumen");
    }

    #[test]
    fn escribir_no_dispara_atajos_y_esc_lo_descarta() {
        let (mut v, _) = with_mission();
        v.key(key(KeyCode::Char('c')));
        assert_eq!(v.typing, Some(Typing::Changes));
        for c in "y x".chars() {
            v.key(key(KeyCode::Char(c)));
        }
        assert_eq!((v.input.as_str(), v.confirm), ("y x", None), "las letras van a la entrada");
        assert!(!v.busy());
        v.key(key(KeyCode::Esc));
        assert!(v.typing.is_none() && v.input.is_empty());
    }

    #[test]
    fn cancelar_pide_confirmacion_y_abrir_sesion_exige_tarea_detenida() {
        let (mut v, _) = with_mission();
        v.key(key(KeyCode::Char('x')));
        assert_eq!(v.confirm, Some('x'));
        v.key(key(KeyCode::Char('h')));
        assert!(v.confirm.is_none(), "otra tecla anula la confirmación");
        v.key(key(KeyCode::Down));
        v.key(key(KeyCode::Right));
        assert_eq!(v.key(key(KeyCode::Char('o'))), Outcome::None);
        assert!(v.notice.as_deref().is_some_and(|n| n.contains("sesión")));
        let tid = v.selected_task().unwrap();
        if let Some(m) = v.board.mission.as_mut() {
            m.tasks.iter_mut().find(|t| t.id == tid).unwrap().provider_session = Some("sess-1".into());
        }
        v.board.active = vec![tid.clone()];
        assert_eq!(v.key(key(KeyCode::Char('o'))), Outcome::None, "en marcha no se abre");
        v.board.active.clear();
        match v.key(key(KeyCode::Char('o'))) {
            Outcome::OpenSession { backend, project, resume, cwd, .. } => {
                assert_eq!((backend, project.as_str(), resume.as_str(), cwd.as_str()), (BackendKind::Claude, "a", "sess-1", "/tmp"));
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn las_preguntas_se_responden_una_a_una_desde_la_entrada() {
        let (mut v, _) = with_mission();
        v.board.pending = vec![Pending { task_id: "t".into(), request_id: "r".into(), input: json!({"questions": [{"question": "¿uno?"}, {"id": "q2", "question": "¿dos?"}]}), question: true, tool: String::new() }];
        v.key(key(KeyCode::Enter));
        assert_eq!(v.typing, Some(Typing::Answer { card: 0, question: 0 }));
        v.paste("sí");
        v.key(key(KeyCode::Enter));
        assert_eq!(v.typing, Some(Typing::Answer { card: 0, question: 1 }));
        v.paste("no");
        v.key(key(KeyCode::Enter));
        assert_eq!(v.draft, vec!["sí", "no"]);
        assert!(v.busy(), "envía las respuestas");
    }

    /// Vista con la tarea de `a` detenida por un turno vacío y un servicio que anuncia `features`.
    fn with_stuck(features: &[&str]) -> MissionsView {
        let (mut v, _) = with_mission();
        let m = v.board.mission.as_mut().unwrap();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let task = m.tasks.iter_mut().find(|t| t.instruction == "implementar API").unwrap();
        task.block(crate::missions::BlockReason::EmptyOutput { stop_reason: None, last_tool: None }, crate::missions::State::InputRequired);
        v.board.features = features.iter().map(|f| f.to_string()).collect();
        v
    }

    #[test]
    fn el_menu_de_acciones_explica_y_el_cierre_manual_pide_doble_confirmacion() {
        let mut v = with_stuck(&["block", "resolve"]);
        let hints: Vec<String> = v.hints().into_iter().map(|(k, _)| k).collect();
        assert!(hints.contains(&"a".to_string()) && hints.contains(&"t".to_string()), "{hints:?}");
        v.key(key(KeyCode::Char('a')));
        let choice = v.choice.clone().expect("menú");
        assert!(choice.hint.contains("sin texto final"), "el menú dice por qué está parada");
        let labels: Vec<&str> = choice.options.iter().map(|(l, _)| l.as_str()).collect();
        assert!(labels.iter().any(|l| l.starts_with("marcar como hecha")) && labels.iter().any(|l| l.starts_with("saltar")), "{labels:?}");
        assert_eq!(v.side, Side::Task, "abre el detalle de la tarea detenida");
        v.paste("marcar");
        v.key(key(KeyCode::Enter));
        assert_eq!(v.typing, Some(Typing::Resolve(crate::missions::Outcome::Completed)));
        v.key(key(KeyCode::Enter));
        assert!(v.error.is_some() && v.resolving.is_none(), "sin resumen no se cierra");
        v.error = None;
        v.key(key(KeyCode::Char('a')));
        v.paste("marcar");
        v.key(key(KeyCode::Enter));
        v.paste("revisé styles.css y build en verde");
        v.key(key(KeyCode::Enter));
        assert!(v.resolving.is_some() && !v.busy(), "espera la confirmación final");
        v.key(key(KeyCode::Char('n')));
        assert!(v.resolving.is_none() && !v.busy(), "otra tecla lo anula");
    }

    #[test]
    fn con_un_servicio_antiguo_solo_se_ofrece_reintentar() {
        let mut v = with_stuck(&[]);
        v.key(key(KeyCode::Char('a')));
        let labels: Vec<String> = v.choice.as_ref().expect("menú").options.iter().map(|(l, _)| l.clone()).collect();
        assert!(labels.iter().any(|l| l.starts_with("reintentar —")), "{labels:?}");
        assert!(!labels.iter().any(|l| l.starts_with("marcar") || l.starts_with("saltar") || l.contains("sesión nueva")), "{labels:?}");
        v.key(key(KeyCode::Esc));
        v.key(key(KeyCode::Char('t')));
        assert_eq!(v.confirm, Some('t'), "t sin tarea elegida actúa sobre la detenida");
        v.key(key(KeyCode::Char('t')));
        assert!(v.busy(), "envía el reintento");
    }

    #[test]
    fn el_formulario_de_mision_valida_antes_de_enviar() {
        let mut v = MissionsView::new();
        v.go(Page::NewMission("team".into()));
        v.draft = vec!["claude".into(), "sonnet".into(), String::new()];
        v.key(key(KeyCode::Char('s')));
        assert!(!v.busy() && v.error.as_deref().is_some_and(|e| e.contains("agente")));
        v.catalog.agents = vec![("claude".into(), vec!["sonnet".into()], false)];
        v.key(key(KeyCode::Char('s')));
        assert!(!v.busy() && v.error.as_deref().is_some_and(|e| e.contains("equipos")));
        v.sel = 2;
        v.key(key(KeyCode::Enter));
        assert_eq!(v.typing, Some(Typing::Field(2)), "el objetivo es texto libre");
        v.paste("integrar");
        v.key(key(KeyCode::Enter));
        assert_eq!(v.draft[2], "integrar");
    }

    fn with_reviewing(features: &[&str]) -> MissionsView {
        let (mut v, _) = with_mission();
        let m = crate::mission_flow::tests::reviewing_incomplete();
        let id = m.id.clone();
        v.open_mission(&id);
        v.board.mission = Some(m);
        v.board.features = features.iter().map(|f| (*f).into()).collect();
        v
    }

    #[test]
    fn en_revision_c_indica_r_replanea_e_y_acepta() {
        let mut v = with_reviewing(&["followup"]);
        v.key(key(KeyCode::Char('c')));
        assert_eq!(v.typing, Some(Typing::Followup));
        v.key(key(KeyCode::Esc));
        v.key(key(KeyCode::Enter));
        assert_eq!(v.typing, Some(Typing::Followup), "Enter sin tarea abre la indicación");
        v.paste("completa el contrato");
        v.key(key(KeyCode::Enter));
        assert!(v.busy(), "envía followup, no revise");
        v = with_reviewing(&["followup"]);
        v.key(key(KeyCode::Char('R')));
        assert_eq!(v.confirm, Some('R'));
        assert!(v.notice.as_deref().is_some_and(|n| n.contains("cancelará") && n.contains("tareas pendientes")));
        v.key(key(KeyCode::Char('R')));
        assert_eq!(v.typing, Some(Typing::Changes));
        v.key(key(KeyCode::Esc));
        v.key(key(KeyCode::Char('y')));
        assert!(v.busy(), "acepta el informe");
        let mut old = with_reviewing(&[]);
        old.key(key(KeyCode::Char('c')));
        assert_eq!(old.typing, Some(Typing::Changes), "sin followup, c sigue replanificando");
    }
}
