//! Cliente gráfico: IPC en un hilo dedicado, borradores y selección locales.
use agent_team_client::Client;
use agent_team_protocol::{AgentKind, Command, InteractionKind, InteractionReply, Request, SessionSnapshot, SessionStatus, SessionSummary, VERSION};
use serde_json::json;
use slint::{ModelRc, VecModel};
use std::{cell::RefCell, collections::BTreeMap, path::PathBuf, rc::Rc, sync::mpsc, time::Duration};
mod appearance;
mod window;
mod plugins;
mod plugin_runtime;
mod questions;
mod attachments;
mod args;
mod settings;
mod panels;
mod missions;
mod markdown;
mod platform;
mod export;
mod completion;
mod input_history;
mod integrations;
mod previous;
mod ui_test;
mod memory;
mod reading;
mod projects;
mod metrics;
mod compiled { slint::include_modules!(); }
pub use compiled::{ChatRow, SessionRow, PluginRow, QuestionRow, SettingRow, MissionRow, MissionTaskRow, PhaseRow};
use window::DesktopWindow;

enum Work {
    Select(String),
    Hide(String),
    RestoreHidden,
    Older,
    Panel(String),
    Search(String),
    Command(Box<Command>, Option<String>),
}

impl Work {
    fn command(command: Command, draft: Option<String>) -> Self { Self::Command(Box::new(command), draft) }
}

struct Update {
    sessions: Vec<SessionSummary>,
    snapshot: Option<SessionSnapshot>,
    sent: Option<Sent>,
    error: Option<String>,
    connected: bool,
    send_done: Option<String>,
    create_done: bool,
}
struct Sent { session: String, text: String, attachments: Vec<String> }

fn socket() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("AGENT_TEAM_SERVICE_DIR") {
        return Ok(PathBuf::from(path).join("service.sock"));
    }
    let state = std::env::var_os("XDG_STATE_HOME").map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|p| PathBuf::from(p).join(".local/state")))
        .ok_or("falta HOME/XDG_STATE_HOME")?;
    Ok(state.join("agent-team-claude/service/service.sock"))
}

/// Mantiene IPC fuera del hilo gráfico. Nunca reenvía comandos tras fallos de transporte.
fn worker(client: Client, service_binary: PathBuf, input: mpsc::Receiver<Work>, output: mpsc::Sender<Update>) {
    if client.call("status", json!({})).is_err() {
        let startup = std::process::Command::new(service_binary).args(["service", "start"])
            .stdin(std::process::Stdio::null()).output();
        let failure = match startup {
            Ok(result) if result.status.success() => None,
            Ok(result) => Some(format!("no se pudo iniciar el servicio: {}", String::from_utf8_lossy(&result.stderr))),
            Err(error) => Some(format!("no se pudo iniciar el servicio: {error}; instala también agent-team-claude")),
        };
        if let Some(error) = failure {
            let _ = output.send(Update { sessions: vec![], snapshot: None, sent: None, error: Some(error), connected: false, send_done: None, create_done: false });
        }
    }
    if let Ok(features) = client.features()
        && !features.iter().any(|feature| feature == agent_team_protocol::FEATURE) {
            let _ = output.send(Update {
                sessions: vec![], snapshot: None, sent: None, connected: false, send_done: None, create_done: false,
                error: Some("El servicio activo es anterior a las sesiones compartidas. Finaliza sus trabajos y reinícialo con la nueva versión.".into()),
            });
            return;
    }
    let mut selected = String::new();
    let mut history = BTreeMap::<u64, agent_team_protocol::ChatEntry>::new();
    let mut next_before = None;
    let mut history_epoch = None;
    let mut cached_history = BTreeMap::new();
    let mut previous_sessions = Vec::<SessionSummary>::new();
    let mut previous_selection = String::new();
    let mut was_connected = false;
    let mut integration_panel = String::new();
    let mut panel_updated = std::time::Instant::now() - Duration::from_secs(3);
    let mut panel_content = String::new();
    let mut search = String::new();
    let mut hidden = std::collections::BTreeSet::new();
    let mut sequence = 0u64;
    let instance = format!("desktop-{}-{}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos());
    loop {
        let mut sent = None;
        let mut error = None;
        let mut refresh_history = false;
        let mut send_done = None;
        let mut create_done = false;
        match input.recv_timeout(Duration::from_millis(250)) {
            Ok(Work::Select(id)) => {
                refresh_history = true;
                if selected != id {
                    if !selected.is_empty() {
                        cached_history.insert(selected.clone(), (std::mem::take(&mut history), next_before.take(), history_epoch.take()));
                    }
                    (history, next_before, history_epoch) = cached_history.remove(&id).unwrap_or_default();
                    // Acota la memoria local de páginas de conversaciones inactivas.
                    while cached_history.len() > 8 { cached_history.pop_first(); }
                }
                selected = id; panel_content.clear(); search.clear();
                panel_updated = std::time::Instant::now() - Duration::from_secs(3);
            }
            Ok(Work::Hide(id)) => {
                hidden.insert(id);
                selected.clear(); history.clear(); next_before = None; search.clear(); panel_content.clear();
                refresh_history = true;
            }
            Ok(Work::RestoreHidden) => { hidden.clear(); refresh_history = true; }
            Ok(Work::Panel(panel)) => {
                integration_panel = match panel.as_str() { "Worktrees" => "worktrees", "Flujos" => "flows", "Documentación" => "documentation", _ => "" }.into();
                panel_content.clear();
                panel_updated = std::time::Instant::now() - Duration::from_secs(3);
            }
            Ok(Work::Search(query)) => { search = query; refresh_history = true; }
            Ok(Work::Older) => {
                refresh_history = true;
                if let Some(before) = next_before {
                    match client.session_call("sessions_history", json!({"session":selected,"before":before,"limit":200}))
                        .and_then(|value| serde_json::from_value::<agent_team_protocol::HistoryPage>(value).map_err(|e| agent_team_client::Error::Unavailable(e.to_string()))) {
                        Ok(page) => {
                            next_before = page.next_before;
                            for entry in page.entries { history.insert(entry.sequence, entry); }
                        }
                        Err(e) => error = Some(e.to_string()),
                    }
                }
            }
            Ok(Work::Command(command, draft)) => {
                let command = *command;
                sequence += 1;
                let created = matches!(&command, Command::Create { .. });
                create_done = created;
                let sending = match &command {
                    Command::Send { session, text, attachments } if draft.is_some() => Some(Sent { session: session.0.clone(), text: text.clone(), attachments: attachments.clone() }),
                    _ => None,
                };
                let request = Request { version: VERSION, request_id: format!("{instance}-{sequence}"), command };
                send_done = sending.as_ref().map(|sent| sent.session.clone());
                match client.command(&request) {
                    Ok(result) => {
                        if created && let Some(id) = result["session"].as_str() { selected = id.into(); history.clear(); next_before = None; }
                        sent = sending;
                    }
                    Err(e) => error = Some(e.to_string()),
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
        let result = (|| -> Result<_, String> {
            let mut sessions: Vec<SessionSummary> = serde_json::from_value(client.session_call("sessions_list", json!({})).map_err(|e| e.to_string())?)
                .map_err(|e| e.to_string())?;
            sessions.retain(|session| !hidden.contains(&session.id.0));
            sessions.sort_by(|left, right| (&left.cwd, &left.label, &left.id.0).cmp(&(&right.cwd, &right.label, &right.id.0)));
            if selected.is_empty() {
                selected = sessions.first().map(|s| s.id.0.clone()).unwrap_or_default();
            }
            if !integration_panel.is_empty() && !selected.is_empty() && panel_updated.elapsed() >= Duration::from_secs(2) {
                let result = client.session_call("sessions_panel", json!({"session":selected,"panel":integration_panel})).map_err(|e| e.to_string())?;
                if result["ready"] == true {
                    panel_content = result["content"].as_str().unwrap_or_default().into();
                    panel_updated = std::time::Instant::now();
                    refresh_history = true;
                }
            }
            if was_connected && !refresh_history && error.is_none() && sent.is_none() && send_done.is_none() && !create_done
                && previous_selection == selected && previous_sessions == sessions {
                return Ok(None);
            }
            let snapshot = if selected.is_empty() { None } else {
                let mut snapshot: SessionSnapshot = serde_json::from_value(client.session_call("sessions_snapshot", json!({"session":selected})).map_err(|e| e.to_string())?)
                    .map_err(|e| e.to_string())?;
                let epoch = (selected.clone(), snapshot.panels["history_epoch"].as_u64().unwrap_or_default());
                if history_epoch.as_ref() != Some(&epoch) {
                    history.clear();
                    next_before = None;
                    history_epoch = Some(epoch);
                }
                if history.last_key_value().zip(snapshot.history.entries.first())
                    .is_some_and(|((last, _), first)| last.saturating_add(1) < first.sequence) {
                    history.clear();
                    next_before = None;
                }
                if history.is_empty() { next_before = snapshot.history.next_before; }
                for entry in &snapshot.history.entries { history.insert(entry.sequence, entry.clone()); }
                if history.len() >= 10_000 { next_before = None; }
                while history.len() > 10_000 { history.pop_first(); }
                snapshot.history.entries = history.values().cloned().collect();
                snapshot.history.next_before = next_before;
                if !search.is_empty() {
                    snapshot.history = serde_json::from_value(client.session_call("sessions_search", json!({"session":selected,"query":search})).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
                }
                if !integration_panel.is_empty() { snapshot.panels[&integration_panel] = json!(panel_content); }
                Some(snapshot)
            };
            Ok(Some((sessions, snapshot)))
        })();
        let update = match result {
            Ok(None) => continue,
            Ok(Some((sessions, snapshot))) => {
                previous_sessions.clone_from(&sessions);
                previous_selection.clone_from(&selected);
                was_connected = true;
                Update { sessions, snapshot, sent, error, connected: true, send_done, create_done }
            }
            Err(e) => {
                was_connected = false;
                Update { sessions: vec![], snapshot: None, sent, error: Some(e), connected: false, send_done, create_done }
            }
        };
        if output.send(update).is_err() { return; }
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args = args::Args::parse(std::env::args().skip(1))?;
    if args.help {
        println!("agent-team-desktop [--config RUTA] [--software] [--no-motion] [--safe-mode]\n  --screenshot PNG  captura la ventana y sale para verificación visual\n  --measure-render JSON  mide 10 s e inyecta texto de prueba en el borrador sin enviarlo");
        return Ok(());
    }
    let software = args.software;
    slint::BackendSelector::new().backend_name("winit".into())
        .renderer_name(if software { "software" } else { "femtovg" }.into()).select()?;
    let window = DesktopWindow::new()?;
    slint::Timer::single_shot(Duration::from_secs(3), || {
        std::thread::spawn(memory::release_startup_allocations);
    });
    let _platform_timer = platform::bind(&window);
    window.set_directory(std::env::current_dir()?.to_string_lossy().as_ref().into());
    if let Some(profile) = args.config { window.set_profile_path(profile.to_string_lossy().as_ref().into()); }
    window.set_reduced_motion(software);
    appearance::bind(&window, software || args.no_motion)?;
    let _settings_timer = settings::bind(&window)?;
    let _integrations_timer = integrations::bind(&window)?;
    let _previous_timer = previous::bind(&window)?;
    let _missions_timer = missions::bind(&window)?;
    let client = Client::new(socket()?).with_limits(Duration::from_secs(5), agent_team_client::MAX_RESPONSE_BYTES)?;
    let service_binary = std::env::current_exe()?.with_file_name("agent-team-claude");
    let (send, receive) = mpsc::channel();
    let (updates, events) = mpsc::channel();
    std::thread::spawn(move || worker(client, service_binary, receive, updates));
    let snapshot = Rc::new(RefCell::new(None::<SessionSnapshot>));
    input_history::bind(&window, snapshot.clone());
    let panel = Rc::new(RefCell::new("Plan".to_string()));
    let drafts = Rc::new(RefCell::new(BTreeMap::<String, String>::new()));
    let selection = Rc::new(RefCell::new(String::new()));
    let pending_sends = Rc::new(RefCell::new(std::collections::BTreeSet::<String>::new()));
    {
        let state = snapshot.clone();
        let weak = window.as_weak();
        let panel = panel.clone();
        window.on_selection_changed(move || {
            if let (Some(ui), Some(snapshot)) = (weak.upgrade(), state.borrow().as_ref()) {
                render(&ui, snapshot, &panel.borrow());
            }
        });
    }
    let _export_timer = export::bind(&window, snapshot.clone())?;
    {
        let tx = send.clone();
        window.on_search_messages(move |query| { let _ = tx.send(Work::Search(query.to_string())); });
    }
    {
        let tx = send.clone();
        window.on_older_messages(move || { let _ = tx.send(Work::Older); });
    }
    {
        let tx = send.clone();
        let state = snapshot.clone();
        let selection = selection.clone();
        let drafts = drafts.clone();
        let weak = window.as_weak();
        window.on_session_action(move |action, value| {
            let Some(snapshot) = state.borrow().as_ref().cloned() else { return };
            let session = snapshot.summary.id;
            if action == "hide" {
                if let Some(ui) = weak.upgrade() {
                    drafts.borrow_mut().insert(session.0.clone(), ui.get_draft().to_string());
                    ui.set_draft("".into()); ui.set_can_send(false);
                }
                selection.borrow_mut().clear();
                let _ = tx.send(Work::Hide(session.0));
                return;
            }
            let command = match action.as_str() {
                "compact" => Command::Compact { session },
                "model" => Command::SetModel { session, model: value.to_string() },
                "rename" => Command::Rename { session, label: value.to_string() },
                "permission" => Command::SetPermissionMode { session, mode: value.to_string() },
                "collaboration" => Command::SetCollaborationMode { session, mode: value.to_string() },
                "load-plan" => Command::LoadPlan { session, path: value.to_string() },
                "implement-plan" => Command::ImplementPlan { session, expected_revision: snapshot.summary.revision },
                "pause-queue" => Command::PauseQueue { session },
                "resume-queue" => Command::ResumeQueue { session },
                "discard-queued" => Command::DiscardQueued { session, entry: value.to_string() },
                _ => return,
            };
            let _ = tx.send(Work::command(command, None));
        });
    }
    {
        let tx = send.clone();
        window.on_restore_sessions(move || { let _ = tx.send(Work::RestoreHidden); });
    }
    let (attachment_drafts, _attachment_timer) = attachments::bind(&window, snapshot.clone())?;
    let _completion_timer = completion::bind(&window, snapshot.clone())?;
    let _projects_timer = projects::bind(&window)?;
    let question_sender = send.clone();
    questions::bind(&window, snapshot.clone(), move |command| {
        let _ = question_sender.send(Work::command(command, None));
    });
    let plugin_sender = send.clone();
    let _plugin_timer = plugin_runtime::bind(&window, snapshot.clone(), move |session, text| {
        let _ = plugin_sender.send(Work::command(Command::Send { session, text, attachments: vec![] }, None));
    })?;
    {
        let tx = send.clone();
        let state = snapshot.clone();
        let drafts = drafts.clone();
        let weak = window.as_weak();
        let selection = selection.clone();
        let pending = pending_sends.clone();
        window.on_select_session(move |id| {
            if let Some(ui) = weak.upgrade() {
                if let Some(previous) = state.borrow().as_ref() { drafts.borrow_mut().insert(previous.summary.id.0.clone(), ui.get_draft().to_string()); }
                ui.set_draft(drafts.borrow().get(id.as_str()).cloned().unwrap_or_default().into());
                ui.set_can_send(false);
                ui.set_sending(pending.borrow().contains(id.as_str()));
            }
            *selection.borrow_mut() = id.to_string();
            let _ = tx.send(Work::Select(id.to_string()));
        });
    }
    {
        let tx = send.clone();
        let selection = selection.clone();
        let weak = window.as_weak();
        let state = snapshot.clone();
        let drafts = drafts.clone();
        window.on_create_session(move |provider, cwd| {
            let Some(agent) = AgentKind::from_name(provider.as_str()) else { return };
            selection.borrow_mut().clear();
            let config = weak.upgrade().map(|ui| ui.get_profile_path().to_string()).filter(|s| !s.trim().is_empty());
            let config = match config.map(std::path::absolute).transpose() {
                Ok(path) => path.map(|p| p.to_string_lossy().into_owned()),
                Err(error) => {
                    if let Some(ui) = weak.upgrade() { ui.set_error(error.to_string().into()); ui.set_creating(false); }
                    return;
                }
            };
            if let Some(ui) = weak.upgrade() {
                if let Some(previous) = state.borrow().as_ref() {
                    drafts.borrow_mut().insert(previous.summary.id.0.clone(), ui.get_draft().to_string());
                }
                ui.set_draft("".into());
                ui.set_can_send(false);
            }
            let options = weak.upgrade().map(|ui| agent_team_core::agent::AgentCfg {
                model: ui.get_launch_model().to_string(),
                reasoning_effort: if agent == AgentKind::Codex { ui.get_launch_reasoning().to_string() } else { String::new() },
                sandbox: if agent == AgentKind::Codex { ui.get_launch_sandbox().to_string() } else { String::new() },
                ..Default::default()
            });
            let resume = weak.upgrade().map(|ui| ui.get_launch_resume().to_string()).filter(|id| !id.trim().is_empty());
            if tx.send(Work::command(Command::Create { agent, cwd: cwd.to_string(), config, resume, options }, None)).is_err()
                && let Some(ui) = weak.upgrade() {
                ui.set_creating(false);
                ui.set_error("El cliente se desconectó; reinicia la ventana tras corregir el servicio.".into());
            }
        });
    }
    {
        let tx = send.clone();
        let state = snapshot.clone();
        let weak = window.as_weak();
        let attachments = attachment_drafts.clone();
        let pending = pending_sends.clone();
        window.on_send_message(move |text| {
            if let Some(session) = state.borrow().as_ref() {
                if !pending.borrow_mut().insert(session.summary.id.0.clone()) { return; }
                if let Some(ui) = weak.upgrade() { ui.set_sending(true); }
                if tx.send(Work::command(Command::Send { session: session.summary.id.clone(), text: text.to_string(), attachments: attachments.ids(&session.summary.id.0) }, Some(text.to_string()))).is_err() {
                    pending.borrow_mut().remove(&session.summary.id.0);
                    if let Some(ui) = weak.upgrade() { ui.set_sending(false); ui.set_error("El cliente se desconectó. El borrador se conserva.".into()); }
                }
            }
        });
    }
    macro_rules! action {
        ($callback:ident, $variant:ident) => {{
            let tx = send.clone();
            let state = snapshot.clone();
            window.$callback(move || {
                if let Some(session) = state.borrow().as_ref() {
                    let _ = tx.send(Work::command(Command::$variant { session: session.summary.id.clone() }, None));
                }
            });
        }};
    }
    action!(on_interrupt_session, Interrupt);
    action!(on_recover_session, Restart);
    action!(on_finish_session, Finish);
    {
        let tx = send.clone();
        let state = snapshot.clone();
        let weak = window.as_weak();
        window.on_answer_permission(move |allow| {
            let state = state.borrow();
            let Some(session) = state.as_ref() else { return };
            let Some(interaction) = session.interactions.iter().find(|i| i.kind != InteractionKind::Question) else { return };
            let reply = if allow {
                let updates = if interaction.kind == InteractionKind::Plan {
                    let Some(mode) = interaction.payload["approve_mode"].as_str() else { return };
                    vec![agent_team_core::model::set_mode_update(mode)]
                } else { vec![] };
                InteractionReply::Allow { updates }
            } else {
                let reason = weak.upgrade().map(|ui| ui.get_permission_reason().to_string()).unwrap_or_default();
                InteractionReply::Deny { reason }
            };
            let _ = tx.send(Work::command(Command::Resolve {
                session: session.summary.id.clone(), interaction_id: interaction.id.clone(),
                expected_revision: interaction.revision, reply,
            }, None));
        });
    }
    {
        let panel = panel.clone();
        let weak = window.as_weak();
        let state = snapshot.clone();
        let tx = send.clone();
        window.on_choose_panel(move |value| {
            *panel.borrow_mut() = value.to_string();
            if let (Some(ui), Some(snapshot)) = (weak.upgrade(), state.borrow().as_ref()) {
                render(&ui, snapshot, &value);
            }
            let _ = tx.send(Work::Panel(value.to_string()));
        });
    }
    let weak = window.as_weak();
    let timer = slint::Timer::default();
    let mut last_sessions = Vec::<SessionSummary>::new();
    let mut rendered = None::<(String, u64, String, Option<u64>)>;
    let mut reading = reading::Positions::default();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(50), move || {
        let Some(ui) = weak.upgrade() else { return };
        for update in events.try_iter() {
            let force_render = update.send_done.is_some() || update.create_done;
            if update.create_done { ui.set_creating(false); }
            if let Some(session) = &update.send_done { pending_sends.borrow_mut().remove(session); }
            if let Some(error) = update.error { ui.set_error(error.into()); }
            if let Some(sent) = update.sent {
                attachment_drafts.acknowledge(&sent.session, &sent.attachments);
                if snapshot.borrow().as_ref().is_some_and(|s| s.summary.id.0 == sent.session) && ui.get_draft().as_str() == sent.text { ui.set_draft("".into()); }
                if drafts.borrow().get(&sent.session) == Some(&sent.text) { drafts.borrow_mut().remove(&sent.session); }
            }
            ui.set_connection(if update.connected { "Servicio conectado" } else { "Servicio desconectado · vuelve a intentar al restablecerse" }.into());
            if !update.connected { ui.set_can_send(false); continue; }
            if last_sessions != update.sessions {
                ui.set_sessions(ModelRc::new(VecModel::from(update.sessions.iter().map(|s| SessionRow {
                    id: s.id.0.as_str().into(), label: s.label.as_str().into(),
                    detail: format!("{} · {}", s.project, status(&s.status)).into(),
                }).collect::<Vec<_>>())));
                last_sessions = update.sessions;
            }
            if let Some(current) = &update.snapshot {
                let wanted = selection.borrow();
                if !wanted.is_empty() && *wanted != current.summary.id.0 { continue; }
                drop(wanted);
                reading.switch(&ui, &current.summary.id.0);
                if snapshot.borrow().as_ref().is_none_or(|previous| previous.summary.id != current.summary.id) {
                    ui.set_draft(drafts.borrow().get(&current.summary.id.0).cloned().unwrap_or_default().into());
                }
                ui.set_sending(pending_sends.borrow().contains(&current.summary.id.0));
                ui.set_can_send(matches!(current.summary.status, SessionStatus::Idle | SessionStatus::Starting | SessionStatus::Busy | SessionStatus::Waiting));
                let key = (current.summary.id.0.clone(), current.summary.revision, panel.borrow().clone(), current.history.entries.first().map(|entry| entry.sequence));
                if force_render || rendered.as_ref() != Some(&key) || snapshot.borrow().as_ref().is_some_and(|previous| previous.panels != current.panels || previous.history != current.history) {
                    let prepend = snapshot.borrow().as_ref().is_some_and(|previous|
                        previous.summary.id == current.summary.id && previous.history.entries.first().zip(current.history.entries.first())
                            .is_some_and(|(old, new)| new.sequence < old.sequence));
                    if prepend { ui.preserve_reading_anchor(); }
                    render(&ui, current, &key.2);
                    rendered = Some(key);
                }
            } else {
                ui.set_can_send(false); ui.set_has_session(false);
            }
            *snapshot.borrow_mut() = update.snapshot;
        }
    });
    let captured = Rc::new(RefCell::new(None));
    if let Some(view) = args.screenshot_view { window.screenshot_view(&view)?; }
    let _metrics = args.measure_render.map(|path| metrics::bind(&window, path, captured.clone())).transpose()?;
    let _ui_test = args.test_ui.map(|path| ui_test::bind(&window, &path, captured.clone())).transpose()?;
    if let Some(path) = args.screenshot {
        let weak = window.as_weak();
        let result = captured.clone();
        slint::Timer::single_shot(Duration::from_secs(2), move || {
            *result.borrow_mut() = Some(weak.upgrade().ok_or("ventana cerrada antes de capturar".into()).and_then(|ui| ui.screenshot(&path)));
            let _ = slint::quit_event_loop();
        });
    }
    window.run()?;
    if let Some(result) = captured.borrow_mut().take() { result?; }
    drop(send);
    Ok(())
}

fn status(status: &SessionStatus) -> &'static str {
    match status {
        SessionStatus::Starting => "iniciando", SessionStatus::Idle => "disponible",
        SessionStatus::Busy => "trabajando", SessionStatus::Waiting => "esperando respuesta",
        SessionStatus::Interrupted => "interrumpida", SessionStatus::Ended => "finalizada",
    }
}

/// Actualiza la vista desde el estado autorizado del servicio; conserva el borrador local.
fn render(ui: &DesktopWindow, snapshot: &SessionSnapshot, panel: &str) {
    ui.set_metrics(snapshot);
    ui.set_can_compact(snapshot.summary.capabilities.compact);
    ui.set_can_model(snapshot.summary.capabilities.model_selection);
    ui.set_can_collaboration(snapshot.summary.capabilities.collaboration_mode);
    ui.set_can_permissions(snapshot.summary.capabilities.permissions);
    ui.set_permission_modes(snapshot.panels["permission_modes"].as_array().into_iter().flatten().filter_map(|mode| mode.as_str().map(str::to_owned)).collect());
    ui.set_can_images(snapshot.summary.capabilities.images);
    ui.set_available_models(snapshot.panels["available_models"].as_array().into_iter().flatten().filter_map(|model| model.as_str().map(str::to_owned)).collect());
    ui.set_has_older(snapshot.history.next_before.is_some());
    questions::render(ui, snapshot);
    ui.set_has_session(true);
    ui.set_session_title(snapshot.summary.label.as_str().into());
    ui.set_selected_session(snapshot.summary.id.0.as_str().into());
    ui.set_session_detail(format!("{} · {} · {} · {} · {}", snapshot.summary.agent.label(), snapshot.model,
        snapshot.permission_mode, snapshot.collaboration_mode, status(&snapshot.summary.status)).into());
    ui.set_busy(matches!(snapshot.summary.status, SessionStatus::Busy | SessionStatus::Waiting));
    ui.set_can_send(matches!(snapshot.summary.status, SessionStatus::Idle | SessionStatus::Starting | SessionStatus::Busy | SessionStatus::Waiting));
    let queued = snapshot.panels["queue"]["items"].as_array().cloned().unwrap_or_default();
    ui.set_queue_paused(snapshot.panels["queue"]["paused"].as_bool().unwrap_or_default());
    ui.set_queue_first(queued.first().and_then(|item| item["id"].as_str()).unwrap_or_default().into());
    ui.set_queue_text(queued.iter().enumerate().map(|(index, item)| {
        let warning = if item["uncertain"].as_bool().unwrap_or_default() { " · entrega incierta, revisa antes de reenviar" } else { "" };
        let files = item["attachments"].as_array().into_iter().flatten().filter_map(serde_json::Value::as_str).collect::<Vec<_>>().join(", ");
        format!("{}. {}{}\n{}", index + 1, item["text"].as_str().unwrap_or_default(), warning, files)
    }).collect::<Vec<_>>().join("\n").into());
    if ui.get_selection_view() { ui.set_selection_text(markdown::plain(snapshot).into()); }
    let rows = markdown::conversation(snapshot);
    ui.set_messages(ModelRc::new(VecModel::from(rows)));
    let interaction = snapshot.interactions.iter().find(|i| i.kind != InteractionKind::Question);
    ui.set_has_permission(interaction.is_some());
    ui.set_can_approve(interaction.is_none_or(|i| i.kind != InteractionKind::Plan || i.payload["approve_mode"].as_str().is_some()));
    ui.set_permission_label(interaction.filter(|i| i.kind == InteractionKind::Plan)
        .map(|i| format!("Aprobar plan · {}", i.payload["approve_mode"].as_str().unwrap_or("sin modo disponible")))
        .unwrap_or_else(|| "Permitir una vez".into()).into());
    ui.set_interaction_text(interaction.map(|i| {
        let input = i.payload["input"]["plan"].as_str().map(str::to_owned)
            .unwrap_or_else(|| serde_json::to_string_pretty(&i.payload["input"]).unwrap_or_default());
        format!("{}\n{}\n{input}", i.payload["tool"].as_str().unwrap_or("Permiso"), i.payload["description"].as_str().unwrap_or_default())
    }).unwrap_or_default().into());
    ui.set_panel_content(panels::render(snapshot, panel).into());
}
