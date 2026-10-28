//! Ventanas modales de la app: teclas, clics y vista de cada una (proyectos, sesiones, planes,
//! docs, CONFIG, confirmaciones e historial del swarm).

use std::path::{Path, PathBuf};

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use super::{App, Modal, PAGE_STEP, ago};
use crate::backend::BackendKind;
use crate::docs::{DocFile, DocsModal, list_docs};
use crate::fuzzy;
use crate::input::{Editor, KeyOutcome, edit_query};
use crate::insights::short_path;
use crate::keys::Cmd;
use crate::pathpick::PathPicker;
use crate::plans::{PlansModal, list_all_plans, list_plans_for_cwd};
use crate::settings::{self, Field, SettingsAction, SettingsModal, Status};
use crate::store::{self, PreviousSession};
use crate::ui::picker::ModalView;

/// Pie de las listas con buscador que se abren con Enter (planes y docs).
const HINT_SEARCH_OPEN: &str = "escribe para buscar · ↑↓ elegir · Enter lo abre · Esc limpia/cierra";
/// Aviso del panel CONFIG cuando no hay dónde guardar.
const NO_CONFIG_PATH: &str = "no hay ruta de configuración (falta HOME): los cambios no se guardan";

impl App {
    pub(super) fn click_modal(&mut self, row: u16, col: u16) -> bool {
        let hit = self.modal_hits.iter().find(|(r, _)| col >= r.x && col < r.x + r.width && row == r.y).map(|(_, i)| *i);
        let Some(i) = hit else { return false };
        match &mut self.modal {
            Some(Modal::Projects { sel, .. } | Modal::Sessions { sel, .. } | Modal::Teams { sel, .. }) => {
                *sel = i;
                self.modal_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
                true
            }
            Some(Modal::Plans(PlansModal { sel, viewing: None, .. }) | Modal::Docs(DocsModal { sel, viewing: None, .. })) => {
                *sel = i;
                self.modal_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
                true
            }
            Some(Modal::AddPath(picker)) => {
                picker.sel = i;
                self.modal_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
                true
            }
            Some(Modal::Settings(m)) if m.editing.is_none() => {
                // Un clic elige otra fila: lo que esperaba confirmación era de la anterior.
                m.sel = i;
                m.confirm = None;
                self.modal_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
                true
            }
            _ => false,
        }
    }

    /// Proyectos que coinciden con la búsqueda, como índices en `projects.projects` (más recientes primero si no hay búsqueda).
    fn project_matches(&self, query: &str) -> Vec<usize> {
        let order = self.projects.sorted_by_recent();
        let texts: Vec<String> = order.iter().map(|i| format!("{} {}", self.projects.projects[*i].name, self.projects.projects[*i].path)).collect();
        fuzzy::filter(query, &texts).into_iter().map(|i| order[i]).collect()
    }

    pub(super) fn modal_key(&mut self, key: KeyEvent) {
        let Some(modal) = self.modal.take() else { return };
        self.modal = match modal {
            Modal::Projects { query, sel } => self.projects_key(key, query, sel),
            Modal::AddPath(picker) => self.add_path_key(key, picker),
            Modal::Github(form) => self.github_key(key, form),
            Modal::Rename { index, editor } => self.rename_project_key(key, index, editor),
            Modal::RenameSession { tab, editor } => self.rename_session_key(key, tab, editor),
            Modal::Sessions { project, items, query, sel } => self.sessions_key(key, project, items, query, sel),
            Modal::ConfirmClose => self.confirm_key(key),
            Modal::ConfirmQuit => self.confirm_quit_key(key),
            Modal::Plans(plans) => self.plans_key(key, plans),
            Modal::Docs(docs) => self.docs_key(key, docs),
            Modal::Swarm { scroll } => Self::scroll_key(key, scroll).map(|scroll| Modal::Swarm { scroll }),
            Modal::Worktrees { scroll } => self.worktrees_key(key, scroll),
            Modal::Settings(m) => self.settings_key(key, m),
            Modal::Teams { sel } => self.teams_key(key, sel),
        };
    }

    fn teams_key(&mut self, key: KeyEvent, sel: usize) -> Option<Modal> {
        let teams = &self.teams_catalog.teams;
        if teams.is_empty() {
            return None;
        }
        match key.code {
            KeyCode::Esc => None,
            KeyCode::Up => Some(Modal::Teams { sel: sel.saturating_sub(1) }),
            KeyCode::Down | KeyCode::Tab => Some(Modal::Teams { sel: (sel + 1).min(teams.len() - 1) }),
            KeyCode::Enter => {
                let id = teams[sel.min(teams.len() - 1)].id.clone();
                if let Err(e) = self.activate_team(&id) {
                    self.notice = Some(e);
                }
                None
            }
            _ => Some(Modal::Teams { sel }),
        }
    }

    /// Teclas de un visor de solo lectura (swarm, worktrees): desplazar o cerrar.
    ///
    /// @returns el desplazamiento nuevo, o `None` si se cierra.
    fn scroll_key(key: KeyEvent, scroll: u16) -> Option<u16> {
        Some(match key.code {
            KeyCode::Esc | KeyCode::Char('q') => return None,
            KeyCode::Up => scroll.saturating_sub(1),
            KeyCode::Down => scroll.saturating_add(1),
            KeyCode::PageUp => scroll.saturating_sub(PAGE_STEP as u16),
            KeyCode::PageDown => scroll.saturating_add(PAGE_STEP as u16),
            KeyCode::Home => 0,
            _ => scroll,
        })
    }

    /// Teclas del visor de worktrees: `r` relee al momento; el resto desplaza o cierra.
    fn worktrees_key(&mut self, key: KeyEvent, scroll: u16) -> Option<Modal> {
        if key.code == KeyCode::Char('r') {
            self.worktrees.refresh();
            return Some(Modal::Worktrees { scroll });
        }
        Self::scroll_key(key, scroll).map(|scroll| Modal::Worktrees { scroll })
    }

    /// Abre el panel CONFIG; sin ruta (falta HOME) avisa de que no se podrá guardar.
    pub(super) fn open_settings(&mut self) {
        let path = self.config_path.clone().unwrap_or_default();
        let mut m = SettingsModal::new(path, &self.cfg, &self.overrides);
        if self.config_path.is_none() {
            m.error = Some(NO_CONFIG_PATH.into());
        }
        self.modal = Some(Modal::Settings(m));
    }

    /// Guarda un cambio del panel, lo aplica en caliente y deja en el panel qué pasó.
    ///
    /// Un valor que quita protecciones pide un segundo Enter antes de guardarse. Si el guardado falla, el
    /// error queda a la vista y el editor sigue abierto con lo escrito.
    ///
    /// @param value valor nuevo, o `None` para volver al valor por defecto.
    fn apply_setting(&mut self, m: &mut SettingsModal, value: Option<toml::Value>) {
        let Some(field) = m.selected().cloned() else { return };
        if self.config_path.is_none() {
            m.error = Some(NO_CONFIG_PATH.into());
            return;
        }
        let request = (field.label(), value.clone());
        if m.confirm.as_ref() != Some(&request)
            && let Some(why) = settings::risk(&field, value.as_ref(), &self.cfg)
        {
            m.confirm = Some(request);
            m.status = Some(Status::Warn(format!("⚠ {why} · Enter otra vez para confirmar")));
            return;
        }
        m.confirm = None;
        match settings::save(&m.path, field.section, &field.key, value) {
            Ok(saved) => {
                self.reload_config(saved.cfg, saved.keys);
                self.config_stamp = super::config_stamp(&m.path);
                m.refresh(&self.cfg, &self.overrides);
                m.status = Some(saved_status(&field, &m.fields, saved.changed, &saved.notes));
            }
            Err(e) => {
                m.error = Some(e);
                m.status = None;
            }
        }
    }

    /// Teclas del panel CONFIG: el panel decide qué hacer y aquí solo se guarda o se cierra.
    fn settings_key(&mut self, key: KeyEvent, mut m: SettingsModal) -> Option<Modal> {
        match m.handle_key(&key, &self.cfg) {
            SettingsAction::Close => return None,
            SettingsAction::Apply(value) => self.apply_setting(&mut m, value),
            SettingsAction::None => {}
        }
        Some(Modal::Settings(m))
    }

    /// Abre el selector de planes guardados (Claude y Cursor).
    pub(super) fn open_plans(&mut self) {
        let cwd = self.sessions.get(self.active).map(|s| s.cwd.as_str());
        let items = cwd
            .map(std::path::Path::new)
            .map(list_plans_for_cwd)
            .unwrap_or_else(list_all_plans);
        let mut modal = PlansModal::new(items);
        if let Some(s) = self.sessions.get(self.active) {
            if let Some(text) = s.active_plan_text() {
                modal.view_text(text, s.active_plan_path().cloned());
            }
        }
        self.modal = Some(Modal::Plans(modal));
    }

    /// Abre el visor del plan enlazado a la pestaña activa (tras CreatePlan).
    pub(super) fn open_active_plan_viewer(&mut self) {
        let Some(s) = self.sessions.get(self.active) else { return };
        let Some(text) = s.active_plan_text() else { return };
        let cwd = std::path::Path::new(&s.cwd);
        let items = list_plans_for_cwd(cwd);
        let path = s.active_plan_path().cloned();
        let mut modal = PlansModal::new(items);
        modal.view_text(text, path);
        self.modal = Some(Modal::Plans(modal));
    }

    /// Acepta el plan del visor (implementar).
    fn accept_plan_from_modal(&mut self, path: Option<PathBuf>) -> bool {
        let Some(s) = self.sessions.get_mut(self.active).filter(|s| !s.exited) else {
            self.notice = Some("no hay una sesión abierta a la que pedírselo".into());
            return false;
        };
        if let Some(path) = path {
            s.implement_plan_at(&path, &self.cfg);
        } else {
            s.implement_active_plan(&self.cfg);
        }
        true
    }

    /// Rechaza el plan del visor.
    fn reject_plan_from_modal(&mut self) {
        if let Some(s) = self.sessions.get_mut(self.active) {
            s.reject_active_plan();
        }
    }

    fn plans_key(&mut self, key: KeyEvent, mut m: PlansModal) -> Option<Modal> {
        if m.viewing.is_some() {
            let path = m.viewing_path.clone();
            match key.code {
                KeyCode::Esc => {
                    m.close_view();
                    return Some(Modal::Plans(m));
                }
                KeyCode::Char('n') => {
                    self.reject_plan_from_modal();
                    return None;
                }
                KeyCode::Up => m.move_by(-1),
                KeyCode::Down => m.move_by(1),
                KeyCode::PageUp => m.move_by(-(PAGE_STEP as isize)),
                KeyCode::PageDown => m.move_by(PAGE_STEP as isize),
                KeyCode::Char('i') | KeyCode::Char('y') | KeyCode::Enter => {
                    if self.accept_plan_from_modal(path) {
                        return None;
                    }
                }
                KeyCode::Char('d') => {
                    if let Some(s) = self.sessions.get_mut(self.active) {
                        s.editor.set_text("Cambios al plan: ");
                    }
                    return None;
                }
                _ => {}
            }
            return Some(Modal::Plans(m));
        }
        match key.code {
            KeyCode::Esc if !m.query.is_empty() => {
                m.query.clear();
                m.sel = 0;
            }
            KeyCode::Esc => return None,
            KeyCode::Up => m.move_by(-1),
            KeyCode::Down | KeyCode::Tab => m.move_by(1),
            KeyCode::Enter => {
                if let Err(e) = m.open_selected() {
                    self.notice = Some(e);
                }
            }
            _ => {
                if edit_query(&mut m.query, &key) {
                    m.sel = 0;
                }
            }
        }
        Some(Modal::Plans(m))
    }

    /// Abre la documentación del proyecto de la pestaña activa.
    pub(super) fn open_docs(&mut self) {
        let Some(s) = self.sessions.get(self.active) else {
            self.notice = Some("abre una sesión de un proyecto para ver su documentación".into());
            return;
        };
        let items = list_docs(Path::new(&s.cwd));
        self.modal = Some(Modal::Docs(DocsModal::new(s.project.clone(), items)));
    }

    /// Teclas del selector y del visor de docs.
    fn docs_key(&mut self, key: KeyEvent, mut m: DocsModal) -> Option<Modal> {
        if m.viewing.is_some() {
            match key.code {
                KeyCode::Esc => m.viewing = None,
                KeyCode::Up => m.move_by(-1),
                KeyCode::Down => m.move_by(1),
                KeyCode::PageUp => m.move_by(-(PAGE_STEP as isize)),
                KeyCode::PageDown | KeyCode::Char(' ') => m.move_by(PAGE_STEP as isize),
                KeyCode::Home => m.move_by(-(u16::MAX as isize)),
                KeyCode::End => m.move_by(u16::MAX as isize),
                _ => {}
            }
            return Some(Modal::Docs(m));
        }
        match key.code {
            KeyCode::Esc if !m.query.is_empty() => {
                m.query.clear();
                m.sel = 0;
            }
            KeyCode::Esc => return None,
            KeyCode::Up => m.move_by(-1),
            KeyCode::Down | KeyCode::Tab => m.move_by(1),
            KeyCode::Enter => {
                if let Err(e) = m.open_selected() {
                    self.notice = Some(e);
                }
            }
            _ => {
                if edit_query(&mut m.query, &key) {
                    m.sel = 0;
                }
            }
        }
        Some(Modal::Docs(m))
    }


    fn projects_key(&mut self, key: KeyEvent, mut query: String, sel: usize) -> Option<Modal> {
        let matches = self.project_matches(&query);
        let rows = matches.len() + 2;
        let on_add = sel >= matches.len();
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        match key.code {
            KeyCode::Esc if !query.is_empty() => return Some(Modal::Projects { query: String::new(), sel: 0 }),
            KeyCode::Esc => return if self.sessions.is_empty() { Some(Modal::Projects { query, sel }) } else { None },
            KeyCode::Up => return Some(Modal::Projects { query, sel: sel.saturating_sub(1) }),
            KeyCode::Down | KeyCode::Tab => return Some(Modal::Projects { query, sel: (sel + 1).min(rows - 1) }),
            KeyCode::Char('a') if ctrl => return Some(self.add_path_modal()),
            KeyCode::Char('g') if ctrl => return Some(self.github_modal()),
            KeyCode::Delete if !on_add => {
                self.projects.remove(matches[sel]);
                self.save_projects();
                return Some(Modal::Projects { query, sel: sel.saturating_sub(1) });
            }
            KeyCode::Char('r') if ctrl && !on_add => {
                let mut editor = Editor::new();
                editor.set_text(&self.projects.projects[matches[sel]].name);
                return Some(Modal::Rename { index: matches[sel], editor });
            }
            KeyCode::Enter if sel > matches.len() => return Some(self.github_modal()),
            KeyCode::Enter if on_add => return Some(self.add_path_modal()),
            KeyCode::Enter => {
                let project = matches[sel];
                self.load_previous(project);
                return Some(Modal::Sessions { project, items: Vec::new(), query: String::new(), sel: 0 });
            }
            _ => {}
        }
        if edit_query(&mut query, &key) {
            return Some(Modal::Projects { query, sel: 0 });
        }
        Some(Modal::Projects { query, sel })
    }

    /// Selector de carpetas de «agregar proyecto», empezando en `~`.
    fn add_path_modal(&self) -> Modal {
        Modal::AddPath(PathPicker::new(self.home.as_deref().map(PathBuf::from)))
    }

    fn github_modal(&self) -> Modal {
        Modal::Github(crate::github::GithubImport::new(self.home.as_deref().map(PathBuf::from)))
    }

    /// Atiende edición, cancelación y reintento del registro; devuelve la ventana siguiente.
    fn github_key(&mut self, key: KeyEvent, mut form: crate::github::GithubImport) -> Option<Modal> {
        if key.code == KeyCode::Esc {
            if form.busy() {
                self.notice = Some("Clonación cancelada. Revisa la carpeta parcial antes de reutilizar el destino.".into());
            }
            return Some(Modal::start());
        }
        if form.completed.is_some() {
            if key.code == KeyCode::Enter { return Some(self.register_github(form)); }
        } else {
            form.key(key);
        }
        Some(Modal::Github(form))
    }

    /// Consulta Git sin esperar; devuelve si terminó y registra solo clones completos.
    pub(super) fn poll_github(&mut self) -> bool {
        let Some(Modal::Github(form)) = &mut self.modal else { return false };
        if !form.poll() { return false; }
        let Some(Modal::Github(form)) = self.modal.take() else { return false };
        self.modal = Some(if form.completed.is_some() { self.register_github(form) } else { Modal::Github(form) });
        true
    }

    /// Guarda el clon terminado antes de abrir sesiones. Si falla, devuelve el formulario
    /// con error y conserva la copia local para reintentar con Enter.
    fn register_github(&mut self, mut form: crate::github::GithubImport) -> Modal {
        let Some(path) = &form.completed else { return Modal::Github(form) };
        let mut projects = self.projects.clone();
        let result = projects.add(&path.to_string_lossy(), None).map(|_| ()).map_err(|e| e.to_string())
            .and_then(|()| {
                let dir = self.state_dir.as_deref().ok_or("No hay directorio de estado para guardar el proyecto.")?;
                projects.save(dir).map_err(|e| e.to_string())
            });
        if let Err(e) = result {
            form.error = Some(format!("Repositorio clonado, pero no se pudo registrar: {e}. Enter reintenta; Esc vuelve."));
            return Modal::Github(form);
        }
        self.projects = projects;
        let project = self.projects.projects.len() - 1;
        self.load_previous(project);
        self.notice = Some("Repositorio clonado y agregado a proyectos.".into());
        Modal::Sessions { project, items: Vec::new(), query: String::new(), sel: 0 }
    }

    /// Teclas del selector de carpetas: ↑↓ eligen, Tab/→/Enter sobre una carpeta entran en ella,
    /// Enter en la fila 0 agrega la ruta escrita y Retroceso con el filtro vacío sube un nivel.
    fn add_path_key(&mut self, key: KeyEvent, mut picker: PathPicker) -> Option<Modal> {
        let rows = picker.matches().len() + 1;
        match key.code {
            KeyCode::Esc => return Some(Modal::start()),
            KeyCode::Up => picker.sel = picker.sel.saturating_sub(1),
            KeyCode::Down => picker.sel = (picker.sel + 1).min(rows - 1),
            KeyCode::Enter if picker.sel == 0 => return self.add_project_from(picker),
            KeyCode::Enter | KeyCode::Tab => {
                if let Some(name) = picker.target() {
                    picker.enter(&name);
                }
            }
            KeyCode::Right if picker.cursor_at_end() && picker.target().is_some() => {
                let name = picker.target().unwrap_or_default();
                picker.enter(&name);
            }
            KeyCode::Backspace if picker.cursor_at_end() && picker.up() => {}
            _ => picker.edit_key(key),
        }
        Some(Modal::AddPath(picker))
    }

    /// Registra la ruta escrita como proyecto y abre sus sesiones; si falla, deja el error en el selector.
    fn add_project_from(&mut self, mut picker: PathPicker) -> Option<Modal> {
        match self.projects.add(&picker.text(), None) {
            Ok(_) => {
                self.save_projects();
                let project = self.projects.projects.len() - 1;
                self.load_previous(project);
                Some(Modal::Sessions { project, items: Vec::new(), query: String::new(), sel: 0 })
            }
            Err(e) => {
                picker.error = Some(e.to_string());
                Some(Modal::AddPath(picker))
            }
        }
    }

    fn rename_project_key(&mut self, key: KeyEvent, index: usize, mut editor: Editor) -> Option<Modal> {
        if key.code == KeyCode::Esc {
            return Some(Modal::start());
        }
        match editor.handle_key(key) {
            KeyOutcome::Submit(name) => {
                self.projects.rename(index, &name);
                self.save_projects();
                Some(Modal::start())
            }
            _ => Some(Modal::Rename { index, editor }),
        }
    }

    fn rename_session_key(&mut self, key: KeyEvent, tab: usize, mut editor: Editor) -> Option<Modal> {
        if key.code == KeyCode::Esc {
            return None;
        }
        match editor.handle_key(key) {
            KeyOutcome::Submit(name) => {
                let name = name.trim();
                if !name.is_empty() && self.sessions.get(tab).is_some() {
                    self.sessions[tab].name = name.to_string();
                    self.save();
                }
                None
            }
            _ => Some(Modal::RenameSession { tab, editor }),
        }
    }

    /// Sesiones anteriores que coinciden con la búsqueda, como índices en `items`.
    fn session_matches(items: &[PreviousSession], query: &str) -> Vec<usize> {
        let titles: Vec<&str> = items.iter().map(|p| p.title.as_str()).collect();
        fuzzy::filter(query, &titles)
    }

    fn sessions_key(&mut self, key: KeyEvent, project: usize, items: Vec<PreviousSession>, mut query: String, sel: usize) -> Option<Modal> {
        let matches = Self::session_matches(&items, &query);
        let new_rows = BackendKind::ALL.len();
        let rows = matches.len() + new_rows;
        match key.code {
            KeyCode::Esc if !query.is_empty() => return Some(Modal::Sessions { project, items, query: String::new(), sel: 0 }),
            KeyCode::Esc => return Some(Modal::start()),
            KeyCode::Up => return Some(Modal::Sessions { project, items, query, sel: sel.saturating_sub(1) }),
            KeyCode::Down | KeyCode::Tab => return Some(Modal::Sessions { project, items, query, sel: (sel + 1).min(rows - 1) }),
            KeyCode::Enter => {
                match BackendKind::ALL.get(sel) {
                    Some(&kind) => self.open_project_with(project, kind, None),
                    None => self.open_project(project, Some(items[matches[sel - new_rows]].clone())),
                }
                return self.modal.take();
            }
            _ => {}
        }
        if edit_query(&mut query, &key) {
            return Some(Modal::Sessions { project, items, query, sel: 0 });
        }
        Some(Modal::Sessions { project, items, query, sel })
    }

    fn confirm_key(&mut self, key: KeyEvent) -> Option<Modal> {
        match key.code {
            KeyCode::Char('y') | KeyCode::Enter => {
                self.close_active();
                self.modal.take()
            }
            KeyCode::Char('n') | KeyCode::Esc => None,
            _ => Some(Modal::ConfirmClose),
        }
    }

    fn confirm_quit_key(&mut self, key: KeyEvent) -> Option<Modal> {
        match key.code {
            KeyCode::Char('y') | KeyCode::Enter => {
                self.quit = true;
                None
            }
            KeyCode::Char('n') | KeyCode::Esc => None,
            _ => Some(Modal::ConfirmQuit),
        }
    }

    pub(super) fn modal_view(&self) -> Option<ModalView> {
        let now = store::now_secs();
        if matches!(&self.modal, Some(Modal::Plans(PlansModal { viewing: Some(_), .. }) | Modal::Docs(DocsModal { viewing: Some(_), .. }))) {
            return None;
        }
        Some(match self.modal.as_ref()? {
            Modal::Github(form) => form.view(),
            Modal::Projects { query, sel } => {
                let matches = self.project_matches(query);
                let mut rows: Vec<String> = matches.iter().map(|i| format!("{}  ·  {}", self.projects.projects[*i].name, short_path(&self.projects.projects[*i].path, self.home.as_deref()))).collect();
                rows.push("＋ agregar proyecto".to_string());
                rows.push("＋ clonar desde GitHub".to_string());
                let message = if self.projects.projects.is_empty() {
                    Some("Aún no hay proyectos: agrega una carpeta o clona un repositorio de GitHub.".to_string())
                } else if matches.is_empty() {
                    Some(format!("Ningún proyecto coincide con «{query}»."))
                } else {
                    None
                };
                ModalView {
                    title: format!("PROYECTOS {}/{}", matches.len(), self.projects.projects.len()),
                    rows,
                    selected: Some(*sel),
                    input_label: "buscar: ".into(),
                    input: Some((query.clone(), query.chars().count())),
                    hint: "escribe para buscar · ↑↓ elegir · Enter abre · Supr quita · Ctrl+R renombra · Ctrl+A agrega · Ctrl+G clona · Esc vuelve".into(),
                    message,
                    ..ModalView::default()
                }
            }
            Modal::AddPath(picker) => {
                let text = picker.text();
                let mut rows = vec![format!("✓ abrir esta carpeta · {text}")];
                rows.extend(picker.matches().into_iter().map(|name| format!("  {name}/")));
                ModalView {
                    title: format!("AGREGAR PROYECTO · {}", picker.base_text()),
                    rows,
                    selected: Some(picker.sel),
                    input_label: "ruta: ".into(),
                    input: Some((text, picker.editor.cursor().1)),
                    error: picker.error.clone(),
                    hint: "escribe para filtrar o pega una ruta · ↑↓ elegir · Tab/→ entra · ⌫ sube · Enter abre · Esc vuelve".into(),
                    ..ModalView::default()
                }
            }
            Modal::Rename { editor, .. } => ModalView { title: "RENOMBRAR PROYECTO".into(), input_label: "nombre: ".into(), input: Some((editor.text(), editor.cursor().1)), hint: "Enter guarda · Esc vuelve".into(), ..ModalView::default() },
            Modal::RenameSession { editor, .. } => ModalView { title: "RENOMBRAR SESIÓN".into(), input_label: "nombre: ".into(), input: Some((editor.text(), editor.cursor().1)), hint: "Enter guarda · Esc cancela".into(), ..ModalView::default() },
            Modal::Sessions { project, items, query, sel } => {
                let name = self.projects.projects.get(*project).map(|p| p.name.clone()).unwrap_or_default();
                let mut rows: Vec<String> = BackendKind::ALL.iter().map(|k| format!("＋ {}  nueva sesión · {}", k.glyph(), k.label())).collect();
                rows.extend(Self::session_matches(items, query).into_iter().map(|i| {
                    let p = &items[i];
                    format!("[{}] {}  ·  {}  ·  {}", p.source, p.title, ago(now, p.modified), p.session_id.chars().take(8).collect::<String>())
                }));
                ModalView {
                    title: format!("SESIONES · {name}"),
                    rows,
                    selected: Some(*sel),
                    input_label: "buscar: ".into(),
                    input: Some((query.clone(), query.chars().count())),
                    hint: "escribe para buscar · ↑↓ elegir · Enter abre (retoma si eliges una anterior) · Esc limpia/vuelve".into(),
                    message: (self.previous_task.is_some() && self.previous_for == Some(*project)).then(|| "cargando sesiones anteriores…".to_string()),
                    ..ModalView::default()
                }
            }
            Modal::Teams { sel } => {
                let rows: Vec<String> = self.teams_catalog.teams.iter().map(|t| format!("{}  ·  {} miembros  ·  id={}", t.name, t.members.len(), t.id)).collect();
                ModalView {
                    title: "EQUIPOS".into(),
                    rows,
                    selected: Some(*sel),
                    hint: "↑↓ elegir · Enter activa (abre pestañas) · Esc cierra".into(),
                    message: self.active_team_id.as_ref().map(|id| format!("activo: {id}")),
                    ..ModalView::default()
                }
            }
            Modal::ConfirmClose => ModalView { title: "CERRAR SESIÓN".into(), message: Some("La sesión está trabajando. ¿Cerrarla igualmente?".into()), hint: "y sí · n no".into(), ..ModalView::default() },
            Modal::ConfirmQuit => {
                let busy = self.sessions.iter().filter(|s| s.is_busy()).map(|s| s.name.as_str()).collect::<Vec<_>>().join(", ");
                ModalView {
                    title: "SALIR".into(),
                    message: Some(format!("Hay turnos en marcha ({busy}): se cortan al salir. Las conversaciones quedan guardadas y se retoman al volver.")),
                    hint: format!("y o {} sale · n/Esc sigue", self.keys.label(Cmd::Quit)),
                    ..ModalView::default()
                }
            }
            Modal::Plans(m) => ModalView {
                title: format!("PLANES GUARDADOS · {}", m.items.len()),
                rows: m.matches().into_iter().map(|i| {
                    let p = &m.items[i];
                    format!("{}  ·  {}  ·  {}", p.title, p.source.label(), ago(now, p.modified))
                }).collect(),
                selected: Some(m.sel),
                input_label: "buscar: ".into(),
                input: Some((m.query.clone(), m.query.chars().count())),
                message: m.items.is_empty().then(|| "Aún no hay planes: se crean en modo plan (CreatePlan o F8).".to_string()),
                hint: HINT_SEARCH_OPEN.into(),
                ..ModalView::default()
            },
            Modal::Docs(m) => ModalView {
                title: format!("DOCS · {} · {}", m.project, m.items.len()),
                rows: m.matches().into_iter().map(|i| Self::doc_row(&m.items[i])).collect(),
                selected: Some(m.sel),
                input_label: "buscar: ".into(),
                input: Some((m.query.clone(), m.query.chars().count())),
                message: m.items.is_empty().then(|| "Este proyecto no tiene README ni docs/. Pídele a Claude /normalizar-docs para crearlos.".to_string()),
                hint: HINT_SEARCH_OPEN.into(),
                ..ModalView::default()
            },
            Modal::Swarm { .. } | Modal::Worktrees { .. } => return None,
            Modal::Settings(m) => m.view(),
        })
    }

    /// Fila de un doc en la lista: carpeta, título y descripción si la tiene.
    fn doc_row(d: &DocFile) -> String {
        let group = if d.group.is_empty() { String::new() } else { format!("{}/ ", d.group) };
        if d.description.is_empty() { format!("{group}{}", d.title) } else { format!("{group}{}  ·  {}", d.title, d.description) }
    }
}

/// Estado del panel tras guardar: el valor que quedó, cuándo tiene efecto y los ajustes hechos de paso.
fn saved_status(field: &Field, fields: &[Field], changed: bool, notes: &[String]) -> Status {
    let now = fields.iter().find(|f| f.section == field.section && f.key == field.key).map(Field::shown).unwrap_or_default();
    if !changed {
        return Status::Info(format!("sin cambios: {} ya vale {now}", field.label()));
    }
    let mut parts = vec![format!("✓ {} = {now} · guardado · {}", field.label(), field.apply().label())];
    if let Some(flag) = field.forced {
        parts.push(format!("{flag} lo fuerza en esta ejecución"));
    }
    if field.section == "theme" && std::env::var_os("NO_COLOR").is_some() {
        parts.push("NO_COLOR activo: los colores no se ven".into());
    }
    parts.extend(notes.iter().cloned());
    Status::Ok(parts.join(" · "))
}
