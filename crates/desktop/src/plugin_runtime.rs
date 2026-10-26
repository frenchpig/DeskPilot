//! Supervisión del proceso Wasmtime. Un fallo deshabilita únicamente su plugin.
use crate::{DesktopWindow, PluginRow, plugins::{self, Installed}};
use agent_team_plugin_api::{Capability, View};
use agent_team_protocol::{SessionId, SessionSnapshot};
use serde_json::{Value, json};
use slint::{ModelRc, VecModel};
use std::{cell::{Cell, RefCell}, io::{BufRead, BufReader, Read, Write}, process::{Child, ChildStdin, ChildStdout, Command, Stdio}, rc::Rc, sync::{Arc, Mutex, mpsc}, time::Duration};

struct Request { method: &'static str, payload: Value, target: Option<SessionId> }
struct Update { index: usize, target: Option<SessionId>, result: Result<(View, Vec<String>), String> }

struct Process {
    child: Arc<Mutex<Child>>,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    limit: usize,
}

impl Drop for Process {
    fn drop(&mut self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

impl Process {
    fn spawn(plugin: &Installed) -> Result<Self, String> {
        let binary = std::env::current_exe().map_err(|e| e.to_string())?.with_file_name("agent-team-plugin-host");
        let storage = crate::appearance::path()?.parent().ok_or("falta configuración")?.join("plugin-storage");
        let mut command = Command::new(binary);
        command.arg(&plugin.directory).arg(storage).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        for grant in &plugin.grants {
            command.arg(match grant { Capability::ReadSession => "read_session", Capability::SendMessage => "send_message", Capability::Storage => "storage" });
        }
        let mut child = command.spawn().map_err(|e| format!("no se pudo iniciar el host de plugins: {e}"))?;
        let input = child.stdin.take().ok_or("host sin stdin")?;
        let output = BufReader::new(child.stdout.take().ok_or("host sin stdout")?);
        Ok(Self { child: Arc::new(Mutex::new(child)), input, output, limit: plugin.manifest.limits.message_bytes })
    }

    /// Acota también compilación, bloqueo de pipes y host caído mediante un watchdog externo.
    fn call(&mut self, request: &Request, timeout: Duration) -> Result<(View, Vec<String>), String> {
        let bytes = serde_json::to_vec(&json!({"method":request.method,"payload":request.payload})).map_err(|e| e.to_string())?;
        if bytes.len() + 1 > self.limit { return Err("entrada del plugin demasiado grande".into()); }
        let (cancel, deadline) = mpsc::channel();
        let child = self.child.clone();
        let watchdog = std::thread::spawn(move || {
            if deadline.recv_timeout(timeout).is_err()
                && let Ok(mut child) = child.lock() { let _ = child.kill(); }
        });
        let result = (|| {
            self.input.write_all(&bytes).and_then(|()| self.input.write_all(b"\n")).and_then(|()| self.input.flush()).map_err(|e| e.to_string())?;
            let mut response = Vec::new();
            self.output.by_ref().take(self.limit as u64 + 1).read_until(b'\n', &mut response).map_err(|e| e.to_string())?;
            if response.len() > self.limit || response.last() != Some(&b'\n') { return Err("host sin respuesta válida; instancia deshabilitada".into()); }
            let value: Value = serde_json::from_slice(&response).map_err(|e| e.to_string())?;
            if value["disabled"] == true { return Err(value["error"].as_str().unwrap_or("plugin deshabilitado").into()); }
            let view = View::decode(&value["view"].to_string(), self.limit)?;
            let actions = value["actions"].as_array().ok_or("acciones de plugin inválidas")?;
            if !actions.is_empty() && request.method != "action" { return Err("el plugin intentó enviar mensajes sin una acción de usuario".into()); }
            let messages = actions.iter().map(|action| {
                if action["type"] != "send_message" { return Err("acción de plugin no admitida".into()); }
                action["text"].as_str().filter(|s| !s.trim().is_empty()).map(str::to_owned).ok_or("mensaje de plugin inválido".into())
            }).collect::<Result<Vec<_>, String>>()?;
            Ok((view, messages))
        })();
        let _ = cancel.send(());
        let _ = watchdog.join();
        result
    }
}

fn run(plugin: Installed, index: usize, input: mpsc::Receiver<Request>, output: mpsc::Sender<Update>) {
    let mut process = None;
    for request in input {
        if request.method == "stop" { return; }
        let result = (|| {
            if process.is_none() {
                let mut host = Process::spawn(&plugin)?;
                host.call(&Request { method: "initialize", payload: Value::Null, target: None }, Duration::from_secs(20))?;
                process = Some(host);
            }
            let result = process.as_mut().expect("proceso iniciado")
                .call(&request, Duration::from_millis(plugin.manifest.limits.callback_ms + 500))?;
            if !result.1.is_empty() && !plugin.grants.contains(&Capability::SendMessage) {
                return Err("send_message no concedido".into());
            }
            Ok(result)
        })();
        let disabled = result.is_err();
        if output.send(Update { index, target: request.target, result }).is_err() || disabled { return; }
    }
}

fn refresh_list(ui: &DesktopWindow) -> Result<(), String> {
    let rows = plugins::installed()?.into_iter().map(|plugin| PluginRow {
        id: plugin.manifest.id.into(), name: plugin.manifest.name.into(), enabled: plugin.enabled,
        capabilities: if plugin.manifest.capabilities.is_empty() { "sin acceso a sesiones".into() } else {
            plugin.manifest.capabilities.iter().map(|c| match c {
                Capability::ReadSession => "leer sesión", Capability::SendMessage => "enviar mensajes", Capability::Storage => "almacenamiento privado",
            }).collect::<Vec<_>>().join(", ").into()
        },
    }).collect::<Vec<_>>();
    ui.set_plugins(ModelRc::new(VecModel::from(rows)));
    Ok(())
}

/// Activa lógica únicamente de plugins previamente autorizados; el timer controla su vida.
pub fn bind(
    ui: &DesktopWindow,
    snapshot: Rc<RefCell<Option<SessionSnapshot>>>,
    dispatch: impl Fn(SessionId, String) + 'static,
) -> Result<slint::Timer, String> {
    let revoked = Rc::new(RefCell::new(std::collections::BTreeSet::<String>::new()));
    let package_pending = Rc::new(Cell::new(false));
    let (package_output, package_results) = mpsc::channel::<Result<String, String>>();
    if let Err(error) = refresh_list(ui) { ui.set_error(error.into()); }
    {
        let weak = ui.as_weak();
        let pending = package_pending.clone();
        let output = package_output.clone();
        ui.on_remove_plugin(move |id| {
            let Some(ui) = weak.upgrade() else { return };
            if pending.replace(true) { ui.set_error("Espera a que termine la operación del paquete.".into()); return; }
            let output = output.clone();
            let id = id.to_string();
            std::thread::spawn(move || {
                let _ = output.send(plugins::remove(&id).map(|()| "Plugin retirado; su almacenamiento privado se conserva.".into()));
            });
        });
    }
    {
        let weak = ui.as_weak();
        let pending = package_pending.clone();
        ui.on_install_plugin(move |path| {
            let Some(ui) = weak.upgrade() else { return };
            if pending.replace(true) { ui.set_error("Espera a que termine la operación del paquete.".into()); return; }
            let output = package_output.clone();
            let path = path.to_string();
            std::thread::spawn(move || {
                let _ = output.send(plugins::install(std::path::Path::new(&path))
                    .map(|id| format!("{id} instalado y deshabilitado. Revisa sus capacidades antes de habilitarlo.")));
            });
        });
    }
    {
        let weak = ui.as_weak();
        let revoked = revoked.clone();
        let pending = package_pending.clone();
        ui.on_manage_plugin(move |id, enabled| {
            let Some(ui) = weak.upgrade() else { return };
            if pending.get() { ui.set_error("Espera a que termine la operación del paquete.".into()); return; }
            match plugins::enable(id.as_str(), enabled) {
                Ok(()) => {
                    if !enabled { revoked.borrow_mut().insert(id.to_string()); }
                    ui.set_error("Preferencia guardada. Reinicia la ventana para aplicar el cambio; las sesiones siguen en el servicio.".into());
                    if let Err(e) = refresh_list(&ui) { ui.set_error(e.into()); }
                }
                Err(error) => ui.set_error(error.into()),
            }
        });
    }
    let plugins = if std::env::args().any(|arg| arg == "--safe-mode") { vec![] } else {
        plugins::installed()?.into_iter().filter(|p| p.enabled).collect::<Vec<_>>()
    };
    let (output, updates) = mpsc::channel();
    let mut senders = Vec::new();
    for (index, plugin) in plugins.iter().cloned().enumerate() {
        let (sender, input) = mpsc::channel();
        let output = output.clone();
        std::thread::spawn(move || run(plugin, index, input, output));
        senders.push(sender);
    }
    let senders = Rc::new(senders);
    {
        let senders = senders.clone();
        let plugins = plugins.clone();
        let state = snapshot.clone();
        let weak = ui.as_weak();
        let revoked = revoked.clone();
        ui.on_plugin_action(move |id, action| {
            if revoked.borrow().contains(id.as_str()) { return; }
            if let Some(index) = plugins.iter().position(|p| p.manifest.id == id.as_str()) {
                let target = state.borrow().as_ref().map(|s| s.summary.id.clone());
                if target.is_none() && plugins[index].grants.contains(&Capability::SendMessage) {
                    if let Some(ui) = weak.upgrade() { ui.set_error("Selecciona una sesión antes de ejecutar esta acción.".into()); }
                    return;
                }
                let _ = senders[index].send(Request { method: "action", payload: json!({"action":action.as_str()}), target });
            }
        });
    }
    let weak = ui.as_weak();
    let timer = slint::Timer::default();
    let mut last_tick = std::time::Instant::now() - Duration::from_secs(1);
    let mut stopped = std::collections::BTreeSet::new();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        for result in package_results.try_iter() {
            package_pending.set(false);
            ui.set_error(result.unwrap_or_else(|error| error).into());
            if let Err(error) = refresh_list(&ui) { ui.set_error(error.into()); }
        }
        for update in updates.try_iter() {
            if revoked.borrow().contains(&plugins[update.index].manifest.id) { continue; }
            match update.result {
                Ok((view, messages)) => {
                    ui.update_plugin(update.index, &view);
                    if let Some(target) = update.target {
                        for text in messages { dispatch(target.clone(), text); }
                    }
                }
                Err(error) => {
                    ui.update_plugin(update.index, &View { title: "Plugin deshabilitado".into(), text: error.clone(), progress: 0.0 });
                    ui.set_error(format!("{}: {error}", plugins[update.index].manifest.name).into());
                }
            }
        }
        if last_tick.elapsed() < Duration::from_secs(1) { return; }
        last_tick = std::time::Instant::now();
        for (index, plugin) in plugins.iter().enumerate() {
            if revoked.borrow().contains(&plugin.manifest.id) {
                if stopped.insert(index) {
                    let _ = senders[index].send(Request { method: "stop", payload: Value::Null, target: None });
                    ui.update_plugin(index, &View { title: "Plugin desactivado".into(), text: "Capacidades revocadas. Reinicia la ventana para retirar el componente visual.".into(), progress: 0.0 });
                }
                continue;
            }
            let payload = if plugin.grants.contains(&Capability::ReadSession) {
                let state = snapshot.borrow();
                json!({"type":"session","snapshot":state.as_ref().map(|s| json!({
                        "summary":s.summary,"model":s.model,
                        "permission_mode":s.permission_mode,"collaboration_mode":s.collaboration_mode
                    })),
                    "context_tokens":state.as_ref().map(|s| &s.panels["context_tokens"]),
                    "context_window":state.as_ref().map(|s| &s.panels["context_window"])})
            } else { json!({"type":"tick"}) };
            let _ = senders[index].send(Request { method: "event", payload, target: None });
        }
    });
    Ok(timer)
}
