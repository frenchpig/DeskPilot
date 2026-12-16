//! Una sesión de Claude: proceso hijo, estado, editor y vigilante de workflows.

use std::collections::VecDeque;
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError};
use std::time::{Duration, Instant};

use crate::attach::{self, Attachment};
use crate::complete;
use crate::config::Config;
use crate::event::Event;
use crate::backend::{self, Backend, BackendKind};
use crate::host::{HostConfig, HostMsg};
use crate::input::Editor;
use crate::history::{self, History};
use crate::insights::PlanStatus;
use crate::model::{ChatItem, MAX_CHAT, PermissionReply, State, set_mode_update};
use crate::cursor;
use crate::plans::{PlanSource, plan_file_at, plan_items_from_file};
use crate::store;
use crate::task::{Task, take_ready};
use crate::ui::{ChatMode, SessionUi, TabInfo, TabStatus};
use crate::workflows::{WORKFLOWS_SUBDIR, WorkflowRun, WorkflowWatcher, session_dir};

const WORKFLOW_POLL: Duration = Duration::from_secs(2);
const STDERR_TAIL: usize = 12;
/// Una sesión abierta en una pestaña.
pub struct Session {
    pub name: String,
    pub project: String,
    pub cwd: String,
    pub state: State,
    pub editor: Editor,
    pub ui: SessionUi,
    pub flows: Vec<WorkflowRun>,
    pub exited: bool,
    /// Agente principal de la pestaña.
    pub backend: BackendKind,
    host: Option<Backend>,
    remote: Option<crate::remote_session::RemoteSession>,
    rx: Option<Receiver<HostMsg>>,
    watcher: Option<WorkflowWatcher>,
    /// Sondeo de workflows en curso en otro hilo (se lleva el vigilante y lo devuelve).
    watch_task: Option<Task<(WorkflowWatcher, Option<Vec<WorkflowRun>>)>>,
    last_poll: Instant,
    claude_home: Option<PathBuf>,
    /// Últimas líneas de stderr del hijo, para explicar una salida inesperada.
    stderr_tail: VecDeque<String>,
    /// Historial de la sesión retomada, que se lee en otro hilo.
    history_task: Option<Task<History>>,
    /// Id con el que se retomó la pestaña al abrirla.
    resumed_from: Option<String>,
    /// `set_model` aún sin confirmar: su id y el modelo anterior (se repone si Claude lo rechaza).
    model_before: Option<(String, String)>,
    /// Imágenes que se mandan con el próximo mensaje.
    pub attachments: Vec<Attachment>,
    /// Lectura del portapapeles en curso.
    clip_task: Option<Task<Result<Vec<Attachment>, String>>>,
    /// Archivos arrastrados o pegados que se están leyendo.
    path_tasks: Vec<Task<Vec<Result<Attachment, String>>>>,
    /// Archivos del proyecto para las @menciones (se indexan en otro hilo).
    pub files: std::sync::Arc<Vec<String>>,
    files_task: Option<Task<std::sync::Arc<Vec<String>>>>,
    /// Mensajes escritos con el turno en marcha (Codex y Cursor no los aceptan hasta que termina).
    outbox: VecDeque<(String, Vec<Attachment>)>,
    /// Catálogo de `cursor-agent models` en otro hilo.
    models_task: Option<Task<Vec<String>>>,
    /// Último plan en disco sincronizado con la caja PLAN.
    last_plan_sync: Option<(std::path::PathBuf, u64)>,
    /// Plan `.plan.md` enlazado a esta pestaña (CreatePlan del turno); evita mezclar `~/.cursor/plans` global.
    pub active_plan: Option<PathBuf>,
    /// Markdown del plan si aún no hay archivo en disco (`interaction_query` / CreatePlan sin `planUri`).
    pub active_plan_markdown: Option<String>,
    /// Abrir el visor del plan al terminar el turno.
    pub plan_review_pending: bool,
    /// Terminó un turno sin que la pestaña estuviera a la vista.
    pub unseen: bool,
    /// Lo que se vio en la última comprobación: trabajando y esperando respuesta.
    seen_busy: bool,
    seen_waiting: bool,
}

/// Qué espera la pestaña del usuario antes que cualquier otra tecla.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Awaiting {
    Nothing,
    /// El motivo de una denegación (o los cambios pedidos a un plan) se está escribiendo.
    DenyReason,
    /// Una pregunta del modelo.
    Ask,
    /// Un permiso o la aprobación de un plan.
    Permission,
}

/// Algo que merece avisar al usuario desde una pestaña de fondo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Attention {
    TurnDone,
    NeedsAnswer,
}

/// `true` si el nombre es el que asigna la app al abrir (`sesión 2`, `cursor 1`, …).
pub fn is_factory_name(name: &str, backend: BackendKind) -> bool {
    let n = name.trim().to_lowercase();
    let rest_num = |prefix: &str| {
        n.strip_prefix(prefix)
            .map(str::trim)
            .and_then(|s| s.parse::<u32>().ok())
            .is_some()
    };
    if rest_num("sesión") || rest_num("sesion") {
        return true;
    }
    rest_num(backend.as_str())
}

/// Indexa los archivos del proyecto en otro hilo (o reutiliza el de otra pestaña del mismo proyecto).
fn index_files_async(cwd: &str) -> Task<std::sync::Arc<Vec<String>>> {
    let root = PathBuf::from(cwd);
    Task::spawn(move || complete::shared_index(&root))
}

/// Lee el transcript en otro hilo para no bloquear la interfaz.
fn load_history_async(path: PathBuf) -> Task<History> {
    Task::spawn(move || history::load(&path, MAX_CHAT))
}

/// Argumentos de lanzamiento de una sesión según su agente (a Claude se le añaden sus plugins y el pedido de plan por fases).
///
/// El modo de arranque se ajusta al primero disponible si `permission_mode` no está en `mode_cycle`.
/// Devuelve error si la skill local de orquestación está vacía o no puede leerse.
fn host_config(cfg: &Config, kind: BackendKind, cwd: &str, resume: Option<String>) -> Result<HostConfig, String> {
    let mut agent = cfg.agent(kind);
    // Solo se arranca en un modo disponible.
    agent.permission_mode = crate::config::start_mode(&agent.permission_mode, &agent.mode_cycle);
    let mut hc = HostConfig::from_agent(agent, Some(cwd.to_string()), resume);
    if kind == BackendKind::Claude {
        hc.plugin_dirs = cfg.claude.plugin_dirs.clone();
        hc.system_prompt = if cfg.claude.plan_prompt { crate::plans::PLAN_PROMPT.to_string() } else { String::new() };
    } else if (kind == BackendKind::Codex && cfg.codex().plan_prompt)
        || (kind == BackendKind::Cursor && cfg.cursor().plan_prompt) {
        hc.system_prompt = crate::plans::PLAN_PROMPT.to_string();
    }
    crate::orchestration::configure(&mut hc, cfg.sessions.orchestrator, crate::store::home_dir().as_deref())?;
    Ok(hc)
}

/// Modos y modelos por los que rotan los atajos, según el agente.
///
/// @returns (modos, modelos).
pub fn cycles(cfg: &Config, kind: BackendKind) -> (Vec<String>, Vec<String>) {
    let a = cfg.agent(kind);
    (a.mode_cycle, a.model_cycle)
}

/// Valor que sigue a `current` en `cycle` (el primero si `current` no está en la lista).
///
/// Un valor de la lista también coincide si está contenido en `current`: el alias `sonnet` coincide con `claude-sonnet-5-5`.
///
/// @param cycle valores configurados, en orden.
/// @param current valor vigente.
/// @returns el siguiente, o `None` si la lista está vacía o solo contiene el vigente.
fn next_in(cycle: &[String], current: &str) -> Option<String> {
    let is_current = |m: &String| !current.is_empty() && (m == current || current.contains(m.as_str()));
    let next = match cycle.iter().position(is_current) {
        Some(i) => cycle.get((i + 1) % cycle.len()),
        None => cycle.first(),
    }?;
    (!is_current(next)).then(|| next.clone())
}

impl Session {
    #[cfg(all(test, unix))]
    pub fn spawn(cfg: &Config, kind: BackendKind, name: &str, project: &str, cwd: &str, resume: Option<String>) -> Result<Session, String> {
        Self::spawn_with_profile(cfg, kind, name, project, cwd, resume, None)
    }
    /// Lanza el agente en `cwd` y devuelve la sesión.
    ///
    /// @param cfg configuración.
    /// @param kind agente principal (Claude, Codex o Cursor).
    /// @param name nombre visible de la pestaña.
    /// @param project nombre del proyecto.
    /// @param cwd directorio de trabajo.
    /// @param resume id de la sesión a retomar, si hay.
    /// @returns la sesión, o el motivo legible si el agente no arranca.
    pub fn spawn_with_profile(cfg: &Config, kind: BackendKind, name: &str, project: &str, cwd: &str, resume: Option<String>, profile: Option<&std::path::Path>) -> Result<Session, String> {
        let claude_home = store::claude_home();
        // Solo los transcripts de Claude se saben leer; Codex y Cursor retoman la conversación sin historial visible.
        let remote = if cfg!(test) { None } else {
            Some(crate::remote_session::RemoteSession::open(cfg, kind, cwd, resume.clone(), profile)?)
        };
        let history_task = match (&resume, &claude_home, kind) {
            _ if remote.is_some() => None,
            (Some(id), Some(home), BackendKind::Claude) => Some(load_history_async(history::transcript_path(home, cwd, id))),
            _ => None,
        };
        let resumed_from = resume.clone();
        let hc = host_config(cfg, kind, cwd, resume)?;
        // Las pruebas unitarias históricas usan procesos efímeros; producción usa el servicio.
        let (host, rx) = if remote.is_none() {
            let (host, rx) = backend::spawn(kind, &hc).map_err(|e| format!("no se pudo lanzar '{}': {e}", hc.bin))?;
            (Some(host), Some(rx))
        } else { (None, None) };
        // El agente no confirma modo y modelo hasta su `init`: mientras tanto vale lo que se le pasó al lanzarlo.
        let mut state = State::new(cwd);
        state.permission_mode = hc.permission_mode.clone();
        state.model = hc.model.clone();
        state.collaboration_mode = hc.collaboration_mode.clone();
        if kind == BackendKind::Cursor {
            state.context_inferred = true;
            state.context_window = crate::cursor::infer_context_window(&state.model, "");
            state.ask_illegible_as_note = true;
        }
        let models_task = if kind == BackendKind::Cursor && remote.is_none() {
            let bin = hc.bin.clone();
            Some(Task::spawn(move || cursor::list_models(&bin).unwrap_or_default()))
        } else {
            None
        };
        Ok(Session {
            backend: kind,
            name: name.to_string(),
            project: project.to_string(),
            cwd: cwd.to_string(),
            state,
            editor: Editor::new(),
            ui: SessionUi::new(ChatMode::parse(cfg.chat_mode_name())),
            flows: Vec::new(),
            exited: false,
            host,
            remote,
            rx,
            watcher: None,
            watch_task: None,
            last_poll: Instant::now(),
            claude_home,
            stderr_tail: VecDeque::new(),
            history_task,
            resumed_from,
            model_before: None,
            attachments: Vec::new(),
            clip_task: None,
            path_tasks: Vec::new(),
            files: std::sync::Arc::default(),
            files_task: Some(index_files_async(cwd)),
            outbox: VecDeque::new(),
            unseen: false,
            seen_busy: false,
            seen_waiting: false,
            models_task,
            last_plan_sync: None,
            active_plan: None,
            active_plan_markdown: None,
            plan_review_pending: false,
        })
    }

    /// Antepone el historial de la sesión retomada en cuanto termina de leerse.
    fn poll_history(&mut self) -> bool {
        match take_ready(&mut self.history_task) {
            Some(Ok(history)) => {
                self.editor.seed_history(history.prompts());
                self.state.restore(history);
                self.sync_name_from_content();
                true
            }
            _ => false,
        }
    }

    /// Si el nombre sigue siendo genérico, lo deriva del primer mensaje o de la fase en curso.
    pub fn sync_name_from_content(&mut self) {
        if !is_factory_name(&self.name, self.backend) {
            return;
        }
        let title = if !self.state.origin.is_empty() {
            store::session_title_from_text(&self.state.origin)
        } else {
            self.state
                .phases
                .iter()
                .find(|p| p.status == PlanStatus::InProgress)
                .and_then(|p| store::session_title_from_text(&p.title))
        };
        if let Some(t) = title {
            self.name = t;
        }
    }

    /// Aplica vistas compartidas conservando exclusivamente borradores y animación locales.
    fn poll_remote(&mut self) -> bool {
        let Some(remote) = self.remote.as_mut() else { return false };
        let mut changed = false;
        for update in remote.updates.try_iter() {
            changed = true;
            match update {
                crate::remote_session::Update::View(view) => {
                    let mut state = view.state;
                    if let (Some(previous), Some(next)) = (&self.state.pending_ask, &mut state.pending_ask)
                        && previous.request_id == next.request_id
                    {
                        next.picks.clone_from(&previous.picks);
                        next.others.clone_from(&previous.others);
                        next.cursor = previous.cursor;
                    }
                    if self.state.pending.as_ref().map(|p| &p.request_id) != state.pending.as_ref().map(|p| &p.request_id) {
                        if let Some(draft) = self.ui.deny_draft.take() { self.editor.set_text(&draft); }
                        self.ui.perm_scroll = 0;
                    }
                    state.frame = self.state.frame;
                    state.notice = self.state.notice.take();
                    state.ship_armed = self.state.ship_armed;
                    self.exited = matches!(view.summary.status, agent_team_protocol::SessionStatus::Interrupted | agent_team_protocol::SessionStatus::Ended);
                    if self.exited {
                        state.busy = false;
                        state.pending = None;
                        state.pending_ask = None;
                    }
                    if state.plan_path != self.state.plan_path || state.plan_markdown != self.state.plan_markdown {
                        self.active_plan.clone_from(&state.plan_path);
                        self.active_plan_markdown.clone_from(&state.plan_markdown);
                        self.plan_review_pending = self.active_plan.is_some() || self.active_plan_markdown.is_some();
                    }
                    if is_factory_name(&self.name, self.backend) { self.name.clone_from(&view.summary.label); }
                    self.state = state;
                    remote.interactions = view.interactions;
                }
                crate::remote_session::Update::Error(error) => {
                    self.state.notice = Some((error.clone(), Instant::now()));
                    self.state.chat.push(ChatItem::Error(error));
                }
                crate::remote_session::Update::Rejected { text, images, error } => {
                    let draft = self.editor.text();
                    self.editor.set_text(&if draft.is_empty() { text } else { format!("{draft}\n{text}") });
                    self.attachments.extend(images);
                    self.state.notice = Some((error.clone(), Instant::now()));
                    self.state.chat.push(ChatItem::Error(error));
                }
            }
        }
        changed
    }

    /// Aplica los mensajes pendientes del hijo y vigila los workflows. Devuelve si cambió algo.
    pub fn drain(&mut self) -> bool {
        let mut changed = self.poll_remote();
        let mut refresh_cursor_plan = false;
        let mut new_plan_files = Vec::new();
        let mut new_plan_drafts = Vec::new();
        if let Some(rx) = &self.rx {
            loop {
                match rx.try_recv() {
                    Ok(HostMsg::Events(events)) => {
                        for event in events {
                            match &event {
                                Event::Reset => {
                                    self.watcher = None;
                                    self.watch_task = None;
                                    self.flows.clear();
                                    self.history_task = None;
                                    self.model_before = None;
                                    self.active_plan = None;
                                    self.active_plan_markdown = None;
                                    self.plan_review_pending = false;
                                    self.last_plan_sync = None;
                                    // Igual que `cancel_reason`, campo a campo: `self.rx` sigue prestado.
                                    if let Some(draft) = self.ui.deny_draft.take() {
                                        self.editor.set_text(&draft);
                                    }
                                    self.ui.perm_scroll = 0;
                                }
                                // Si Claude retira la petición visible mientras se escribe el motivo, el borrador vuelve al editor:
                                // así el motivo no se aplica a la siguiente de la cola, que el usuario aún no vio.
                                Event::ControlCancel { request_id } if self.state.pending.as_ref().is_some_and(|r| &r.request_id == request_id) => {
                                    if let Some(draft) = self.ui.deny_draft.take() {
                                        self.editor.set_text(&draft);
                                    }
                                    self.ui.perm_scroll = 0;
                                }
                                Event::ControlOk { request_id } if self.model_before.as_ref().is_some_and(|(id, _)| id == request_id) => self.model_before = None,
                                Event::ControlError { request_id, .. } if self.model_before.as_ref().is_some_and(|(id, _)| id == request_id) => {
                                    if let Some((_, model)) = self.model_before.take() {
                                        self.state.model = model;
                                    }
                                }
                                _ => {}
                            }
                            if let Event::PlanFile { path } = &event {
                                if self.backend == BackendKind::Cursor {
                                    new_plan_files.push(path.clone());
                                }
                                continue;
                            }
                            if let Event::PlanDraft { markdown, name } = &event {
                                new_plan_drafts.push((markdown.clone(), name.clone()));
                                continue;
                            }
                            if matches!(&event, Event::TurnResult { .. }) && self.backend == BackendKind::Cursor {
                                refresh_cursor_plan = true;
                            }
                            self.state.apply(event);
                        }
                        changed = true;
                    }
                    Ok(HostMsg::Stderr(line)) => {
                        if self.stderr_tail.len() == STDERR_TAIL {
                            self.stderr_tail.pop_front();
                        }
                        self.stderr_tail.push_back(line);
                    }
                    Ok(HostMsg::Exited { .. }) | Err(TryRecvError::Disconnected) => {
                        self.mark_exited();
                        changed = true;
                        break;
                    }
                    Err(TryRecvError::Empty) => break,
                }
            }
        }
        for path in new_plan_files {
            self.bind_plan_file(path);
            changed = true;
        }
        for (markdown, name) in new_plan_drafts {
            self.bind_plan_draft(markdown, name);
            changed = true;
        }
        if refresh_cursor_plan {
            self.refresh_cursor_plan_from_disk();
            changed = true;
        }
        changed | self.flush_outbox() | self.poll_history() | self.poll_models() | self.poll_clipboard() | self.poll_paths() | self.poll_files() | self.poll_workflows()
    }

    fn mark_exited(&mut self) {
        if self.exited {
            return;
        }
        self.exited = true;
        self.state.busy = false;
        self.state.pending = None;
        self.state.pending_ask = None;
        self.state.queued.clear();
        self.state.queued_asks.clear();
        self.cancel_reason();
        self.host = None;
        self.rx = None;
        let reason = self.stderr_tail.iter().filter(|l| !l.trim().is_empty()).cloned().collect::<Vec<_>>().join("\n");
        let mut note = format!("{} terminó", self.backend.label());
        if !reason.is_empty() {
            note.push_str(&format!(":\n{reason}"));
        }
        self.state.chat.push(ChatItem::Note(note));
        self.return_outbox("el agente terminó");
    }

    /// Relanza `claude` en una pestaña cuyo proceso terminó, retomando la misma conversación.
    ///
    /// @param cfg configuración.
    /// @returns `Err` con el motivo si la sesión sigue viva o `claude` no arranca.
    pub fn restart(&mut self, cfg: &Config) -> Result<(), String> {
        if !self.exited {
            return Err("la sesión sigue en marcha".into());
        }
        if let Some(remote) = &self.remote {
            return remote.command(agent_team_protocol::Command::Restart { session: remote.id.clone() }).map_err(|e| e.to_string());
        }
        // Si cayó antes de su `init`, retoma la conversación con la que se abrió la pestaña.
        let resume = self.claude_id().or_else(|| self.resumed_from.clone());
        let mut hc = host_config(cfg, self.backend, &self.cwd, resume)?;
        if self.backend == BackendKind::Codex {
            hc.collaboration_mode = self.state.collaboration_mode.clone();
            hc.permission_mode = self.state.permission_mode.clone();
            hc.model = self.state.model.clone();
        }
        let (host, rx) = backend::spawn(self.backend, &hc).map_err(|e| format!("no se pudo lanzar '{}': {e}", hc.bin))?;
        self.host = Some(host);
        self.rx = Some(rx);
        self.exited = false;
        self.stderr_tail.clear();
        self.state.chat.push(ChatItem::Note(format!("{} reiniciado", self.backend.label())));
        Ok(())
    }

    /// Tras un turno de Cursor, vuelve a leer solo el plan enlazado a la pestaña (si cambió en disco).
    fn refresh_cursor_plan_from_disk(&mut self) {
        let Some(path) = self.active_plan.clone() else { return };
        self.sync_plan_path(path);
    }

    /// Enlaza un plan creado en el turno y actualiza la caja PLAN.
    pub fn bind_plan_file(&mut self, path: PathBuf) {
        self.active_plan = Some(path.clone());
        self.active_plan_markdown = None;
        self.sync_plan_path(path);
        self.plan_review_pending = true;
    }

    /// Enlaza un plan solo en memoria (sin `.plan.md` en disco) y pide revisión.
    pub fn bind_plan_draft(&mut self, markdown: String, _name: String) {
        if let Some(items) = crate::plans::plan_items_from_markdown(&markdown) {
            self.state.apply(Event::PlanUpdated(items));
        }
        self.active_plan_markdown = Some(markdown);
        self.plan_review_pending = true;
    }

    fn sync_plan_path(&mut self, path: PathBuf) {
        let Some(plan) = plan_file_at(&path, PlanSource::Cursor) else { return };
        let key = (plan.path.clone(), plan.modified);
        if self.last_plan_sync.as_ref() == Some(&key) {
            return;
        }
        if let Some(items) = plan_items_from_file(&plan.path) {
            self.state.apply(Event::PlanUpdated(items));
            self.last_plan_sync = Some(key);
        }
    }

    /// Ruta del plan activo de la pestaña, si hay.
    pub fn active_plan_path(&self) -> Option<&PathBuf> {
        self.active_plan.as_ref()
    }

    /// Pide implementar el plan activo y sale del modo `plan` si hace falta.
    pub fn implement_active_plan(&mut self, cfg: &Config) {
        if let Some(path) = self.active_plan.clone() {
            self.implement_plan_at(&path, cfg);
            return;
        }
        if self.active_plan_markdown.is_some() {
            self.leave_plan_mode(cfg);
            // El CLI ya aceptó el CreatePlan (`planUri` vacío): no reinyectar el markdown.
            self.send("Implementa el plan que acabas de proponer.");
            self.plan_review_pending = false;
            return;
        }
        self.state.chat.push(ChatItem::Note("no hay un plan enlazado a esta sesión (CreatePlan o F8)".into()));
    }

    /// Rechaza el plan en revisión: cierra sin implementar y, en Cursor, avisa al agente.
    pub fn reject_active_plan(&mut self) {
        self.plan_review_pending = false;
        self.state.chat.push(ChatItem::Note("plan rechazado · no se implementará".into()));
        if self.backend == BackendKind::Cursor {
            self.send("Rechacé el plan propuesto. No lo implementes.");
        }
    }

    /// Sale del modo `plan` hacia el primer modo del ciclo que no sea plan.
    fn leave_plan_mode(&mut self, cfg: &Config) {
        if self.state.permission_mode != "plan" && self.state.collaboration_mode != "plan" {
            return;
        }
        if self.backend == BackendKind::Codex && self.state.collaboration_mode == "plan" {
            self.set_collaboration_mode("default");
            return;
        }
        if self.state.permission_mode == "plan" {
            let (cycle, _) = cycles(cfg, self.backend);
            if let Some(mode) = cycle.iter().find(|m| *m != "plan") {
                if let Some(remote) = &self.remote {
                    if let Err(error) = remote.command(agent_team_protocol::Command::SetPermissionMode { session: remote.id.clone(), mode: mode.clone() }) {
                        self.state.chat.push(ChatItem::Error(error.to_string()));
                    }
                    return;
                }
                if let Some(host) = self.host.as_mut()
                    && host.set_permission_mode(mode).is_ok() {
                    self.state.permission_mode = mode.clone();
                }
            }
        }
    }

    /// Pide implementar un plan concreto.
    pub fn implement_plan_at(&mut self, path: &std::path::Path, cfg: &Config) {
        self.leave_plan_mode(cfg);
        self.send(&format!("Implementa el plan guardado en {}", path.display()));
        self.plan_review_pending = false;
    }

    /// Markdown del plan activo (archivo o borrador en memoria).
    pub fn active_plan_text(&self) -> Option<String> {
        if let Some(path) = &self.active_plan {
            return crate::plans::read_plan_text(path).ok();
        }
        self.active_plan_markdown.clone()
    }

    /// `/clear` local: vacía el estado visible y olvida la sesión del backend si aplica.
    pub fn clear_conversation(&mut self) {
        if let Some(remote) = &self.remote {
            if let Err(error) = remote.send("/clear", &[]) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        if let Some(host) = self.host.as_mut() {
            let _ = host.clear_session();
        }
        self.active_plan = None;
        self.active_plan_markdown = None;
        self.plan_review_pending = false;
        self.last_plan_sync = None;
        self.outbox.clear();
        self.attachments.clear();
        self.state.apply(Event::Reset);
    }

    /// Si debe abrirse el visor del plan tras el turno.
    pub fn take_plan_review_pending(&mut self) -> bool {
        if self.plan_review_pending && !self.is_busy() {
            self.plan_review_pending = false;
            return true;
        }
        false
    }

    fn poll_models(&mut self) -> bool {
        match take_ready(&mut self.models_task) {
            Some(Ok(models)) if !models.is_empty() => {
                self.state.apply(Event::ModelCatalog(models));
                true
            }
            _ => false,
        }
    }

    /// Vigila los workflows en otro hilo cada `WORKFLOW_POLL`: leer el disco no frena la interfaz.
    ///
    /// El vigilante viaja al hilo y vuelve con las ejecuciones si algo cambió.
    fn poll_workflows(&mut self) -> bool {
        let mut changed = false;
        if let Some(Ok((watcher, runs))) = take_ready(&mut self.watch_task) {
            self.watcher = Some(watcher);
            if let Some(runs) = runs {
                self.flows = runs;
                changed = true;
            }
        }
        if self.watch_task.is_some() || self.state.session_id.is_empty() || self.last_poll.elapsed() < WORKFLOW_POLL || !self.state.stats.contains_key(&crate::model::Kind::Spawn) {
            return changed;
        }
        self.last_poll = Instant::now();
        let watcher = match (self.watcher.take(), &self.claude_home) {
            (Some(w), _) => w,
            (None, Some(home)) => WorkflowWatcher::new(session_dir(home, &self.cwd, &self.state.session_id).join(WORKFLOWS_SUBDIR)),
            (None, None) => return changed,
        };
        self.watch_task = Some(Task::spawn(move || {
            let mut watcher = watcher;
            let runs = watcher.poll().then(|| watcher.runs().into_iter().cloned().collect());
            (watcher, runs)
        }));
        changed
    }

    /// Envía lo escrito en la entrada junto con las imágenes adjuntas (y las quita de la entrada).
    ///
    /// Codex y Cursor no aceptan un mensaje con el turno en marcha: se encola y sale al terminar el turno.
    /// Si el envío falla, el texto vuelve al editor para no perderlo.
    ///
    /// @param text texto del editor; puede ir vacío si hay imágenes.
    pub fn submit(&mut self, text: &str) {
        if text.trim() == "/clear" {
            match self.backend {
                // Claude emite `conversation_reset` al recibir `/clear`.
                BackendKind::Claude => {}
                // Cursor y Codex no tienen reset nativo en el stream: clear local.
                BackendKind::Cursor | BackendKind::Codex => {
                    self.clear_conversation();
                    return;
                }
            }
        }
        if self.backend == BackendKind::Codex {
            match text.trim() {
                "/plan" => { self.set_collaboration_mode("plan"); return; }
                "/normal" => { self.set_collaboration_mode("default"); return; }
                "/compact" => { self.compact(None); return; }
                _ => {}
            }
        }
        let images = std::mem::take(&mut self.attachments);
        if !self.backend.accepts_while_busy() && self.state.busy {
            self.outbox.push_back((text.to_string(), images));
            self.state.chat.push(ChatItem::Note(format!("en cola ({}): sale cuando {} termine el turno", self.outbox.len(), self.backend.label())));
            return;
        }
        if let Err(e) = self.deliver(text, &images) {
            self.state.chat.push(ChatItem::Note(format!("no se pudo enviar: {e} · el texto volvió a la entrada")));
            if self.editor.is_empty() {
                self.editor.set_text(text);
            }
            self.attachments = images;
        }
    }

    /// Manda un mensaje al agente y lo apunta en el chat.
    ///
    /// @throws el error del backend (o «sesión terminada»); el estado no cambia.
    fn deliver(&mut self, text: &str, images: &[Attachment]) -> std::io::Result<()> {
        if let Some(remote) = &self.remote {
            remote.send(text, images)?;
            self.state.user_sent(text);
            return Ok(());
        }
        let host = self.host.as_mut().ok_or_else(|| std::io::Error::other("la sesión terminó"))?;
        host.send_user(text, images)?;
        let names = images.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ");
        let shown = match (images.is_empty(), text.trim().is_empty()) {
            (true, _) => text.to_string(),
            (false, true) => format!("📎 {names}"),
            (false, false) => format!("{text}\n📎 {names}"),
        };
        self.state.user_sent(&shown);
        self.sync_name_from_content();
        Ok(())
    }

    /// Envía el siguiente mensaje encolado si el agente quedó libre; true si mandó alguno.
    fn flush_outbox(&mut self) -> bool {
        if self.state.busy || self.exited {
            return false;
        }
        let Some((text, images)) = self.outbox.pop_front() else { return false };
        if let Err(e) = self.deliver(&text, &images) {
            // Sin reintentos en cada cuadro: la cola vuelve a la entrada para que el usuario decida.
            self.outbox.push_front((text, images));
            self.return_outbox(&format!("no se pudo enviar el mensaje en cola: {e}"));
        }
        true
    }

    /// Devuelve los mensajes en cola a la entrada (texto e imágenes) y deja una nota con el motivo.
    fn return_outbox(&mut self, why: &str) {
        if self.outbox.is_empty() {
            return;
        }
        let mut texts: Vec<String> = Vec::new();
        if !self.editor.is_empty() {
            texts.push(self.editor.text());
        }
        for (text, images) in std::mem::take(&mut self.outbox) {
            texts.push(text);
            self.attachments.extend(images);
        }
        self.editor.set_text(&texts.into_iter().filter(|t| !t.trim().is_empty()).collect::<Vec<_>>().join("\n\n"));
        self.state.chat.push(ChatItem::Note(format!("{why} · los mensajes en cola volvieron a la entrada")));
    }

    /// Mensajes en cola esperando a que termine el turno.
    pub fn queued_messages(&self) -> usize {
        self.outbox.len()
    }

    /// Empieza a leer una imagen del portapapeles en otro hilo; llega a los adjuntos en `drain`.
    pub fn paste_image(&mut self) {
        if self.clip_task.is_some() {
            return;
        }
        let index = self.attachments.len() + 1;
        self.clip_task = Some(Task::spawn(move || attach::capture_clipboard(index)));
        self.state.chat.push(ChatItem::Note("leyendo el portapapeles…".into()));
    }

    /// Adjunta imágenes del disco (p. ej. arrastradas a la terminal).
    ///
    /// @param paths rutas de las imágenes.
    ///
    /// Se leen (y reducen si hace falta) en otro hilo: una imagen enorme no congela la interfaz.
    pub fn attach_paths(&mut self, paths: &[PathBuf]) {
        let paths = paths.to_vec();
        self.path_tasks.push(Task::spawn(move || paths.iter().map(|p| Attachment::from_path(p)).collect()));
    }

    /// Recoge los adjuntos de rutas ya leídos, en el orden en que se pidieron.
    fn poll_paths(&mut self) -> bool {
        let mut changed = false;
        while let Some(task) = self.path_tasks.first() {
            let results = match task.poll() {
                crate::task::Poll::Pending => break,
                crate::task::Poll::Ready(r) => r,
                crate::task::Poll::Lost => vec![Err("no se pudo leer el archivo".into())],
            };
            self.path_tasks.remove(0);
            for result in results {
                match result {
                    Ok(a) => self.attachments.push(a),
                    Err(e) => self.state.chat.push(ChatItem::Note(format!("no se adjuntó: {e}"))),
                }
            }
            changed = true;
        }
        changed
    }

    /// Quita la última imagen adjunta; devuelve si había alguna.
    pub fn remove_last_attachment(&mut self) -> bool {
        self.attachments.pop().is_some()
    }

    /// Recalcula las sugerencias para la palabra que termina en el cursor.
    pub fn refresh_popup(&mut self) {
        let (row, start, word) = self.editor.word_before_cursor();
        // Lo descartado con Esc vale hasta que cambie la palabra.
        if self.ui.popup_dismissed.as_ref().is_some_and(|d| *d != (row, start, word.clone())) {
            self.ui.popup_dismissed = None;
        }
        let dismissed = self.ui.popup_dismissed.is_some();
        let local = crate::export::LOCAL_COMMANDS.iter().map(|(n, d)| crate::event::SlashCommand { name: n.to_string(), description: d.to_string() });
        let mut commands: Vec<crate::event::SlashCommand> = self.state.slash_commands.iter().cloned().chain(local).collect();
        if self.backend == BackendKind::Codex {
            commands.extend([("plan", "Planificar sin implementar"), ("normal", "Volver a ejecución normal"), ("compact", "Compactar contexto")].map(|(name, description)| crate::event::SlashCommand { name: name.into(), description: description.into() }));
        }
        self.ui.popup = if dismissed { None } else { complete::suggest(row, start, &word, &commands, &self.files) };
    }

    /// Escribe la sugerencia elegida en lugar de la palabra.
    pub fn accept_popup(&mut self) {
        let Some(popup) = self.ui.popup.take() else { return };
        let (row, start, word) = self.editor.word_before_cursor();
        // Solo si la palabra sigue siendo la misma que abrió la lista.
        if (row, start, word.as_str()) != (popup.row, popup.start, popup.word.as_str()) {
            return;
        }
        if let Some(item) = popup.selected() {
            self.editor.replace_before_cursor(popup.start, &item.insert);
        }
    }

    /// Cierra las sugerencias hasta que cambie la palabra.
    pub fn dismiss_popup(&mut self) {
        if let Some(p) = self.ui.popup.take() {
            self.ui.popup_dismissed = Some((p.row, p.start, p.word));
        }
    }

    fn poll_files(&mut self) -> bool {
        if let Some(Ok(files)) = take_ready(&mut self.files_task) {
            self.files = files;
        }
        false
    }

    fn poll_clipboard(&mut self) -> bool {
        let Some(result) = take_ready(&mut self.clip_task) else { return false };
        match result.unwrap_or_else(|()| Err("no se pudo leer el portapapeles".into())) {
            Ok(images) => {
                let names = images.iter().map(Attachment::label).collect::<Vec<_>>().join(", ");
                self.state.chat.push(ChatItem::Note(format!("imagen adjunta: {names}")));
                self.attachments.extend(images);
            }
            Err(e) => self.state.chat.push(ChatItem::Note(e)),
        }
        true
    }

    /// Envía un texto como mensaje de usuario (sin las imágenes adjuntas).
    pub fn send(&mut self, text: &str) {
        if let Err(e) = self.deliver(text, &[]) {
            self.state.chat.push(ChatItem::Note(format!("no se pudo enviar: {e}")));
        }
    }

    /// Pide compactar el contexto al backend de la pestaña.
    ///
    /// @param instructions indicaciones para el resumen: Claude las recibe en `/compact`; Codex las ignora.
    pub fn compact(&mut self, instructions: Option<&str>) {
        if let Some(remote) = &self.remote {
            let command = agent_team_protocol::Command::Compact { session: remote.id.clone(), instructions: instructions.map(str::to_string) };
            if let Err(error) = remote.command(command) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        if let Some(Backend::Codex(host)) = self.host.as_mut() {
            let ignored = agent_team_protocol::sanitize_compact_instructions(instructions).is_some();
            let note = match host.compact() {
                Ok(()) => {
                    self.state.busy = true;
                    self.state.turn_started = Some(Instant::now());
                    if ignored { "compactación solicitada a Codex (ignora las instrucciones)".into() } else { "compactación solicitada a Codex".into() }
                }
                Err(e) => format!("no se pudo compactar: {e}"),
            };
            self.state.chat.push(ChatItem::Note(note));
            return;
        }
        if !self.backend.can_compact() {
            self.state.chat.push(ChatItem::Note(format!("compactar está disponible en Claude y Codex; {} gestiona su contexto solo", self.backend.label())));
            return;
        }
        self.send(&agent_team_protocol::compact_prompt(instructions));
    }

    /// Interrumpe el turno en curso.
    pub fn interrupt(&mut self) {
        if let Some(remote) = &self.remote {
            if let Err(error) = remote.command(agent_team_protocol::Command::Interrupt { session: remote.id.clone() }) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        if let Some(host) = self.host.as_mut()
            && let Err(e) = host.interrupt()
        {
            self.state.chat.push(ChatItem::Note(format!("no se pudo interrumpir: {e}")));
        }
    }

    /// Pasa al siguiente modo de permisos; el modo vigente se actualiza cuando Claude lo confirma.
    ///
    /// @param cycle modos por los que se rota, en orden.
    pub fn cycle_permission_mode(&mut self, cycle: &[String]) {
        let Some(mode) = next_in(cycle, &self.state.permission_mode) else { return };
        if let Some(remote) = &self.remote {
            if let Err(error) = remote.command(agent_team_protocol::Command::SetPermissionMode { session: remote.id.clone(), mode }) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        let Some(host) = self.host.as_mut() else { return };
        match host.set_permission_mode(&mode) {
            Ok(()) => self.state.chat.push(ChatItem::Note(format!("modo → {mode}"))),
            Err(e) => self.state.chat.push(ChatItem::Note(format!("no se pudo cambiar el modo: {e}"))),
        }
    }

    /// Cambia la colaboración de Codex para el próximo turno, sin enviar mensajes ni conceder permisos.
    /// @param mode `default` o `plan`; los fallos se muestran en el chat y conservan el estado.
    pub fn set_collaboration_mode(&mut self, mode: &str) {
        if let Some(remote) = &self.remote {
            if let Err(error) = remote.command(agent_team_protocol::Command::SetCollaborationMode { session: remote.id.clone(), mode: mode.into() }) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        let Some(Backend::Codex(host)) = self.host.as_mut() else { return };
        match host.set_collaboration_mode(mode) {
            Ok(()) => {
                self.state.collaboration_mode = mode.into();
                let label = if mode == "plan" { "plan" } else { "normal" };
                self.state.chat.push(ChatItem::Note(format!("Codex: {label} desde el próximo turno · permisos: {}", self.state.permission_mode)));
            }
            Err(e) => self.state.chat.push(ChatItem::Error(format!("no se pudo cambiar el modo: {e}"))),
        }
    }

    /// Pasa al siguiente modelo de la lista; se aplica desde el próximo turno.
    ///
    /// @param cycle alias o ids de modelo, en orden.
    pub fn cycle_model(&mut self, cycle: &[String]) {
        let cycle = if matches!(self.backend, BackendKind::Codex | BackendKind::Cursor) && cycle.is_empty() { &self.state.available_models } else { cycle };
        if cycle.is_empty() && matches!(self.backend, BackendKind::Codex | BackendKind::Cursor) {
            let hint = if self.backend == BackendKind::Cursor {
                "el catálogo de modelos aún no está disponible; configura cursor.model, cursor.model_cycle o espera a que cargue `cursor-agent models`"
            } else {
                "el catálogo de modelos aún no está disponible; configura codex.model o codex.model_cycle"
            };
            self.state.chat.push(ChatItem::Note(hint.into()));
            return;
        }
        let Some(model) = next_in(cycle, &self.state.model) else { return };
        if let Some(remote) = &self.remote {
            if let Err(error) = remote.command(agent_team_protocol::Command::SetModel { session: remote.id.clone(), model }) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        let Some(host) = self.host.as_mut() else { return };
        match host.set_model(&model) {
            Ok(request_id) => {
                self.state.chat.push(ChatItem::Note(format!("modelo → {model}")));
                if self.backend == BackendKind::Cursor {
                    self.state.context_window = crate::cursor::infer_context_window(&model, "");
                }
                self.model_before = Some((request_id, std::mem::replace(&mut self.state.model, model)));
            }
            Err(e) => self.state.chat.push(ChatItem::Note(format!("no se pudo cambiar el modelo: {e}"))),
        }
    }

    /// Responde la petición de permiso visible; la siguiente de la cola pasa a la vista.
    ///
    /// @param reply permitir (con reglas o cambio de modo) o denegar con motivo.
    pub fn answer_permission(&mut self, reply: PermissionReply) {
        if let Some(remote) = &self.remote {
            if let Some(request) = &self.state.pending
                && let Err(error) = remote.permission(&request.request_id, reply)
            {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        let Some(req) = self.state.take_permission() else { return };
        self.cancel_reason();
        if let Some(host) = self.host.as_mut()
            && let Err(e) = host.answer_permission(&req.request_id, &reply, &req.input)
        {
            self.state.chat.push(ChatItem::Note(format!("no se pudo responder el permiso: {e}")));
        }
    }

    /// Sale del modo «motivo» (si estaba activo) devolviendo al editor lo que había escrito, y vuelve el plan arriba.
    pub fn cancel_reason(&mut self) {
        if let Some(draft) = self.ui.deny_draft.take() {
            self.editor.set_text(&draft);
        }
        self.ui.perm_scroll = 0;
    }

    /// Aprueba la petición visible; si es un plan, pasa además al modo `approve_mode`.
    ///
    /// @param approve_mode modo al aprobar un plan; `None` (ninguno disponible) deja el plan sin aprobar.
    pub fn allow_visible(&mut self, approve_mode: Option<&str>) {
        let is_plan = self.state.pending.as_ref().is_some_and(|r| r.is_plan());
        let updates = match (is_plan, approve_mode) {
            (false, _) => Vec::new(),
            (true, Some(mode)) => vec![set_mode_update(mode)],
            (true, None) => return,
        };
        self.answer_permission(PermissionReply::Allow(updates));
    }

    /// Envía las respuestas de la pregunta pendiente (o la cancela con `None`).
    pub fn answer_ask(&mut self, send: bool) {
        let (request_id, response) = {
            let Some(form) = self.state.pending_ask.as_ref() else { return };
            if send && !form.is_complete() {
                return;
            }
            let request_id = form.request_id.clone();
            let response = if send { serde_json::json!({ "behavior": "allow", "updatedInput": form.updated_input() }) } else { crate::ask::cancelled_response() };
            (request_id, response)
        };
        if self.backend == BackendKind::Cursor
            && let Ok(text) = crate::ask::cursor_follow_up_text(&response)
        {
            self.state.user_sent(&text);
        }
        if let Some(remote) = &self.remote {
            if let Err(error) = remote.question(&request_id, response) {
                self.state.chat.push(ChatItem::Error(error.to_string()));
            }
            return;
        }
        let Some(host) = self.host.as_mut() else { return };
        if let Err(e) = host.respond(&request_id, response) {
            self.state.chat.push(ChatItem::Note(format!("no se pudo responder la pregunta: {e}")));
            return;
        }
        self.state.take_ask();
    }

    /// Qué espera respuesta, en orden de prioridad: motivo en curso, pregunta, permiso.
    pub fn awaiting(&self) -> Awaiting {
        match (&self.state.pending, &self.state.pending_ask, &self.ui.deny_draft) {
            (Some(_), _, Some(_)) => Awaiting::DenyReason,
            (_, Some(_), _) => Awaiting::Ask,
            (Some(_), None, None) => Awaiting::Permission,
            _ => Awaiting::Nothing,
        }
    }

    /// Compara con la última comprobación y dice si pasó algo que merezca avisar (si la pestaña no está a la vista).
    ///
    /// @param visible si es la pestaña activa; al verla se borra la marca de «no visto».
    /// @returns lo ocurrido, o `None`.
    pub fn attention(&mut self, visible: bool) -> Option<Attention> {
        let busy = self.is_busy();
        let waiting = self.state.pending.is_some() || self.state.pending_ask.is_some();
        let finished = self.seen_busy && !busy;
        let asked = waiting && !self.seen_waiting;
        self.seen_busy = busy;
        self.seen_waiting = waiting;
        if visible {
            self.unseen = false;
            return None;
        }
        if finished {
            self.unseen = true;
        }
        match (asked, finished) {
            (true, _) => Some(Attention::NeedsAnswer),
            (false, true) => Some(Attention::TurnDone),
            _ => None,
        }
    }

    /// Estado para la barra de pestañas.
    pub fn tab_info(&self) -> TabInfo {
        let status = if self.exited {
            TabStatus::Ended
        } else if self.state.pending.is_some() || self.state.pending_ask.is_some() {
            TabStatus::Permission
        } else if self.is_busy() {
            TabStatus::Busy
        } else if self.unseen {
            TabStatus::Done
        } else {
            TabStatus::Idle
        };
        let queued = match self.queued_messages() {
            0 => String::new(),
            n => format!(" ⧗{n}"),
        };
        TabInfo {
            title: format!("{} · {}{queued}", self.project, self.name),
            label: format!("{}{queued}", self.name),
            project: self.project.clone(),
            group: self.cwd.clone(),
            status,
            cost_usd: self.state.cost_usd,
            ctx_percent: self.state.context_percent(),
        }
    }

    /// Id de sesión de Claude (vacío hasta el primer `init`).
    pub fn claude_id(&self) -> Option<String> {
        (!self.state.session_id.is_empty()).then(|| self.state.session_id.clone())
    }

    /// Id con el que retomar la conversación: el de su `init`, o con el que se abrió si aún no llegó.
    pub fn resume_id(&self) -> Option<String> {
        if let Some(remote) = &self.remote { return Some(format!("shared:{}", remote.id.0)); }
        self.claude_id().or_else(|| self.resumed_from.clone())
    }

    /// Indica si la sesión viva tiene trabajo principal o subagentes pendientes.
    /// El fin del turno principal no implica que sus tareas de fondo hayan terminado.
    pub fn is_busy(&self) -> bool {
        !self.exited && self.state.is_working()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn orquestador_por_defecto_en_todos_los_proveedores_y_al_retomar() {
        let cfg = Config::default();
        for kind in BackendKind::ALL {
            for resume in [None, Some("sesion-anterior".to_string())] {
                let hc = host_config(&cfg, kind, "/tmp", resume.clone()).unwrap();
                assert!(hc.system_prompt.contains("ORQUESTADOR DE SESIÓN"), "{kind:?}");
                assert_eq!(hc.resume, resume);
                assert_eq!(hc.model, cfg.agent(kind).model);
                assert!(hc.managed_mission.is_none());
                if kind == BackendKind::Claude {
                    let args = crate::host::build_args(&hc);
                    assert!(args.windows(2).any(|w| w[0] == "--append-system-prompt" && w[1].contains("ORQUESTADOR DE SESIÓN")));
                }
                let mission_host = HostConfig::from_agent(cfg.agent(kind), Some("/tmp".into()), None);
                assert!(mission_host.system_prompt.is_empty(), "Misiones no hereda el orquestador normal");
            }
        }
    }

    #[test]
    fn orquestador_se_puede_desactivar_sin_quitar_el_plan() {
        let cfg = Config::parse("[sessions]\norchestrator = false\n").unwrap();
        assert!(!cfg.sessions.orchestrator);
        assert!(Config::parse("").unwrap().sessions.orchestrator);
        for kind in BackendKind::ALL {
            let hc = host_config(&cfg, kind, "/tmp", None).unwrap();
            assert!(!hc.system_prompt.contains("ORQUESTADOR DE SESIÓN"));
        }
        assert!(host_config(&cfg, BackendKind::Claude, "/tmp", None).unwrap().system_prompt.contains(crate::plans::PLAN_PROMPT));
    }

    #[test]
    fn rota_los_modos_en_orden() {
        let cycle: Vec<String> = ["default", "acceptEdits", "plan", "auto"].map(String::from).to_vec();
        assert_eq!(next_in(&cycle, "default").as_deref(), Some("acceptEdits"));
        assert_eq!(next_in(&cycle, "auto").as_deref(), Some("default"));
        assert_eq!(next_in(&cycle, "bypassPermissions").as_deref(), Some("default"), "un modo fuera de la lista vuelve al primero");
        assert_eq!(next_in(&cycle, "").as_deref(), Some("default"));
        assert_eq!(next_in(&[], "default"), None);
        assert_eq!(next_in(&["auto".to_string()], "auto"), None);
    }

    #[test]
    fn rota_modelos_reconociendo_el_alias_en_el_id() {
        let cycle: Vec<String> = ["opus", "sonnet", "haiku"].map(String::from).to_vec();
        assert_eq!(next_in(&cycle, "claude-sonnet-5-5").as_deref(), Some("haiku"));
        assert_eq!(next_in(&cycle, "claude-haiku-5-5").as_deref(), Some("opus"));
        assert_eq!(next_in(&cycle, "otro-modelo").as_deref(), Some("opus"));
    }

    /// Lanza `claude` falso que escribe en stderr y termina con error.
    #[cfg(unix)]
    fn failing_session() -> (Session, Config) {
        use std::os::unix::fs::PermissionsExt;
        let path = std::env::temp_dir().join(format!("atc-failing-claude-{}.sh", std::process::id()));
        std::fs::write(&path, "#!/bin/sh\necho 'credenciales inválidas' >&2\nexit 1\n").expect("script");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("permisos");
        let mut cfg = Config::default();
        cfg.claude.bin = path.to_string_lossy().into_owned();
        let session = Session::spawn(&cfg, BackendKind::Claude, "s", "p", &std::env::temp_dir().to_string_lossy(), None).expect("spawn");
        (session, cfg)
    }

    #[cfg(unix)]

    fn wait_exit(s: &mut Session) {
        let start = Instant::now();
        while !s.exited && start.elapsed() < Duration::from_secs(5) {
            s.drain();
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[cfg(unix)]
    #[test]
    fn con_cursor_ocupado_el_mensaje_se_encola_y_sale_al_terminar() {
        use std::os::unix::fs::PermissionsExt;
        let path = std::env::temp_dir().join(format!("atc-quiet-cursor-{}.sh", std::process::id()));
        std::fs::write(&path, "#!/bin/sh\ncat >/dev/null\n").expect("script");
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).expect("permisos");
        let cfg = Config::parse(&format!("[cursor]\nbin = {:?}\n", path.to_string_lossy())).expect("config");
        let mut s = Session::spawn(&cfg, BackendKind::Cursor, "s", "p", &std::env::temp_dir().to_string_lossy(), None).expect("spawn");
        s.state.busy = true;
        s.submit("segundo mensaje");
        assert_eq!(s.queued_messages(), 1);
        assert!(!s.state.chat.iter().any(|c| matches!(c, ChatItem::User(_))), "aún no se envió");
        s.state.busy = false;
        s.drain();
        assert_eq!(s.queued_messages(), 0);
        assert!(s.state.chat.iter().any(|c| matches!(c, ChatItem::User(t) if t == "segundo mensaje")));
    }

    #[cfg(unix)]
    #[test]
    fn si_el_agente_cae_la_cola_vuelve_a_la_entrada() {
        let (mut s, _) = failing_session();
        // Con el turno en marcha la cola espera; el agente cae antes de que termine.
        s.state.busy = true;
        s.outbox.push_back(("uno".into(), Vec::new()));
        s.outbox.push_back(("dos".into(), Vec::new()));
        wait_exit(&mut s);
        assert_eq!(s.queued_messages(), 0);
        assert_eq!(s.editor.text(), "uno\n\ndos");
        assert!(s.state.chat.iter().any(|c| matches!(c, ChatItem::Note(n) if n.contains("volvieron a la entrada"))));
    }

    #[cfg(unix)]
    #[test]
    fn si_claude_retira_el_permiso_mientras_se_escribe_el_motivo_el_borrador_vuelve() {
        let (mut s, _) = failing_session();
        let req = |id: &str| crate::model::PermissionRequest { request_id: id.into(), tool: "Bash".into(), input: serde_json::json!({}), suggestions: Vec::new(), description: String::new() };
        s.state.pending = Some(req("a"));
        s.state.queued.push_back(req("b"));
        s.ui.deny_draft = Some("lo que escribía".into());
        s.editor.set_text("motivo a medias");
        let (tx, rx) = std::sync::mpsc::channel();
        s.rx = Some(rx);
        tx.send(HostMsg::Events(vec![Event::ControlCancel { request_id: "a".into() }])).expect("send");
        s.drain();
        assert_eq!(s.state.pending.as_ref().map(|r| r.request_id.as_str()), Some("b"));
        assert!(s.ui.deny_draft.is_none() && s.awaiting() == Awaiting::Permission, "la siguiente no hereda el motivo");
        assert_eq!(s.editor.text(), "lo que escribía");
    }

    #[cfg(unix)]
    #[test]
    fn is_factory_name_y_sync_desde_origin() {
        assert!(is_factory_name("sesión 3", BackendKind::Claude));
        assert!(is_factory_name("cursor 2", BackendKind::Cursor));
        assert!(!is_factory_name("Arreglar login", BackendKind::Claude));
        let (mut s, cfg) = failing_session();
        s.name = "cursor 1".into();
        s.backend = BackendKind::Cursor;
        s.state.origin = "mejorar nombres de sesión".into();
        s.sync_name_from_content();
        assert_eq!(s.name, "mejorar nombres de sesión");
        s.name = "mi pestaña".into();
        s.sync_name_from_content();
        assert_eq!(s.name, "mi pestaña");
        drop(cfg);
    }

    #[cfg(unix)]
    #[test]
    fn si_claude_cae_se_ve_el_motivo_y_se_puede_reiniciar() {
        let (mut s, cfg) = failing_session();
        wait_exit(&mut s);
        assert!(s.exited);
        let last = s.state.chat.last().map(|c| format!("{c:?}")).unwrap_or_default();
        assert!(last.contains("credenciales inválidas"), "{last}");
        assert!(s.restart(&cfg).is_ok());
        assert!(!s.exited && s.restart(&cfg).is_err(), "no reinicia una sesión viva");
        wait_exit(&mut s);
        assert!(s.exited);
    }
}
