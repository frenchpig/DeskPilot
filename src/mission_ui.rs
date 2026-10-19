//! Panel de misiones: formularios y lectura del servicio sin bloquear el hilo de terminal.
use crate::input::edit_query;
use crate::missions::{Agent, Member, Team};
use crate::task::{Task, take_ready};
use crate::ui::picker::ModalView;
use crossterm::event::{KeyCode, KeyEvent};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

#[derive(Clone)]
enum Page {
    List,
    Teams,
    TeamEdit(Team),
    Start(String),
    Detail(String),
    Plan(String),
    Task(String, String),
    Approval(String, u64, String),
    Permission(String, Value),
    Revise(String),
}

pub struct MissionUi {
    page: Page,
    data: Value,
    selected: usize,
    field: Option<usize>,
    input: String,
    draft: Vec<String>,
    pending: Option<Task<(String, crate::missions::Result<Value>)>>,
    last_refresh: Instant,
    error: Option<String>,
    scroll: u16,
}

impl MissionUi {
    pub fn new() -> Self {
        let mut ui = Self {
            page: Page::List,
            data: Value::Null,
            selected: 0,
            field: None,
            input: String::new(),
            draft: vec![],
            pending: None,
            last_refresh: Instant::now(),
            error: None,
            scroll: 0,
        };
        ui.request("mission_list", json!({}));
        ui
    }

    fn request(&mut self, method: &str, params: Value) {
        if self.pending.is_some() {
            return;
        }
        let method = method.to_string();
        self.pending = Some(Task::spawn(move || {
            let result =
                crate::service::ensure().and_then(|()| crate::service::call(&method, params));
            (method, result)
        }));
    }

    /// Recoge RPC; formularios y aprobaciones conservan la revisión que vio el usuario.
    pub fn tick(&mut self) -> bool {
        let mut changed = false;
        if let Some(result) = take_ready(&mut self.pending) {
            changed = true;
            match result {
                Ok((method, Ok(value))) => self.received(&method, value),
                Ok((_, Err(error))) => self.error = Some(error),
                Err(()) => self.error = Some("la consulta al servicio no terminó".into()),
            }
            self.last_refresh = Instant::now();
        }
        if self.pending.is_none() && self.last_refresh.elapsed() >= Duration::from_secs(2) {
            self.refresh();
            self.last_refresh = Instant::now();
        }
        changed
    }

    fn received(&mut self, method: &str, value: Value) {
        self.error = None;
        match method {
            "mission_start" => {
                if let Some(mid) = value["mission_id"].as_str() {
                    self.page = Page::Detail(mid.into());
                    self.selected = 0;
                }
                self.refresh();
            }
            "team_put" => {
                self.page = Page::Teams;
                self.selected = 0;
                self.refresh();
            }
            "mission_list" | "team_list" | "mission_get" => self.data = value,
            _ => {
                if let Some(mid) = self.mid() {
                    self.page = Page::Detail(mid);
                    self.selected = 0;
                }
                self.refresh();
            }
        }
    }

    fn mid(&self) -> Option<String> {
        match &self.page {
            Page::Detail(id)
            | Page::Plan(id)
            | Page::Task(id, _)
            | Page::Approval(id, _, _)
            | Page::Permission(id, _)
            | Page::Revise(id) => Some(id.clone()),
            _ => None,
        }
    }

    fn refresh(&mut self) {
        match &self.page {
            Page::List => self.request("mission_list", json!({})),
            Page::Teams => self.request("team_list", json!({})),
            Page::Detail(mid) | Page::Task(mid, _) => {
                self.request("mission_get", json!({"mission_id":mid}))
            }
            _ => {}
        }
    }

    /// Atiende navegación y confirmaciones explícitas. Retorna false para cerrar el panel.
    pub fn key(&mut self, key: KeyEvent) -> bool {
        if key.code == KeyCode::Esc {
            if self.field.take().is_some() {
                self.input.clear();
                return true;
            }
            self.page = match &self.page {
                Page::List => return false,
                Page::TeamEdit(_) | Page::Start(_) => Page::Teams,
                Page::Plan(mid)
                | Page::Task(mid, _)
                | Page::Approval(mid, _, _)
                | Page::Permission(mid, _)
                | Page::Revise(mid) => Page::Detail(mid.clone()),
                _ => Page::List,
            };
            self.selected = 0;
            self.scroll = 0;
            self.refresh();
            return true;
        }
        if self.pending.is_some() {
            return true;
        }
        if self.field.is_some() {
            self.edit(key);
            return true;
        }
        if matches!(
            self.page,
            Page::Plan(_) | Page::Task(_, _) | Page::Approval(_, _, _)
        ) {
            match key.code {
                KeyCode::Up => {
                    self.scroll = self.scroll.saturating_sub(1);
                    return true;
                }
                KeyCode::Down => {
                    self.scroll = self.scroll.saturating_add(1);
                    return true;
                }
                KeyCode::PageUp => {
                    self.scroll = self.scroll.saturating_sub(10);
                    return true;
                }
                KeyCode::PageDown => {
                    self.scroll = self.scroll.saturating_add(10);
                    return true;
                }
                _ => {}
            }
        }
        match key.code {
            KeyCode::Up => self.selected = self.selected.saturating_sub(1),
            KeyCode::Down => {
                self.selected = (self.selected + 1).min(self.rows().len().saturating_sub(1))
            }
            KeyCode::PageUp => self.selected = self.selected.saturating_sub(10),
            KeyCode::PageDown => {
                self.selected = (self.selected + 10).min(self.rows().len().saturating_sub(1))
            }
            KeyCode::Char('r')
                if matches!(
                    self.page,
                    Page::List | Page::Teams | Page::Detail(_) | Page::Task(_, _)
                ) =>
            {
                self.refresh()
            }
            _ => self.action(key),
        }
        true
    }

    fn edit(&mut self, key: KeyEvent) {
        if key.code != KeyCode::Enter {
            edit_query(&mut self.input, &key);
            return;
        }
        let Some(field) = self.field.take() else {
            return;
        };
        let page = self.page.clone();
        match page {
            Page::TeamEdit(mut team) => {
                if field == 0 {
                    team.name = self.input.clone();
                } else if let Some(m) = team.members.get_mut((field - 1) / 4) {
                    match (field - 1) % 4 {
                        0 => m.label = self.input.clone(),
                        1 => m.path = self.input.clone(),
                        2 => m.agent.backend = self.input.clone(),
                        _ => m.agent.model = self.input.clone(),
                    }
                }
                self.page = Page::TeamEdit(team);
            }
            Page::Start(_) => {
                if let Some(slot) = self.draft.get_mut(field) {
                    *slot = self.input.clone();
                }
            }
            Page::Revise(mid) => self.request(
                "mission_message",
                json!({"mission_id":mid,"text":self.input}),
            ),
            Page::Permission(_, _) => {
                if let Some(slot) = self.draft.get_mut(field) {
                    *slot = self.input.clone();
                }
            }
            _ => {}
        }
        self.input.clear();
    }

    fn action(&mut self, key: KeyEvent) {
        let page = self.page.clone();
        match page {
            Page::List => match key.code {
                KeyCode::Char('t' | 'n') => { self.page = Page::Teams; self.selected = 0; self.refresh(); }
                KeyCode::Enter => { if let Some(mid) = self.data[self.selected]["id"].as_str() { self.page = Page::Detail(mid.into()); self.selected = 0; self.refresh(); } }
                _ => {}
            },
            Page::Teams => self.team_action(key),
            Page::TeamEdit(mut team) => match key.code {
                KeyCode::Char('a') => {
                    match new_member() { Ok(member) => { team.members.push(member); self.page = Page::TeamEdit(team); }, Err(e) => self.error = Some(e) }
                }
                KeyCode::Delete if self.selected > 0 => { let i = (self.selected - 1) / 4; if i < team.members.len() { team.members.remove(i); self.page = Page::TeamEdit(team); self.selected = 0; } }
                KeyCode::Char('s') => self.request("team_put", json!({"team":team})),
                KeyCode::Enter => { self.input = team_field(&team, self.selected); self.field = Some(self.selected); }
                _ => {}
            },
            Page::Start(team_id) => match key.code {
                KeyCode::Enter => { self.input = self.draft.get(self.selected).cloned().unwrap_or_default(); self.field = Some(self.selected.min(2)); }
                KeyCode::Char('s') => {
                    match crate::missions::id() {
                        Ok(request_id) => self.request("mission_start", json!({"request_id":request_id,"team_id":team_id,"coordinator":{"backend":self.draft[0],"model":self.draft[1]},"objective":self.draft[2]})),
                        Err(e) => self.error = Some(e),
                    }
                }
                _ => {}
            },
            Page::Detail(mid) => self.detail_action(key, &mid),
            Page::Task(mid, tid) if key.code == KeyCode::Char('t') => {
                self.page = Page::Permission(mid, json!({"retry":true,"task_id":tid}));
                self.selected = 0;
            }
            Page::Approval(mid, version, fingerprint) if key.code == KeyCode::Char('y') => self.request("mission_approve", json!({"mission_id":mid,"version":version,"fingerprint":fingerprint})),
            Page::Permission(mid, pending) => self.permission_action(key, &mid, &pending),
            _ => {}
        }
    }

    fn team_action(&mut self, key: KeyEvent) {
        match key.code {
            KeyCode::Char('n') => {
                match crate::missions::id().and_then(|id| {
                    Ok(Team {
                        id,
                        name: "Equipo nuevo".into(),
                        members: vec![new_member()?],
                    })
                }) {
                    Ok(team) => {
                        self.page = Page::TeamEdit(team);
                        self.selected = 0;
                    }
                    Err(e) => self.error = Some(e),
                }
            }
            KeyCode::Char('e') => {
                match serde_json::from_value::<Team>(self.data[self.selected].clone()) {
                    Ok(team) => {
                        self.page = Page::TeamEdit(team);
                        self.selected = 0;
                    }
                    Err(_) => self.error = Some("selecciona un equipo".into()),
                }
            }
            KeyCode::Enter => {
                if let Some(id) = self.data[self.selected]["id"].as_str() {
                    self.page = Page::Start(id.into());
                    self.draft = vec![String::new(), String::new(), String::new()];
                    self.selected = 0;
                }
            }
            _ => {}
        }
    }

    fn detail_action(&mut self, key: KeyEvent, mid: &str) {
        match key.code {
            KeyCode::Char('v') => {
                self.page = Page::Plan(mid.into());
                self.scroll = 0;
            }
            KeyCode::Char('a') if self.data["mission"]["stage"] == "approval" => {
                self.page = Page::Approval(
                    mid.into(),
                    self.data["mission"]["version"].as_u64().unwrap_or(0),
                    self.data["mission"]["fingerprint"]
                        .as_str()
                        .unwrap_or_default()
                        .into(),
                );
                self.selected = 0;
            }
            KeyCode::Char('p') => self.request("mission_pause", json!({"mission_id":mid})),
            KeyCode::Char('c') => self.request("mission_resume", json!({"mission_id":mid})),
            KeyCode::Char('x') => {
                self.page = Page::Permission(mid.into(), json!({"cancel":true}));
                self.selected = 0;
            }
            KeyCode::Char('e') => {
                self.page = Page::Revise(mid.into());
                self.field = Some(0);
                self.input.clear();
            }
            KeyCode::Char('q') => {
                if let Some(p) = self.data["pending"]
                    .as_array()
                    .and_then(|a| a.first())
                    .cloned()
                {
                    self.draft =
                        vec![String::new(); p["input"]["questions"].as_array().map_or(0, Vec::len)];
                    self.page = Page::Permission(mid.into(), p);
                    self.selected = 0;
                }
            }
            KeyCode::Enter => {
                if let Some(tid) = self.data["mission"]["tasks"][self.selected]["id"].as_str() {
                    self.page = Page::Task(mid.into(), tid.into());
                    self.selected = 0;
                }
            }
            _ => {}
        }
    }

    fn permission_action(&mut self, key: KeyEvent, mid: &str, p: &Value) {
        if p["cancel"] == true && key.code == KeyCode::Char('y') {
            self.request("mission_cancel", json!({"mission_id":mid}));
            return;
        }
        if p["retry"] == true && key.code == KeyCode::Char('y') {
            self.request(
                "mission_retry",
                json!({"mission_id":mid,"task_id":p["task_id"],"reconciled":true}),
            );
            return;
        }
        if p["question"] == true {
            if key.code == KeyCode::Enter && self.selected < self.draft.len() {
                self.field = Some(self.selected);
                self.input = self.draft[self.selected].clone();
            }
            if key.code == KeyCode::Char('s') {
                let mut answers = serde_json::Map::new();
                for (i, q) in p["input"]["questions"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .enumerate()
                {
                    if let Some(key) = q["id"].as_str().or_else(|| q["question"].as_str()) {
                        answers.insert(
                            key.into(),
                            json!(self.draft.get(i).cloned().unwrap_or_default()),
                        );
                    }
                }
                self.request("mission_answer", json!({"mission_id":mid,"task_id":p["task_id"],"request_id":p["request_id"],"answer":{"answers":answers}}));
            }
            return;
        }
        if matches!(key.code, KeyCode::Char('y' | 'n')) && p.get("request_id").is_some() {
            self.request("mission_answer", json!({"mission_id":mid,"task_id":p["task_id"],"request_id":p["request_id"],"allow":key.code == KeyCode::Char('y')}));
        }
    }

    fn rows(&self) -> Vec<String> {
        match &self.page {
            Page::List => self
                .data
                .as_array()
                .into_iter()
                .flatten()
                .map(|m| {
                    format!(
                        "{} · {} · {}{}",
                        plain(&m["team"]),
                        plain(&m["stage"]),
                        plain(&m["objective"]),
                        if m["paused"] == true {
                            " · pausada"
                        } else {
                            ""
                        }
                    )
                })
                .collect(),
            Page::Teams => self
                .data
                .as_array()
                .into_iter()
                .flatten()
                .map(|t| {
                    format!(
                        "{} · {} miembros",
                        plain(&t["name"]),
                        t["members"].as_array().map_or(0, Vec::len)
                    )
                })
                .collect(),
            Page::TeamEdit(team) => {
                let mut rows = vec![format!("Nombre: {}", team.name)];
                for m in &team.members {
                    rows.extend([
                        format!("Miembro: {}", m.label),
                        format!("Proyecto: {}", m.path),
                        format!("Agente: {}", m.agent.backend),
                        format!("Modelo: {}", m.agent.model),
                    ]);
                }
                rows
            }
            Page::Start(_) => [
                "Coordinador (claude/codex/cursor)",
                "Modelo del coordinador",
                "Objetivo",
            ]
            .iter()
            .zip(&self.draft)
            .map(|(k, v)| format!("{k}: {v}"))
            .collect(),
            Page::Detail(_) => {
                let mut rows: Vec<_> = self.data["mission"]["tasks"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|t| {
                        format!(
                            "{} · {} · {} · {}",
                            plain(&t["member_id"]),
                            plain(&t["stage"]),
                            plain(&t["status"]["state"]),
                            plain(&t["error"])
                        )
                    })
                    .collect();
                rows.push("── Plan conjunto ──".into());
                rows.extend(
                    plain(&self.data["mission"]["plan"])
                        .lines()
                        .map(str::to_string),
                );
                rows.push("── Resultado ──".into());
                rows.extend(
                    plain(&self.data["mission"]["report"])
                        .lines()
                        .map(str::to_string),
                );
                rows
            }
            Page::Task(_, tid) => {
                let task = self.data["mission"]["tasks"]
                    .as_array()
                    .and_then(|a| a.iter().find(|t| t["id"] == *tid));
                let Some(task) = task else {
                    return vec!["cargando tarea…".into()];
                };
                let mut rows = vec![format!(
                    "Estado: {} · tokens entrada {} / salida {} · USD {}",
                    plain(&task["status"]["state"]),
                    plain(&task["input_tokens"]),
                    plain(&task["output_tokens"]),
                    plain(&task["cost_usd"])
                )];
                rows.extend(plain(&task["instruction"]).lines().map(str::to_string));
                rows.push(format!("Dependencias: {}", task["dependencies"]));
                rows.extend(plain(&task["error"]).lines().map(str::to_string));
                for message in task["messages"].as_array().into_iter().flatten() {
                    for part in message["parts"].as_array().into_iter().flatten() {
                        rows.extend(plain(&part["text"]).lines().map(str::to_string));
                    }
                }
                rows
            }
            Page::Plan(_) | Page::Approval(_, _, _) => {
                let mut rows: Vec<_> = plain(&self.data["mission"]["plan"])
                    .lines()
                    .map(str::to_string)
                    .collect();
                for task in self.data["mission"]["tasks"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|t| t["stage"] == "executing")
                {
                    rows.push(format!(
                        "{}: {}",
                        plain(&task["member_id"]),
                        plain(&task["instruction"])
                    ));
                }
                rows.push(plain(&self.data["mission"]["report"]));
                rows
            }
            Page::Permission(_, p) if p["retry"] == true => vec![
                "Revisa cambios y resultados del intento anterior antes de reintentar.".into(),
                "y confirma que sus efectos están conciliados; Esc vuelve.".into(),
            ],
            Page::Permission(_, p) if p["cancel"] == true => {
                vec!["Cancelar interrumpe los agentes y conserva los cambios ya realizados.".into()]
            }
            Page::Permission(_, p) if p["question"] == true => p["input"]["questions"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
                .map(|(i, q)| {
                    format!(
                        "{} · respuesta: {} · opciones: {}",
                        plain(&q["question"]),
                        self.draft.get(i).cloned().unwrap_or_default(),
                        q["options"]
                    )
                })
                .collect(),
            Page::Permission(_, p) => serde_json::to_string_pretty(&p["input"])
                .unwrap_or_default()
                .lines()
                .map(str::to_string)
                .collect(),
            Page::Revise(_) => vec![
                "Describe la corrección. Invalida la aprobación y genera un plan nuevo.".into(),
            ],
        }
    }

    pub fn view(&self) -> ModalView {
        let (title, hint) = match &self.page {
            Page::List => (
                "MISIONES",
                "Enter abre · n equipos / nueva misión · r actualizar · Esc cierra",
            ),
            Page::Teams => (
                "EQUIPOS DE MISIONES",
                "n crear · e editar · Enter nueva misión · Esc volver",
            ),
            Page::TeamEdit(_) => (
                "EDITAR EQUIPO",
                "Enter editar campo · a añadir miembro · Supr quitar miembro · s guardar",
            ),
            Page::Start(_) => (
                "NUEVA MISIÓN",
                "Enter editar campo · s iniciar planificación · Esc volver",
            ),
            Page::Detail(_) => (
                "MISIÓN",
                "Enter tarea · v plan · a aprobar · p pausar · c continuar · e revisar · q permisos · x cancelar",
            ),
            Page::Plan(_) => ("PLAN Y RESULTADO", "↑↓ / RePág AvPág recorrer · Esc volver"),
            Page::Task(_, _) => (
                "TAREA Y CONVERSACIÓN",
                "↑↓ / RePág AvPág recorrer · t reintentar · Esc volver",
            ),
            Page::Approval(_, _, _) => (
                "APROBAR PLAN",
                "↑↓ revisar · y aprobar esta versión · Esc volver",
            ),
            Page::Permission(_, _) => (
                "CONFIRMACIÓN / PREGUNTA",
                "y permitir / confirmar · n denegar · Enter editar respuesta · s enviar respuestas · Esc volver",
            ),
            Page::Revise(_) => ("REVISAR MISIÓN", "Enter enviar revisión · Esc volver"),
        };
        ModalView {
            title: title.into(),
            rows: self.rows(),
            selected: Some(self.selected),
            hint: hint.into(),
            input: self
                .field
                .map(|_| (self.input.clone(), self.input.chars().count())),
            input_label: "valor: ".into(),
            error: self.error.clone(),
            message: self
                .pending
                .as_ref()
                .map(|_| "consultando servicio…".into()),
            ..ModalView::default()
        }
    }

    pub fn paste(&mut self, text: &str) {
        if self.field.is_some() {
            self.input.push_str(text);
        }
    }

    /// Visor Markdown con ajuste de líneas: el plan y las evidencias nunca se recortan al ancho de una fila.
    pub fn draw_document(&mut self, frame: &mut ratatui::Frame, theme: &crate::config::Theme) {
        let action = match self.page {
            Page::Approval(_, _, _) => Some(("y", "aprobar esta versión")),
            Page::Task(_, _) => Some(("t", "reintentar tras conciliar")),
            _ => None,
        };
        if matches!(
            self.page,
            Page::Plan(_) | Page::Task(_, _) | Page::Approval(_, _, _)
        ) {
            let mut text = self.rows().join("\n\n");
            if let Some(error) = &self.error {
                text = format!("**Error: {error}**\n\n{text}");
            }
            crate::ui::plans::draw(
                frame,
                &self.view().title,
                &text,
                &mut self.scroll,
                action,
                "volver",
                theme,
            );
        }
    }
}

fn plain(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Null => "—".into(),
        _ => value.to_string(),
    }
}
fn new_member() -> crate::missions::Result<Member> {
    Ok(Member {
        id: crate::missions::id()?,
        label: "Nuevo miembro".into(),
        path: String::new(),
        agent: Agent {
            backend: "claude".into(),
            model: String::new(),
        },
    })
}
fn team_field(team: &Team, i: usize) -> String {
    if i == 0 {
        return team.name.clone();
    }
    team.members
        .get((i - 1) / 4)
        .map(|m| match (i - 1) % 4 {
            0 => m.label.clone(),
            1 => m.path.clone(),
            2 => m.agent.backend.clone(),
            _ => m.agent.model.clone(),
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crossterm::event::KeyModifiers;

    fn offline(page: Page) -> MissionUi {
        MissionUi {
            page,
            data: Value::Null,
            selected: 0,
            field: None,
            input: String::new(),
            draft: vec![],
            pending: None,
            last_refresh: Instant::now(),
            error: None,
            scroll: 0,
        }
    }
    #[test]
    fn editing_preserves_member_identity_and_unicode_paste() {
        let member = new_member().unwrap();
        let id = member.id.clone();
        let mut ui = offline(Page::TeamEdit(Team {
            id: "team".into(),
            name: "Equipo".into(),
            members: vec![member],
        }));
        ui.selected = 1;
        ui.key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
        ui.input.clear();
        ui.paste("Centro ñ");
        ui.key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
        let Page::TeamEdit(team) = &ui.page else {
            panic!("debe seguir editando")
        };
        assert_eq!(team.members[0].label, "Centro ñ");
        assert_eq!(team.members[0].id, id);
    }
    #[test]
    fn approval_document_wraps_long_lines_and_keeps_exact_version() {
        use ratatui::{Terminal, backend::TestBackend};
        let mut ui = offline(Page::Approval("m".into(), 3, "fingerprint".into()));
        ui.data = json!({"mission":{"plan":format!("{} FIN_DEL_PLAN", "detalle ".repeat(30)), "tasks":[], "report":null}});
        let mut terminal = Terminal::new(TestBackend::new(80, 24)).unwrap();
        terminal
            .draw(|frame| ui.draw_document(frame, &crate::config::Theme::mono()))
            .unwrap();
        let text = terminal
            .backend()
            .buffer()
            .content
            .iter()
            .map(|c| c.symbol())
            .collect::<String>();
        assert!(text.contains("FIN_DEL_PLAN"));
        assert!(text.contains("aprobar esta versión"));
        assert!(matches!(ui.page, Page::Approval(_, 3, _)));
    }
}
