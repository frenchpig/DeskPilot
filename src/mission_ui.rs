//! Panel de misiones: formularios y lectura del servicio sin bloquear el hilo de terminal.
use crate::input::edit_query;
use crate::missions::{Agent, Member, Team};
use crate::task::{Task, take_ready};
use crate::ui::picker::ModalView;
use crossterm::event::{KeyCode, KeyEvent};
use serde_json::{Value, json};
use std::time::{Duration, Instant};

#[derive(Clone, Default)]
struct Catalog {
    projects: Vec<(String, String)>,
    agents: Vec<(String, Vec<String>, bool)>,
}

impl Catalog {
    /// Reúne proyectos existentes y modelos anunciados por sesiones o configurados.
    /// No consulta la red ni inicia turnos; las listas vacías se explican en el selector.
    fn collect(cfg: &crate::config::Config, projects: &crate::store::Projects, sessions: &[crate::session::Session]) -> Self {
        let projects = projects.projects.iter()
            .filter(|p| std::path::Path::new(&p.path).is_dir())
            .map(|p| (p.name.clone(), p.path.clone())).collect();
        let agents = crate::backend::BackendKind::ALL.into_iter().filter_map(|kind| {
            let config = cfg.agent(kind);
            if !crate::clipboard::which(&config.bin) { return None; }
            let mut models: Vec<String> = sessions.iter().filter(|s| s.backend == kind)
                .flat_map(|s| s.state.available_models.iter().cloned()).collect();
            let detected = !models.is_empty();
            if !detected {
                models.extend(config.model_cycle);
                models.push(config.model);
            }
            models.retain(|m| !m.trim().is_empty());
            models.sort();
            models.dedup();
            Some((kind.as_str().into(), models, detected))
        }).collect();
        Self { projects, agents }
    }

    /// Comprueba una selección guardada contra el catálogo actual; devuelve un error recuperable.
    fn validate_agent(&self, agent: &Agent) -> Result<(), String> {
        let Some((_, models, _)) = self.agents.iter().find(|(name, _, _)| name == &agent.backend) else {
            return Err("Selecciona un agente instalado.".into());
        };
        if !models.contains(&agent.model) {
            return Err(format!("Selecciona un modelo disponible para {}.", agent.backend));
        }
        Ok(())
    }

    /// Valida los miembros antes de guardar o iniciar; informa la primera selección inválida.
    fn validate_team(&self, team: &Team) -> Result<(), String> {
        if team.members.is_empty() { return Err("Añade al menos un miembro.".into()); }
        for member in &team.members {
            if !self.projects.iter().any(|(_, path)| path == &member.path) || !std::path::Path::new(&member.path).is_dir() {
                return Err(format!("{}: selecciona un proyecto existente (F2 permite registrar proyectos).", member.label));
            }
            self.validate_agent(&member.agent).map_err(|e| format!("{}: {e}", member.label))?;
        }
        Ok(())
    }
}

struct Choice {
    field: usize,
    title: String,
    hint: String,
    options: Vec<(String, String)>,
    query: String,
    selected: usize,
}

impl Choice {
    fn matches(&self) -> Vec<&(String, String)> {
        let query = self.query.to_lowercase();
        self.options.iter().filter(|(label, _)| label.to_lowercase().contains(&query)).collect()
    }
}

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
    catalog: Catalog,
    choice: Option<Choice>,
}

impl MissionUi {
    pub fn new(cfg: &crate::config::Config, projects: &crate::store::Projects, sessions: &[crate::session::Session]) -> Self {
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
            catalog: Catalog::collect(cfg, projects, sessions),
            choice: None,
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
        if self.choice.is_some() {
            self.choose(key);
            return true;
        }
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
                        1 => {
                            m.path = self.input.clone();
                            if m.label == "Nuevo miembro" {
                                if let Some((name, _)) = self.catalog.projects.iter().find(|(_, path)| path == &m.path) {
                                    m.label = name.clone();
                                }
                            }
                        }
                        2 => {
                            if m.agent.backend != self.input { m.agent.model.clear(); }
                            m.agent.backend = self.input.clone();
                        }
                        _ => m.agent.model = self.input.clone(),
                    }
                }
                self.page = Page::TeamEdit(team);
            }
            Page::Start(_) => {
                if field == 0 && self.draft[0] != self.input { self.draft[1].clear(); }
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

    /// Abre búsqueda cerrada para proyecto, proveedor o modelo; nombres y objetivos siguen libres.
    /// Recibe el campo del formulario y su valor; no modifica el borrador hasta confirmar.
    fn begin_field(&mut self, field: usize, current: String) {
        let (kind, backend) = match &self.page {
            Page::TeamEdit(team) if field > 0 => ((field - 1) % 4, team.members.get((field - 1) / 4).map(|m| m.agent.backend.clone()).unwrap_or_default()),
            Page::Start(_) if field < 2 => (field + 2, self.draft[0].clone()),
            _ => (0, String::new()),
        };
        let (title, hint, options): (&str, &str, Vec<(String, String)>) = match kind {
            1 => ("ELEGIR PROYECTO", "Proyectos registrados. Si falta uno, regístralo desde F2.", self.catalog.projects.iter().map(|(name, path)| (format!("{name} · {path}"), path.clone())).collect()),
            2 => ("ELEGIR AGENTE", "Proveedores instalados según la configuración de la app.", self.catalog.agents.iter().map(|(name, _, _)| (name.clone(), name.clone())).collect()),
            3 => {
                let entry = self.catalog.agents.iter().find(|(name, _, _)| name == &backend);
                let hint = match entry {
                    Some((_, models, true)) if !models.is_empty() => "Modelos anunciados por el proveedor en las sesiones abiertas.",
                    Some((_, models, false)) if !models.is_empty() => "Modelos de la configuración local; disponibilidad en la cuenta sin verificar.",
                    Some(_) => "Sin catálogo. Abre una sesión de este agente y vuelve a Misiones para cargar sus modelos.",
                    None => "Selecciona primero un agente instalado.",
                };
                ("ELEGIR MODELO", hint, entry.map(|(_, models, _)| models.iter().map(|m| (m.clone(), m.clone())).collect()).unwrap_or_default())
            }
            _ => { self.input = current; self.field = Some(field); return; }
        };
        let selected = options.iter().position(|(_, value)| value == &current).unwrap_or(0);
        self.error = None;
        self.choice = Some(Choice { field, title: title.into(), hint: hint.into(), options, query: String::new(), selected });
    }

    /// Atiende el selector; Enter acepta solo una opción existente y Esc conserva el campo.
    fn choose(&mut self, key: KeyEvent) {
        let Some(choice) = self.choice.as_mut() else { return; };
        match key.code {
            KeyCode::Esc => { self.choice = None; }
            KeyCode::Up => choice.selected = choice.selected.saturating_sub(1),
            KeyCode::Down => choice.selected = (choice.selected + 1).min(choice.matches().len().saturating_sub(1)),
            KeyCode::Enter => {
                let value = choice.matches().get(choice.selected).map(|(_, value)| value.clone());
                if let Some(value) = value {
                    self.field = Some(choice.field);
                    self.input = value;
                    self.choice = None;
                    self.edit(key);
                }
            }
            _ => { edit_query(&mut choice.query, &key); choice.selected = 0; }
        }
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
                KeyCode::Char('s') => match self.catalog.validate_team(&team) {
                    Ok(()) => self.request("team_put", json!({"team":team})),
                    Err(error) => self.error = Some(error),
                },
                KeyCode::Enter => self.begin_field(self.selected, team_field(&team, self.selected)),
                _ => {}
            },
            Page::Start(team_id) => match key.code {
                KeyCode::Enter => self.begin_field(self.selected.min(2), self.draft.get(self.selected).cloned().unwrap_or_default()),
                KeyCode::Char('s') => {
                    let agent = Agent { backend: self.draft[0].clone(), model: self.draft[1].clone() };
                    if let Err(error) = self.catalog.validate_agent(&agent) { self.error = Some(error); return; }
                    let team = self.data.as_array().and_then(|teams| teams.iter().find(|t| t["id"].as_str() == Some(&team_id)))
                        .cloned().and_then(|t| serde_json::from_value::<Team>(t).ok());
                    let validation = team.as_ref().ok_or_else(|| "Vuelve a equipos y selecciona una misión.".to_string())
                        .and_then(|team| self.catalog.validate_team(team));
                    if let Err(error) = validation { self.error = Some(error); return; }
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
        if let Some(choice) = &self.choice {
            let rows: Vec<String> = choice.matches().iter().map(|(label, _)| label.clone()).collect();
            return ModalView {
                title: choice.title.clone(),
                selected: if rows.is_empty() { None } else { Some(choice.selected) },
                message: if rows.is_empty() { Some("No hay opciones que coincidan.".into()) } else { None },
                rows,
                input: Some((choice.query.clone(), choice.query.chars().count())),
                input_label: "buscar: ".into(),
                hint: "↑↓ elegir · Enter seleccionar · Esc cancelar".into(),
                help: Some(choice.hint.clone()),
                ..ModalView::default()
            };
        }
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
                "Enter elegir / editar · a añadir miembro · Supr quitar miembro · s guardar",
            ),
            Page::Start(_) => (
                "NUEVA MISIÓN",
                "Enter elegir / editar · s iniciar planificación · Esc volver",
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
        if let Some(choice) = self.choice.as_mut() {
            choice.query.push_str(text);
            choice.selected = 0;
            return;
        }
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
            catalog: Catalog::default(),
            choice: None,
        }
    }

    fn key(code: KeyCode) -> KeyEvent { KeyEvent::new(code, KeyModifiers::NONE) }

    fn form() -> MissionUi {
        let mut ui = offline(Page::TeamEdit(Team {
            id: "team".into(), name: "Equipo".into(), members: vec![new_member().unwrap()],
        }));
        ui.catalog = Catalog {
            projects: vec![("Centro ñ".into(), "/tmp".into()), ("Web".into(), "/".into())],
            agents: vec![("claude".into(), vec!["sonnet".into()], false), ("codex".into(), vec!["modelo-del-servidor".into()], true)],
        };
        ui
    }

    #[test]
    fn catalog_uses_existing_projects_installed_binaries_and_configured_models() {
        let mut cfg: crate::config::Config = toml::from_str("[codex]\nbin = '/no-existe/agent-team-test'\n[cursor]\nbin = '/no-existe/agent-team-test'\n").unwrap();
        cfg.claude.bin = std::env::current_exe().unwrap().to_string_lossy().into_owned();
        cfg.claude.model = "modelo-configurado".into();
        cfg.claude.model_cycle = vec!["modelo-configurado".into(), "".into()];
        let projects = crate::store::Projects { projects: vec![
            crate::store::Project { name: "Existe".into(), path: "/tmp".into(), last_used: 0 },
            crate::store::Project { name: "Eliminado".into(), path: "/no-existe/agent-team-test".into(), last_used: 0 },
        ] };
        let catalog = Catalog::collect(&cfg, &projects, &[]);
        assert_eq!(catalog.projects, vec![("Existe".into(), "/tmp".into())]);
        assert_eq!(catalog.agents, vec![("claude".into(), vec!["modelo-configurado".into()], false)]);
    }

    #[test]
    fn project_search_selects_real_path_and_names_member() {
        let mut ui = form();
        ui.selected = 2;
        ui.key(key(KeyCode::Enter));
        ui.paste("ñ");
        assert_eq!(ui.view().rows, vec!["Centro ñ · /tmp"]);
        ui.key(key(KeyCode::Enter));
        let Page::TeamEdit(team) = &ui.page else { panic!() };
        assert_eq!(team.members[0].path, "/tmp");
        assert_eq!(team.members[0].label, "Centro ñ");
        assert!(ui.field.is_none());
    }

    #[test]
    fn unmatched_text_cannot_be_committed_and_escape_preserves_value() {
        let mut ui = form();
        ui.selected = 3;
        ui.key(key(KeyCode::Enter));
        ui.paste("inventado");
        ui.key(key(KeyCode::Enter));
        assert!(ui.choice.is_some());
        assert!(ui.view().selected.is_none());
        ui.key(key(KeyCode::Esc));
        let Page::TeamEdit(team) = &ui.page else { panic!() };
        assert_eq!(team.members[0].agent.backend, "claude");
    }

    #[test]
    fn switching_provider_clears_model_and_scopes_choices() {
        let mut ui = form();
        if let Page::TeamEdit(team) = &mut ui.page { team.members[0].agent.model = "sonnet".into(); }
        ui.selected = 3;
        ui.key(key(KeyCode::Enter));
        ui.key(key(KeyCode::Down));
        ui.key(key(KeyCode::Enter));
        let Page::TeamEdit(team) = &ui.page else { panic!() };
        assert_eq!(team.members[0].agent.backend, "codex");
        assert!(team.members[0].agent.model.is_empty());
        ui.selected = 4;
        ui.key(key(KeyCode::Enter));
        assert_eq!(ui.view().rows, vec!["modelo-del-servidor"]);
        ui.key(key(KeyCode::Enter));
        let Page::TeamEdit(team) = &ui.page else { panic!() };
        assert_eq!(team.members[0].agent.model, "modelo-del-servidor");
    }

    #[test]
    fn coordinator_uses_same_selectors_and_invalid_start_sends_no_rpc() {
        let mut ui = form();
        ui.page = Page::Start("team".into());
        ui.draft = vec!["claude".into(), "sonnet".into(), "Objetivo".into()];
        ui.selected = 0;
        ui.key(key(KeyCode::Enter));
        ui.key(key(KeyCode::Down));
        ui.key(key(KeyCode::Enter));
        assert_eq!(ui.draft[0], "codex");
        assert!(ui.draft[1].is_empty());
        ui.key(key(KeyCode::Char('s')));
        assert!(ui.pending.is_none());
        assert!(ui.error.as_ref().unwrap().contains("modelo"));
    }

    #[test]
    fn invalid_saved_team_is_blocked_before_rpc() {
        let mut ui = form();
        ui.key(key(KeyCode::Char('s')));
        assert!(ui.pending.is_none());
        assert!(ui.error.as_ref().unwrap().contains("proyecto"));
        let Page::TeamEdit(team) = &mut ui.page else { panic!() };
        team.members[0].path = "/tmp".into();
        team.members[0].agent.model = "modelo-ajeno".into();
        ui.key(key(KeyCode::Char('s')));
        assert!(ui.pending.is_none());
        assert!(ui.error.as_ref().unwrap().contains("modelo"));
    }

    #[test]
    fn selector_renders_search_options_and_empty_guidance() {
        use ratatui::{Terminal, backend::TestBackend};
        let mut ui = form();
        ui.selected = 2;
        ui.key(key(KeyCode::Enter));
        let mut terminal = Terminal::new(TestBackend::new(100, 30)).unwrap();
        terminal.draw(|frame| { crate::ui::picker::draw(frame, &ui.view(), &crate::config::Theme::mono()); }).unwrap();
        let text: String = terminal.backend().buffer().content.iter().map(|c| c.symbol()).collect();
        assert!(text.contains("ELEGIR PROYECTO"));
        assert!(text.contains("Centro ñ"));
        assert!(text.contains("buscar:"));
        ui.paste("inexistente");
        assert!(ui.view().message.unwrap().contains("No hay opciones"));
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
