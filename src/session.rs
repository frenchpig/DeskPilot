//! Una sesión de Claude: proceso hijo, estado, editor y vigilante de workflows.

use std::path::PathBuf;
use std::sync::mpsc::{Receiver, TryRecvError};
use std::time::{Duration, Instant};

use crate::config::Config;
use crate::event::parse_line;
use crate::host::{Host, HostConfig, HostMsg};
use crate::input::Editor;
use crate::model::{ChatItem, PermissionReply, State};
use crate::store;
use crate::ui::{ChatMode, SessionUi, TabInfo, TabStatus};
use crate::workflows::{WORKFLOWS_SUBDIR, WorkflowRun, WorkflowWatcher, session_dir};

const WORKFLOW_POLL: Duration = Duration::from_secs(2);
const COMPACT_TEXT: &str = "/compact";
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
    host: Option<Host>,
    rx: Option<Receiver<HostMsg>>,
    watcher: Option<WorkflowWatcher>,
    last_poll: Instant,
    claude_home: Option<PathBuf>,
}

/// Argumentos de lanzamiento de una sesión.
fn host_config(cfg: &Config, cwd: &str, resume: Option<String>) -> HostConfig {
    HostConfig {
        bin: cfg.claude.bin.clone(),
        model: cfg.claude.model.clone(),
        permission_mode: cfg.claude.permission_mode.clone(),
        resume,
        cwd: Some(cwd.to_string()),
        extra_args: cfg.claude.extra_args.clone(),
        plugin_dirs: cfg.claude.plugin_dirs.clone(),
        system_prompt: if cfg.claude.plan_prompt { PLAN_PROMPT.to_string() } else { String::new() },
    }
}

/// Modo que sigue a `current` en `cycle` (el primero si `current` no está en la lista).
///
/// @param cycle modos configurados, en orden.
/// @param current modo vigente.
/// @returns el siguiente modo, o `None` si la lista está vacía o solo contiene el vigente.
fn next_mode(cycle: &[String], current: &str) -> Option<String> {
    let next = match cycle.iter().position(|m| m == current) {
        Some(i) => cycle.get((i + 1) % cycle.len()),
        None => cycle.first(),
    }?;
    (next != current).then(|| next.clone())
}

impl Session {
    /// Lanza `claude` en `cwd` y devuelve la sesión.
    ///
    /// @param cfg configuración.
    /// @param name nombre visible de la pestaña.
    /// @param project nombre del proyecto.
    /// @param cwd directorio de trabajo.
    /// @param resume id de la sesión a retomar, si hay.
    /// @returns la sesión, o el motivo legible si `claude` no arranca.
    pub fn spawn(cfg: &Config, name: &str, project: &str, cwd: &str, resume: Option<String>) -> Result<Session, String> {
        let (host, rx) = Host::spawn(&host_config(cfg, cwd, resume)).map_err(|e| format!("no se pudo lanzar '{}': {e}", cfg.claude.bin))?;
        let state = State::new(cwd);
        Ok(Session {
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
            last_poll: Instant::now(),
            claude_home: store::claude_home(),
        })
    }

    /// Aplica los mensajes pendientes del hijo y vigila los workflows. Devuelve si cambió algo.
    pub fn drain(&mut self) -> bool {
        let mut changed = false;
        if let Some(rx) = &self.rx {
            loop {
                match rx.try_recv() {
                    Ok(HostMsg::Line(line)) => {
                        for event in parse_line(&line) {
                            self.state.apply(event);
                        }
                        changed = true;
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
        changed | self.poll_workflows()
    }

    fn mark_exited(&mut self) {
        if self.exited {
            return;
        }
        self.exited = true;
        self.state.busy = false;
        self.host = None;
        self.rx = None;
        self.state.chat.push(ChatItem::Note("claude terminó; cierra la pestaña con Ctrl+W".into()));
    }

    fn poll_workflows(&mut self) -> bool {
        if self.state.session_id.is_empty() || self.last_poll.elapsed() < WORKFLOW_POLL || !self.state.stats.contains_key(&crate::model::Kind::Spawn) {
            return false;
        }
        self.last_poll = Instant::now();
        if self.watcher.is_none() {
            let Some(home) = &self.claude_home else { return false };
            self.watcher = Some(WorkflowWatcher::new(session_dir(home, &self.cwd, &self.state.session_id).join(WORKFLOWS_SUBDIR)));
        }
        let Some(watcher) = self.watcher.as_mut() else { return false };
        if !watcher.poll() {
            return false;
        }
        self.flows = watcher.runs().into_iter().cloned().collect();
        true
    }

    /// Envía el texto del editor como mensaje de usuario.
    pub fn send(&mut self, text: &str) {
        let Some(host) = self.host.as_mut() else { return };
        match host.send_user(text) {
            Ok(()) => self.state.user_sent(text),
            Err(e) => self.state.chat.push(ChatItem::Note(format!("no se pudo enviar: {e}"))),
        }
    }

    /// Pide a Claude que compacte el contexto.
    pub fn compact(&mut self) {
        self.send(COMPACT_TEXT);
    }

    /// Interrumpe el turno en curso.
    pub fn interrupt(&mut self) {
        if let Some(host) = self.host.as_mut() {
            let _ = host.interrupt();
        }
    }

    /// Pasa al siguiente modo de permisos; el modo vigente se actualiza cuando Claude lo confirma.
    ///
    /// @param cycle modos por los que se rota, en orden.
    pub fn cycle_permission_mode(&mut self, cycle: &[String]) {
        let Some(mode) = next_mode(cycle, &self.state.permission_mode) else { return };
        let Some(host) = self.host.as_mut() else { return };
        match host.set_permission_mode(&mode) {
            Ok(()) => self.state.chat.push(ChatItem::Note(format!("modo → {mode}"))),
            Err(e) => self.state.chat.push(ChatItem::Note(format!("no se pudo cambiar el modo: {e}"))),
        }
    }

    /// Responde la petición de permiso visible; la siguiente de la cola pasa a la vista.
    ///
    /// @param reply permitir (con reglas o cambio de modo) o denegar con motivo.
    pub fn answer_permission(&mut self, reply: PermissionReply) {
        let Some(req) = self.state.take_permission() else { return };
        if let Some(host) = self.host.as_mut()
            && let Err(e) = host.answer_permission(&req.request_id, &reply, &req.input)
        {
            self.state.chat.push(ChatItem::Note(format!("no se pudo responder el permiso: {e}")));
        }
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

    /// Estado para la barra de pestañas.
    pub fn tab_info(&self) -> TabInfo {
        let status = if self.exited {
            TabStatus::Ended
        } else if self.state.pending.is_some() || self.state.pending_ask.is_some() {
            TabStatus::Permission
        } else if self.state.busy {
            TabStatus::Busy
        } else {
            TabStatus::Idle
        };
        TabInfo { title: format!("{} · {}", self.project, self.name), status, cost_usd: self.state.cost_usd, ctx_percent: self.state.context_percent() }
    }

    /// Id de sesión de Claude (vacío hasta el primer `init`).
    pub fn claude_id(&self) -> Option<String> {
        (!self.state.session_id.is_empty()).then(|| self.state.session_id.clone())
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
        assert_eq!(next_mode(&cycle, "default").as_deref(), Some("acceptEdits"));
        assert_eq!(next_mode(&cycle, "auto").as_deref(), Some("default"));
        assert_eq!(next_mode(&cycle, "bypassPermissions").as_deref(), Some("default"), "un modo fuera de la lista vuelve al primero");
        assert_eq!(next_mode(&cycle, "").as_deref(), Some("default"));
        assert_eq!(next_mode(&[], "default"), None);
        assert_eq!(next_mode(&["auto".to_string()], "auto"), None);
    }
}
