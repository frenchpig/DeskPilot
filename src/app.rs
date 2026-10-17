//! Aplicación: pestañas de sesiones, selector de proyectos, atajos y ratón.

use std::path::PathBuf;
use std::time::Instant;

use crossterm::event::{KeyCode, KeyEvent, KeyEventKind, KeyModifiers, MouseButton, MouseEvent, MouseEventKind};
use ratatui::Frame;
use ratatui::layout::Rect;

use crate::config::{Config, Theme};
use crate::ask::Row as AskRow;
use crate::attach;
use crate::clipboard;
use crate::fuzzy;
use crate::input::{Editor, KeyOutcome};
use crate::insights::short_path;
use crate::keys::{Cmd, Keymap};
use crate::model::{PermissionReply, State, set_mode_update};
use crate::plans::{PlansModal, list_plans, plans_dir};
use crate::backend::BackendKind;
use crate::session::{self, Attention, Session};
use crate::startup::Startup;
use crate::settings::{self, SettingsModal};
use crate::store::{self, PreviousSession, Projects, SavedSession, SavedSessions};
use crate::task::{Task, take_ready};
use crate::ui::picker::{self, ModalView};
use crate::ui::{self, Action, Screen, SessionUi, TabHit};
use crate::usage::AccountUsage;
use crate::workflows::WorkflowRun;

const PREVIOUS_LIMIT: usize = 30;
const WHEEL_STEP: usize = 3;
const PAGE_STEP: usize = 8;
const IMPLEMENT_PLAN_TEXT: &str = "Implementa el plan guardado en";

/// Ventana modal abierta.
pub enum Modal {
    /// Lista de proyectos con buscador: `query` filtra, `sel` indexa las filas visibles (la última es «agregar»).
    Projects { query: String, sel: usize },
    AddPath { editor: Editor, error: Option<String> },
    Rename { index: usize, editor: Editor },
    /// Sesiones de un proyecto con buscador: fila 0 = nueva, luego las anteriores que coinciden.
    Sessions { project: usize, items: Vec<PreviousSession>, query: String, sel: usize },
    ConfirmClose,
    /// Salir con turnos en marcha.
    ConfirmQuit,
    /// Planes guardados (`~/.claude/plans`): lista con buscador y visor.
    Plans(PlansModal),
    /// Historial de todas las rondas del swarm de la pestaña activa, con su desplazamiento.
    Swarm { scroll: u16 },
    /// Panel CONFIG: todas las opciones de `config.toml`.
    Settings(SettingsModal),
}

impl Modal {
    /// Selector de proyectos sin filtro.
    pub fn start() -> Modal {
        Modal::Projects { query: String::new(), sel: 0 }
    }
}

/// La aplicación completa.
pub struct App {
    pub cfg: Config,
    pub theme: Theme,
    keys: Keymap,
    pub sessions: Vec<Session>,
    pub active: usize,
    pub modal: Option<Modal>,
    pub quit: bool,
    pub notice: Option<String>,
    /// Si la app captura el ratón; `false` es el modo selección (la terminal selecciona y copia texto).
    pub mouse_capture: bool,
    /// Texto que la terminal debe copiar por OSC 52 (si no hubo programa de portapapeles); lo emite el bucle principal.
    pub osc52: Option<String>,
    /// Secuencia de aviso (campana u OSC 9) pendiente de escribir en la terminal; la emite el bucle principal.
    pub alert: Option<String>,
    /// Copia en curso: el texto y el resultado del programa de portapapeles.
    copy_task: Option<Task<(String, Result<bool, String>)>>,
    /// Encabezado del aviso cuando termina la copia en curso.
    copy_label: &'static str,
    /// Sincronización de `~/.claude` hacia Codex y Cursor en curso sin pantalla (resumen al terminar).
    sync_task: Option<Task<Option<String>>>,
    /// Pantalla de verificación de la instalación al arrancar, y su cuadro de animación.
    pub startup: Option<Startup>,
    startup_frame: u64,
    /// Lo último que se guardó de las sesiones, para guardar solo cuando cambia.
    last_saved: Option<SavedSessions>,
    projects: Projects,
    /// Uso de la cuenta (límites y ventana de contexto), común a todas las pestañas.
    pub usage: AccountUsage,
    /// Archivo donde el panel CONFIG guarda los cambios; `None` lo deja de solo lectura.
    pub config_path: Option<PathBuf>,
    state_dir: Option<PathBuf>,
    tab_hits: Vec<TabHit>,
    modal_hits: Vec<(Rect, usize)>,
    /// Sesiones anteriores de un proyecto que se están leyendo en otro hilo.
    previous_task: Option<Task<Vec<PreviousSession>>>,
    /// Proyecto cuya lista de sesiones anteriores se está leyendo.
    previous_for: Option<usize>,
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
    /// @param keys atajos ya validados.
    /// @param state_dir directorio de estado (proyectos y sesiones guardadas); None desactiva la persistencia.
    pub fn new(cfg: Config, theme: Theme, keys: Keymap, state_dir: Option<PathBuf>) -> App {
        let mut notice = None;
        let projects = match &state_dir {
            Some(dir) => Projects::load(dir).unwrap_or_else(|e| {
                notice = Some(e.to_string());
                Projects::default()
            }),
            None => Projects::default(),
        };
        let usage = match &state_dir {
            Some(dir) => AccountUsage::load(dir).unwrap_or_else(|e| {
                notice = Some(e.to_string());
                AccountUsage::default()
            }),
            None => AccountUsage::default(),
        };
        let mode = ui::ChatMode::parse(&cfg.ui.chat_mode);
        App {
            cfg,
            theme,
            keys,
            sessions: Vec::new(),
            active: 0,
            modal: None,
            quit: false,
            notice,
            mouse_capture: true,
            osc52: None,
            alert: None,
            copy_task: None,
            copy_label: "",
            sync_task: None,
            startup: None,
            startup_frame: 0,
            last_saved: None,
            projects,
            usage,
            config_path: crate::config::default_path(),
            state_dir,
            tab_hits: Vec::new(),
            modal_hits: Vec::new(),
            previous_task: None,
            previous_for: None,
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
            if let Err(e) = self.open_in(BackendKind::parse(&s.backend), &s.project, &s.name, &s.cwd, s.session_id.clone()) {
                failures.push(format!("{}: {e}", s.name));
            }
        }
        if !failures.is_empty() {
            self.notice = Some(failures.join(" | "));
        }
        self.active = saved.active.min(self.sessions.len().saturating_sub(1));
        if self.sessions.is_empty() {
            self.modal = Some(Modal::start());
        }
    }

    /// Sesiones abiertas tal como se guardan.
    fn saved_sessions(&self) -> SavedSessions {
        let sessions = self.sessions.iter().map(|s| SavedSession { name: s.name.clone(), cwd: s.cwd.clone(), session_id: s.resume_id(), project: s.project.clone(), backend: s.backend.as_str().to_string() }).collect();
        SavedSessions { active: self.active, sessions }
    }

    /// Guarda las sesiones abiertas para restaurarlas la próxima vez.
    pub fn save(&mut self) {
        let Some(dir) = &self.state_dir else { return };
        let saved = self.saved_sessions();
        match saved.save(dir) {
            Ok(()) => self.last_saved = Some(saved),
            Err(e) => self.notice = Some(e.to_string()),
        }
    }

    /// Guarda solo si cambió algo desde la última vez (pestañas, ids o la activa), para no perderlo si la app muere.
    fn autosave(&mut self) {
        if self.state_dir.is_none() || self.last_saved.as_ref() == Some(&self.saved_sessions()) {
            return;
        }
        self.save();
    }

    fn save_projects(&mut self) {
        if let Some(dir) = &self.state_dir
            && let Err(e) = self.projects.save(dir)
        {
            self.notice = Some(e.to_string());
        }
    }

    /// Abre una sesión en la ruta dada.
    fn open_in(&mut self, kind: BackendKind, project: &str, name: &str, cwd: &str, resume: Option<String>) -> Result<(), String> {
        if self.sessions.len() >= self.cfg.claude.max_sessions {
            return Err(format!("límite de {} sesiones abiertas", self.cfg.claude.max_sessions));
        }
        let mut session = Session::spawn(&self.cfg, kind, name, project, cwd, resume)?;
        session.state.context_window = self.usage.initial_window(self.cfg.claude.context_window);
        self.sessions.push(session);
        self.active = self.sessions.len() - 1;
        Ok(())
    }

    /// Abre una sesión de Claude en un proyecto de la lista (nueva o retomando una anterior).
    fn open_project(&mut self, project: usize, resume: Option<PreviousSession>) {
        self.open_project_with(project, BackendKind::Claude, resume);
    }

    /// Abre una sesión con el agente elegido en un proyecto de la lista.
    fn open_project_with(&mut self, project: usize, kind: BackendKind, resume: Option<PreviousSession>) {
        let Some(p) = self.projects.projects.get(project).cloned() else { return };
        let n = self.sessions.iter().filter(|s| s.cwd == p.path).count() + 1;
        let name = match (&resume, kind) {
            (Some(prev), _) => prev.title.chars().take(24).collect(),
            (None, BackendKind::Claude) => format!("sesión {n}"),
            (None, other) => format!("{} {n}", other.as_str()),
        };
        match self.open_in(kind, &p.name, &name, &p.path, resume.map(|r| r.session_id)) {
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
            self.modal = Some(Modal::start());
        }
    }

    /// Empieza a leer en otro hilo las sesiones anteriores del proyecto (leer los transcripts puede tardar).
    fn load_previous(&mut self, project: usize) {
        let (Some(p), Some(home)) = (self.projects.projects.get(project), store::claude_home()) else { return };
        let path = p.path.clone();
        self.previous_task = Some(Task::spawn(move || store::list_previous(&home, &path, PREVIOUS_LIMIT)));
        self.previous_for = Some(project);
    }

    /// Pasa al selector las sesiones anteriores si ya se leyeron; true si cambió algo.
    fn poll_previous(&mut self) -> bool {
        let Some(result) = take_ready(&mut self.previous_task) else { return false };
        let items = result.unwrap_or_default();
        let Some(project) = self.previous_for.take() else { return true };
        if let Some(Modal::Sessions { project: shown, items: slot, .. }) = &mut self.modal
            && *shown == project
        {
            *slot = items;
        }
        true
    }

    /// Copia la última respuesta de la pestaña activa al portapapeles (en otro hilo).
    fn copy_last_answer(&mut self) {
        if self.copy_task.is_some() {
            return;
        }
        let last = self.sessions.get(self.active).and_then(|s| {
            s.state.chat.iter().rev().find_map(|c| match c {
                crate::model::ChatItem::Assistant(text) => Some(text.clone()),
                _ => None,
            })
        });
        let Some(text) = last else {
            self.notice = Some("todavía no hay ninguna respuesta que copiar".into());
            return;
        };
        self.start_copy(text, "última respuesta copiada");
    }

    /// Copia un texto al portapapeles en otro hilo; `done` encabeza el aviso al terminar.
    fn start_copy(&mut self, text: String, done: &'static str) {
        self.copy_task = Some(Task::spawn(move || {
            let result = clipboard::copy_with_tool(&text);
            (text, result)
        }));
        self.copy_label = done;
    }

    /// Recoge el resultado de la copia; si no hubo programa de portapapeles, la deja para OSC 52.
    fn poll_copy(&mut self) -> bool {
        let Some(result) = take_ready(&mut self.copy_task) else { return false };
        let (text, result) = result.unwrap_or_else(|()| (String::new(), Err("no se pudo copiar".into())));
        let chars = text.chars().count();
        if matches!(result, Ok(false)) {
            self.osc52 = Some(text);
        }
        self.notice = Some(match result {
            Ok(_) => format!("{} ({chars} caracteres)", self.copy_label),
            Err(e) => format!("no se pudo copiar: {e}"),
        });
        true
    }

    /// Activa o quita el modo selección (el ratón vuelve a la terminal para seleccionar y copiar).
    fn toggle_selection_mode(&mut self) {
        self.mouse_capture = !self.mouse_capture;
        let select = self.keys.label(Cmd::SelectMode);
        self.notice = (!self.mouse_capture).then(|| format!("MODO SELECCIÓN · selecciona con el ratón y copia como en la terminal · {select} vuelve"));
    }

    /// Procesa lo que llegó de todos los hijos y avanza relojes; true si hay que redibujar.
    pub fn tick(&mut self, animate: bool) -> bool {
        let now = Instant::now();
        let mut changed = self.poll_previous() | self.poll_copy() | self.poll_sync();
        let mut alerts = Vec::new();
        for (i, s) in self.sessions.iter_mut().enumerate() {
            changed |= s.drain();
            s.state.tick(now);
            if animate && s.is_busy() {
                s.state.frame += 1;
                changed = true;
            }
            if let Some(what) = s.attention(i == self.active) {
                alerts.push((s.name.clone(), what));
                changed = true;
            }
            if i != self.active {
                s.ui.chat_cache.release();
            }
        }
        self.notify(&alerts);
        self.collect_usage();
        self.autosave();
        changed
    }

    /// Deja para el bucle principal la secuencia de aviso (campana u OSC 9) según `ui.notify`.
    ///
    /// @param alerts pestañas de fondo que terminaron un turno o esperan respuesta.
    fn notify(&mut self, alerts: &[(String, Attention)]) {
        let Some((name, what)) = alerts.first() else { return };
        let text = match what {
            Attention::NeedsAnswer => format!("{name}: espera tu respuesta"),
            Attention::TurnDone => format!("{name}: terminó"),
        };
        self.alert = match self.cfg.ui.notify.as_str() {
            "off" => None,
            "osc9" => Some(format!("\x1b]9;agent-team · {}\x07", text.replace(['\x07', '\x1b'], ""))),
            _ => Some("\x07".to_string()),
        };
    }

    /// Verifica la instalación compartida con Codex y Cursor según `[sync] on_start`:
    /// `verify` con pantalla de carga, `background` sin ella, `off` nada.
    pub fn start_sync(&mut self) {
        match self.cfg.sync.on_start.as_str() {
            "off" => {}
            "background" => self.sync_task = Some(Task::from_receiver(crate::sync::spawn_background(self.cfg.sync.clone()))),
            _ => self.startup = Some(Startup::new(crate::sync::spawn_verify(self.cfg.sync.clone()))),
        }
    }

    /// Recoge el avance de la sincronización; la pantalla de verificación se cierra sola si todo estaba al día.
    fn poll_sync(&mut self) -> bool {
        let mut changed = match take_ready(&mut self.sync_task) {
            Some(Ok(Some(text))) => {
                self.notice = Some(text);
                true
            }
            _ => false,
        };
        if let Some(s) = self.startup.as_mut() {
            changed |= s.poll();
            if s.can_auto_close(Instant::now()) || (s.hidden && s.finished) {
                self.close_startup();
                changed = true;
            }
        }
        changed
    }

    /// Cierra la pantalla de verificación dejando su resumen como aviso.
    fn close_startup(&mut self) {
        if let Some(s) = self.startup.take()
            && let Some(text) = s.summary()
        {
            self.notice = Some(text);
        }
    }

    /// Teclas con la pantalla de verificación a la vista: terminada, cualquier tecla sigue; en curso, Esc la oculta.
    ///
    /// @returns true si la tecla fue para la pantalla.
    fn startup_key(&mut self, key: &KeyEvent) -> bool {
        let Some(s) = self.startup.as_mut().filter(|s| !s.hidden) else { return false };
        if s.finished {
            self.close_startup();
        } else if key.code == KeyCode::Esc {
            s.hidden = true;
        }
        true
    }

    /// Si la pantalla de verificación está a la vista (para animarla).
    pub fn startup_visible(&self) -> bool {
        self.startup.as_ref().is_some_and(|s| !s.hidden)
    }

    /// Recoge de las pestañas el uso de cuenta y la ventana de contexto nuevos, y los guarda si cambiaron.
    fn collect_usage(&mut self) {
        let mut dirty = false;
        for s in &mut self.sessions {
            if let Some(limit) = s.state.rate_limit.take() {
                let (changed, alert) = self.usage.update(limit, store::now_secs());
                if let Some(alert) = alert {
                    s.state.notice = Some((alert, Instant::now()));
                }
                dirty |= changed;
            }
            if let Some(window) = s.state.window_report.take() {
                dirty |= self.usage.observe_window(window);
            }
        }
        if dirty
            && let Some(dir) = &self.state_dir
            && let Err(e) = self.usage.save(dir)
        {
            self.notice = Some(e.to_string());
        }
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
        if action == Action::SwarmHistory {
            self.modal = Some(Modal::Swarm { scroll: 0 });
            return;
        }
        let ship_text = self.cfg.claude.ship_text.clone();
        // El panel CONFIG no necesita una sesión abierta.
        if action == Action::Settings {
            return self.open_settings();
        }
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        match action {
            Action::Settings => {}
            Action::CycleMode => s.cycle_permission_mode(&session::cycles(&self.cfg, s.backend).0),
            Action::CycleModel => s.cycle_model(&session::cycles(&self.cfg, s.backend).1),
            Action::Compact => s.compact(),
            Action::Ship => {
                if s.state.press_ship(Instant::now()) {
                    s.send(&ship_text);
                }
            }
            Action::Interrupt => s.interrupt(),
            Action::ToggleSaid => s.ui.said_open = !s.ui.said_open,
            Action::ToggleChatMode => s.ui.chat_mode = s.ui.chat_mode.next(),
            Action::SwarmHistory => {}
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
        // Los avisos duran hasta la próxima tecla, salvo el del modo selección.
        if self.mouse_capture {
            self.notice = None;
        }
        let cmd = self.keys.cmd(&key);
        if cmd != Some(Cmd::Quit) && self.startup_key(&key) {
            return true;
        }
        if cmd == Some(Cmd::Quit) {
            match self.modal {
                Some(Modal::ConfirmQuit) => self.quit = true,
                _ if self.any_busy() => self.modal = Some(Modal::ConfirmQuit),
                _ => self.quit = true,
            }
            return true;
        }
        // CONFIG se abre también desde otras ventanas (p. ej. el selector de proyectos al arrancar).
        if cmd == Some(Cmd::Settings) && !matches!(self.modal, Some(Modal::Settings(_))) {
            self.open_settings();
            return true;
        }
        if self.modal.is_some() {
            self.modal_key(key);
            return true;
        }
        if self.dialog_open() && self.passes_dialog(cmd, &key) {
            return self.navigate(cmd, &key);
        }
        if matches!(cmd, Some(Cmd::PermAllow | Cmd::PermDeny)) {
            if let Some(i) = self.pending_index() {
                if cmd == Some(Cmd::PermAllow) {
                    self.sessions[i].allow_visible(&self.cfg.claude.plan_approve_mode);
                } else {
                    self.sessions[i].answer_permission(PermissionReply::Deny(String::new()));
                }
            }
            return true;
        }
        if self.sessions.get(self.active).is_some_and(|s| s.state.pending.is_some() && s.ui.deny_draft.is_some()) {
            self.deny_reason_key(key);
            return true;
        }
        if self.sessions.get(self.active).is_some_and(|s| s.state.pending_ask.is_some()) {
            self.ask_key(key);
            return true;
        }
        if self.sessions.get(self.active).is_some_and(|s| s.state.pending.is_some()) {
            self.permission_key(key);
            return true;
        }
        // La búsqueda recibe el tecleo; los atajos (interrumpir, desplazar, Ctrl+F…) siguen funcionando.
        if cmd.is_none() && self.sessions.get(self.active).is_some_and(|s| s.ui.search.is_some()) {
            self.search_key(key);
            return true;
        }
        if let Some(tab) = self.keys.goto_tab(&key) {
            self.switch(tab);
            return true;
        }
        match cmd {
            Some(Cmd::Quit) => self.quit = true,
            Some(Cmd::NewSession) => self.modal = Some(Modal::start()),
            Some(Cmd::CloseTab) => self.request_close(),
            Some(Cmd::ChatMode) => self.do_action(Action::ToggleChatMode),
            Some(Cmd::PermMode) => self.do_action(Action::CycleMode),
            Some(Cmd::Restart) => self.restart_active(),
            Some(Cmd::Model) => self.do_action(Action::CycleModel),
            Some(Cmd::Plans) => self.open_plans(),
            Some(Cmd::Swarm) => self.do_action(Action::SwarmHistory),
            Some(Cmd::Settings) => self.open_settings(),
            Some(Cmd::CopyLast) => self.copy_last_answer(),
            Some(Cmd::Search) => self.toggle_search(),
            Some(Cmd::SelectMode) => self.toggle_selection_mode(),
            Some(Cmd::PasteImage) => {
                if let Some(s) = self.sessions.get_mut(self.active) {
                    s.paste_image();
                }
            }
            Some(Cmd::Interrupt) => self.do_action(Action::Interrupt),
            Some(Cmd::PrevTab) => self.cycle(-1),
            Some(Cmd::NextTab) => self.cycle(1),
            Some(Cmd::PanelUp) => self.scroll_panel(PAGE_STEP as isize),
            Some(Cmd::PanelDown) => self.scroll_panel(-(PAGE_STEP as isize)),
            Some(Cmd::ChatUp) => self.scroll_chat(PAGE_STEP as isize),
            Some(Cmd::ChatDown) => self.scroll_chat(-(PAGE_STEP as isize)),
            Some(Cmd::PermAllow | Cmd::PermDeny) | None => self.editor_key(key),
        }
        true
    }

    /// La pestaña activa muestra un diálogo de permiso o pregunta.
    fn dialog_open(&self) -> bool {
        self.sessions.get(self.active).is_some_and(|s| s.state.pending.is_some() || s.state.pending_ask.is_some())
    }

    /// Atajos de navegación que siguen funcionando con un diálogo abierto, para decidir con contexto.
    ///
    /// Re Pág/Av Pág desplazan el chat salvo en la aprobación de un plan, donde desplazan el plan.
    fn passes_dialog(&self, cmd: Option<Cmd>, key: &KeyEvent) -> bool {
        let plan = self.sessions.get(self.active).and_then(|s| s.state.pending.as_ref()).is_some_and(|r| r.is_plan());
        match cmd {
            Some(Cmd::PrevTab | Cmd::NextTab | Cmd::Interrupt | Cmd::PanelUp | Cmd::PanelDown | Cmd::NewSession | Cmd::Settings) => true,
            Some(Cmd::ChatUp | Cmd::ChatDown) => !plan,
            _ => self.keys.goto_tab(key).is_some(),
        }
    }

    /// Ejecuta un atajo de navegación; true siempre (hay que redibujar).
    fn navigate(&mut self, cmd: Option<Cmd>, key: &KeyEvent) -> bool {
        if let Some(tab) = self.keys.goto_tab(key) {
            self.switch(tab);
            return true;
        }
        match cmd {
            Some(Cmd::PrevTab) => self.cycle(-1),
            Some(Cmd::NextTab) => self.cycle(1),
            Some(Cmd::Interrupt) => self.do_action(Action::Interrupt),
            Some(Cmd::PanelUp) => self.scroll_panel(PAGE_STEP as isize),
            Some(Cmd::PanelDown) => self.scroll_panel(-(PAGE_STEP as isize)),
            Some(Cmd::ChatUp) => self.scroll_chat(PAGE_STEP as isize),
            Some(Cmd::ChatDown) => self.scroll_chat(-(PAGE_STEP as isize)),
            Some(Cmd::NewSession) => self.modal = Some(Modal::start()),
            Some(Cmd::Settings) => self.open_settings(),
            _ => {}
        }
        true
    }

    /// Teclas del diálogo de permiso (o de aprobación de plan) de la pestaña activa.
    ///
    /// Permiso: `y`/Enter permite, `s` permite y recuerda en la sesión, `a` permite siempre (se guarda en el proyecto),
    /// `n`/Esc deniega, `d` deniega con motivo. Plan: `y`/Enter aprueba en `claude.plan_approve_mode`, `e` en acceptEdits,
    /// `m` en default, `d` pide cambios, `n`/Esc lo rechaza; ↑↓ y PgUp/PgDn desplazan el plan. En un permiso, ↑↓ desplazan
    /// el diff o el comando si no caben.
    fn permission_key(&mut self, key: KeyEvent) {
        let approve_mode = self.cfg.claude.plan_approve_mode.clone();
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        let Some(req) = s.state.pending.as_ref() else { return };
        let reply = match (req.is_plan(), key.code) {
            (_, KeyCode::Char('n') | KeyCode::Esc) => Some(PermissionReply::Deny(String::new())),
            (_, KeyCode::Char('d')) => {
                s.ui.deny_draft = Some(s.editor.text());
                s.editor.clear();
                None
            }
            (true, KeyCode::Char('y') | KeyCode::Enter) => Some(PermissionReply::Allow(vec![set_mode_update(&approve_mode)])),
            (true, KeyCode::Char('e')) => Some(PermissionReply::Allow(vec![set_mode_update("acceptEdits")])),
            (true, KeyCode::Char('m')) => Some(PermissionReply::Allow(vec![set_mode_update("default")])),
            (_, KeyCode::Up) => {
                s.ui.perm_scroll = s.ui.perm_scroll.saturating_sub(1);
                None
            }
            (_, KeyCode::Down) => {
                s.ui.perm_scroll = s.ui.perm_scroll.saturating_add(1);
                None
            }
            (true, KeyCode::PageUp) => {
                s.ui.perm_scroll = s.ui.perm_scroll.saturating_sub(PAGE_STEP as u16);
                None
            }
            (true, KeyCode::PageDown) => {
                s.ui.perm_scroll = s.ui.perm_scroll.saturating_add(PAGE_STEP as u16);
                None
            }
            (false, KeyCode::Char('y') | KeyCode::Enter) => Some(PermissionReply::Allow(Vec::new())),
            (false, KeyCode::Char('s')) => Some(PermissionReply::Allow(req.rules_for(true))).filter(|r| *r != PermissionReply::Allow(Vec::new())),
            (false, KeyCode::Char('a')) => Some(PermissionReply::Allow(req.rules_for(false))).filter(|r| *r != PermissionReply::Allow(Vec::new())),
            _ => None,
        };
        if let Some(reply) = reply {
            s.answer_permission(reply);
        }
    }

    /// Abre la búsqueda en el chat (o la cierra si ya estaba abierta).
    fn toggle_search(&mut self) {
        if let Some(s) = self.sessions.get_mut(self.active) {
            s.ui.search = match s.ui.search.take() {
                Some(_) => None,
                None => Some(crate::ui::chat::ChatSearch::default()),
            };
        }
    }

    /// Teclas de la búsqueda: escribir filtra, ↑/Enter van a la coincidencia anterior, ↓ a la siguiente, Esc cierra.
    fn search_key(&mut self, key: KeyEvent) {
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        let Some(search) = s.ui.search.as_mut() else { return };
        match key.code {
            KeyCode::Esc => s.ui.search = None,
            KeyCode::Up | KeyCode::Enter => {
                search.back = (search.back + 1).min(search.total.saturating_sub(1));
                search.jump = true;
            }
            KeyCode::Down => {
                search.back = search.back.saturating_sub(1);
                search.jump = true;
            }
            KeyCode::Backspace => {
                search.query.pop();
                search.back = 0;
                search.jump = true;
            }
            KeyCode::Char(c) if !key.modifiers.intersects(KeyModifiers::CONTROL | KeyModifiers::ALT) => {
                search.query.push(c);
                search.back = 0;
                search.jump = true;
            }
            _ => {}
        }
    }

    /// Teclas mientras se escribe el motivo de una denegación: Enter la envía, Esc vuelve al diálogo.
    fn deny_reason_key(&mut self, key: KeyEvent) {
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        match key.code {
            KeyCode::Enter if key.modifiers.is_empty() => {
                let reason = s.editor.text();
                s.answer_permission(PermissionReply::Deny(reason));
            }
            KeyCode::Esc => s.cancel_reason(),
            _ => {
                s.editor.handle_key(key);
            }
        }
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

    /// Relanza `claude` en la pestaña activa si su proceso terminó.
    fn restart_active(&mut self) {
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        if let Err(e) = s.restart(&self.cfg) {
            s.state.chat.push(crate::model::ChatItem::Note(format!("no se reinició: {e}")));
        }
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
        let plain = key.modifiers.is_empty();
        if s.ui.popup.is_some() && plain {
            match key.code {
                KeyCode::Up => return s.ui.popup.iter_mut().for_each(|p| p.move_by(-1)),
                KeyCode::Down => return s.ui.popup.iter_mut().for_each(|p| p.move_by(1)),
                // Enter con la palabra ya completa (p. ej. `/compact`) cierra la lista y envía.
                KeyCode::Enter if s.ui.popup.as_ref().is_some_and(|p| p.selected().is_some_and(|i| i.insert.trim() == p.word)) => s.ui.popup = None,
                KeyCode::Tab | KeyCode::Enter => return s.accept_popup(),
                KeyCode::Esc => return s.dismiss_popup(),
                _ => {}
            }
        }
        let with_images = s.editor.is_empty() && !s.attachments.is_empty();
        let submitted = match key.code {
            KeyCode::Char('v') if key.modifiers == KeyModifiers::CONTROL => {
                s.paste_image();
                return;
            }
            KeyCode::Backspace if plain && with_images => {
                s.remove_last_attachment();
                return;
            }
            KeyCode::Enter if plain && with_images => Some(String::new()),
            _ => match s.editor.handle_key(key) {
                KeyOutcome::Submit(text) => Some(text),
                _ => None,
            },
        };
        s.refresh_popup();
        let Some(text) = submitted else { return };
        if let Some((name, arg)) = crate::export::local_command(&text) {
            return Self::run_local(s, name, &arg);
        }
        if s.exited {
            let restart = self.keys.label(Cmd::Restart);
            s.state.chat.push(crate::model::ChatItem::Note(format!("la sesión terminó: {restart} la reinicia · el texto sigue en la entrada")));
            s.editor.set_text(&text);
        } else {
            s.ui.chat_scroll = 0;
            s.submit(&text);
        }
    }

    /// Ejecuta un comando `/` local de la app (no llega al agente).
    fn run_local(s: &mut Session, name: &str, arg: &str) {
        match name {
            "export" => {
                let path = crate::export::target_path(&s.cwd, arg, store::now_secs());
                let note = match crate::export::write_chat(&s.state, &format!("{} · {}", s.project, s.name), &path) {
                    Ok(p) => crate::model::ChatItem::Note(format!("conversación exportada a {}", p.display())),
                    Err(e) => crate::model::ChatItem::Error(format!("no se pudo exportar: {e}")),
                };
                s.state.chat.push(note);
            }
            _ => s.state.chat.push(crate::model::ChatItem::Error(format!("comando local desconocido: /{name}"))),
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
            Some(Modal::Settings(SettingsModal { editing: Some(editor), .. })) => editor.insert_str(text),
            Some(_) => return false,
            None => match self.sessions.get_mut(self.active) {
                Some(s) => {
                    let images = attach::image_paths_in_paste(text);
                    if !images.is_empty() {
                        s.attach_paths(&images);
                    } else if text.is_empty() {
                        // Windows Terminal pega vacío si el portapapeles solo tiene una imagen.
                        s.paste_image();
                    } else {
                        s.editor.insert_str(text);
                    }
                    s.refresh_popup();
                }
                None => return false,
            },
        }
        true
    }

    fn click_modal(&mut self, row: u16, col: u16) -> bool {
        let hit = self.modal_hits.iter().find(|(r, _)| col >= r.x && col < r.x + r.width && row == r.y).map(|(_, i)| *i);
        let Some(i) = hit else { return false };
        match &mut self.modal {
            Some(Modal::Projects { sel, .. } | Modal::Sessions { sel, .. }) => {
                *sel = i;
                self.modal_key(KeyEvent::new(KeyCode::Enter, KeyModifiers::NONE));
                true
            }
            Some(Modal::Plans(m)) if m.viewing.is_none() => {
                m.sel = i;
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

    fn modal_key(&mut self, key: KeyEvent) {
        let Some(modal) = self.modal.take() else { return };
        self.modal = match modal {
            Modal::Projects { query, sel } => self.projects_key(key, query, sel),
            Modal::AddPath { editor, error } => self.add_path_key(key, editor, error),
            Modal::Rename { index, editor } => self.rename_key(key, index, editor),
            Modal::Sessions { project, items, query, sel } => self.sessions_key(key, project, items, query, sel),
            Modal::ConfirmClose => self.confirm_key(key),
            Modal::ConfirmQuit => self.confirm_quit_key(key),
            Modal::Plans(plans) => self.plans_key(key, plans),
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
    fn open_settings(&mut self) {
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
    fn open_plans(&mut self) {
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
            KeyCode::Char('a') if ctrl => return Some(Modal::AddPath { editor: Editor::new(), error: None }),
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
            KeyCode::Enter if on_add => return Some(Modal::AddPath { editor: Editor::new(), error: None }),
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

    fn add_path_key(&mut self, key: KeyEvent, mut editor: Editor, error: Option<String>) -> Option<Modal> {
        if key.code == KeyCode::Esc {
            return Some(Modal::start());
        }
        match editor.handle_key(key) {
            KeyOutcome::Submit(text) => match self.projects.add(&text, None) {
                Ok(_) => {
                    self.save_projects();
                    let project = self.projects.projects.len() - 1;
                    self.load_previous(project);
                    Some(Modal::Sessions { project, items: Vec::new(), query: String::new(), sel: 0 })
                }
                Err(e) => Some(Modal::AddPath { editor, error: Some(e.to_string()) }),
            },
            _ => Some(Modal::AddPath { editor, error }),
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

    fn modal_view(&self) -> Option<ModalView> {
        let now = store::now_secs();
        if matches!(&self.modal, Some(Modal::Plans(m)) if m.viewing.is_some()) {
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
            Modal::AddPath { editor, error } => ModalView {
                title: "AGREGAR PROYECTO".into(),
                input_label: "ruta: ".into(),
                input: Some((editor.text(), editor.cursor().1)),
                error: error.clone(),
                hint: "Enter agrega (acepta ~) · Esc vuelve".into(),
                ..ModalView::default()
            },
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
            Modal::Swarm { .. } => return None,
            Modal::Settings(m) => Self::settings_view(m),
        })
    }

    /// Vista del panel CONFIG: buscador (o editor de la opción), filas, ayuda de la opción y dónde se guarda.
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

    /// Texto del pie que reemplaza a los atajos en situaciones especiales (motivo de denegación); vacío si no hay.
    fn footer(&self) -> String {
        match self.sessions.get(self.active).filter(|s| s.ui.deny_draft.is_some() && s.state.pending.is_some()) {
            Some(s) => {
                let what = if s.state.pending.as_ref().is_some_and(|r| r.is_plan()) { "qué cambiar del plan" } else { "el motivo" };
                format!("escribe {what} · Enter lo envía · Esc vuelve al diálogo")
            }
            None => String::new(),
        }
    }

    /// Atajos del pie según lo que pasa en la pestaña activa, del más útil al menos; el pie muestra los que caben.
    fn hints(&self) -> Vec<(String, String)> {
        let k = &self.keys;
        let pair = |cmd: Cmd, label: &str| (k.label(cmd), label.to_string());
        let active = self.sessions.get(self.active);
        if active.is_some_and(|s| s.exited) {
            return vec![pair(Cmd::Restart, "reinicia y retoma"), pair(Cmd::CloseTab, "cierra"), pair(Cmd::NewSession, "nueva"), pair(Cmd::Quit, "sale")];
        }
        let mut hints = Vec::new();
        if active.is_none() {
            hints.push(pair(Cmd::NewSession, "nueva sesión"));
        } else if active.is_some_and(|s| s.is_busy()) {
            hints.push(pair(Cmd::Interrupt, "interrumpe"));
            hints.push(("Enter".into(), "encola".into()));
        } else {
            hints.push(("Enter".into(), "envía".into()));
            hints.push(("Ctrl+J".into(), "salto".into()));
        }
        hints.push(pair(Cmd::Quit, "sale"));
        hints.extend([pair(Cmd::NewSession, "nueva"), pair(Cmd::PermMode, "modo"), pair(Cmd::Model, "modelo"), pair(Cmd::Search, "busca"), pair(Cmd::Settings, "config")]);
        if self.sessions.len() > 1 {
            hints.push((format!("{}/{}", k.label(Cmd::PrevTab), k.label(Cmd::NextTab)), format!("pestañas ({})", k.goto_label())));
        }
        hints.extend([pair(Cmd::ChatMode, "chat"), pair(Cmd::Plans, "planes"), pair(Cmd::CopyLast, "copia"), pair(Cmd::CloseTab, "cierra")]);
        hints
    }

    /// Dibuja la pantalla completa.
    pub fn draw(&mut self, f: &mut Frame) {
        let tabs: Vec<_> = self.sessions.iter().map(Session::tab_info).collect();
        let footer = self.notice.clone().unwrap_or_else(|| self.footer());
        let hints = self.hints();
        let theme = self.theme;
        let no_flows: &[WorkflowRun] = &[];
        let hits = match self.sessions.get_mut(self.active) {
            Some(s) => {
                let screen = Screen { state: &s.state, flows: &s.flows, editor: &s.editor, attachments: &s.attachments, cfg: &self.cfg, theme: &theme, tabs: &tabs, active_tab: self.active, footer: &footer, hints: &hints, home: self.home.as_deref(), usage: &self.usage };
                ui::draw(f, &screen, &mut s.ui)
            }
            None => {
                let screen = Screen { state: &self.empty_state, flows: no_flows, editor: &self.empty_editor, attachments: &[], cfg: &self.cfg, theme: &theme, tabs: &tabs, active_tab: 0, footer: &footer, hints: &hints, home: self.home.as_deref(), usage: &self.usage };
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
        if let Some(Modal::Plans(m)) = &mut self.modal {
            let title = m.selected().map(|p| p.title.clone()).unwrap_or_default();
            if let Some((text, scroll)) = &mut m.viewing {
                ui::plans::draw(f, &format!("PLAN · {title}"), text, scroll, Some(("i", "pedir que lo implemente")), "volver a la lista", &theme);
            }
        }
        if let Some(Modal::Swarm { scroll }) = &mut self.modal {
            let state = self.sessions.get(self.active).map_or(&self.empty_state, |s| &s.state);
            let text = ui::swarm::history_md(state, Instant::now());
            let title = format!("HISTORIAL DEL SWARM · rondas: {}", state.swarm_rounds());
            ui::plans::draw(f, &title, &text, scroll, None, "cerrar", &theme);
        }
        if let Some(s) = self.startup.as_ref().filter(|s| !s.hidden) {
            self.startup_frame += 1;
            ui::startup::draw(f, s, self.startup_frame, &theme);
        }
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
        let keys = cfg.keymap().expect("atajos por defecto");
        App::new(cfg, Theme::mono(), keys, dir)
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
            app.on_key(ctrl('a'));
            for c in p.to_string_lossy().chars() {
                app.on_key(key(KeyCode::Char(c)));
            }
            app.on_key(key(KeyCode::Enter));
            assert!(matches!(app.modal, Some(Modal::Sessions { .. })), "tras agregar elige sesión");
            app.on_key(key(KeyCode::Enter));
            assert!(app.modal.is_none());
            app.on_key(key(KeyCode::F(2)));
        }
        app.modal = None;
        assert_eq!(app.sessions.len(), 2);
        assert_eq!(app.active, 1);
        app.on_key(key(KeyCode::F(5)));
        assert_eq!(app.active, 0);
        app.on_key(key(KeyCode::F(6)));
        assert_eq!(app.active, 1);
        app.on_key(KeyEvent::new(KeyCode::Left, KeyModifiers::ALT));
        assert_eq!(app.active, 1, "Alt+flecha es de Zellij: la app no lo toma");
        app.on_key(KeyEvent::new(KeyCode::Char('2'), KeyModifiers::ALT));
        assert_eq!(app.active, 1);
        let s = screen(&mut app, 140, 40);
        assert!(s.contains("proj-a") && s.contains("proj-b"), "las dos pestañas se ven");
        app.save();
        let saved = SavedSessions::load(&state).expect("guardado");
        assert_eq!(saved.sessions.len(), 2);
        let _ = std::fs::remove_dir_all(&state);
    }

    fn type_text(app: &mut App, text: &str) {
        for c in text.chars() {
            app.on_key(key(KeyCode::Char(c)));
        }
    }

    #[test]
    fn el_buscador_filtra_proyectos_y_abre_el_elegido() {
        let alpha = temp("buscar-alpha");
        let beta = temp("buscar-beta");
        let mut app = app_with_cat(None);
        app.projects.add(&alpha.to_string_lossy(), Some("Alfa Facturas")).expect("alfa");
        app.projects.add(&beta.to_string_lossy(), Some("Beta Pueblos")).expect("beta");
        app.on_key(key(KeyCode::F(2)));
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("PROYECTOS 2/2") && s.contains("buscar:"));
        type_text(&mut app, "pueb");
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("PROYECTOS 1/2") && s.contains("Beta Pueblos") && !s.contains("Alfa Facturas"));
        app.on_key(key(KeyCode::Esc));
        assert!(matches!(&app.modal, Some(Modal::Projects { query, .. }) if query.is_empty()), "Esc limpia la búsqueda");
        type_text(&mut app, "alf");
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(app.modal, Some(Modal::Sessions { .. })));
        app.on_key(key(KeyCode::Enter));
        assert_eq!(app.sessions.len(), 1);
        assert_eq!(app.sessions[0].project, "Alfa Facturas");
    }

    #[test]
    fn las_letras_del_buscador_no_disparan_comandos_y_sin_resultados_se_avisa() {
        let proj = temp("buscar-gamma");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), Some("Gamma")).expect("gamma");
        app.on_key(key(KeyCode::F(2)));
        type_text(&mut app, "ard");
        assert!(matches!(&app.modal, Some(Modal::Projects { query, .. }) if query == "ard"), "a, r y d se escriben, no son comandos");
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("Ningún proyecto coincide") && s.contains("agregar proyecto"));
        app.on_key(key(KeyCode::Backspace));
        assert!(matches!(&app.modal, Some(Modal::Projects { query, .. }) if query == "ar"));
        assert!(!screen(&mut app, 120, 40).contains("Ningún proyecto coincide"), "«ar» sí coincide con la ruta");
        type_text(&mut app, "zz");
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(app.modal, Some(Modal::AddPath { .. })), "sin coincidencias Enter cae en «agregar proyecto»");
    }

    #[test]
    fn config_cambia_opciones_las_guarda_y_las_aplica_al_momento() {
        let dir = temp("config-panel");
        let mut app = app_with_cat(None);
        app.config_path = Some(dir.join("config.toml"));
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        assert!(matches!(app.modal, Some(Modal::Settings(_))), "Alt+S abre CONFIG");
        type_text(&mut app, "ui chat_mode");
        app.on_key(key(KeyCode::Right));
        assert_eq!(app.cfg.ui.chat_mode, "original", "hacker → original, aplicado en caliente");
        assert!(std::fs::read_to_string(dir.join("config.toml")).expect("guardado").contains("chat_mode = \"original\""));
        app.on_key(key(KeyCode::Esc));
        type_text(&mut app, "codex model");
        app.on_key(key(KeyCode::Down));
        app.on_key(key(KeyCode::Up));
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(&app.modal, Some(Modal::Settings(m)) if m.editing.is_some()), "el texto se edita");
        type_text(&mut app, "gpt-6-sol");
        app.on_key(key(KeyCode::Enter));
        assert_eq!(app.cfg.codex().model, "gpt-6-sol");
        app.on_key(key(KeyCode::Delete));
        assert_eq!(app.cfg.codex().model, "", "Supr vuelve al valor por defecto");
        app.on_key(key(KeyCode::Esc));
        app.on_key(key(KeyCode::Esc));
        assert!(app.modal.is_none());
    }

    #[test]
    fn el_panel_config_se_dibuja_con_secciones_y_ayuda() {
        let mut app = app_with_cat(None);
        app.config_path = Some(PathBuf::from("/tmp/config.toml"));
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        type_text(&mut app, "sandbox");
        let mut t = ratatui::Terminal::new(ratatui::backend::TestBackend::new(120, 30)).expect("terminal");
        t.draw(|f| app.draw(f)).expect("dibuja");
        let rows: Vec<String> = t.backend().buffer().content().chunks(120).map(|r| r.iter().map(|c| c.symbol()).collect::<String>()).collect();
        let screen = rows.join("\n");
        assert!(screen.contains("CONFIG") && screen.contains("Codex") && screen.contains("workspace-write"), "{screen}");
        assert!(screen.contains("sesiones nuevas"), "{screen}");
        assert!(!screen.contains("(vacío)"), "el sandbox no se ofrece para Cursor: {screen}");
    }

    #[test]
    fn el_buscador_de_sesiones_filtra_por_titulo() {
        let proj = temp("buscar-sesiones");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), Some("P")).expect("p");
        let mk = |id: &str, title: &str| PreviousSession { session_id: id.into(), title: title.into(), modified: 0, messages_hint: 1 };
        app.modal = Some(Modal::Sessions { project: 0, items: vec![mk("a1", "Arreglar login"), mk("b2", "Migración de base")], query: String::new(), sel: 0 });
        type_text(&mut app, "migra");
        let view = app.modal_view().expect("vista");
        assert_eq!(view.rows.len(), 4, "nueva sesión con cada agente + una coincidencia");
        assert!(view.rows[0].contains("Claude") && view.rows[1].contains("Codex") && view.rows[2].contains("Cursor"));
        assert!(view.rows[3].contains("Migración"));
    }

    #[test]
    fn la_nueva_sesion_abre_el_agente_elegido_y_lo_guarda() {
        let proj = temp("elegir-agente");
        let state = temp("elegir-agente-estado");
        let mut app = app_with_cat(Some(state.clone()));
        app.cfg = Config::parse(&format!("[claude]\nbin = {:?}\n[codex]\nbin = {:?}\n", fake_claude(), fake_claude())).expect("config");
        app.projects.add(&proj.to_string_lossy(), Some("P")).expect("p");
        app.modal = Some(Modal::Sessions { project: 0, items: Vec::new(), query: String::new(), sel: 1 });
        app.on_key(key(KeyCode::Enter));
        assert_eq!(app.sessions.len(), 1);
        assert_eq!(app.sessions[0].backend, BackendKind::Codex);
        app.save();
        assert_eq!(SavedSessions::load(&state).expect("guardado").sessions[0].backend, "codex");
    }

    #[test]
    fn salir_funciona_tambien_con_una_ventana_abierta_y_sin_sesiones() {
        let mut app = app_with_cat(None);
        app.restore();
        assert!(app.modal.is_some() && app.sessions.is_empty());
        app.on_key(key(KeyCode::F(10)));
        assert!(app.quit);
    }

    #[test]
    fn con_un_permiso_abierto_se_puede_cambiar_de_pestana_y_leer_el_chat() {
        let proj = temp("permiso-navega");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.open_project(0, None);
        app.sessions[1].state.pending = Some(request("Bash", serde_json::json!({"command": "ls"})));
        press(&mut app, KeyCode::PageUp);
        assert!(app.sessions[1].ui.chat_scroll > 0, "Re Pág desplaza el chat");
        press(&mut app, KeyCode::F(5));
        assert_eq!(app.active, 0, "F5 cambia de pestaña");
        assert!(app.sessions[1].state.pending.is_some(), "el permiso sigue esperando");
        app.sessions[0].state.pending = Some(request("ExitPlanMode", serde_json::json!({"plan": "x"})));
        press(&mut app, KeyCode::PageDown);
        assert!(app.sessions[0].ui.perm_scroll > 0, "en un plan, Av Pág desplaza el plan");
    }

    #[test]
    fn una_pestana_de_fondo_que_termina_avisa_y_queda_marcada_hasta_verla() {
        let proj = temp("aviso-fondo");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.open_project(0, None);
        app.sessions[0].state.busy = true;
        app.tick(false);
        assert!(app.alert.is_none(), "trabajar no avisa");
        app.sessions[0].state.busy = false;
        app.tick(false);
        assert_eq!(app.alert.take().as_deref(), Some("\x07"));
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Done);
        app.tick(false);
        assert!(app.alert.is_none(), "una sola vez");
        press(&mut app, KeyCode::F(5));
        app.tick(false);
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Idle, "al verla se borra");
        app.cfg.ui.notify = "off".into();
        app.sessions[1].state.pending = Some(request("Bash", serde_json::json!({})));
        app.tick(false);
        assert!(app.alert.is_none(), "con notify = off no suena");
    }

    #[test]
    fn la_pantalla_de_verificacion_se_ve_y_se_cierra_sola_si_todo_esta_al_dia() {
        use crate::sync::{COMPONENTS, Progress};
        let mut app = app_with_cat(None);
        let (tx, rx) = std::sync::mpsc::channel();
        app.startup = Some(Startup::new(rx));
        tx.send(Progress::Checking(0)).expect("send");
        app.tick(false);
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("verificando la instalación") && s.contains("skills") && s.contains("verificando…"), "{s}");
        for i in 0..COMPONENTS.len() {
            tx.send(Progress::Done { index: i, applied: 0, foreign: Vec::new(), errors: Vec::new(), notes: Vec::new() }).expect("send");
        }
        tx.send(Progress::Finished).expect("send");
        if let Some(st) = app.startup.as_mut() {
            st.started -= crate::startup::MIN_SHOWN;
        }
        app.tick(false);
        assert!(app.startup.is_none(), "al día: se cierra sola");
    }

    #[test]
    fn con_cambios_la_pantalla_espera_una_tecla_y_deja_el_resumen() {
        use crate::sync::Progress;
        let mut app = app_with_cat(None);
        let (tx, rx) = std::sync::mpsc::channel();
        app.startup = Some(Startup::new(rx));
        tx.send(Progress::Done { index: 1, applied: 2, foreign: vec!["escribir ~/.codex/AGENTS.md".into()], errors: Vec::new(), notes: Vec::new() }).expect("send");
        tx.send(Progress::Finished).expect("send");
        app.tick(false);
        assert!(screen(&mut app, 120, 30).contains("ajeno, sin tocar"));
        assert!(app.startup.is_some(), "espera a que se lea");
        press(&mut app, KeyCode::Char('x'));
        assert!(app.startup.is_none() && app.notice.as_deref().is_some_and(|n| n.contains("ajenos")));
        assert!(app.sessions.is_empty() && app.modal.is_none(), "la tecla no hizo nada más");
    }

    #[test]
    fn export_guarda_el_chat_sin_mandarlo_al_agente() {
        let proj = temp("exportar");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].state.chat.push(crate::model::ChatItem::Assistant("respuesta guardable".into()));
        type_text(&mut app, "/export mio.md");
        app.sessions[0].ui.popup = None;
        press(&mut app, KeyCode::Enter);
        assert!(!app.sessions[0].state.busy, "no se envió al agente");
        let saved = std::fs::read_to_string(proj.join("mio.md")).expect("exportado");
        assert!(saved.contains("respuesta guardable"));
        assert!(app.sessions[0].state.chat.iter().any(|c| matches!(c, crate::model::ChatItem::Note(n) if n.contains("mio.md"))));
    }

    #[test]
    fn salir_con_un_turno_en_marcha_pide_confirmacion() {
        let proj = temp("salir-ocupado");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].state.busy = true;
        press(&mut app, KeyCode::F(10));
        assert!(!app.quit && matches!(app.modal, Some(Modal::ConfirmQuit)));
        assert!(screen(&mut app, 120, 30).contains("turnos en marcha"));
        press(&mut app, KeyCode::Esc);
        assert!(!app.quit && app.modal.is_none(), "Esc sigue");
        press(&mut app, KeyCode::F(10));
        press(&mut app, KeyCode::F(10));
        assert!(app.quit, "F10 dos veces sale");
    }

    #[test]
    fn las_sesiones_se_guardan_solas_al_cambiar() {
        let state = temp("autosave");
        let proj = temp("autosave-proj");
        let mut app = app_with_cat(Some(state.clone()));
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.tick(false);
        assert_eq!(SavedSessions::load(&state).expect("guardado").sessions.len(), 1, "sin salir de la app");
        app.sessions[0].state.session_id = "abc".into();
        app.tick(false);
        assert_eq!(SavedSessions::load(&state).expect("guardado").sessions[0].session_id.as_deref(), Some("abc"));
    }

    #[test]
    fn si_la_sesion_termino_el_texto_no_se_pierde() {
        let proj = temp("texto-terminada");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].exited = true;
        type_text(&mut app, "no me pierdas");
        press(&mut app, KeyCode::Enter);
        assert_eq!(app.sessions[0].editor.text(), "no me pierdas");
    }

    #[test]
    fn el_pie_muestra_los_atajos_configurados() {
        let mut cfg = Config::default();
        cfg.keys.new_session = "ctrl+b".into();
        cfg.claude.bin = fake_claude();
        let keys = cfg.keymap().expect("atajos");
        let app = App::new(cfg, Theme::mono(), keys, None);
        let hints = app.hints();
        assert_eq!(hints[0], ("Ctrl+B".to_string(), "nueva sesión".to_string()), "sin sesiones lo primero es abrir una");
        assert!(hints.iter().any(|(k, l)| k == "F10" && l == "sale"), "{hints:?}");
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
        app.sessions[0].state.pending = Some(request("Bash", serde_json::json!({})));
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Permission);
        app.on_key(KeyEvent::new(KeyCode::Char('y'), KeyModifiers::ALT));
        assert!(app.sessions[0].state.pending.is_none());
    }

    fn request(tool: &str, input: serde_json::Value) -> crate::model::PermissionRequest {
        crate::model::PermissionRequest { request_id: "r".into(), tool: tool.into(), input, suggestions: Vec::new(), description: String::new() }
    }

    fn press(app: &mut App, code: KeyCode) {
        app.on_key(KeyEvent::new(code, KeyModifiers::NONE));
    }

    #[test]
    fn pedir_cambios_al_plan_usa_el_editor_y_conserva_el_borrador() {
        let proj = temp("proj-plan");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].editor.set_text("borrador");
        app.sessions[0].state.pending = Some(request("ExitPlanMode", serde_json::json!({"plan": "# Plan\n1. hacer"})));
        press(&mut app, KeyCode::Char('d'));
        assert!(app.sessions[0].ui.deny_draft.is_some() && app.sessions[0].editor.is_empty(), "el editor queda libre para el motivo");
        for c in "más corto".chars() {
            press(&mut app, KeyCode::Char(c));
        }
        press(&mut app, KeyCode::Enter);
        assert!(app.sessions[0].state.pending.is_none(), "Enter envía el motivo");
        assert_eq!(app.sessions[0].editor.text(), "borrador", "vuelve lo que había escrito");
        assert!(app.sessions[0].ui.deny_draft.is_none());
    }

    #[test]
    fn las_sesiones_anteriores_llegan_sin_bloquear_el_selector() {
        let mut app = app_with_cat(None);
        let (tx, rx) = std::sync::mpsc::channel();
        app.previous_task = Some(Task::from_receiver(rx));
        app.previous_for = Some(0);
        app.modal = Some(Modal::Sessions { project: 0, items: Vec::new(), query: String::new(), sel: 0 });
        assert!(screen(&mut app, 120, 30).contains("cargando sesiones anteriores"));
        assert!(!app.tick(false), "sin resultados todavía no cambia nada");
        tx.send(vec![PreviousSession { session_id: "abc12345".into(), title: "Arreglar login".into(), modified: 0, messages_hint: 3 }]).expect("send");
        assert!(app.tick(false));
        assert!(matches!(&app.modal, Some(Modal::Sessions { items, .. }) if items.len() == 1));
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("Arreglar login") && !s.contains("cargando"));
    }

    #[test]
    fn los_planes_guardados_se_buscan_se_leen_y_se_cierran() {
        let dir = temp("planes");
        std::fs::write(dir.join("p.md"), "# Migrar a Postgres\n\n- **paso uno**\n").expect("plan");
        let mut app = app_with_cat(None);
        app.modal = Some(Modal::Plans(PlansModal::new(list_plans(&dir))));
        assert!(screen(&mut app, 120, 30).contains("Migrar a Postgres"));
        press(&mut app, KeyCode::Enter);
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("PLAN · Migrar a Postgres") && s.contains("paso uno"), "{s}");
        press(&mut app, KeyCode::Esc);
        assert!(matches!(&app.modal, Some(Modal::Plans(m)) if m.viewing.is_none()), "Esc vuelve a la lista");
        press(&mut app, KeyCode::Esc);
        assert!(app.modal.is_none());
    }

    #[test]
    fn f12_abre_el_historial_del_swarm_y_esc_lo_cierra() {
        let mut app = app_with_cat(None);
        app.on_key(KeyEvent::new(KeyCode::F(12), KeyModifiers::NONE));
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("HISTORIAL DEL SWARM · rondas: 0") &&s.contains("Aún no se lanzaron"), "{s}");
        press(&mut app, KeyCode::Esc);
        assert!(app.modal.is_none());
        app.do_action(Action::SwarmHistory);
        assert!(matches!(app.modal, Some(Modal::Swarm { .. })), "el botón de la caja SWARM también lo abre");
    }

    #[test]
    fn alt_y_con_el_motivo_a_medias_no_contamina_la_siguiente_peticion() {
        let proj = temp("proj-cola");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].editor.set_text("borrador");
        app.sessions[0].state.pending = Some(request("Bash", serde_json::json!({"command": "ls"})));
        app.sessions[0].state.queued.push_back(crate::model::PermissionRequest { request_id: "r2".into(), ..request("Bash", serde_json::json!({})) });
        press(&mut app, KeyCode::Char('d'));
        press(&mut app, KeyCode::Char('x'));
        app.on_key(KeyEvent::new(KeyCode::Char('y'), KeyModifiers::ALT));
        let s = &app.sessions[0];
        assert_eq!(s.state.pending.as_ref().map(|r| r.request_id.as_str()), Some("r2"));
        assert!(s.ui.deny_draft.is_none(), "la siguiente petición no abre en modo motivo");
        assert_eq!(s.editor.text(), "borrador");
    }

    #[test]
    fn arrastrar_una_imagen_la_adjunta_y_se_envia_con_enter() {
        let proj = temp("proj-img");
        let img = proj.join("captura 1.png");
        std::fs::write(&img, [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]).expect("png");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.on_paste(&format!("\"{}\"", img.display()));
        assert_eq!(app.sessions[0].attachments.len(), 1);
        assert!(app.sessions[0].editor.is_empty(), "la ruta no se escribe como texto");
        assert!(screen(&mut app, 140, 30).contains("captura 1.png · 8 B"));
        press(&mut app, KeyCode::Backspace);
        assert!(app.sessions[0].attachments.is_empty(), "Retroceso con la entrada vacía la quita");
        app.on_paste(&img.display().to_string());
        press(&mut app, KeyCode::Enter);
        assert!(app.sessions[0].attachments.is_empty(), "se envió");
        let chat = &app.sessions[0].state.chat;
        assert!(chat.iter().any(|c| matches!(c, crate::model::ChatItem::User(t) if t.contains("📎 captura 1.png"))), "{chat:?}");
        app.on_paste("hola /tmp/x.png");
        assert_eq!(app.sessions[0].editor.text(), "hola /tmp/x.png", "texto normal se pega como texto");
    }

    #[test]
    fn el_modo_seleccion_suelta_el_raton_y_avisa_hasta_salir() {
        let mut app = app_with_cat(None);
        press(&mut app, KeyCode::F(9));
        assert!(!app.mouse_capture && app.notice.as_deref().is_some_and(|n| n.contains("MODO SELECCIÓN")));
        press(&mut app, KeyCode::Char('x'));
        assert!(app.notice.is_some(), "el aviso sigue mientras se selecciona");
        press(&mut app, KeyCode::F(9));
        assert!(app.mouse_capture && app.notice.is_none());
        app.on_key(KeyEvent::new(KeyCode::Char('c'), KeyModifiers::ALT));
        assert!(app.notice.as_deref().is_some_and(|n| n.contains("ninguna respuesta")), "sin respuestas no copia");
    }

    #[test]
    fn arroba_sugiere_archivos_del_proyecto_y_tab_completa() {
        let proj = temp("proj-arroba");
        std::fs::write(proj.join("README.md"), "hola").expect("readme");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        let start = Instant::now();
        while app.sessions[0].files.is_empty() && start.elapsed() < std::time::Duration::from_secs(5) {
            app.tick(false);
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        for c in "lee @rea".chars() {
            press(&mut app, KeyCode::Char(c));
        }
        assert!(screen(&mut app, 140, 30).contains("ARCHIVOS"), "se abre la lista");
        press(&mut app, KeyCode::Tab);
        assert_eq!(app.sessions[0].editor.text(), "lee @README.md ");
        assert!(app.sessions[0].ui.popup.is_none());
        press(&mut app, KeyCode::Char('@'));
        assert!(app.sessions[0].ui.popup.is_some());
        press(&mut app, KeyCode::Esc);
        press(&mut app, KeyCode::Char('z'));
        assert!(app.sessions[0].ui.popup.is_none(), "Esc la cierra y «@z» no coincide con nada");
    }

    #[test]
    fn la_barra_sugiere_comandos_y_enter_envia_el_completo() {
        let proj = temp("proj-barra");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].state.slash_commands = vec![crate::event::SlashCommand { name: "compact".into(), description: "Compacta el contexto".into() }];
        for c in "/compact".chars() {
            press(&mut app, KeyCode::Char(c));
        }
        assert!(screen(&mut app, 140, 30).contains("Compacta el contexto"));
        press(&mut app, KeyCode::Enter);
        assert!(app.sessions[0].editor.is_empty(), "se envió sin pasar por completar");
        assert!(app.sessions[0].state.chat.iter().any(|c| matches!(c, crate::model::ChatItem::User(t) if t == "/compact")));
    }

    #[test]
    fn ctrl_f_busca_en_el_chat_y_salta_entre_coincidencias() {
        let proj = temp("proj-buscar");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        for i in 0..60 {
            let text = if i == 5 || i == 40 { format!("mensaje {i} con la AGUJA") } else { format!("mensaje {i}") };
            app.sessions[0].state.chat.push(crate::model::ChatItem::User(text));
        }
        app.on_key(KeyEvent::new(KeyCode::Char('f'), KeyModifiers::CONTROL));
        for c in "aguja".chars() {
            press(&mut app, KeyCode::Char(c));
        }
        let s = screen(&mut app, 140, 30);
        assert!(s.contains("mensaje 40 con la AGUJA") && s.contains("2/2"), "salta a la más reciente");
        assert!(app.sessions[0].editor.is_empty(), "lo tecleado va a la búsqueda, no a la entrada");
        press(&mut app, KeyCode::Up);
        let s = screen(&mut app, 140, 30);
        assert!(s.contains("mensaje 5 con la AGUJA") && s.contains("1/2"), "↑ va a la anterior");
        press(&mut app, KeyCode::Esc);
        assert!(app.sessions[0].ui.search.is_none());
        press(&mut app, KeyCode::Char('x'));
        assert_eq!(app.sessions[0].editor.text(), "x", "al cerrar vuelve a escribir en la entrada");
    }

    #[test]
    fn regresiones_de_la_lista_y_la_busqueda() {
        let proj = temp("proj-regr");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].state.slash_commands = vec![crate::event::SlashCommand { name: "compact".into(), description: "Compacta".into() }];
        press(&mut app, KeyCode::Char('/'));
        assert!(app.sessions[0].ui.popup.is_some());
        screen(&mut app, 30, 20);
        press(&mut app, KeyCode::Esc);
        assert!(app.sessions[0].ui.popup.is_none());
        press(&mut app, KeyCode::Backspace);
        press(&mut app, KeyCode::Char('/'));
        assert!(app.sessions[0].ui.popup.is_some(), "Esc no bloquea la lista para siempre");
        press(&mut app, KeyCode::Backspace);
        for i in 0..80 {
            app.sessions[0].state.chat.push(crate::model::ChatItem::User(format!("línea {i}")));
        }
        app.on_key(KeyEvent::new(KeyCode::Char('f'), KeyModifiers::CONTROL));
        press(&mut app, KeyCode::PageUp);
        assert!(app.sessions[0].ui.chat_scroll > 0 && app.sessions[0].ui.search.is_some(), "los atajos siguen con la búsqueda abierta");
    }

    #[test]
    fn sin_sugerencias_s_y_a_no_responden() {
        let proj = temp("proj-sug");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].state.pending = Some(request("Bash", serde_json::json!({"command": "ls"})));
        press(&mut app, KeyCode::Char('s'));
        press(&mut app, KeyCode::Char('a'));
        assert!(app.sessions[0].state.pending.is_some());
        press(&mut app, KeyCode::Char('d'));
        press(&mut app, KeyCode::Esc);
        assert!(app.sessions[0].state.pending.is_some() && app.sessions[0].ui.deny_draft.is_none(), "Esc vuelve al diálogo sin responder");
        press(&mut app, KeyCode::Enter);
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
