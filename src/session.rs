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
use crate::model::{ChatItem, MAX_CHAT, PermissionReply, State, set_mode_update};
use crate::store;
use crate::task::{Task, take_ready};
use crate::ui::{ChatMode, SessionUi, TabInfo, TabStatus};
use crate::workflows::{WORKFLOWS_SUBDIR, WorkflowRun, WorkflowWatcher, session_dir};

const WORKFLOW_POLL: Duration = Duration::from_secs(2);
const COMPACT_TEXT: &str = "/compact";
const STDERR_TAIL: usize = 12;
const PLAN_PROMPT: &str = "Cuando el trabajo tenga varias fases, publica tu plan en un bloque de código con la etiqueta plan, una línea por fase: `- [ ] título` (pendiente), `- [~] título` (en curso), `- [x] título` (hecha). Vuelve a publicar el bloque completo cada vez que una fase cambie de estado y mantén una sola fase en curso a la vez.";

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
    /// Archivos del proyecto para las @menciones (se indexan en otro hilo).
    pub files: std::sync::Arc<Vec<String>>,
    files_task: Option<Task<std::sync::Arc<Vec<String>>>>,
    /// Mensajes escritos con el turno en marcha (Codex y Cursor no los aceptan hasta que termina).
    outbox: VecDeque<(String, Vec<Attachment>)>,
    /// Terminó un turno sin que la pestaña estuviera a la vista.
    pub unseen: bool,
    /// Lo que se vio en la última comprobación: trabajando y esperando respuesta.
    seen_busy: bool,
    seen_waiting: bool,
}

/// Algo que merece avisar al usuario desde una pestaña de fondo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Attention {
    TurnDone,
    NeedsAnswer,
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

/// Argumentos de lanzamiento de una sesión según su agente.
fn host_config(cfg: &Config, kind: BackendKind, cwd: &str, resume: Option<String>) -> HostConfig {
    let other = match kind {
        BackendKind::Claude => {
            return HostConfig {
                bin: cfg.claude.bin.clone(),
                model: cfg.claude.model.clone(),
                permission_mode: cfg.claude.permission_mode.clone(),
                resume,
                cwd: Some(cwd.to_string()),
                extra_args: cfg.claude.extra_args.clone(),
                plugin_dirs: cfg.claude.plugin_dirs.clone(),
                system_prompt: if cfg.claude.plan_prompt { PLAN_PROMPT.to_string() } else { String::new() },
                sandbox: String::new(),
            };
        }
        BackendKind::Codex => cfg.codex(),
        BackendKind::Cursor => cfg.cursor(),
    };
    HostConfig {
        bin: other.bin,
        model: other.model,
        permission_mode: other.permission_mode,
        resume,
        cwd: Some(cwd.to_string()),
        extra_args: other.extra_args,
        plugin_dirs: Vec::new(),
        system_prompt: String::new(),
        sandbox: other.sandbox,
    }
}

/// Modos y modelos por los que rotan los atajos, según el agente.
///
/// @returns (modos, modelos).
pub fn cycles(cfg: &Config, kind: BackendKind) -> (Vec<String>, Vec<String>) {
    match kind {
        BackendKind::Claude => (cfg.claude.mode_cycle.clone(), cfg.claude.model_cycle.clone()),
        BackendKind::Codex => {
            let c = cfg.codex();
            (c.mode_cycle, c.model_cycle)
        }
        BackendKind::Cursor => {
            let c = cfg.cursor();
            (c.mode_cycle, c.model_cycle)
        }
    }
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
    /// Lanza el agente en `cwd` y devuelve la sesión.
    ///
    /// @param cfg configuración.
    /// @param kind agente principal (Claude, Codex o Cursor).
    /// @param name nombre visible de la pestaña.
    /// @param project nombre del proyecto.
    /// @param cwd directorio de trabajo.
    /// @param resume id de la sesión a retomar, si hay.
    /// @returns la sesión, o el motivo legible si el agente no arranca.
    pub fn spawn(cfg: &Config, kind: BackendKind, name: &str, project: &str, cwd: &str, resume: Option<String>) -> Result<Session, String> {
        let claude_home = store::claude_home();
        // Solo los transcripts de Claude se saben leer; Codex y Cursor retoman la conversación sin historial visible.
        let history_task = match (&resume, &claude_home, kind) {
            (Some(id), Some(home), BackendKind::Claude) => Some(load_history_async(history::transcript_path(home, cwd, id))),
            _ => None,
        };
        let resumed_from = resume.clone();
        let hc = host_config(cfg, kind, cwd, resume);
        let (host, rx) = backend::spawn(kind, &hc).map_err(|e| format!("no se pudo lanzar '{}': {e}", hc.bin))?;
        // El agente no confirma modo y modelo hasta su `init`: mientras tanto vale lo que se le pasó al lanzarlo.
        let mut state = State::new(cwd);
        state.permission_mode = hc.permission_mode.clone();
        state.model = hc.model.clone();
        Ok(Session {
            backend: kind,
            name: name.to_string(),
            project: project.to_string(),
            cwd: cwd.to_string(),
            state,
            editor: Editor::new(),
            ui: SessionUi::new(ChatMode::parse(&cfg.ui.chat_mode)),
            flows: Vec::new(),
            exited: false,
            host: Some(host),
            rx: Some(rx),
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
            files: std::sync::Arc::default(),
            files_task: Some(index_files_async(cwd)),
            outbox: VecDeque::new(),
            unseen: false,
            seen_busy: false,
            seen_waiting: false,
        })
    }

    /// Antepone el historial de la sesión retomada en cuanto termina de leerse.
    fn poll_history(&mut self) -> bool {
        match take_ready(&mut self.history_task) {
            Some(Ok(history)) => {
                self.editor.seed_history(history.prompts());
                self.state.restore(history);
                true
            }
            _ => false,
        }
    }

    /// Aplica los mensajes pendientes del hijo y vigila los workflows. Devuelve si cambió algo.
    pub fn drain(&mut self) -> bool {
        let mut changed = false;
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
                                    // Igual que `cancel_reason`, campo a campo: `self.rx` sigue prestado.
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
                    Ok(HostMsg::Exited) | Err(TryRecvError::Disconnected) => {
                        self.mark_exited();
                        changed = true;
                        break;
                    }
                    Err(TryRecvError::Empty) => break,
                }
            }
        }
        changed | self.flush_outbox() | self.poll_history() | self.poll_clipboard() | self.poll_files() | self.poll_workflows()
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
    }

    /// Relanza `claude` en una pestaña cuyo proceso terminó, retomando la misma conversación.
    ///
    /// @param cfg configuración.
    /// @returns `Err` con el motivo si la sesión sigue viva o `claude` no arranca.
    pub fn restart(&mut self, cfg: &Config) -> Result<(), String> {
        if !self.exited {
            return Err("la sesión sigue en marcha".into());
        }
        // Si cayó antes de su `init`, retoma la conversación con la que se abrió la pestaña.
        let resume = self.claude_id().or_else(|| self.resumed_from.clone());
        let hc = host_config(cfg, self.backend, &self.cwd, resume);
        let (host, rx) = backend::spawn(self.backend, &hc).map_err(|e| format!("no se pudo lanzar '{}': {e}", hc.bin))?;
        self.host = Some(host);
        self.rx = Some(rx);
        self.exited = false;
        self.stderr_tail.clear();
        self.state.chat.push(ChatItem::Note(format!("{} reiniciado", self.backend.label())));
        Ok(())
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
        let images = std::mem::take(&mut self.attachments);
        if self.backend != BackendKind::Claude && self.state.busy {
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
        let host = self.host.as_mut().ok_or_else(|| std::io::Error::other("la sesión terminó"))?;
        host.send_user(text, images)?;
        let names = images.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ");
        let shown = match (images.is_empty(), text.trim().is_empty()) {
            (true, _) => text.to_string(),
            (false, true) => format!("📎 {names}"),
            (false, false) => format!("{text}\n📎 {names}"),
        };
        self.state.user_sent(&shown);
        Ok(())
    }

    /// Envía el siguiente mensaje encolado si el agente quedó libre; true si mandó alguno.
    fn flush_outbox(&mut self) -> bool {
        if self.state.busy || self.exited {
            return false;
        }
        let Some((text, images)) = self.outbox.pop_front() else { return false };
        if let Err(e) = self.deliver(&text, &images) {
            self.state.chat.push(ChatItem::Note(format!("no se pudo enviar el mensaje en cola: {e}")));
            self.outbox.push_front((text, images));
            return true;
        }
        true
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
    pub fn attach_paths(&mut self, paths: &[PathBuf]) {
        for path in paths {
            match Attachment::from_path(path) {
                Ok(a) => self.attachments.push(a),
                Err(e) => self.state.chat.push(ChatItem::Note(format!("no se adjuntó: {e}"))),
            }
        }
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
        let commands: Vec<crate::event::SlashCommand> = self.state.slash_commands.iter().cloned().chain(local).collect();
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

    /// Pide a Claude que compacte el contexto.
    pub fn compact(&mut self) {
        if self.backend != BackendKind::Claude {
            self.state.chat.push(ChatItem::Note(format!("compactar solo existe en Claude; {} gestiona su contexto solo", self.backend.label())));
            return;
        }
        self.send(COMPACT_TEXT);
    }

    /// Interrumpe el turno en curso.
    pub fn interrupt(&mut self) {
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
        let Some(host) = self.host.as_mut() else { return };
        match host.set_permission_mode(&mode) {
            Ok(()) => self.state.chat.push(ChatItem::Note(format!("modo → {mode}"))),
            Err(e) => self.state.chat.push(ChatItem::Note(format!("no se pudo cambiar el modo: {e}"))),
        }
    }

    /// Pasa al siguiente modelo de la lista; se aplica desde el próximo turno.
    ///
    /// @param cycle alias o ids de modelo, en orden.
    pub fn cycle_model(&mut self, cycle: &[String]) {
        let Some(model) = next_in(cycle, &self.state.model) else { return };
        let Some(host) = self.host.as_mut() else { return };
        match host.set_model(&model) {
            Ok(request_id) => {
                self.state.chat.push(ChatItem::Note(format!("modelo → {model}")));
                self.model_before = Some((request_id, std::mem::replace(&mut self.state.model, model)));
            }
            Err(e) => self.state.chat.push(ChatItem::Note(format!("no se pudo cambiar el modelo: {e}"))),
        }
    }

    /// Responde la petición de permiso visible; la siguiente de la cola pasa a la vista.
    ///
    /// @param reply permitir (con reglas o cambio de modo) o denegar con motivo.
    pub fn answer_permission(&mut self, reply: PermissionReply) {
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
    pub fn allow_visible(&mut self, approve_mode: &str) {
        let updates = if self.state.pending.as_ref().is_some_and(|r| r.is_plan()) { vec![set_mode_update(approve_mode)] } else { Vec::new() };
        self.answer_permission(PermissionReply::Allow(updates));
    }

    /// Envía las respuestas de la pregunta pendiente (o la cancela con `None`).
    pub fn answer_ask(&mut self, send: bool) {
        let Some(form) = self.state.take_ask() else { return };
        let response = if send { serde_json::json!({ "behavior": "allow", "updatedInput": form.updated_input() }) } else { crate::ask::cancelled_response() };
        if let Some(host) = self.host.as_mut()
            && let Err(e) = host.respond(&form.request_id, response)
        {
            self.state.chat.push(ChatItem::Note(format!("no se pudo responder la pregunta: {e}")));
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
        } else if self.state.busy {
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
        TabInfo { title: format!("{} · {}{queued}", self.project, self.name), status, cost_usd: self.state.cost_usd, ctx_percent: self.state.context_percent() }
    }

    /// Id de sesión de Claude (vacío hasta el primer `init`).
    pub fn claude_id(&self) -> Option<String> {
        (!self.state.session_id.is_empty()).then(|| self.state.session_id.clone())
    }

    /// Id con el que retomar la conversación: el de su `init`, o con el que se abrió si aún no llegó.
    pub fn resume_id(&self) -> Option<String> {
        self.claude_id().or_else(|| self.resumed_from.clone())
    }

    pub fn is_busy(&self) -> bool {
        self.state.busy && !self.exited
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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

    fn wait_exit(s: &mut Session) {
        let start = Instant::now();
        while !s.exited && start.elapsed() < Duration::from_secs(5) {
            s.drain();
            std::thread::sleep(Duration::from_millis(10));
        }
    }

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
