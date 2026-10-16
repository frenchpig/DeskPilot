//! Aplicación: pestañas de sesiones, selector de proyectos, atajos y ratón.

use std::path::PathBuf;
use std::time::Instant;

use crossterm::event::{KeyCode, KeyEvent, KeyEventKind, KeyModifiers, MouseButton, MouseEvent, MouseEventKind};
use ratatui::Frame;
use ratatui::layout::Rect;

use crate::config::{Config, Theme};
use crate::ask::Row as AskRow;
use crate::input::{Editor, KeyOutcome};
use crate::insights::short_path;
use crate::model::State;
use crate::session::Session;
use crate::store::{self, PreviousSession, Projects, SavedSession, SavedSessions};
use crate::ui::picker::{self, ModalView};
use crate::ui::{self, Action, Screen, SessionUi, TabHit};
use crate::workflows::WorkflowRun;

const PREVIOUS_LIMIT: usize = 30;
const WHEEL_STEP: usize = 3;
const PAGE_STEP: usize = 8;
const FOOTER: &str = "Enter envía · Alt+Enter salto · Ctrl+N nueva · Ctrl+W cierra · Alt+←/→ pestañas · Ctrl+T chat · Ctrl+C interrumpe · Ctrl+Q sale";

/// Ventana modal abierta.
pub enum Modal {
    Projects { sel: usize },
    AddPath { editor: Editor, error: Option<String> },
    Rename { index: usize, editor: Editor },
    Sessions { project: usize, items: Vec<PreviousSession>, sel: usize },
    ConfirmClose,
}

/// La aplicación completa.
pub struct App {
    pub cfg: Config,
    pub theme: Theme,
    pub sessions: Vec<Session>,
    pub active: usize,
    pub modal: Option<Modal>,
    pub quit: bool,
    pub notice: Option<String>,
    projects: Projects,
    state_dir: Option<PathBuf>,
    tab_hits: Vec<TabHit>,
    modal_hits: Vec<(Rect, usize)>,
    ask_hits: Vec<(Rect, usize)>,
    home: Option<String>,
    empty_state: State,
    empty_editor: Editor,
    empty_ui: SessionUi,
}

/// Antigüedad legible: `hace 5 min`, `hace 3 h`, `hace 2 d`.
pub fn ago(now: u64, then: u64) -> String {
    let secs = now.saturating_sub(then);
    match secs {
        0..=59 => "hace un momento".to_string(),
        60..=3599 => format!("hace {} min", secs / 60),
        3600..=86_399 => format!("hace {} h", secs / 3600),
        _ => format!("hace {} d", secs / 86_400),
    }
}

impl App {
    /// Crea la app y carga la lista de proyectos.
    ///
    /// @param cfg configuración.
    /// @param theme colores.
    /// @param state_dir directorio de estado (proyectos y sesiones guardadas); None desactiva la persistencia.
    pub fn new(cfg: Config, theme: Theme, state_dir: Option<PathBuf>) -> App {
        let mut notice = None;
        let projects = match &state_dir {
            Some(dir) => Projects::load(dir).unwrap_or_else(|e| {
                notice = Some(e.to_string());
                Projects::default()
            }),
            None => Projects::default(),
        };
        let mode = ui::ChatMode::parse(&cfg.ui.chat_mode);
        App {
            cfg,
            theme,
            sessions: Vec::new(),
            active: 0,
            modal: None,
            quit: false,
            notice,
            projects,
            state_dir,
            tab_hits: Vec::new(),
            modal_hits: Vec::new(),
            ask_hits: Vec::new(),
            home: std::env::var("HOME").ok(),
            empty_state: State::default(),
            empty_editor: Editor::new(),
            empty_ui: SessionUi::new(mode),
        }
    }

    /// Reabre las sesiones guardadas; las que fallan se saltan con un aviso. Si no hay ninguna abre el selector.
    pub fn restore(&mut self) {
        let saved = self.state_dir.as_ref().and_then(|d| SavedSessions::load(d).ok()).unwrap_or_default();
        let mut failures = Vec::new();
        for s in &saved.sessions {
            if let Err(e) = self.open_in(&s.project, &s.name, &s.cwd, s.session_id.clone()) {
                failures.push(format!("{}: {e}", s.name));
            }
        }
        if !failures.is_empty() {
            self.notice = Some(failures.join(" | "));
        }
        self.active = saved.active.min(self.sessions.len().saturating_sub(1));
        if self.sessions.is_empty() {
            self.modal = Some(Modal::Projects { sel: 0 });
        }
    }

    /// Guarda las sesiones abiertas para restaurarlas la próxima vez.
    pub fn save(&mut self) {
        let Some(dir) = &self.state_dir else { return };
        let sessions = self.sessions.iter().map(|s| SavedSession { name: s.name.clone(), cwd: s.cwd.clone(), session_id: s.claude_id(), project: s.project.clone() }).collect();
        if let Err(e) = (SavedSessions { active: self.active, sessions }).save(dir) {
            self.notice = Some(e.to_string());
        }
    }

    fn save_projects(&mut self) {
        if let Some(dir) = &self.state_dir
            && let Err(e) = self.projects.save(dir)
        {
            self.notice = Some(e.to_string());
        }
    }

    /// Abre una sesión en la ruta dada.
    fn open_in(&mut self, project: &str, name: &str, cwd: &str, resume: Option<String>) -> Result<(), String> {
        if self.sessions.len() >= self.cfg.claude.max_sessions {
            return Err(format!("límite de {} sesiones abiertas", self.cfg.claude.max_sessions));
        }
        let session = Session::spawn(&self.cfg, name, project, cwd, resume)?;
        self.sessions.push(session);
        self.active = self.sessions.len() - 1;
        Ok(())
    }

    /// Abre una sesión en un proyecto de la lista (nueva o retomando una anterior).
    fn open_project(&mut self, project: usize, resume: Option<PreviousSession>) {
        let Some(p) = self.projects.projects.get(project).cloned() else { return };
        let n = self.sessions.iter().filter(|s| s.cwd == p.path).count() + 1;
        let name = match &resume {
            Some(prev) => prev.title.chars().take(24).collect(),
            None => format!("sesión {n}"),
        };
        match self.open_in(&p.name, &name, &p.path, resume.map(|r| r.session_id)) {
            Ok(()) => {
                self.projects.touch(project, store::now_secs());
                self.save_projects();
                self.modal = None;
            }
            Err(e) => self.notice = Some(e),
        }
    }

    /// Cierra la pestaña activa.
    fn close_active(&mut self) {
        if self.sessions.is_empty() {
            return;
        }
        self.sessions.remove(self.active);
        self.active = self.active.min(self.sessions.len().saturating_sub(1));
        if self.sessions.is_empty() {
            self.modal = Some(Modal::Projects { sel: 0 });
        }
    }

    /// Procesa lo que llegó de todos los hijos y avanza relojes; true si hay que redibujar.
    pub fn tick(&mut self, animate: bool) -> bool {
        let now = Instant::now();
        let mut changed = false;
        for s in &mut self.sessions {
            changed |= s.drain();
            s.state.tick(now);
            if animate && s.is_busy() {
                s.state.frame += 1;
                changed = true;
            }
        }
        changed
    }

    /// Hay alguna sesión trabajando (para elegir la cadencia de dibujo).
    pub fn any_busy(&self) -> bool {
        self.sessions.iter().any(Session::is_busy)
    }

    fn switch(&mut self, to: usize) {
        if to < self.sessions.len() {
            self.active = to;
        }
    }

    fn cycle(&mut self, step: isize) {
        let n = self.sessions.len() as isize;
        if n > 0 {
            self.active = (self.active as isize + step).rem_euclid(n) as usize;
        }
    }

    fn do_action(&mut self, action: Action) {
        let ship_text = self.cfg.claude.ship_text.clone();
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        match action {
            Action::Compact => s.compact(),
            Action::Ship => {
                if s.state.press_ship(Instant::now()) {
                    s.send(&ship_text);
                }
            }
            Action::Interrupt => s.interrupt(),
            Action::ToggleSaid => s.ui.said_open = !s.ui.said_open,
            Action::ToggleChatMode => s.ui.chat_mode = s.ui.chat_mode.next(),
        }
    }

    /// Sesión (activa primero) que espera un permiso.
    fn pending_index(&self) -> Option<usize> {
        let has = |i: &usize| self.sessions[*i].state.pending.is_some();
        (self.active < self.sessions.len()).then_some(self.active).filter(has).or_else(|| (0..self.sessions.len()).find(has))
    }

    /// Procesa una tecla; true si hay que redibujar.
    pub fn on_key(&mut self, key: KeyEvent) -> bool {
        if key.kind != KeyEventKind::Press {
            return false;
        }
        if self.modal.is_some() {
            self.modal_key(key);
            return true;
        }
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        let alt = key.modifiers.contains(KeyModifiers::ALT);
        if alt && let KeyCode::Char(c @ ('y' | 'n')) = key.code {
            if let Some(i) = self.pending_index() {
                self.sessions[i].answer_permission(c == 'y');
            }
            return true;
        }
        if self.sessions.get(self.active).is_some_and(|s| s.state.pending_ask.is_some()) {
            self.ask_key(key);
            return true;
        }
        if self.sessions.get(self.active).is_some_and(|s| s.state.pending.is_some()) {
            match key.code {
                KeyCode::Char('y') | KeyCode::Enter => self.sessions[self.active].answer_permission(true),
                KeyCode::Char('n') | KeyCode::Esc => self.sessions[self.active].answer_permission(false),
                KeyCode::Char('q') if ctrl => self.quit = true,
                _ => {}
            }
            return true;
        }
        match (key.code, ctrl, alt) {
            (KeyCode::Char('q'), true, _) => self.quit = true,
            (KeyCode::Char('n'), true, _) => self.modal = Some(Modal::Projects { sel: 0 }),
            (KeyCode::Char('w'), true, _) => self.request_close(),
            (KeyCode::Char('t'), true, _) => self.do_action(Action::ToggleChatMode),
            (KeyCode::Char('c'), true, _) => self.do_action(Action::Interrupt),
            (KeyCode::Left, _, true) => self.cycle(-1),
            (KeyCode::Right, _, true) => self.cycle(1),
            (KeyCode::Char(d @ '1'..='9'), _, true) => self.switch(d as usize - '1' as usize),
            (KeyCode::PageUp, _, true) => self.scroll_panel(PAGE_STEP as isize),
            (KeyCode::PageDown, _, true) => self.scroll_panel(-(PAGE_STEP as isize)),
            (KeyCode::PageUp, _, _) => self.scroll_chat(PAGE_STEP as isize),
            (KeyCode::PageDown, _, _) => self.scroll_chat(-(PAGE_STEP as isize)),
            _ => self.editor_key(key),
        }
        true
    }

    /// Acciones del formulario de preguntas: mover, elegir, escribir en «otra», enviar y cancelar.
    fn ask_key(&mut self, key: KeyEvent) {
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        let Some(form) = s.state.pending_ask.as_mut() else { return };
        let row = form.current();
        match (key.code, row) {
            (KeyCode::Esc, _) => s.answer_ask(false),
            (KeyCode::Up, _) => form.move_cursor(-1),
            (KeyCode::Down | KeyCode::Tab, _) => form.move_cursor(1),
            (KeyCode::Enter | KeyCode::Char(' '), AskRow::Option { q, o }) => form.toggle(q, o),
            (KeyCode::Enter, AskRow::Other { .. }) => form.move_cursor(1),
            (KeyCode::Char(c), AskRow::Other { q }) => form.type_other(q, c),
            (KeyCode::Backspace, AskRow::Other { q }) => form.backspace_other(q),
            (KeyCode::Enter, AskRow::Send) if form.is_complete() => s.answer_ask(true),
            _ => {}
        }
    }

    fn click_ask(&mut self, row: u16, col: u16) -> bool {
        let hit = self.ask_hits.iter().find(|(r, _)| col >= r.x && col < r.x + r.width && row == r.y).map(|(_, i)| *i);
        let Some(i) = hit else { return false };
        if let Some(form) = self.sessions.get_mut(self.active).and_then(|s| s.state.pending_ask.as_mut()) {
            form.cursor = i;
        }
        self.ask_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
        true
    }

    fn request_close(&mut self) {
        match self.sessions.get(self.active) {
            Some(s) if s.is_busy() => self.modal = Some(Modal::ConfirmClose),
            Some(_) => self.close_active(),
            None => {}
        }
    }

    fn editor_key(&mut self, key: KeyEvent) {
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        if let KeyOutcome::Submit(text) = s.editor.handle_key(key) {
            if s.exited {
                s.state.chat.push(crate::model::ChatItem::Note("la sesión terminó: no se puede enviar".into()));
            } else {
                s.ui.chat_scroll = 0;
                s.send(&text);
            }
        }
    }

    fn scroll_chat(&mut self, delta: isize) {
        if let Some(s) = self.sessions.get_mut(self.active) {
            s.ui.chat_scroll = s.ui.chat_scroll.saturating_add_signed(delta);
        }
    }

    fn scroll_panel(&mut self, delta: isize) {
        if let Some(s) = self.sessions.get_mut(self.active) {
            s.ui.panel_scroll = s.ui.panel_scroll.saturating_add_signed(-delta);
        }
    }

    /// Procesa un evento del ratón; true si hay que redibujar.
    pub fn on_mouse(&mut self, m: MouseEvent) -> bool {
        let at = |r: &Rect| m.column >= r.x && m.column < r.x + r.width && m.row >= r.y && m.row < r.y + r.height;
        match m.kind {
            MouseEventKind::Down(MouseButton::Left) => {
                if self.modal.is_some() {
                    return self.click_modal(m.row, m.column);
                }
                if self.sessions.get(self.active).is_some_and(|s| s.state.pending_ask.is_some()) {
                    return self.click_ask(m.row, m.column);
                }
                if let Some((_, i)) = self.tab_hits.iter().find(|(r, _)| at(r)).copied() {
                    self.switch(i);
                    return true;
                }
                let hit = self.sessions.get(self.active).and_then(|s| s.ui.hits.iter().find(|(r, _)| at(r)).map(|(_, a)| *a));
                if let Some(action) = hit {
                    self.do_action(action);
                    return true;
                }
                false
            }
            MouseEventKind::ScrollUp | MouseEventKind::ScrollDown => {
                let up = m.kind == MouseEventKind::ScrollUp;
                let Some(s) = self.sessions.get_mut(self.active) else { return false };
                if at(&s.ui.panel_area) {
                    s.ui.panel_scroll = if up { s.ui.panel_scroll.saturating_sub(WHEEL_STEP) } else { s.ui.panel_scroll + WHEEL_STEP };
                } else if at(&s.ui.chat_area) {
                    s.ui.chat_scroll = if up { s.ui.chat_scroll + WHEEL_STEP } else { s.ui.chat_scroll.saturating_sub(WHEEL_STEP) };
                } else {
                    return false;
                }
                true
            }
            _ => false,
        }
    }

    /// Texto pegado: va al editor de la sesión activa o al campo del modal abierto.
    pub fn on_paste(&mut self, text: &str) -> bool {
        match &mut self.modal {
            Some(Modal::AddPath { editor, .. } | Modal::Rename { editor, .. }) => editor.insert_str(text),
            Some(_) => return false,
            None => match self.sessions.get_mut(self.active) {
                Some(s) => s.editor.insert_str(text),
                None => return false,
            },
        }
        true
    }

    fn click_modal(&mut self, row: u16, col: u16) -> bool {
        let hit = self.modal_hits.iter().find(|(r, _)| col >= r.x && col < r.x + r.width && row == r.y).map(|(_, i)| *i);
        let Some(i) = hit else { return false };
        match &mut self.modal {
            Some(Modal::Projects { sel } | Modal::Sessions { sel, .. }) => {
                *sel = i;
                self.modal_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
                true
            }
            _ => false,
        }
    }

    fn project_order(&self) -> Vec<usize> {
        self.projects.sorted_by_recent()
    }

    fn modal_key(&mut self, key: KeyEvent) {
        let Some(modal) = self.modal.take() else { return };
        self.modal = match modal {
            Modal::Projects { sel } => self.projects_key(key, sel),
            Modal::AddPath { editor, error } => self.add_path_key(key, editor, error),
            Modal::Rename { index, editor } => self.rename_key(key, index, editor),
            Modal::Sessions { project, items, sel } => self.sessions_key(key, project, items, sel),
            Modal::ConfirmClose => self.confirm_key(key),
        };
    }

    fn projects_key(&mut self, key: KeyEvent, sel: usize) -> Option<Modal> {
        let order = self.project_order();
        let rows = order.len() + 1;
        match key.code {
            KeyCode::Esc => return if self.sessions.is_empty() { Some(Modal::Projects { sel }) } else { None },
            KeyCode::Up => return Some(Modal::Projects { sel: sel.saturating_sub(1) }),
            KeyCode::Down => return Some(Modal::Projects { sel: (sel + 1).min(rows - 1) }),
            KeyCode::Char('a') if key.modifiers.is_empty() => return Some(Modal::AddPath { editor: Editor::new(), error: None }),
            KeyCode::Delete | KeyCode::Char('d') if sel < order.len() => {
                self.projects.remove(order[sel]);
                self.save_projects();
                return Some(Modal::Projects { sel: sel.saturating_sub(1) });
            }
            KeyCode::F(2) | KeyCode::Char('r') if sel < order.len() => {
                let mut editor = Editor::new();
                editor.set_text(&self.projects.projects[order[sel]].name);
                return Some(Modal::Rename { index: order[sel], editor });
            }
            KeyCode::Enter if sel == order.len() => return Some(Modal::AddPath { editor: Editor::new(), error: None }),
            KeyCode::Enter => {
                let project = order[sel];
                let items = self.projects.projects.get(project).and_then(|p| store::claude_home().map(|h| store::list_previous(&h, &p.path, PREVIOUS_LIMIT))).unwrap_or_default();
                return Some(Modal::Sessions { project, items, sel: 0 });
            }
            _ => {}
        }
        Some(Modal::Projects { sel })
    }

    fn add_path_key(&mut self, key: KeyEvent, mut editor: Editor, error: Option<String>) -> Option<Modal> {
        if key.code == KeyCode::Esc {
            return Some(Modal::Projects { sel: 0 });
        }
        match editor.handle_key(key) {
            KeyOutcome::Submit(text) => match self.projects.add(&text, None) {
                Ok(_) => {
                    self.save_projects();
                    let order = self.project_order();
                    let project = self.projects.projects.iter().position(|p| p.path == self.projects.projects.last().map(|l| l.path.clone()).unwrap_or_default()).unwrap_or(order.first().copied().unwrap_or(0));
                    Some(Modal::Sessions { project, items: Vec::new(), sel: 0 })
                }
                Err(e) => Some(Modal::AddPath { editor, error: Some(e.to_string()) }),
            },
            _ => Some(Modal::AddPath { editor, error }),
        }
    }

    fn rename_key(&mut self, key: KeyEvent, index: usize, mut editor: Editor) -> Option<Modal> {
        if key.code == KeyCode::Esc {
            return Some(Modal::Projects { sel: 0 });
        }
        match editor.handle_key(key) {
            KeyOutcome::Submit(name) => {
                self.projects.rename(index, &name);
                self.save_projects();
                Some(Modal::Projects { sel: 0 })
            }
            _ => Some(Modal::Rename { index, editor }),
        }
    }

    fn sessions_key(&mut self, key: KeyEvent, project: usize, items: Vec<PreviousSession>, sel: usize) -> Option<Modal> {
        let rows = items.len() + 1;
        match key.code {
            KeyCode::Esc => return Some(Modal::Projects { sel: 0 }),
            KeyCode::Up => return Some(Modal::Sessions { project, items, sel: sel.saturating_sub(1) }),
            KeyCode::Down => return Some(Modal::Sessions { project, items, sel: (sel + 1).min(rows - 1) }),
            KeyCode::Enter => {
                let resume = (sel > 0).then(|| items[sel - 1].clone());
                self.open_project(project, resume);
                return self.modal.take();
            }
            _ => {}
        }
        Some(Modal::Sessions { project, items, sel })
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

    fn modal_view(&self) -> Option<ModalView> {
        let now = store::now_secs();
        Some(match self.modal.as_ref()? {
            Modal::Projects { sel } => {
                let mut rows: Vec<String> = self.project_order().iter().map(|i| format!("{}  ·  {}", self.projects.projects[*i].name, short_path(&self.projects.projects[*i].path, self.home.as_deref()))).collect();
                rows.push("＋ agregar proyecto".to_string());
                ModalView {
                    title: "PROYECTOS".into(),
                    rows,
                    selected: Some(*sel),
                    hint: "↑↓ elegir · Enter abrir · a agregar · d quitar de la lista · r renombrar · Esc cerrar".into(),
                    message: self.projects.projects.is_empty().then(|| "Aún no hay proyectos: agrega uno con la ruta de su carpeta.".to_string()),
                    ..ModalView::default()
                }
            }
            Modal::AddPath { editor, error } => ModalView {
                title: "AGREGAR PROYECTO".into(),
                input: Some((editor.text(), editor.cursor().1)),
                error: error.clone(),
                hint: "Enter agrega (acepta ~) · Esc vuelve".into(),
                ..ModalView::default()
            },
            Modal::Rename { editor, .. } => ModalView { title: "RENOMBRAR".into(), input: Some((editor.text(), editor.cursor().1)), hint: "Enter guarda · Esc vuelve".into(), ..ModalView::default() },
            Modal::Sessions { project, items, sel } => {
                let name = self.projects.projects.get(*project).map(|p| p.name.clone()).unwrap_or_default();
                let mut rows = vec!["＋ nueva sesión".to_string()];
                rows.extend(items.iter().map(|p| format!("{}  ·  {}  ·  {}", p.title, ago(now, p.modified), p.session_id.chars().take(8).collect::<String>())));
                ModalView { title: format!("SESIONES · {name}"), rows, selected: Some(*sel), hint: "↑↓ elegir · Enter abre (retoma si eliges una anterior) · Esc vuelve".into(), ..ModalView::default() }
            }
            Modal::ConfirmClose => ModalView { title: "CERRAR SESIÓN".into(), message: Some("La sesión está trabajando. ¿Cerrarla igualmente?".into()), hint: "y sí · n no".into(), ..ModalView::default() },
        })
    }

    /// Dibuja la pantalla completa.
    pub fn draw(&mut self, f: &mut Frame) {
        let tabs: Vec<_> = self.sessions.iter().map(Session::tab_info).collect();
        let footer = self.notice.clone().unwrap_or_else(|| FOOTER.to_string());
        let theme = self.theme;
        let no_flows: &[WorkflowRun] = &[];
        let hits = match self.sessions.get_mut(self.active) {
            Some(s) => {
                let screen = Screen { state: &s.state, flows: &s.flows, editor: &s.editor, cfg: &self.cfg, theme: &theme, tabs: &tabs, active_tab: self.active, footer: &footer, home: self.home.as_deref() };
                ui::draw(f, &screen, &mut s.ui)
            }
            None => {
                let screen = Screen { state: &self.empty_state, flows: no_flows, editor: &self.empty_editor, cfg: &self.cfg, theme: &theme, tabs: &tabs, active_tab: 0, footer: &footer, home: self.home.as_deref() };
                ui::draw(f, &screen, &mut self.empty_ui)
            }
        };
        self.tab_hits = hits;
        self.ask_hits = match self.sessions.get(self.active).and_then(|s| s.state.pending_ask.as_ref()) {
            Some(form) => ui::ask::draw(f, form, &theme),
            None => Vec::new(),
        };
        self.modal_hits = match self.modal_view() {
            Some(view) => picker::draw(f, &view, &theme),
            None => Vec::new(),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ratatui::{Terminal, backend::TestBackend};

    fn key(code: KeyCode) -> KeyEvent {
        KeyEvent::new(code, KeyModifiers::NONE)
    }

    fn ctrl(c: char) -> KeyEvent {
        KeyEvent::new(KeyCode::Char(c), KeyModifiers::CONTROL)
    }

    /// Script que hace de `claude`: ignora los argumentos y repite lo que recibe.
    fn fake_claude() -> String {
        use std::os::unix::fs::PermissionsExt;
        static SCRIPT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
        SCRIPT
            .get_or_init(|| {
                let path = std::env::temp_dir().join(format!("atc-fake-claude-{}.sh", std::process::id()));
                std::fs::write(&path, "#!/bin/sh\nexec cat\n").expect("script");
                std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("permisos");
                path.to_string_lossy().into_owned()
            })
            .clone()
    }

    fn app_with_cat(dir: Option<PathBuf>) -> App {
        let mut cfg = Config::default();
        cfg.claude.bin = fake_claude();
        App::new(cfg, Theme::mono(), dir)
    }

    fn temp(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("atc-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).expect("temp");
        p
    }

    fn screen(app: &mut App, w: u16, h: u16) -> String {
        let mut t = Terminal::new(TestBackend::new(w, h)).expect("terminal");
        t.draw(|f| app.draw(f)).expect("draw");
        t.backend().buffer().content().iter().map(|c| c.symbol()).collect()
    }

    #[test]
    fn sin_sesiones_abre_el_selector_y_dibuja() {
        let mut app = app_with_cat(None);
        app.restore();
        assert!(matches!(app.modal, Some(Modal::Projects { .. })));
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("PROYECTOS") && s.contains("agregar proyecto"));
    }

    #[test]
    fn agrega_un_proyecto_abre_dos_sesiones_y_cambia_de_pestana() {
        let state = temp("state");
        let proj_a = temp("proj-a");
        let proj_b = temp("proj-b");
        let mut app = app_with_cat(Some(state.clone()));
        app.restore();
        for p in [&proj_a, &proj_b] {
            app.on_key(key(KeyCode::Char('a')));
            for c in p.to_string_lossy().chars() {
                app.on_key(key(KeyCode::Char(c)));
            }
            app.on_key(key(KeyCode::Enter));
            assert!(matches!(app.modal, Some(Modal::Sessions { .. })), "tras agregar elige sesión");
            app.on_key(key(KeyCode::Enter));
            assert!(app.modal.is_none());
            app.on_key(ctrl('n'));
        }
        app.modal = None;
        assert_eq!(app.sessions.len(), 2);
        assert_eq!(app.active, 1);
        app.on_key(KeyEvent::new(KeyCode::Left, KeyModifiers::ALT));
        assert_eq!(app.active, 0);
        app.on_key(KeyEvent::new(KeyCode::Char('2'), KeyModifiers::ALT));
        assert_eq!(app.active, 1);
        let s = screen(&mut app, 140, 40);
        assert!(s.contains("proj-a") && s.contains("proj-b"), "las dos pestañas se ven");
        app.save();
        let saved = SavedSessions::load(&state).expect("guardado");
        assert_eq!(saved.sessions.len(), 2);
        let _ = std::fs::remove_dir_all(&state);
    }

    #[test]
    fn escribir_y_enviar_va_a_la_sesion_activa_y_se_ve_en_el_chat() {
        let proj = temp("proj-c");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        for c in "hola equipo".chars() {
            app.on_key(key(KeyCode::Char(c)));
        }
        app.on_key(key(KeyCode::Enter));
        assert!(app.sessions[0].state.busy, "chat: {:?} exited={}", app.sessions[0].state.chat, app.sessions[0].exited);
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("hola equipo"));
        assert!(app.sessions[0].editor.is_empty());
    }

    #[test]
    fn respeta_el_limite_de_sesiones_y_cierra_con_confirmacion() {
        let proj = temp("proj-d");
        let mut app = app_with_cat(None);
        app.cfg.claude.max_sessions = 1;
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.open_project(0, None);
        assert_eq!(app.sessions.len(), 1);
        assert!(app.notice.as_deref().is_some_and(|n| n.contains("límite")));
        app.sessions[0].state.busy = true;
        app.on_key(ctrl('w'));
        assert!(matches!(app.modal, Some(Modal::ConfirmClose)));
        app.on_key(key(KeyCode::Char('n')));
        assert_eq!(app.sessions.len(), 1);
        app.on_key(ctrl('w'));
        app.on_key(key(KeyCode::Char('y')));
        assert!(app.sessions.is_empty());
    }

    #[test]
    fn un_permiso_en_segundo_plano_se_responde_con_alt_y() {
        let proj = temp("proj-e");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.open_project(0, None);
        app.sessions[0].state.pending = Some(crate::model::PermissionRequest { request_id: "r".into(), tool: "Bash".into(), input: serde_json::json!({}) });
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Permission);
        app.on_key(KeyEvent::new(KeyCode::Char('y'), KeyModifiers::ALT));
        assert!(app.sessions[0].state.pending.is_none());
    }

    #[test]
    fn el_formulario_de_preguntas_se_responde_con_teclas_y_con_clic() {
        let proj = temp("proj-f");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        let input = serde_json::json!({"questions": [{"question": "¿Color?", "options": [{"label": "Rojo"}, {"label": "Azul"}]}]});
        app.sessions[0].state.apply(crate::event::Event::Ask { request_id: "r".into(), input });
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Permission);
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("INPUT REQUERIDO") && s.contains("Rojo"));
        app.on_key(key(KeyCode::Enter));
        app.on_key(key(KeyCode::Down));
        app.on_key(key(KeyCode::Down));
        app.on_key(key(KeyCode::Enter));
        assert!(app.sessions[0].state.pending_ask.is_some(), "Enter en Enviar con la pregunta respondida la manda");
        let form = app.sessions[0].state.pending_ask.as_ref().expect("form");
        assert_eq!(form.picks[0], vec!["Rojo"]);
        app.on_key(key(KeyCode::Enter));
        assert!(app.sessions[0].state.pending_ask.is_none());
        let again = serde_json::json!({"questions": [{"question": "¿Otra?", "options": [{"label": "Sí"}]}]});
        app.sessions[0].state.apply(crate::event::Event::Ask { request_id: "r2".into(), input: again });
        screen(&mut app, 120, 40);
        let (rect, _) = app.ask_hits[0];
        app.on_mouse(MouseEvent { kind: MouseEventKind::Down(MouseButton::Left), column: rect.x + 2, row: rect.y, modifiers: KeyModifiers::NONE });
        assert_eq!(app.sessions[0].state.pending_ask.as_ref().map(|f| f.picks[0].clone()), Some(vec!["Sí".to_string()]));
        app.on_key(key(KeyCode::Esc));
        assert!(app.sessions[0].state.pending_ask.is_none(), "Esc cancela");
    }

    #[test]
    fn ruta_invalida_muestra_error_y_no_pierde_el_modal() {
        let mut app = app_with_cat(None);
        app.modal = Some(Modal::AddPath { editor: Editor::new(), error: None });
        for c in "/no/existe/seguro".chars() {
            app.on_key(key(KeyCode::Char(c)));
        }
        app.on_key(key(KeyCode::Enter));
        let s = screen(&mut app, 120, 40);
        assert!(matches!(app.modal, Some(Modal::AddPath { .. })));
        assert!(s.contains("AGREGAR PROYECTO"));
    }

    #[test]
    fn antiguedad_legible() {
        assert_eq!(ago(1000, 990), "hace un momento");
        assert_eq!(ago(10_000, 10_000 - 300), "hace 5 min");
        assert_eq!(ago(100_000, 100_000 - 7200), "hace 2 h");
        assert_eq!(ago(1_000_000, 1_000_000 - 3 * 86_400), "hace 3 d");
    }
}
