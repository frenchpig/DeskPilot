//! Ventanas modales de la app: teclas, clics y vista de cada una (proyectos, sesiones, planes,
//! docs, CONFIG, confirmaciones e historial del swarm).

use std::path::{Path, PathBuf};

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use super::{App, IMPLEMENT_PLAN_TEXT, Modal, PAGE_STEP, ago};
use crate::backend::BackendKind;
use crate::config::Theme;
use crate::docs::{DocFile, DocsModal, list_docs};
use crate::fuzzy;
use crate::input::{Editor, KeyOutcome};
use crate::insights::short_path;
use crate::keys::Cmd;
use crate::pathpick::PathPicker;
use crate::plans::{PlansModal, list_plans, plans_dir};
use crate::settings::{self, SettingsModal};
use crate::store::{self, PreviousSession};
use crate::ui::picker::ModalView;

impl App {
    pub(super) fn click_modal(&mut self, row: u16, col: u16) -> bool {
        let hit = self.modal_hits.iter().find(|(r, _)| col >= r.x && col < r.x + r.width && row == r.y).map(|(_, i)| *i);
        let Some(i) = hit else { return false };
        match &mut self.modal {
            Some(Modal::Projects { sel, .. } | Modal::Sessions { sel, .. }) => {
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
                m.sel = i;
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
            Modal::Rename { index, editor } => self.rename_key(key, index, editor),
            Modal::Sessions { project, items, query, sel } => self.sessions_key(key, project, items, query, sel),
            Modal::ConfirmClose => self.confirm_key(key),
            Modal::ConfirmQuit => self.confirm_quit_key(key),
            Modal::Plans(plans) => self.plans_key(key, plans),
            Modal::Docs(docs) => self.docs_key(key, docs),
            Modal::Swarm { scroll } => Self::swarm_key(key, scroll),
            Modal::Settings(m) => self.settings_key(key, m),
        };
    }

    /// Teclas del historial del swarm: desplazar o cerrar.
    fn swarm_key(key: KeyEvent, scroll: u16) -> Option<Modal> {
        let scroll = match key.code {
            KeyCode::Esc | KeyCode::Char('q') => return None,
            KeyCode::Up => scroll.saturating_sub(1),
            KeyCode::Down => scroll.saturating_add(1),
            KeyCode::PageUp => scroll.saturating_sub(PAGE_STEP as u16),
            KeyCode::PageDown => scroll.saturating_add(PAGE_STEP as u16),
            KeyCode::Home => 0,
            _ => scroll,
        };
        Some(Modal::Swarm { scroll })
    }

    /// Abre el panel CONFIG.
    pub(super) fn open_settings(&mut self) {
        let path = self.config_path.clone().unwrap_or_default();
        self.modal = Some(Modal::Settings(SettingsModal::new(path, &self.cfg)));
    }

    /// Guarda un cambio del panel y, si es válido, lo aplica en caliente (colores, atajos, interfaz y panel;
    /// lo de los agentes vale para las sesiones nuevas).
    ///
    /// @param value valor nuevo, o `None` para volver al valor por defecto.
    fn apply_setting(&mut self, m: &mut SettingsModal, value: Option<toml::Value>) {
        let Some(field) = m.selected().cloned() else { return };
        if self.config_path.is_none() {
            m.error = Some("no hay ruta de configuración (falta HOME)".into());
            return;
        }
        match settings::save(&m.path, field.section, &field.key, value) {
            Ok(cfg) => {
                let keys = cfg.keymap();
                if std::env::var_os("NO_COLOR").is_none() {
                    self.theme = Theme::from_cfg(&cfg.theme);
                }
                if let Ok(keys) = keys {
                    self.keys = keys;
                }
                self.cfg = cfg;
                m.refresh(&self.cfg);
            }
            Err(e) => m.error = Some(e),
        }
    }

    /// Teclas del panel CONFIG: buscar, moverse, rotar o editar, y restaurar con Supr.
    fn settings_key(&mut self, key: KeyEvent, mut m: SettingsModal) -> Option<Modal> {
        if let Some(mut editor) = m.editing.take() {
            match key.code {
                KeyCode::Esc => m.error = None,
                KeyCode::Enter => {
                    let kind = m.selected().map(|f| f.kind.clone());
                    match kind.map(|k| settings::parse_value(&k, &editor.text())) {
                        Some(Ok(value)) => self.apply_setting(&mut m, Some(value)),
                        Some(Err(e)) => {
                            m.error = Some(e);
                            m.editing = Some(editor);
                        }
                        None => {}
                    }
                }
                _ => {
                    editor.handle_key(key);
                    m.editing = Some(editor);
                }
            }
            return Some(Modal::Settings(m));
        }
        m.error = None;
        match key.code {
            KeyCode::Esc if !m.query.is_empty() => {
                m.query.clear();
                m.sel = 0;
            }
            KeyCode::Esc => return None,
            KeyCode::Up => m.move_by(-1),
            KeyCode::Down | KeyCode::Tab => m.move_by(1),
            KeyCode::PageUp => m.move_by(-(PAGE_STEP as isize)),
            KeyCode::PageDown => m.move_by(PAGE_STEP as isize),
            KeyCode::Left | KeyCode::Right | KeyCode::Enter => {
                let forward = key.code != KeyCode::Left;
                match m.selected().map(|f| settings::step(f, forward)) {
                    Some(Some(value)) => self.apply_setting(&mut m, Some(value)),
                    Some(None) if key.code == KeyCode::Enter => m.start_edit(),
                    _ => {}
                }
            }
            KeyCode::Delete => self.apply_setting(&mut m, None),
            _ => {
                if Self::edit_query(&mut m.query, &key) {
                    m.sel = 0;
                }
            }
        }
        Some(Modal::Settings(m))
    }

    /// Abre el selector de planes guardados.
    pub(super) fn open_plans(&mut self) {
        let items = store::claude_home().map(|h| list_plans(&plans_dir(&h))).unwrap_or_default();
        self.modal = Some(Modal::Plans(PlansModal::new(items)));
    }

    /// Teclas del selector y del visor de planes.
    fn plans_key(&mut self, key: KeyEvent, mut m: PlansModal) -> Option<Modal> {
        if m.viewing.is_some() {
            match key.code {
                KeyCode::Esc => m.viewing = None,
                KeyCode::Up => m.move_by(-1),
                KeyCode::Down => m.move_by(1),
                KeyCode::PageUp => m.move_by(-(PAGE_STEP as isize)),
                KeyCode::PageDown => m.move_by(PAGE_STEP as isize),
                KeyCode::Char('i') => {
                    let path = m.selected().map(|p| p.path.display().to_string()).unwrap_or_default();
                    if let Some(s) = self.sessions.get_mut(self.active).filter(|s| !s.exited) {
                        s.send(&format!("{IMPLEMENT_PLAN_TEXT} {path}"));
                        return None;
                    }
                    self.notice = Some("no hay una sesión abierta a la que pedírselo".into());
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
                if Self::edit_query(&mut m.query, &key) {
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
                if Self::edit_query(&mut m.query, &key) {
                    m.sel = 0;
                }
            }
        }
        Some(Modal::Docs(m))
    }

    /// Edita la búsqueda con una tecla; devuelve true si la tecla cambió el texto.
    fn edit_query(query: &mut String, key: &KeyEvent) -> bool {
        match key.code {
            KeyCode::Char(c) if !key.modifiers.intersects(KeyModifiers::CONTROL | KeyModifiers::ALT) => {
                query.push(c);
                true
            }
            KeyCode::Backspace => query.pop().is_some(),
            _ => false,
        }
    }

    fn projects_key(&mut self, key: KeyEvent, mut query: String, sel: usize) -> Option<Modal> {
        let matches = self.project_matches(&query);
        let rows = matches.len() + 1;
        let on_add = sel >= matches.len();
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        match key.code {
            KeyCode::Esc if !query.is_empty() => return Some(Modal::Projects { query: String::new(), sel: 0 }),
            KeyCode::Esc => return if self.sessions.is_empty() { Some(Modal::Projects { query, sel }) } else { None },
            KeyCode::Up => return Some(Modal::Projects { query, sel: sel.saturating_sub(1) }),
            KeyCode::Down | KeyCode::Tab => return Some(Modal::Projects { query, sel: (sel + 1).min(rows - 1) }),
            KeyCode::Char('a') if ctrl => return Some(self.add_path_modal()),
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
            KeyCode::Enter if on_add => return Some(self.add_path_modal()),
            KeyCode::Enter => {
                let project = matches[sel];
                self.load_previous(project);
                return Some(Modal::Sessions { project, items: Vec::new(), query: String::new(), sel: 0 });
            }
            _ => {}
        }
        if Self::edit_query(&mut query, &key) {
            return Some(Modal::Projects { query, sel: 0 });
        }
        Some(Modal::Projects { query, sel })
    }

    /// Selector de carpetas de «agregar proyecto», empezando en `~`.
    fn add_path_modal(&self) -> Modal {
        Modal::AddPath(PathPicker::new(self.home.as_deref().map(PathBuf::from)))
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

    fn rename_key(&mut self, key: KeyEvent, index: usize, mut editor: Editor) -> Option<Modal> {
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
        if Self::edit_query(&mut query, &key) {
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
            Modal::Projects { query, sel } => {
                let matches = self.project_matches(query);
                let mut rows: Vec<String> = matches.iter().map(|i| format!("{}  ·  {}", self.projects.projects[*i].name, short_path(&self.projects.projects[*i].path, self.home.as_deref()))).collect();
                rows.push("＋ agregar proyecto".to_string());
                let message = if self.projects.projects.is_empty() {
                    Some("Aún no hay proyectos: agrega uno con la ruta de su carpeta.".to_string())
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
                    hint: "escribe para buscar · ↑↓ elegir · Enter abre · Supr quita de la lista · Ctrl+R renombra · Ctrl+A agrega · Esc limpia/cierra".into(),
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
            Modal::Rename { editor, .. } => ModalView { title: "RENOMBRAR".into(), input_label: "nombre: ".into(), input: Some((editor.text(), editor.cursor().1)), hint: "Enter guarda · Esc vuelve".into(), ..ModalView::default() },
            Modal::Sessions { project, items, query, sel } => {
                let name = self.projects.projects.get(*project).map(|p| p.name.clone()).unwrap_or_default();
                let mut rows: Vec<String> = BackendKind::ALL.iter().map(|k| format!("＋ nueva sesión · {}", k.label())).collect();
                rows.extend(Self::session_matches(items, query).into_iter().map(|i| {
                    let p = &items[i];
                    format!("{}  ·  {}  ·  {}", p.title, ago(now, p.modified), p.session_id.chars().take(8).collect::<String>())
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
                rows: m.matches().into_iter().map(|i| format!("{}  ·  {}", m.items[i].title, ago(now, m.items[i].modified))).collect(),
                selected: Some(m.sel),
                input_label: "buscar: ".into(),
                input: Some((m.query.clone(), m.query.chars().count())),
                message: m.items.is_empty().then(|| "Aún no hay planes: se guardan cuando Claude trabaja en modo plan.".to_string()),
                hint: "escribe para buscar · ↑↓ elegir · Enter lo abre · Esc limpia/cierra".into(),
                ..ModalView::default()
            },
            Modal::Docs(m) => ModalView {
                title: format!("DOCS · {} · {}", m.project, m.items.len()),
                rows: m.matches().into_iter().map(|i| Self::doc_row(&m.items[i])).collect(),
                selected: Some(m.sel),
                input_label: "buscar: ".into(),
                input: Some((m.query.clone(), m.query.chars().count())),
                message: m.items.is_empty().then(|| "Este proyecto no tiene README ni docs/. Pídele a Claude /normalizar-docs para crearlos.".to_string()),
                hint: "escribe para buscar · ↑↓ elegir · Enter lo abre · Esc limpia/cierra".into(),
                ..ModalView::default()
            },
            Modal::Swarm { .. } => return None,
            Modal::Settings(m) => Self::settings_view(m),
        })
    }

    /// Fila de un doc en la lista: carpeta, título y descripción si la tiene.
    fn doc_row(d: &DocFile) -> String {
        let group = if d.group.is_empty() { String::new() } else { format!("{}/ ", d.group) };
        if d.description.is_empty() { format!("{group}{}", d.title) } else { format!("{group}{}  ·  {}", d.title, d.description) }
    }

    /// Vista del panel CONFIG:buscador (o editor de la opción), filas, ayuda de la opción y dónde se guarda.
    fn settings_view(m: &SettingsModal) -> ModalView {
        let field = m.selected();
        let (input_label, input, hint) = match (&m.editing, field) {
            (Some(editor), Some(f)) => (format!("{}.{} = ", f.section, f.key), Some((editor.text(), editor.cursor().1)), "Enter guarda · Esc cancela · listas separadas por comas"),
            _ => ("buscar: ".to_string(), Some((m.query.clone(), m.query.chars().count())), "escribe para buscar · ↑↓ elegir · Enter edita · ←→ opciones · Supr por defecto · Esc cierra"),
        };
        let help = field.map(|f| {
            let applies = if matches!(f.section, "claude" | "codex" | "cursor") { "se aplica a las sesiones nuevas" } else { "se aplica al momento" };
            match f.help() {
                Some(h) => format!("{h} · {applies}"),
                None => applies.to_string(),
            }
        });
        ModalView {
            title: format!("CONFIG · {}", m.path.display()),
            rows: m.rows(),
            selected: Some(m.sel),
            input_label,
            input,
            error: m.error.clone(),
            message: help,
            hint: hint.into(),
        }
    }
}
