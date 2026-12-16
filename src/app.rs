//! Aplicación: pestañas de sesiones, selector de proyectos, atajos y ratón.

mod modals;

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use crossterm::event::{KeyCode, KeyEvent, KeyEventKind, KeyModifiers, MouseButton, MouseEvent, MouseEventKind};
use ratatui::Frame;
use ratatui::layout::Rect;

use crate::config::{CliOverrides, Config, Theme};
use crate::ask::Row as AskRow;
use crate::attach;
use crate::clipboard;
use crate::docs::DocsModal;
use crate::input::{Editor, KeyOutcome};
use crate::keys::{Cmd, Keymap};
use crate::model::{PermissionReply, State, set_mode_update};
use crate::pathpick::PathPicker;
use crate::plans::PlansModal;
use crate::backend::BackendKind;
use crate::session::{self, Attention, Awaiting, Session};
use crate::startup::Startup;
use crate::settings::{self, Editing, SettingsModal};
use crate::store::{self, PreviousSession, Projects, SavedSession, SavedSessions};
use crate::team::Teams;
use crate::tui_rpc::RpcServer;
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};
use crate::task::{Task, take_ready};
use crate::ui::picker;
use crate::ui::tree::{TreeHit, TreeTarget, TreeView};
use crate::ui::{self, Action, Screen, SessionUi, TabHit};
use crate::usage::AccountUsage;
use crate::workflows::WorkflowRun;

const PREVIOUS_LIMIT: usize = 30;
const WHEEL_STEP: usize = 3;
pub(crate) const PAGE_STEP: usize = 8;
/// Cada cuánto se mira si `config.toml` cambió para recargarlo en caliente.
const CONFIG_POLL: Duration = Duration::from_secs(1);
/// Ventana modal abierta.
pub enum Modal {
    /// Lista de proyectos con buscador: `query` filtra, `sel` indexa las filas visibles (la última es «agregar»).
    Projects { query: String, sel: usize },
    /// Agregar proyecto: ruta escrita a mano o elegida en el selector de carpetas desde `~`.
    AddPath(PathPicker),
    Github(crate::github::GithubImport),
    Rename { index: usize, editor: Editor },
    /// Renombrar la pestaña activa (índice en `sessions`).
    RenameSession { tab: usize, editor: Editor },
    /// Sesiones de un proyecto con buscador: fila 0 = nueva, luego las anteriores que coinciden.
    Sessions { project: usize, items: Vec<PreviousSession>, query: String, sel: usize },
    ConfirmClose,
    /// Salir con turnos en marcha.
    ConfirmQuit,
    /// Planes guardados (`~/.claude/plans`): lista con buscador y visor.
    Plans(PlansModal),
    /// Documentación del proyecto de la pestaña activa: lista con buscador y visor.
    Docs(DocsModal),
    /// Historial de todas las rondas del swarm de la pestaña activa, con su desplazamiento.
    Swarm { scroll: u16 },
    /// Worktrees del proyecto activo y sus cambios recientes, con su desplazamiento.
    Worktrees { scroll: u16 },
    /// Panel CONFIG: todas las opciones de `config.toml`.
    Settings(SettingsModal),
    /// Equipos definidos en `teams.toml`.
    Teams { sel: usize },
}

/// Qué ocupa el área principal (chat y panel): la pestaña activa o la vista de misiones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MainView {
    Session,
    Missions,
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
    /// Vigilancia de los worktrees del proyecto de la pestaña activa.
    pub worktrees: crate::worktrees::Watch,
    /// Lo que ocupa el área principal.
    pub main: MainView,
    /// Vista de misiones (vive siempre: alimenta el árbol y los avisos).
    pub missions: crate::missions_view::MissionsView,
    /// Zonas clicables de la vista de misiones.
    mission_hits: Vec<(Rect, crate::missions_view::Hit)>,
    /// Área de la vista de misiones (para la rueda del ratón).
    missions_area: Option<Rect>,
    /// Pantalla de verificación de la instalación al arrancar, y su cuadro de animación.
    pub startup: Option<Startup>,
    startup_frame: u64,
    /// Último fotograma de animación (robots, startup); no va ligado a cada evento de ratón.
    last_motion_at: Instant,
    /// Lo último que se guardó de las sesiones, para guardar solo cuando cambia.
    last_saved: Option<SavedSessions>,
    pub(crate) projects: Projects,
    /// Uso de la cuenta (límites y ventana de contexto), común a todas las pestañas.
    pub usage: AccountUsage,
    usage_refresh: crate::usage::ClaudeUsageRefresh,
    /// Archivo donde el panel CONFIG guarda los cambios; `None` lo deja de solo lectura.
    pub config_path: Option<PathBuf>,
    /// Flags de esta ejecución que mandan sobre el archivo; se reaplican tras cada cambio del panel.
    pub overrides: CliOverrides,
    /// Fecha y tamaño de `config.toml` la última vez que se leyó o escribió, para recargarlo si cambia.
    config_stamp: Option<(SystemTime, u64)>,
    config_checked: Instant,
    pub(crate) state_dir: Option<PathBuf>,
    tab_hits: Vec<TabHit>,
    /// Proyectos (carpetas) plegados en el árbol lateral.
    folded: BTreeSet<String>,
    /// Primera fila visible del árbol lateral.
    tree_scroll: usize,
    /// Zona del árbol lateral en el último dibujo (para la rueda) y sus filas clicables.
    tree_area: Option<Rect>,
    tree_hits: Vec<TreeHit>,
    /// Sesión activa en el último dibujo del árbol: si cambia, el árbol se desplaza hasta ella.
    tree_seen: Option<usize>,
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
    pub(crate) teams_catalog: Teams,
    pub(crate) active_team_id: Option<String>,
    pub(crate) mission_for_tab: HashMap<usize, String>,
    pub(crate) delegate_counts: Arc<Mutex<HashMap<String, u32>>>,
    pub(crate) rpc: Option<RpcServer>,
    pub(crate) team_log: VecDeque<String>,
    /// Rellenado en cada `draw` para la caja EQUIPO.
    pub(crate) team_panel: Option<crate::team::TeamPanelView>,
    pub(crate) team_cwds: HashSet<String>,
}

/// Fecha de modificación y tamaño de un archivo; `None` si no existe.
pub(crate) fn config_stamp(path: &Path) -> Option<(SystemTime, u64)> {
    let meta = std::fs::metadata(path).ok()?;
    Some((meta.modified().ok()?, meta.len()))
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
        let teams_catalog = state_dir.as_deref().map(crate::team_app::load_teams).unwrap_or_default();
        let usage = match &state_dir {
            Some(dir) => AccountUsage::load(dir).unwrap_or_else(|e| {
                notice = Some(e.to_string());
                AccountUsage::default()
            }),
            None => AccountUsage::default(),
        };
        let mode = ui::ChatMode::parse(cfg.chat_mode_name());
        if notice.is_none() && !cfg.warnings.is_empty() {
            notice = Some(cfg.warnings.join(" · "));
        }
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
            worktrees: crate::worktrees::Watch::new(),
            main: MainView::Session,
            missions: crate::missions_view::MissionsView::new(),
            mission_hits: Vec::new(),
            missions_area: None,
            startup: None,
            startup_frame: 0,
            last_motion_at: Instant::now(),
            last_saved: None,
            projects,
            usage,
            usage_refresh: crate::usage::ClaudeUsageRefresh::default(),
            config_stamp: crate::config::default_path().as_deref().and_then(config_stamp),
            config_checked: Instant::now(),
            config_path: crate::config::default_path(),
            overrides: CliOverrides::default(),
            state_dir,
            tab_hits: Vec::new(),
            folded: BTreeSet::new(),
            tree_scroll: 0,
            tree_area: None,
            tree_hits: Vec::new(),
            tree_seen: None,
            modal_hits: Vec::new(),
            previous_task: None,
            previous_for: None,
            ask_hits: Vec::new(),
            home: std::env::var("HOME").ok(),
            empty_state: State::default(),
            empty_editor: Editor::new(),
            empty_ui: SessionUi::new(mode),
            teams_catalog,
            active_team_id: None,
            mission_for_tab: HashMap::new(),
            delegate_counts: Arc::new(Mutex::new(HashMap::new())),
            rpc: None,
            team_log: VecDeque::new(),
            team_panel: None,
            team_cwds: HashSet::new(),
        }
    }

    /// Reabre las sesiones guardadas; las que fallan se saltan con un aviso. Si no hay ninguna abre el selector.
    pub fn restore(&mut self) {
        let saved = self.state_dir.as_ref().and_then(|d| SavedSessions::load(d).ok()).unwrap_or_default();
        self.active_team_id = saved.active_team_id.clone();
        self.start_rpc();
        let mut failures = Vec::new();
        let mut active = None;
        let cwds: Vec<&str> = saved.sessions.iter().map(|s| s.cwd.as_str()).collect();
        // En orden agrupado cada sesión cae al final, así su índice ya no cambia.
        for i in crate::grouping::group_order(&cwds) {
            let s = &saved.sessions[i];
            match self.open_in(BackendKind::parse(&s.backend), &s.project, &s.name, &s.cwd, s.session_id.clone()) {
                Err(e) => failures.push(format!("{}: {e}", s.name)),
                Ok(at) => {
                    if let Some(mode) = &s.collaboration_mode {
                        self.sessions[at].set_collaboration_mode(mode);
                    }
                    if i == saved.active {
                        active = Some(at);
                    }
                }
            }
        }
        if !failures.is_empty() {
            self.notice = Some(failures.join(" | "));
        }
        self.active = active.unwrap_or(0).min(self.sessions.len().saturating_sub(1));
        self.folded = saved.folded.into_iter().filter(|cwd| self.sessions.iter().any(|s| &s.cwd == cwd)).collect();
        for s in &mut self.sessions {
            s.sync_name_from_content();
        }
        if self.sessions.is_empty() {
            self.modal = Some(Modal::start());
        }
    }

    /// Sesiones abiertas tal como se guardan.
    fn saved_sessions(&self) -> SavedSessions {
        let sessions = self.sessions.iter().map(|s| SavedSession { name: s.name.clone(), cwd: s.cwd.clone(), session_id: s.resume_id(), project: s.project.clone(), backend: s.backend.as_str().to_string(), collaboration_mode: (s.backend == BackendKind::Codex).then(|| s.state.collaboration_mode.clone()) }).collect();
        SavedSessions { active: self.active, sessions, folded: self.folded.iter().cloned().collect(), active_team_id: self.active_team_id.clone() }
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

    /// Abre una sesión en la ruta dada, junto a las demás de su proyecto, y la deja activa.
    ///
    /// @returns el índice de la sesión abierta, o el motivo si no se pudo.
    pub(crate) fn open_in(&mut self, kind: BackendKind, project: &str, name: &str, cwd: &str, resume: Option<String>) -> Result<usize, String> {
        if self.sessions.len() >= self.cfg.claude.max_sessions {
            return Err(format!("límite de {} sesiones abiertas", self.cfg.claude.max_sessions));
        }
        let mut session = Session::spawn_with_profile(&self.cfg, kind, name, project, cwd, resume, self.config_path.as_deref())?;
        let fallback = match kind {
            BackendKind::Cursor => crate::cursor::infer_context_window(&session.state.model, ""),
            _ => crate::usage::AccountUsage::default_fallback(kind, self.cfg.claude.context_window),
        };
        session.state.context_window = self.usage.initial_window(kind, fallback);
        session.state.configure_alerts(kind == BackendKind::Claude, self.cfg.agent(kind).relay_at(), false);
        let at = crate::grouping::group_slot(&self.cwds(), cwd);
        self.sessions.insert(at, session);
        self.active = at;
        Ok(at)
    }

    /// Carpeta de cada sesión abierta, en orden.
    fn cwds(&self) -> Vec<&str> {
        self.sessions.iter().map(|s| s.cwd.as_str()).collect()
    }

    /// Abre una sesión de Claude en un proyecto de la lista (nueva o retomando una anterior).
    fn open_project(&mut self, project: usize, resume: Option<PreviousSession>) {
        let kind = resume.as_ref().map(|r| BackendKind::parse(r.source)).unwrap_or(BackendKind::Claude);
        self.open_project_with(project, kind, resume);
    }

    /// Abre una sesión con el agente elegido en un proyecto de la lista.
    fn open_project_with(&mut self, project: usize, kind: BackendKind, resume: Option<PreviousSession>) {
        let Some(p) = self.projects.projects.get(project).cloned() else { return };
        let n = self.sessions.iter().filter(|s| s.cwd == p.path).count() + 1;
        let name = match (&resume, kind) {
            (Some(prev), _) => store::session_title_from_text(&prev.title).unwrap_or_else(|| prev.title.clone()),
            (None, BackendKind::Claude) => format!("sesión {n}"),
            (None, other) => format!("{} {n}", other.as_str()),
        };
        match self.open_in(kind, &p.name, &name, &p.path, resume.map(|r| r.session_id)) {
            Ok(_) => {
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
        let Some(p) = self.projects.projects.get(project) else { return };
        let path = p.path.clone();
        let claude_home = store::claude_home();
        let cursor_home = store::home_dir().map(|h| h.join(".cursor"));
        self.previous_task = Some(Task::spawn(move || store::list_previous_all(claude_home.as_deref(), cursor_home.as_deref(), &path, PREVIOUS_LIMIT)));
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

    /// Sigue el proyecto de la pestaña activa y recoge o lanza la lectura de sus worktrees.
    ///
    /// @returns true si cambió algo que la caja o el visor muestran.
    fn poll_worktrees(&mut self, now: Instant) -> bool {
        let dir = self.sessions.get(self.active).map(|s| s.cwd.as_str()).unwrap_or_default();
        self.worktrees.follow(dir);
        let period = Duration::from_secs(self.cfg.ui.worktrees_secs);
        self.worktrees.tick(now, period, store::now_secs())
    }

    /// Activa o quita el modo selección (el ratón vuelve a la terminal para seleccionar y copiar).
    fn toggle_selection_mode(&mut self) {
        self.mouse_capture = !self.mouse_capture;
        let select = self.keys.label(Cmd::SelectMode);
        self.notice = (!self.mouse_capture).then(|| format!("MODO SELECCIÓN · selecciona con el ratón y copia como en la terminal · {select} vuelve"));
    }

    /// Archivo de configuración que se cargó: el panel guarda ahí y se vigila para recargarlo si cambia.
    pub fn set_config_path(&mut self, path: Option<PathBuf>) {
        self.config_stamp = path.as_deref().and_then(config_stamp);
        self.config_path = path;
    }

    /// Aplica una configuración nueva en caliente: flags de la CLI, tema, atajos y modo de chat de las pestañas abiertas.
    ///
    /// Lo que se lee al lanzar un agente (binario, modelo, modo de arranque…) vale para las sesiones nuevas.
    ///
    /// @param cfg configuración leída del archivo.
    /// @param keys atajos ya validados de esa configuración.
    pub(crate) fn reload_config(&mut self, mut cfg: Config, keys: Keymap) {
        self.overrides.apply(&mut cfg);
        self.theme = Theme::for_env(&cfg.theme);
        self.keys = keys;
        // Se compara el modo ya resuelto: con `auto`, cambiar de tema también cambia el chat.
        if cfg.chat_mode_name() != self.cfg.chat_mode_name() {
            let mode = ui::ChatMode::parse(cfg.chat_mode_name());
            for s in &mut self.sessions {
                s.ui.chat_mode = mode;
            }
            self.empty_ui.chat_mode = mode;
        }
        self.cfg = cfg;
    }

    /// Pasa al siguiente tema, lo aplica en toda la app y lo guarda en `config.toml` si hay archivo.
    fn cycle_theme(&mut self) {
        let next = crate::theme::next_name(&self.cfg.theme.preset);
        let saved = self.config_path.clone().map(|path| (settings::save(&path, "theme", "preset", Some(toml::Value::String(next.into()))), path));
        match saved {
            Some((Ok(saved), path)) => {
                self.reload_config(saved.cfg, saved.keys);
                self.config_stamp = config_stamp(&path);
            }
            Some((Err(e), _)) => {
                self.notice = Some(format!("no se pudo guardar el tema: {e}"));
                return;
            }
            None => {
                let mut cfg = self.cfg.clone();
                cfg.theme.preset = next.into();
                self.reload_config(cfg, self.keys.clone());
            }
        }
        let note = if std::env::var_os("NO_COLOR").is_some() { " (NO_COLOR activo: solo cambian marcos y textos)" } else { "" };
        self.notice = Some(format!("tema: {next}{note}"));
    }

    /// Vigila `config.toml`: si cambió fuera del panel (a mano u otro editor), lo recarga en caliente y avisa.
    ///
    /// @returns true si hay que redibujar.
    fn poll_config(&mut self) -> bool {
        if self.config_checked.elapsed() < CONFIG_POLL {
            return false;
        }
        self.config_checked = Instant::now();
        let Some(path) = self.config_path.clone() else { return false };
        let stamp = config_stamp(&path);
        // Sin archivo no se recarga: muchos editores guardan borrando y reescribiendo, y en ese hueco se
        // aplicarían los valores por defecto. Cuando el archivo vuelva, su fecha nueva dispara la recarga.
        if stamp.is_none() || stamp == self.config_stamp {
            return false;
        }
        self.config_stamp = stamp;
        match self.reload_from_disk(&path) {
            Some(text) => {
                self.notice = Some(text);
                true
            }
            None => false,
        }
    }

    /// Relee el archivo y aplica lo que cambió.
    ///
    /// @returns el aviso para el pie (qué cambió, o por qué no se aplicó), o `None` si nada cambió.
    fn reload_from_disk(&mut self, path: &Path) -> Option<String> {
        let loaded = Config::load(Some(path.to_path_buf())).and_then(|cfg| cfg.keymap().map(|keys| (cfg, keys)));
        let (cfg, keys) = match loaded {
            Ok(pair) => pair,
            Err(e) => return Some(format!("config inválida, sigue la anterior: {e}")),
        };
        let before = settings::fields(&self.cfg, &self.overrides);
        let warnings = cfg.warnings.clone();
        self.reload_config(cfg, keys);
        let after = settings::fields(&self.cfg, &self.overrides);
        if let Some(Modal::Settings(m)) = &mut self.modal {
            m.reload(&self.cfg, &self.overrides);
        }
        settings::describe_reload(&before, &after, &warnings)
    }

    /// Procesa lo que llegó de todos los hijos y avanza relojes de sesión; true si hay que redibujar.
    ///
    /// La animación (`frame`, `startup_frame`) va en [`advance_motion_if_due`], no aquí.
    pub fn tick(&mut self, now: Instant) -> bool {
        let mut changed = self.poll_previous() | self.poll_copy() | self.poll_sync() | self.poll_config() | self.poll_worktrees(now);
        changed |= self.poll_github();
        changed |= self.poll_missions(now);
        self.poll_rpc();
        let mut alerts = Vec::new();
        let mut open_plan_viewer = false;
        for (i, s) in self.sessions.iter_mut().enumerate() {
            changed |= s.drain();
            s.state.tick(now);
            if let Some(what) = s.attention(i == self.active) {
                alerts.push((s.name.clone(), what));
                changed = true;
            }
            if i == self.active && self.modal.is_none() && s.take_plan_review_pending() {
                open_plan_viewer = true;
            }
            if i != self.active {
                s.ui.chat_cache.release();
            }
        }
        if open_plan_viewer {
            self.open_active_plan_viewer();
            changed = true;
        }
        self.notify(&alerts);
        changed |= self.collect_usage();
        self.autosave();
        changed
    }

    /// Si conviene animar robots/spinners a la cadencia de `ui.busy_tick_ms`.
    pub fn wants_motion(&self) -> bool {
        self.cfg.ui.motion && (self.any_busy() || self.startup_visible())
    }

    /// Avanza un fotograma de animación si pasó `period` desde el anterior; true si hay que redibujar.
    pub fn advance_motion_if_due(&mut self, now: Instant, period: Duration) -> bool {
        if !self.wants_motion() || now.duration_since(self.last_motion_at) < period {
            return false;
        }
        self.last_motion_at = now;
        // El árbol y las pestañas comparten el reloj de la sesión visible, incluso
        // cuando está inactiva y el trabajo ocurre en otra sesión.
        for s in &mut self.sessions {
            s.state.frame += 1;
        }
        if self.startup_visible() {
            self.startup_frame += 1;
        }
        true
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
        self.notify_text(&text);
    }

    /// Recoge el tablero de misiones y avisa de las que pasaron a necesitar a la persona.
    ///
    /// @returns true si hay que redibujar.
    fn poll_missions(&mut self, now: Instant) -> bool {
        let (changed, alerts) = self.missions.tick(now, self.main == MainView::Missions);
        if let Some(text) = alerts.first() {
            self.notify_text(text);
            self.notice = Some(text.clone());
        }
        changed
    }

    /// Muestra la vista de misiones (o vuelve a la pestaña si ya se mostraba).
    fn toggle_missions(&mut self) {
        if self.main == MainView::Missions {
            self.main = MainView::Session;
        } else {
            self.show_missions(None);
        }
    }

    /// Muestra la vista de misiones con el resumen o con una misión, y refresca el catálogo de sus formularios.
    fn show_missions(&mut self, mission: Option<&str>) {
        self.missions.catalog = crate::missions_view::forms::Catalog::collect(&self.cfg, &self.projects, &self.sessions);
        match mission {
            Some(id) => self.missions.open_mission(id),
            None if self.main != MainView::Missions || self.missions.open_id().is_some() => self.missions.open_summary(),
            None => {}
        }
        self.main = MainView::Missions;
    }

    /// Teclas con la vista de misiones a la vista: navegación global primero, el resto a la vista.
    fn missions_key(&mut self, cmd: Option<Cmd>, key: KeyEvent) -> bool {
        if let Some(tab) = self.keys.goto_tab(&key) {
            self.switch(tab);
            return true;
        }
        match cmd {
            Some(Cmd::NewSession) => self.modal = Some(Modal::start()),
            Some(Cmd::PrevTab) => self.cycle(-1),
            Some(Cmd::NextTab) => self.cycle(1),
            Some(Cmd::PrevProject) => self.cycle_project(-1),
            Some(Cmd::NextProject) => self.cycle_project(1),
            Some(Cmd::ToggleTree) => self.toggle_tree(),
            Some(Cmd::Theme) => self.cycle_theme(),
            Some(Cmd::Settings) => self.open_settings(),
            Some(Cmd::TeamMenu) => self.open_teams_modal(),
            Some(Cmd::Plans) => self.open_plans(),
            Some(Cmd::Docs) => self.open_docs(),
            Some(Cmd::Worktrees) => self.do_action(Action::Worktrees),
            Some(Cmd::SelectMode) => self.toggle_selection_mode(),
            Some(Cmd::PermAllow | Cmd::PermDeny) => self.answer_background(cmd),
            _ => {
                let outcome = self.missions.key(key);
                self.mission_outcome(outcome);
            }
        }
        true
    }

    /// Responde el primer permiso pendiente de cualquier pestaña (Alt+y / Alt+d).
    fn answer_background(&mut self, cmd: Option<Cmd>) {
        let Some(i) = self.pending_index() else { return };
        if cmd == Some(Cmd::PermAllow) {
            self.sessions[i].allow_visible(self.cfg.claude.approve_mode().as_deref());
        } else {
            self.sessions[i].answer_permission(PermissionReply::Deny(String::new()));
        }
    }

    /// Hace lo que pidió la vista de misiones (abrir la sesión de un agente en una pestaña).
    fn mission_outcome(&mut self, outcome: crate::missions_view::Outcome) {
        let crate::missions_view::Outcome::OpenSession { backend, project, name, cwd, resume } = outcome else { return };
        match self.open_in(backend, &project, &name, &cwd, Some(resume)) {
            Ok(_) => self.main = MainView::Session,
            Err(e) => self.notice = Some(format!("no se pudo abrir la sesión: {e}")),
        }
    }

    /// Escribe el aviso (campana u OSC 9) según `ui.notify`.
    fn notify_text(&mut self, text: &str) {
        self.alert = match self.cfg.ui.notify.as_str() {
            "off" => None,
            "osc9" => Some(format!("\x1b]9;agent-team · {}\x07", text.chars().filter(|c| !c.is_control()).collect::<String>())),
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

    /// Recoge el uso de las pestañas y de la cuenta, lo guarda y solicita repintar si cambió.
    ///
    /// @returns si se recibió una lectura nueva que requiere actualizar la pantalla.
    fn collect_usage(&mut self) -> bool {
        let mut dirty = false;
        for s in &mut self.sessions {
            if let Some(limit) = s.state.rate_limit.take() {
                let (changed, alert) = self.usage.update(s.backend, limit, store::now_secs());
                if let Some(alert) = alert {
                    s.state.notice = Some((alert, Instant::now()));
                }
                dirty |= changed;
            }
            if let Some(window) = s.state.window_report.take() {
                dirty |= self.usage.observe_window(s.backend, window);
            }
        }
        if let Some(limit) = self.usage_refresh.poll() {
            let (_, alert) = self.usage.update(BackendKind::Claude, limit, store::now_secs());
            if let Some(alert) = alert { self.notice = Some(alert); }
            dirty = true;
        }
        if dirty
            && let Some(dir) = &self.state_dir
            && let Err(e) = self.usage.save(dir)
        {
            self.notice = Some(e.to_string());
        }
        dirty
    }

    /// Muestra u oculta el árbol lateral (según se ve ahora) y lo guarda en `config.toml` si hay archivo.
    fn toggle_tree(&mut self) {
        let next = if self.tree_area.is_some() { "hide" } else { "show" };
        let saved = self.config_path.clone().map(|path| (settings::save(&path, "layout", "tree", Some(toml::Value::String(next.into()))), path));
        match saved {
            Some((Ok(saved), path)) => {
                self.reload_config(saved.cfg, saved.keys);
                self.config_stamp = config_stamp(&path);
            }
            Some((Err(e), _)) => self.notice = Some(format!("no se pudo guardar el árbol: {e}")),
            None => self.cfg.layout.tree = next.into(),
        }
        // Al mostrarlo se desplaza hasta la sesión activa.
        self.tree_seen = None;
    }

    /// Salta a la primera sesión del proyecto a `step` proyectos del activo.
    fn cycle_project(&mut self, step: isize) {
        if let Some(to) = crate::grouping::project_step(&self.cwds(), self.active, step) {
            self.active = to;
            self.main = MainView::Session;
        }
    }

    /// Clic en el árbol: una sesión pasa a ser la activa; un proyecto o las misiones terminadas se pliegan o despliegan; una misión se abre.
    fn click_tree(&mut self, target: TreeTarget) {
        match target {
            TreeTarget::Session(i) => self.switch(i),
            TreeTarget::Project(group) => self.toggle_fold(group),
            TreeTarget::MissionsDone => self.toggle_fold(crate::ui::tree::MISSIONS_DONE_KEY.to_string()),
            TreeTarget::MissionsHeader => self.show_missions(None),
            TreeTarget::Mission(id) => self.show_missions(Some(&id)),
        }
    }

    fn toggle_fold(&mut self, key: String) {
        if !self.folded.remove(&key) {
            self.folded.insert(key);
        }
    }

    /// Hay alguna sesión trabajando (para elegir la cadencia de dibujo).
    pub fn any_busy(&self) -> bool {
        self.sessions.iter().any(Session::is_busy)
    }

    fn switch(&mut self, to: usize) {
        if to < self.sessions.len() {
            self.active = to;
            self.main = MainView::Session;
        }
    }

    fn cycle(&mut self, step: isize) {
        let n = self.sessions.len() as isize;
        if n > 0 {
            // Desde la vista de misiones, la primera pulsación vuelve a la pestaña donde se estaba.
            if self.main == MainView::Session {
                self.active = (self.active as isize + step).rem_euclid(n) as usize;
            }
            self.main = MainView::Session;
        }
    }

    /// Ejecuta una acción de botón o atajo. El historial del swarm y CONFIG no necesitan una sesión abierta.
    fn do_action(&mut self, action: Action) {
        let ship_text = self.cfg.claude.ship_text.clone();
        let cycles = self.sessions.get(self.active).map(|s| session::cycles(&self.cfg, s.backend)).unwrap_or_default();
        let s = self.sessions.get_mut(self.active);
        match (action, s) {
            (Action::SwarmHistory, _) => self.modal = Some(Modal::Swarm { scroll: 0 }),
            (Action::Worktrees, _) => self.modal = Some(Modal::Worktrees { scroll: 0 }),
            (Action::Settings, _) => self.open_settings(),
            (_, None) => {}
            (Action::CycleMode, Some(s)) => s.cycle_permission_mode(&cycles.0),
            (Action::TogglePlan, Some(s)) => {
                let mode = if s.state.collaboration_mode == "plan" { "default" } else { "plan" };
                s.set_collaboration_mode(mode);
            }
            (Action::CycleModel, Some(s)) => s.cycle_model(&cycles.1),
            (Action::Compact, Some(s)) => s.compact(None),
            (Action::Ship, Some(s)) => {
                if s.state.press_ship(Instant::now()) {
                    s.send(&ship_text);
                }
            }
            (Action::Interrupt, Some(s)) => s.interrupt(),
            (Action::ToggleSaid, Some(s)) => s.ui.said_open = !s.ui.said_open,
            (Action::ToggleChatMode, Some(s)) => s.ui.chat_mode = s.ui.chat_mode.next(),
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
        if cmd == Some(Cmd::Missions) && self.modal.is_none() {
            self.toggle_missions();
            return true;
        }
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
        if self.main == MainView::Missions {
            return self.missions_key(cmd, key);
        }
        if self.dialog_open() && self.passes_dialog(cmd, &key) {
            return self.navigate(cmd, &key);
        }
        if matches!(cmd, Some(Cmd::PermAllow | Cmd::PermDeny)) {
            if let Some(i) = self.pending_index() {
                if cmd == Some(Cmd::PermAllow) {
                    self.sessions[i].allow_visible(self.cfg.claude.approve_mode().as_deref());
                } else {
                    self.sessions[i].answer_permission(PermissionReply::Deny(String::new()));
                }
            }
            return true;
        }
        // Lo que espera respuesta en la pestaña activa recibe la tecla, en este orden de prioridad.
        match self.sessions.get(self.active).map_or(Awaiting::Nothing, Session::awaiting) {
            Awaiting::DenyReason => self.deny_reason_key(key),
            Awaiting::Ask => self.ask_key(key),
            Awaiting::Permission => self.permission_key(key),
            Awaiting::Nothing => return self.route_key(cmd, key),
        }
        true
    }

    /// Teclas sin nada esperando respuesta: búsqueda, pestañas, atajos y editor.
    fn route_key(&mut self, cmd: Option<Cmd>, key: KeyEvent) -> bool {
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
            Some(Cmd::RenameSession) => self.open_rename_session(),
            Some(Cmd::ChatMode) => self.do_action(Action::ToggleChatMode),
            Some(Cmd::Theme) => self.cycle_theme(),
            Some(Cmd::PermMode) => self.do_action(Action::CycleMode),
            Some(Cmd::Restart) => self.restart_active(),
            Some(Cmd::Model) => self.do_action(Action::CycleModel),
            Some(Cmd::Plans) => self.open_plans(),
            Some(Cmd::Docs) => self.open_docs(),
            Some(Cmd::Swarm) => self.do_action(Action::SwarmHistory),
            Some(Cmd::Worktrees) => self.do_action(Action::Worktrees),
            Some(Cmd::Settings) => self.open_settings(),
            Some(Cmd::TeamMenu) => self.open_teams_modal(),
            Some(Cmd::Missions) => self.toggle_missions(),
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
            Some(Cmd::PrevProject) => self.cycle_project(-1),
            Some(Cmd::NextProject) => self.cycle_project(1),
            Some(Cmd::ToggleTree) => self.toggle_tree(),
            Some(Cmd::PanelUp) => self.scroll_panel(PAGE_STEP as isize),
            Some(Cmd::PanelDown) => self.scroll_panel(-(PAGE_STEP as isize)),
            Some(Cmd::ChatUp) => self.scroll_chat(PAGE_STEP as isize),
            Some(Cmd::ChatDown) => self.scroll_chat(-(PAGE_STEP as isize)),
            Some(Cmd::TeamSend) => {
                if let Some(s) = self.sessions.get_mut(self.active) {
                    let text = s.editor.text();
                    if !text.trim().is_empty() || !s.attachments.is_empty() {
                        s.editor.set_text("");
                        self.broadcast_team(&text);
                    }
                }
            }
            Some(Cmd::PermAllow | Cmd::PermDeny) | None => {
                self.editor_key(key);
            }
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
            Some(Cmd::PrevTab | Cmd::NextTab | Cmd::PrevProject | Cmd::NextProject | Cmd::Interrupt | Cmd::PanelUp | Cmd::PanelDown | Cmd::NewSession | Cmd::Settings | Cmd::Docs) => true,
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
            Some(Cmd::PrevProject) => self.cycle_project(-1),
            Some(Cmd::NextProject) => self.cycle_project(1),
            Some(Cmd::Interrupt) => self.do_action(Action::Interrupt),
            Some(Cmd::PanelUp) => self.scroll_panel(PAGE_STEP as isize),
            Some(Cmd::PanelDown) => self.scroll_panel(-(PAGE_STEP as isize)),
            Some(Cmd::ChatUp) => self.scroll_chat(PAGE_STEP as isize),
            Some(Cmd::ChatDown) => self.scroll_chat(-(PAGE_STEP as isize)),
            Some(Cmd::NewSession) => self.modal = Some(Modal::start()),
            Some(Cmd::Settings) => self.open_settings(),
            Some(Cmd::Docs) => self.open_docs(),
            _ => {}
        }
        true
    }

    /// Teclas del diálogo de permiso (o de aprobación de plan) de la pestaña activa.
    ///
    /// Permiso: `y`/Enter permite, `s` permite y recuerda en la sesión, `a` permite siempre (se guarda en el proyecto),
    /// `n`/Esc deniega, `d` deniega con motivo. Plan: `y`/Enter aprueba en `claude.plan_approve_mode`, `e` en acceptEdits,
    /// `m` en default (cada una solo si ese modo está entre los disponibles), `d` pide cambios, `n`/Esc lo rechaza; ↑↓ y PgUp/PgDn desplazan el plan. En un permiso, ↑↓ desplazan
    /// el diff o el comando si no caben.
    fn permission_key(&mut self, key: KeyEvent) {
        let approve_mode = self.cfg.claude.approve_mode();
        let edits_ok = crate::config::mode_offered(&self.cfg.claude.mode_cycle, "acceptEdits");
        let manual_ok = crate::config::mode_offered(&self.cfg.claude.mode_cycle, "default");
        let Some(s) = self.sessions.get_mut(self.active) else { return };
        let Some(req) = s.state.pending.as_ref() else { return };
        let reply = match (req.is_plan(), key.code) {
            (_, KeyCode::Char('n') | KeyCode::Esc) => Some(PermissionReply::Deny(String::new())),
            (_, KeyCode::Char('d')) => {
                s.ui.deny_draft = Some(s.editor.text());
                s.editor.clear();
                None
            }
            (true, KeyCode::Char('y') | KeyCode::Enter) => approve_mode.as_deref().map(|mode| PermissionReply::Allow(vec![set_mode_update(mode)])),
            (true, KeyCode::Char('e')) if edits_ok => Some(PermissionReply::Allow(vec![set_mode_update("acceptEdits")])),
            (true, KeyCode::Char('m')) if manual_ok => Some(PermissionReply::Allow(vec![set_mode_update("default")])),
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

    /// Abre el editor para renombrar la pestaña activa.
    fn open_rename_session(&mut self) {
        if self.sessions.is_empty() {
            return;
        }
        let tab = self.active;
        let mut editor = Editor::new();
        editor.set_text(&self.sessions[tab].name);
        self.modal = Some(Modal::RenameSession { tab, editor });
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
            if name == "worktrees" {
                self.do_action(Action::Worktrees);
                return;
            }
            if name == "mision" {
                self.show_missions(None);
                return;
            }
            if name == "equipo" || name == "team" {
                let arg = arg.trim();
                if arg.is_empty() {
                    self.open_teams_modal();
                } else if let Err(e) = self.activate_team(arg)
                    && let Some(s) = self.sessions.get_mut(self.active) {
                    s.state.chat.push(crate::model::ChatItem::Note(e));
                }
                return;
            }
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
                if let Some((_, target)) = self.tree_hits.iter().find(|(r, _)| at(r)).cloned() {
                    self.click_tree(target);
                    return true;
                }
                if let Some((_, i)) = self.tab_hits.iter().find(|(r, _)| at(r)).copied() {
                    self.switch(i);
                    return true;
                }
                if self.main == MainView::Missions {
                    let Some((_, hit)) = self.mission_hits.iter().find(|(r, _)| at(r)).cloned() else { return false };
                    let outcome = self.missions.click(hit);
                    self.mission_outcome(outcome);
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
                if self.tree_area.as_ref().is_some_and(at) {
                    // El dibujo recorta el desplazamiento al total de filas.
                    self.tree_scroll = if up { self.tree_scroll.saturating_sub(WHEEL_STEP) } else { self.tree_scroll + WHEEL_STEP };
                    return true;
                }
                if self.main == MainView::Missions {
                    if self.missions_area.as_ref().is_some_and(at) {
                        self.missions.wheel(!up);
                        return true;
                    }
                    return false;
                }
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
            None if self.main == MainView::Missions => self.missions.paste(text),
            Some(Modal::AddPath(picker)) => picker.insert_str(text),
            Some(Modal::Github(form)) if !form.busy() && form.completed.is_none() => form.paste(text),
            Some(Modal::Rename { editor, .. } | Modal::RenameSession { editor, .. }) => editor.insert_str(text),
            Some(Modal::Settings(SettingsModal { editing: Some(Editing::Text(editor)), .. })) => editor.insert_str(text),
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

    /// Texto del pie que reemplaza a los atajos en situaciones especiales (motivo de denegación); vacío si no hay.
    fn footer(&self) -> String {
        if self.sessions.get(self.active).is_some_and(|s| s.state.pending_ask.is_some() && self.main == MainView::Session) {
            return "esperando tu respuesta · Enter envía · Esc cancela".into();
        }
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
        if self.main == MainView::Missions {
            let mut hints = self.missions.hints();
            hints.push(pair(Cmd::Missions, "vuelve a la pestaña"));
            hints.push((format!("{}/{}", k.label(Cmd::PrevTab), k.label(Cmd::NextTab)), "pestañas".into()));
            hints.extend([pair(Cmd::Quit, "sale"), pair(Cmd::NewSession, "nueva sesión"), pair(Cmd::ToggleTree, "árbol")]);
            return hints;
        }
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
            hints.push((format!("{}/{}", k.label(Cmd::PrevProject), k.label(Cmd::NextProject)), "proyectos".into()));
            hints.push(pair(Cmd::ToggleTree, "árbol"));
        }
        hints.extend([pair(Cmd::ChatMode, "chat"), pair(Cmd::Theme, "tema"), pair(Cmd::Plans, "planes"), pair(Cmd::Docs, "docs"),pair(Cmd::CopyLast, "copia"), pair(Cmd::CloseTab, "cierra")]);
        if active.is_some_and(|s| s.backend == BackendKind::Cursor) {
            let mode = active.map(|s| s.state.permission_mode.as_str()).unwrap_or("?");
            hints.insert(1, (format!("modo {mode}"), "sin permisos/turno · F8 plan".into()));
        }
        hints
    }

    /// Dibuja la pantalla completa.
    pub fn draw(&mut self, f: &mut Frame) {
        self.refresh_team_view();
        let tabs: Vec<_> = self.sessions.iter().map(Session::tab_info).collect();
        let team_panel = self.team_panel.as_ref();
        let team_cwds = &self.team_cwds;
        let footer = self.notice.clone().unwrap_or_else(|| self.footer());
        let hints = self.hints();
        let theme = self.theme;
        let no_flows: &[WorkflowRun] = &[];
        let tree = Some(TreeView { folded: &self.folded, scroll: self.tree_scroll, follow: self.tree_seen != Some(self.active) });
        let mission_tree = self.missions.tree();
        let missions = (self.main == MainView::Missions).then_some(&self.missions);
        let drawn = match self.sessions.get_mut(self.active) {
            Some(s) => {
                let screen = Screen { state: &s.state, flows: &s.flows, editor: &s.editor, attachments: &s.attachments, cfg: &self.cfg, theme: &theme, tabs: &tabs, active_tab: self.active, footer: &footer, hints: &hints, home: self.home.as_deref(), usage: self.usage.of(s.backend), backend: s.backend, tree, team: team_panel, team_cwds, worktrees: Some(&self.worktrees), missions_tree: &mission_tree, missions };
                ui::draw(f, &screen, &mut s.ui)
            }
            None => {
                let screen = Screen { state: &self.empty_state, flows: no_flows, editor: &self.empty_editor, attachments: &[], cfg: &self.cfg, theme: &theme, tabs: &tabs, active_tab: 0, footer: &footer, hints: &hints, home: self.home.as_deref(), usage: self.usage.of(BackendKind::default()), backend: BackendKind::default(), tree, team: team_panel, team_cwds, worktrees: Some(&self.worktrees), missions_tree: &mission_tree, missions };
                ui::draw(f, &screen, &mut self.empty_ui)
            }
        };
        self.tab_hits = drawn.tab_hits;
        self.tree_hits = drawn.tree_hits;
        self.tree_area = drawn.tree_area;
        self.mission_hits = drawn.mission_hits;
        self.missions_area = drawn.missions_area;
        if drawn.tree_area.is_some() {
            self.tree_scroll = drawn.tree_scroll;
            self.tree_seen = Some(self.active);
        }
        let ask = self.sessions.get(self.active).and_then(|s| s.state.pending_ask.as_ref()).filter(|_| self.main == MainView::Session);
        self.ask_hits = match ask {
            Some(form) => ui::ask::draw(f, form, &theme),
            None => Vec::new(),
        };
        self.modal_hits = match self.modal_view() {
            Some(view) => picker::draw(f, &view, &theme),
            None => Vec::new(),
        };
        if self.modal.is_none() && self.main == MainView::Missions
            && let Some(view) = self.missions.choice_view()
        {
            self.modal_hits = picker::draw(f, &view, &theme);
        }
        if let Some(Modal::Plans(m)) = &mut self.modal {
            let title = m.selected().map(|p| p.title.clone()).unwrap_or_default();
            if let Some((text, scroll)) = &mut m.viewing {
                let pending = self.sessions.get(self.active).is_some_and(|s| s.active_plan.is_some() || s.active_plan_markdown.is_some());
                ui::plans::draw(f, &format!("PLAN · {title}"), text, scroll, pending.then_some(("y", "aceptar · n rechazar")), "Esc lista", &theme);
            }
        }
        if let Some(Modal::Docs(m)) = &mut self.modal {
            let title = format!("DOCS · {} · {}", m.project, m.selected().map(|d| d.rel.clone()).unwrap_or_default());
            if let Some((text, scroll)) = &mut m.viewing {
                ui::plans::draw(f, &title, text, scroll, None, "volver a la lista", &theme);
            }
        }
        if let Some(Modal::Swarm { scroll }) = &mut self.modal {
            let now = Instant::now();
            let (state, text) = if let Some(s) = self.sessions.get_mut(self.active) {
                let stamp = ui::swarm::history_stamp(&s.state, now);
                if s.ui.swarm_history_stamp != stamp {
                    s.ui.swarm_history_text = ui::swarm::history_md(&s.state, now);
                    s.ui.swarm_history_stamp = stamp;
                }
                (&s.state, s.ui.swarm_history_text.clone())
            } else {
                let t = ui::swarm::history_md(&self.empty_state, now);
                (&self.empty_state, t)
            };
            let title = format!("HISTORIAL DEL SWARM · rondas: {}", state.swarm_rounds());
            ui::plans::draw(f, &title, &text, scroll, None, "cerrar", &theme);
        }
        if let Some(Modal::Worktrees { scroll }) = &mut self.modal {
            let text = crate::worktrees::markdown(&self.worktrees, store::now_secs());
            let title = format!("WORKTREES · {} · cada {} s", self.worktrees.items.len(), self.cfg.ui.worktrees_secs);
            ui::plans::draw(f, &title, &text, scroll, Some(("r", "releer")), "cerrar", &theme);
        }
        if let Some(s) = self.startup.as_ref().filter(|s| !s.hidden) {
            ui::startup::draw(f, s, self.startup_frame, &theme);
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::plans::list_plans;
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

    #[test]
    fn external_account_usage_refresh_requests_terminal_redraw() {
        let mut app = app_with_cat(None);
        app.usage_refresh = crate::usage::ClaudeUsageRefresh::from_result(crate::usage::RateLimit {
            five_hour: None,
            seven_day: Some(crate::usage::Window { utilization: 0.65, resets_at: store::now_secs() + 86400 }),
        });
        assert!(app.collect_usage());
        assert_eq!(app.usage.claude.seven_day.unwrap().percent(), 65.0);
        assert!(!app.collect_usage());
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

    fn click_at(app: &mut App, rect: Rect) {
        app.on_mouse(MouseEvent { kind: MouseEventKind::Down(MouseButton::Left), column: rect.x + 1, row: rect.y, modifiers: KeyModifiers::NONE });
    }

    #[test]
    fn agrupa_por_proyecto_y_se_navega_con_el_arbol() {
        let dir = temp("arbol");
        let (a, b) = (temp("arbol-a").to_string_lossy().into_owned(), temp("arbol-b").to_string_lossy().into_owned());
        let mut app = app_with_cat(Some(dir.clone()));
        app.config_path = Some(dir.join("config.toml"));
        app.open_in(BackendKind::Claude, "a", "s1", &a, None).expect("a");
        app.open_in(BackendKind::Claude, "b", "s1", &b, None).expect("b");
        assert_eq!(app.open_in(BackendKind::Claude, "a", "s2", &a, None), Ok(1), "queda junto a las de su proyecto");
        assert_eq!(app.cwds(), [a.as_str(), a.as_str(), b.as_str()]);
        assert_eq!(app.active, 1);
        app.on_key(KeyEvent::new(KeyCode::F(6), KeyModifiers::SHIFT));
        assert_eq!(app.active, 2, "Shift+F6 salta al proyecto siguiente, no a la pestaña");
        app.on_key(KeyEvent::new(KeyCode::F(6), KeyModifiers::SHIFT));
        assert_eq!(app.active, 0, "da la vuelta");
        app.on_key(key(KeyCode::F(6)));
        assert_eq!(app.active, 1);
        let s = screen(&mut app, 140, 40);
        assert!(s.contains("PROYECTOS") && s.contains("▾ a (2)") && s.contains("▾ b (1)"), "{s}");
        let (rect, target) = app.tree_hits[0].clone();
        assert_eq!(target, TreeTarget::Project(a.clone()));
        click_at(&mut app, rect);
        assert!(app.folded.contains(&a));
        screen(&mut app, 140, 40);
        assert_eq!(app.tree_hits.len(), 4, "plegado: cabecera + activa, y el otro proyecto con su sesión");
        let last = app.tree_hits[3].0;
        click_at(&mut app, last);
        assert_eq!(app.active, 2);
        app.save();
        assert_eq!(SavedSessions::load(&dir).expect("guardado").folded, vec![a.clone()]);
        app.on_key(KeyEvent::new(KeyCode::Char('p'), KeyModifiers::ALT));
        assert_eq!(app.cfg.layout.tree, "hide", "Alt+P lo oculta y lo guarda");
        assert!(!screen(&mut app, 140, 40).contains("PROYECTOS") && app.tree_area.is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn restaurar_agrupa_las_sesiones_y_conserva_la_activa() {
        let dir = temp("arbol-restore");
        let saved_session = |name: &str, cwd: &str| SavedSession { name: name.into(), cwd: cwd.into(), session_id: None, project: cwd.into(), backend: String::new(), collaboration_mode: None };
        let tmp = std::env::temp_dir().to_string_lossy().into_owned();
        let other = dir.to_string_lossy().into_owned();
        let saved = SavedSessions { active: 1, folded: vec![other.clone(), "/ya/no/esta".into()], sessions: vec![saved_session("x1", &tmp), saved_session("y1", &other), saved_session("x2", &tmp)], active_team_id: None };
        saved.save(&dir).expect("guardar");
        let mut app = app_with_cat(Some(dir.clone()));
        app.restore();
        let names: Vec<&str> = app.sessions.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, ["x1", "x2", "y1"]);
        assert_eq!(app.sessions[app.active].name, "y1", "la activa sigue siendo la misma sesión");
        assert_eq!(app.folded.iter().collect::<Vec<_>>(), [&other], "descarta plegados sin sesiones");
        let _ = std::fs::remove_dir_all(&dir);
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
    fn alt_t_cicla_el_tema_lo_guarda_y_el_chat_sigue_al_tema() {
        let dir = temp("theme-cycle");
        let mut app = app_with_cat(None);
        app.config_path = Some(dir.join("config.toml"));
        assert_eq!(app.empty_ui.chat_mode, ui::ChatMode::Marcos, "v1.0 enmarca el chat");
        app.on_key(KeyEvent::new(KeyCode::Char('t'), KeyModifiers::ALT));
        assert_eq!(app.cfg.theme.preset, "nordico");
        assert_eq!(app.theme.look.name, "nordico", "el tema se aplica al momento");
        assert_eq!(app.empty_ui.chat_mode, ui::ChatMode::Original, "con chat_mode = auto el chat toma el del tema");
        assert!(std::fs::read_to_string(dir.join("config.toml")).expect("guardado").contains("preset = \"nordico\""));
        assert!(app.notice.as_deref().is_some_and(|n| n.contains("tema: nordico")), "{:?}", app.notice);
        for _ in 1..crate::theme::PRESETS.len() {
            app.on_key(KeyEvent::new(KeyCode::Char('t'), KeyModifiers::ALT));
        }
        assert_eq!(app.cfg.theme.preset, "v1.0", "da la vuelta");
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
        assert_eq!(app.cfg.ui.chat_mode, "zen", "auto → zen, aplicado en caliente");
        assert_eq!(app.empty_ui.chat_mode, ui::ChatMode::Zen);
        assert!(std::fs::read_to_string(dir.join("config.toml")).expect("guardado").contains("chat_mode = \"zen\""));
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
        let mk = |id: &str, title: &str| PreviousSession { session_id: id.into(), title: title.into(), modified: 0, messages_hint: 1, source: "claude" };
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
    fn codex_plan_se_controla_desde_la_app_y_se_restaura_sin_cambiar_permisos() {
        let dir = temp("codex-plan-ui");
        let state = temp("codex-plan-estado");
        let mut app = app_with_cat(Some(state.clone()));
        app.cfg = Config::parse(&format!("[codex]\nbin = {:?}\npermission_mode = 'never'\n", fake_claude())).unwrap();
        app.open_in(BackendKind::Codex, "P", "Codex", &dir.to_string_lossy(), None).unwrap();
        app.do_action(Action::TogglePlan);
        assert_eq!(app.sessions[0].state.collaboration_mode, "plan");
        assert_eq!(app.sessions[0].state.permission_mode, "never");
        let wide = screen(&mut app, 140, 40);
        assert!(wide.contains("modo: plan") && wide.contains("permisos: never"), "{wide}");
        screen(&mut app, 80, 24);
        app.save();
        let saved = SavedSessions::load(&state).unwrap();
        assert_eq!(saved.sessions[0].collaboration_mode.as_deref(), Some("plan"));
        let mut restored = App::new(app.cfg.clone(), Theme::mono(), app.cfg.keymap().unwrap(), Some(state));
        restored.restore();
        assert_eq!(restored.sessions[0].state.collaboration_mode, "plan");
        restored.sessions[0].submit("/normal");
        assert_eq!(restored.sessions[0].state.collaboration_mode, "default");
        assert_eq!(restored.sessions[0].state.permission_mode, "never");
        assert!(!restored.sessions[0].state.chat.iter().any(|c| matches!(c, crate::model::ChatItem::User(_))));
        restored.sessions[0].state.busy = true;
        restored.sessions[0].submit("/plan");
        assert_eq!(restored.sessions[0].queued_messages(), 0, "el comando local no se envía al modelo");
        assert_eq!(restored.sessions[0].state.collaboration_mode, "plan");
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
    fn el_panel_config_cabe_en_80x24_con_pie_estado_y_ayuda() {
        let dir = temp("config-80x24");
        let mut app = app_with_cat(None);
        app.set_config_path(Some(dir.join("config.toml")));
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        type_text(&mut app, "keys quit");
        let s = screen(&mut app, 80, 24);
        assert!(s.contains("Esc cerrar") && s.contains("formato: ctrl+w"), "pie y ayuda del atajo visibles: {s}");
        app.on_key(key(KeyCode::Esc));
        type_text(&mut app, "ui notify");
        app.on_key(key(KeyCode::Right));
        let s = screen(&mut app, 80, 24);
        assert!(s.contains("✓ ui.notify = osc9") && s.contains("Esc cerrar"), "estado tras guardar: {s}");
    }

    #[test]
    fn una_pestana_de_fondo_que_termina_avisa_y_queda_marcada_hasta_verla() {
        let proj = temp("aviso-fondo");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.open_project(0, None);
        app.sessions[0].state.busy = true;
        app.tick(Instant::now());
        assert!(app.alert.is_none(), "trabajar no avisa");
        app.sessions[0].state.busy = false;
        app.tick(Instant::now());
        assert_eq!(app.alert.take().as_deref(), Some("\x07"));
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Done);
        app.tick(Instant::now());
        assert!(app.alert.is_none(), "una sola vez");
        press(&mut app, KeyCode::F(5));
        app.tick(Instant::now());
        assert_eq!(app.sessions[0].tab_info().status, ui::TabStatus::Idle, "al verla se borra");
        app.cfg.ui.notify = "off".into();
        app.sessions[1].state.pending = Some(request("Bash", serde_json::json!({})));
        app.tick(Instant::now());
        assert!(app.alert.is_none(), "con notify = off no suena");
    }

    #[test]
    fn la_pantalla_de_verificacion_se_ve_y_se_cierra_sola_si_todo_esta_al_dia() {
        use crate::sync::{COMPONENTS, Progress};
        let mut app = app_with_cat(None);
        let (tx, rx) = std::sync::mpsc::channel();
        app.startup = Some(Startup::new(rx));
        tx.send(Progress::Checking(0)).expect("send");
        app.tick(Instant::now());
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("verificando la instalación") && s.contains("skills") && s.contains("verificando…"), "{s}");
        for i in 0..COMPONENTS.len() {
            tx.send(Progress::Done { index: i, applied: 0, foreign: Vec::new(), errors: Vec::new(), notes: Vec::new() }).expect("send");
        }
        tx.send(Progress::Finished).expect("send");
        if let Some(st) = app.startup.as_mut() {
            st.started -= crate::startup::MIN_SHOWN;
        }
        app.tick(Instant::now());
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
        app.tick(Instant::now());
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
        app.tick(Instant::now());
        assert_eq!(SavedSessions::load(&state).expect("guardado").sessions.len(), 1, "sin salir de la app");
        app.sessions[0].state.session_id = "abc".into();
        app.tick(Instant::now());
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

    fn settings_status(app: &App) -> Option<settings::Status> {
        match &app.modal {
            Some(Modal::Settings(m)) => m.status.clone(),
            _ => None,
        }
    }

    #[test]
    fn config_guarda_en_la_ruta_cargada_y_respeta_los_flags() {
        let path = temp("config-ruta").join("otra.toml");
        std::fs::write(&path, "# mía\n[ui]\nnotify = \"off\"\n").expect("config");
        let mut app = app_with_cat(None);
        app.set_config_path(Some(path.clone()));
        app.overrides = CliOverrides { model: Some("haiku".into()), no_motion: true };
        app.overrides.apply(&mut app.cfg);
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        type_text(&mut app, "ui compact");
        app.on_key(key(KeyCode::Right));
        let text = std::fs::read_to_string(&path).expect("lee");
        assert!(text.contains("# mía") && text.contains("compact = \"on\""), "guarda en --config y conserva comentarios: {text}");
        assert_eq!(app.cfg.claude.model, "haiku", "--model sigue mandando");
        assert!(!app.cfg.ui.motion, "--no-motion sigue mandando");
        let status = settings_status(&app);
        assert!(matches!(&status, Some(settings::Status::Ok(t)) if t.contains("ui.compact = on") && t.contains("al momento")), "{status:?}");
        assert!(!app.tick(Instant::now()) || app.notice.is_none(), "lo que escribe el panel no se recarga dos veces");
    }

    #[test]
    fn config_pide_confirmar_lo_que_quita_protecciones() {
        let dir = temp("config-peligro");
        let mut app = app_with_cat(None);
        app.set_config_path(Some(dir.join("config.toml")));
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        type_text(&mut app, "codex sandbox");
        app.on_key(key(KeyCode::Right));
        assert!(matches!(settings_status(&app), Some(settings::Status::Warn(_))), "primero avisa");
        assert!(!dir.join("config.toml").exists(), "sin confirmar no se guarda");
        app.on_key(key(KeyCode::Enter));
        assert_eq!(app.cfg.codex().sandbox, "danger-full-access", "Enter confirma");
    }

    #[test]
    fn config_sin_cambio_lo_dice_y_un_error_no_pierde_lo_escrito() {
        let dir = temp("config-feedback");
        let mut app = app_with_cat(None);
        app.set_config_path(Some(dir.join("config.toml")));
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        type_text(&mut app, "ui compact");
        app.on_key(key(KeyCode::Delete));
        assert!(matches!(settings_status(&app), Some(settings::Status::Info(t)) if t.contains("sin cambios")));
        app.on_key(key(KeyCode::Esc));
        type_text(&mut app, "side_width_pct");
        app.on_key(key(KeyCode::Enter));
        for _ in 0..2 {
            app.on_key(key(KeyCode::Backspace));
        }
        type_text(&mut app, "99");
        app.on_key(key(KeyCode::Enter));
        let Some(Modal::Settings(m)) = &app.modal else { panic!("panel abierto") };
        assert!(m.error.as_deref().is_some_and(|e| e.contains("entre 10 y 70")), "{:?}", m.error);
        assert!(matches!(&m.editing, Some(Editing::Text(e)) if e.text() == "99"), "el editor sigue con lo escrito");
    }

    #[test]
    fn con_solo_auto_y_plan_el_plan_no_ofrece_otros_modos() {
        let proj = temp("proj-modos");
        let mut app = app_with_cat(None);
        app.cfg.claude.mode_cycle = vec!["auto".into(), "plan".into()];
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        assert_eq!(app.sessions[0].state.permission_mode, "auto", "default no está disponible: arranca en el primero");
        app.sessions[0].state.pending = Some(request("ExitPlanMode", serde_json::json!({"plan": "# Plan\n1. hacer"})));
        let s = screen(&mut app, 120, 40);
        assert!(!s.contains("acceptEdits") && !s.contains("manual"), "{s}");
        press(&mut app, KeyCode::Char('e'));
        assert!(app.sessions[0].state.pending.is_some(), "e no aprueba en acceptEdits");
        press(&mut app, KeyCode::Char('m'));
        assert!(app.sessions[0].state.pending.is_some(), "m no aprueba en default");
    }

    #[test]
    fn el_archivo_editado_a_mano_se_recarga_en_caliente() {
        let path = temp("config-recarga").join("config.toml");
        let mut app = app_with_cat(None);
        app.set_config_path(Some(path.clone()));
        std::fs::write(&path, "[theme]\naccent = \"#112233\"\n").expect("escribe");
        app.config_checked = Instant::now() - CONFIG_POLL;
        assert!(app.tick(Instant::now()));
        assert_eq!(app.cfg.theme.accent, "#112233");
        assert_eq!(app.cfg.claude.bin, "claude", "lo que no está en el archivo vuelve al valor por defecto");
        assert!(app.notice.as_deref().is_some_and(|n| n.contains("theme.accent")), "{:?}", app.notice);
        std::fs::write(&path, "[theme\n").expect("rompe");
        app.config_checked = Instant::now() - CONFIG_POLL;
        assert!(app.tick(Instant::now()));
        assert_eq!(app.cfg.theme.accent, "#112233", "un archivo roto no cambia nada");
        assert!(app.notice.as_deref().is_some_and(|n| n.contains("config inválida")), "{:?}", app.notice);
        std::fs::remove_file(&path).expect("borra");
        app.config_checked = Instant::now() - CONFIG_POLL;
        app.tick(Instant::now());
        assert_eq!(app.cfg.theme.accent, "#112233", "mientras falta el archivo no se cargan los valores por defecto");
    }

    #[test]
    fn config_no_arranca_en_un_modo_peligroso_sin_confirmar() {
        let dir = temp("config-arranque");
        let mut app = app_with_cat(None);
        app.set_config_path(Some(dir.join("config.toml")));
        app.on_key(KeyEvent::new(KeyCode::Char('s'), KeyModifiers::ALT));
        type_text(&mut app, "codex mode_cycle");
        app.on_key(key(KeyCode::Enter));
        app.on_key(key(KeyCode::Char(' ')));
        app.on_key(key(KeyCode::Right));
        app.on_key(key(KeyCode::Char(' ')));
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(settings_status(&app), Some(settings::Status::Warn(t)) if t.contains("arranque pasaría a never")), "{:?}", settings_status(&app));
        assert_eq!(app.cfg.codex().permission_mode, "on-request", "sin confirmar no cambia");
        app.on_key(key(KeyCode::Enter));
        assert_eq!(app.cfg.codex().permission_mode, "never", "el segundo Enter confirma");
    }

    #[test]
    fn las_sesiones_anteriores_llegan_sin_bloquear_el_selector() {
        let mut app = app_with_cat(None);
        let (tx, rx) = std::sync::mpsc::channel();
        app.previous_task = Some(Task::from_receiver(rx));
        app.previous_for = Some(0);
        app.modal = Some(Modal::Sessions { project: 0, items: Vec::new(), query: String::new(), sel: 0 });
        assert!(screen(&mut app, 120, 30).contains("cargando sesiones anteriores"));
        assert!(!app.tick(Instant::now()), "sin resultados todavía no cambia nada");
        tx.send(vec![PreviousSession { session_id: "abc12345".into(), title: "Arreglar login".into(), modified: 0, messages_hint: 3, source: "claude" }]).expect("send");
        assert!(app.tick(Instant::now()));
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

    fn chat_blob(app: &App) -> String {
        let Some(s) = app.sessions.get(app.active) else { return String::new() };
        s.state
            .chat
            .iter()
            .map(|c| match c {
                crate::model::ChatItem::User(t) | crate::model::ChatItem::Note(t) | crate::model::ChatItem::Assistant(t) | crate::model::ChatItem::Error(t) => t.as_str(),
                crate::model::ChatItem::Tool { .. } | crate::model::ChatItem::Thinking(_) => "",
            })
            .collect::<Vec<_>>()
            .join("\n")
    }

    #[test]
    fn aceptar_borrador_no_manda_un_plan_ajeno_de_la_lista() {
        let proj = temp("proj-plan-draft");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].bind_plan_draft("# Plan de esta sesión\n- [ ] A\n".into(), "draft".into());
        let alien = temp("alien-plan");
        std::fs::write(alien.join("procasa.md"), "# Plan · ProCasa T7\n").expect("ajeno");
        let mut modal = PlansModal::new(list_plans(&alien));
        modal.view_text("# Plan de esta sesión\n- [ ] A\n".into(), None);
        app.modal = Some(Modal::Plans(modal));
        press(&mut app, KeyCode::Char('y'));
        let chat = chat_blob(&app);
        assert!(chat.contains("Implementa el plan que acabas de proponer"), "{chat}");
        assert!(!chat.contains("procasa") && !chat.contains("ProCasa"), "{chat}");
    }

    #[test]
    fn s_en_el_visor_no_acepta_el_plan() {
        let proj = temp("proj-plan-s");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].bind_plan_draft("# Plan\n".into(), "draft".into());
        let mut modal = PlansModal::new(Vec::new());
        modal.view_text("# Plan\n".into(), None);
        app.modal = Some(Modal::Plans(modal));
        press(&mut app, KeyCode::Char('s'));
        assert!(matches!(&app.modal, Some(Modal::Plans(m)) if m.viewing.is_some()), "s no cierra el visor");
        assert!(!chat_blob(&app).contains("Implementa el plan"));
    }

    #[test]
    fn y_en_el_chat_no_implementa_un_borrador_enlazado() {
        let proj = temp("proj-plan-y");
        let mut app = app_with_cat(None);
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.sessions[0].bind_plan_draft("# Plan\n".into(), "draft".into());
        press(&mut app, KeyCode::Char('y'));
        assert_eq!(app.sessions[0].editor.text(), "y");
        assert!(!chat_blob(&app).contains("Implementa el plan"));
    }

    #[test]
    fn f1_abre_los_docs_del_proyecto_activo() {
        let mut app = app_with_cat(None);
        app.on_key(KeyEvent::new(KeyCode::F(1), KeyModifiers::NONE));
        assert!(app.modal.is_none() && app.notice.as_deref().is_some_and(|n| n.contains("abre una sesión")), "sin sesión avisa");

        let proj = temp("proj-docs");
        std::fs::create_dir_all(proj.join("docs")).expect("docs");
        std::fs::write(proj.join("docs/uso.md"), "---\ntitle: Uso\ndescription: Comandos\norder: 10\n---\n# Uso\n\n| Comando | Qué hace |\n|---|---|\n| run | arranca |\n").expect("uso");
        app.projects.add(&proj.to_string_lossy(), None).expect("proyecto");
        app.open_project(0, None);
        app.modal = None;
        app.on_key(KeyEvent::new(KeyCode::F(1), KeyModifiers::NONE));
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("DOCS") && s.contains("Uso  ·  Comandos"), "{s}");
        press(&mut app, KeyCode::Enter);
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("docs/uso.md") && s.contains("│ run     │ arranca  │") && !s.contains("order: 10"), "{s}");
        press(&mut app, KeyCode::Esc);
        assert!(matches!(&app.modal, Some(Modal::Docs(m)) if m.viewing.is_none()), "Esc vuelve a la lista");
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
    fn misiones_es_una_vista_que_no_bloquea_pestanas_ni_arbol() {
        let dir = temp("misiones");
        let (a, b) = (temp("mis-a").to_string_lossy().into_owned(), temp("mis-b").to_string_lossy().into_owned());
        let mut app = app_with_cat(Some(dir));
        app.open_in(BackendKind::Claude, "a", "s1", &a, None).expect("a");
        app.open_in(BackendKind::Claude, "b", "s1", &b, None).expect("b");
        app.active = 0;
        app.on_key(KeyEvent::new(KeyCode::Char('m'), KeyModifiers::ALT));
        assert_eq!(app.main, MainView::Missions);
        assert!(app.modal.is_none(), "ya no es un modal");
        let s = screen(&mut app, 140, 40);
        assert!(s.contains("MISIONES") && s.contains("nueva misión") && s.contains("PROYECTOS"), "vista y árbol a la vez: {s}");
        press(&mut app, KeyCode::Char('z'));
        assert!(app.sessions[0].editor.text().is_empty(), "las letras van a la vista, no al chat");
        app.on_key(key(KeyCode::F(6)));
        assert_eq!((app.main, app.active), (MainView::Session, 0), "F6 vuelve primero a la pestaña donde se estaba");
        app.on_key(KeyEvent::new(KeyCode::Char('m'), KeyModifiers::ALT));
        app.on_key(KeyEvent::new(KeyCode::Char('2'), KeyModifiers::ALT));
        assert_eq!((app.main, app.active), (MainView::Session, 1), "Alt+N salta a la pestaña");
        app.on_key(KeyEvent::new(KeyCode::Char('m'), KeyModifiers::ALT));
        app.on_key(KeyEvent::new(KeyCode::Char('m'), KeyModifiers::ALT));
        assert_eq!(app.main, MainView::Session, "Alt+M alterna");
        app.missions.board.overview = vec![serde_json::from_value(serde_json::json!({"id":"m1","team":"T","objective":"integrar pagos","stage":"approval","paused":false,"canceled":false,"done":2,"total":5,"cost_usd":0.4,"updated_at":0,"attention":"approval"})).expect("fila")];
        let s = screen(&mut app, 140, 40);
        assert!(s.contains("◆ MISIONES") && s.contains("integrar pagos"), "{s}");
        let (rect, _) = app.tree_hits.iter().find(|(_, t)| *t == TreeTarget::Mission("m1".into())).cloned().expect("fila de la misión");
        click_at(&mut app, rect);
        assert_eq!((app.main, app.missions.open_id()), (MainView::Missions, Some("m1")), "clic en el árbol abre la misión");
    }

    #[test]
    fn alt_w_abre_los_worktrees_r_relee_y_esc_cierra() {
        let mut app = app_with_cat(None);
        app.on_key(KeyEvent::new(KeyCode::Char('w'), KeyModifiers::ALT));
        let s = screen(&mut app, 120, 30);
        assert!(s.contains("WORKTREES · 0") && s.contains("Abre una pestaña de un proyecto"), "{s}");
        press(&mut app, KeyCode::Char('r'));
        assert!(matches!(app.modal, Some(Modal::Worktrees { .. })), "r relee sin cerrar");
        press(&mut app, KeyCode::Esc);
        assert!(app.modal.is_none());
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
        let wait_attached = |app: &mut App| {
            let start = Instant::now();
            while app.sessions[0].attachments.is_empty() && start.elapsed() < std::time::Duration::from_secs(5) {
                app.tick(Instant::now());
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
        };
        app.on_paste(&format!("\"{}\"", img.display()));
        assert!(app.sessions[0].editor.is_empty(), "la ruta no se escribe como texto");
        wait_attached(&mut app);
        assert_eq!(app.sessions[0].attachments.len(), 1, "se lee en otro hilo y llega");
        assert!(screen(&mut app, 140, 30).contains("captura 1.png · 8 B"));
        press(&mut app, KeyCode::Backspace);
        assert!(app.sessions[0].attachments.is_empty(), "Retroceso con la entrada vacía la quita");
        app.on_paste(&img.display().to_string());
        wait_attached(&mut app);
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
            app.tick(Instant::now());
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
        assert!(s.contains("Pregunta") && s.contains("Rojo"));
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
        app.modal = Some(Modal::AddPath(PathPicker::new(None)));
        for c in "no/existe/seguro".chars() {
            app.on_key(key(KeyCode::Char(c)));
        }
        app.on_key(key(KeyCode::Enter));
        let s = screen(&mut app, 120, 40);
        assert!(matches!(&app.modal, Some(Modal::AddPath(p)) if p.error.is_some()));
        assert!(s.contains("AGREGAR PROYECTO"));
    }

    #[test]
    fn selector_de_carpetas_navega_y_agrega() {
        let home = temp("selector-home");
        std::fs::create_dir_all(home.join("vacio/agent")).expect("carpetas");
        std::fs::create_dir_all(home.join("Documentos")).expect("carpetas");
        let mut app = app_with_cat(None);
        app.modal = Some(Modal::AddPath(PathPicker::new(Some(home.clone()))));
        let s = screen(&mut app, 120, 40);
        assert!(s.contains("Documentos/") && s.contains("vacio/"), "arranca listando ~");
        for c in "va".chars() {
            app.on_key(key(KeyCode::Char(c)));
        }
        app.on_key(key(KeyCode::Tab));
        app.on_key(key(KeyCode::Down));
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(&app.modal, Some(Modal::AddPath(p)) if p.text() == "~/vacio/agent/"), "Tab y Enter entran en las carpetas");
        app.on_key(key(KeyCode::Backspace));
        assert!(matches!(&app.modal, Some(Modal::AddPath(p)) if p.text() == "~/vacio/"), "Retroceso con filtro vacío sube");
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(app.modal, Some(Modal::Sessions { .. })), "Enter en la fila 0 agrega el proyecto");
        assert!(app.projects.projects.iter().any(|p| p.path.ends_with("/vacio")));
        let _ = std::fs::remove_dir_all(home);
    }

    #[test]
    fn github_selector_valida_y_registra_con_reintento() {
        let dir = temp("github-registro");
        let repo = dir.join("repo");
        std::fs::create_dir(&repo).unwrap();
        let mut app = app_with_cat(None);
        app.on_key(key(KeyCode::F(2)));
        assert!(screen(&mut app, 100, 30).contains("clonar desde GitHub"));
        app.on_key(KeyEvent::new(KeyCode::Char('g'), KeyModifiers::CONTROL));
        assert!(matches!(app.modal, Some(Modal::Github(_))));
        app.on_paste("https://evil.com/owner/repo");
        app.on_key(key(KeyCode::Enter));
        assert!(screen(&mut app, 80, 24).contains("Repositorio inválido"));
        if let Some(Modal::Github(form)) = &mut app.modal {
            form.completed = Some(repo.clone());
        }
        app.on_key(key(KeyCode::Enter));
        assert!(app.projects.projects.is_empty(), "un fallo al guardar no registra en memoria");
        assert!(matches!(&app.modal, Some(Modal::Github(form)) if form.error.as_ref().unwrap().contains("no se pudo registrar")));
        app.state_dir = Some(dir.clone());
        app.on_key(key(KeyCode::Enter));
        assert!(matches!(app.modal, Some(Modal::Sessions { .. })));
        assert_eq!(Projects::load(&dir).unwrap().projects[0].path, repo.to_string_lossy());
        drop(app);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn antiguedad_legible() {
        assert_eq!(ago(1000, 990), "hace un momento");
        assert_eq!(ago(10_000, 10_000 - 300), "hace 5 min");
        assert_eq!(ago(100_000, 100_000 - 7200), "hace 2 h");
        assert_eq!(ago(1_000_000, 1_000_000 - 3 * 86_400), "hace 3 d");
    }

    #[test]
    fn la_animacion_sigue_el_reloj_no_cada_tick() {
        let mut app = app_with_cat(None);
        app.cfg.ui.motion = true;
        app.cfg.ui.busy_tick_ms = 100;
        let period = Duration::from_millis(100);
        let t0 = Instant::now();
        app.last_motion_at = t0;
        app.open_in(BackendKind::Claude, "p", "s", &std::env::temp_dir().to_string_lossy(), None).expect("open");
        app.sessions[0].state.busy = true;
        let frame0 = app.sessions[0].state.frame;
        for _ in 0..40 {
            app.tick(t0);
        }
        assert_eq!(app.sessions[0].state.frame, frame0, "tick repetido no sube frame");
        assert!(!app.advance_motion_if_due(t0, period));
        let t1 = t0 + period;
        assert!(app.advance_motion_if_due(t1, period));
        assert_eq!(app.sessions[0].state.frame, frame0 + 1);
    }

    #[test]
    fn proyectos_se_animan_con_la_sesion_visible_inactiva() {
        let mut app = app_with_cat(None);
        app.cfg.ui.motion = true;
        let idle = app.open_in(BackendKind::Claude, "quieto", "quieto", "/", None).expect("idle");
        let busy = app.open_in(BackendKind::Claude, "trabajando", "fondo", "/tmp", None).expect("busy");
        app.sessions[busy].state.busy = true;
        app.switch(idle);
        let period = Duration::from_millis(100);
        let start = Instant::now();
        app.last_motion_at = start;
        let before = screen(&mut app, 140, 40);
        assert!(before.contains("PROYECTOS"));
        assert!(!app.sessions[idle].is_busy());
        assert!(app.wants_motion());
        let mut rendered_motion = false;
        for step in 1..=16 {
            assert!(app.advance_motion_if_due(start + period * step, period));
            rendered_motion |= screen(&mut app, 140, 40) != before;
        }
        assert_eq!(app.sessions[idle].state.frame, 16);
        assert_eq!(app.sessions[busy].state.frame, 16);
        assert!(rendered_motion, "el árbol y las pestañas deben seguir animándose");
        app.cfg.ui.motion = false;
        assert!(!app.advance_motion_if_due(start + period * 17, period));
        app.cfg.ui.motion = true;
        app.sessions[busy].state.busy = false;
        assert!(!app.advance_motion_if_due(start + period * 18, period));
        assert_eq!(app.sessions[idle].state.frame, 16, "sin actividad no se anima");
    }

    #[test]
    fn proyecto_sigue_ocupado_hasta_que_termina_el_ultimo_subagente() {
        use crate::event::Event;
        use crate::ui::tree::{TreeRow, tree_rows};
        let mut app = app_with_cat(None);
        app.cfg.ui.motion = true;
        let background = app.open_in(BackendKind::Claude, "proyecto", "agente", "/tmp", None).expect("background");
        app.open_in(BackendKind::Claude, "otro", "visible", "/", None).expect("visible");
        app.sessions[background].state.busy = true;
        for id in ["a", "b"] {
            app.sessions[background].state.apply(Event::TaskStarted {
                task_id: id.into(), tool_use_id: format!("tool-{id}"), description: id.into(), agent_type: "Explore".into(),
            });
        }
        assert_eq!(app.sessions[background].attention(false), None);
        app.sessions[background].state.apply(Event::TurnResult {
            cost_usd: 0.0, is_error: false, stop_reason: "end_turn".into(), duration_ms: 0, context_window: 0, usage: Default::default(),
        });
        assert!(!app.sessions[background].state.busy, "el principal ya terminó");
        assert!(app.any_busy());
        assert!(app.wants_motion());
        assert_eq!(app.sessions[background].attention(false), None, "no anunciar fin prematuro");
        let tabs: Vec<_> = app.sessions.iter().map(Session::tab_info).collect();
        assert_eq!(tabs[background].status, ui::TabStatus::Busy);
        let rows = tree_rows(&tabs, &BTreeSet::new(), app.active, &[]);
        assert!(rows.iter().any(|row| matches!(row, TreeRow::Project { group, status: ui::TabStatus::Busy, .. } if group == "/tmp")));
        for (id, status) in [("a", "completed"), ("b", "failed")] {
            app.sessions[background].state.apply(Event::TaskDone { task_id: id.into(), status: status.into(), summary: String::new() });
            if id == "a" {
                assert!(app.sessions[background].is_busy());
                assert_eq!(app.sessions[background].attention(false), None);
            }
        }
        assert!(!app.any_busy());
        assert_eq!(app.sessions[background].attention(false), Some(Attention::TurnDone));
        assert_eq!(app.sessions[background].tab_info().status, ui::TabStatus::Done);
        assert_eq!(app.sessions[background].attention(false), None, "avisar una sola vez");
    }

    #[test]
    fn subagentes_respetan_prioridad_de_permisos_y_sesion_cerrada() {
        use crate::event::Event;
        let mut app = app_with_cat(None);
        let index = app.open_in(BackendKind::Claude, "proyecto", "agente", "/tmp", None).expect("session");
        let session = &mut app.sessions[index];
        session.state.apply(Event::TaskStarted {
            task_id: "a".into(), tool_use_id: "tool-a".into(), description: "trabajo".into(), agent_type: "Explore".into(),
        });
        session.state.pending = Some(request("Bash", serde_json::json!({"command": "ls"})));
        assert!(session.is_busy());
        assert_eq!(session.tab_info().status, ui::TabStatus::Permission);
        session.exited = true;
        assert!(!session.is_busy());
        assert_eq!(session.tab_info().status, ui::TabStatus::Ended);
    }
}
