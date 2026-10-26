//! Adjuntos ligados al borrador local; la lectura y reducción ocurren fuera del hilo gráfico.
use crate::DesktopWindow;
use agent_team_protocol::SessionSnapshot;
use serde_json::json;
use std::{cell::RefCell, collections::BTreeMap, path::PathBuf, rc::Rc, sync::mpsc, time::{Duration, Instant}};

#[derive(Clone)]
struct Attachment { id: String, name: String }
#[derive(Clone, Default)]
pub struct Drafts(Rc<RefCell<BTreeMap<String, Vec<Attachment>>>>);
impl Drafts {
    pub fn ids(&self, session: &str) -> Vec<String> {
        self.0.borrow().get(session).into_iter().flatten().map(|a| a.id.clone()).collect()
    }
    pub fn acknowledge(&self, session: &str, ids: &[String]) {
        if let Some(attachments) = self.0.borrow_mut().get_mut(session) { attachments.retain(|a| !ids.contains(&a.id)); }
    }
}

enum Job { Attach { session: String, path: PathBuf }, Clipboard(String), Remove(String) }

/// Instala selección por ruta y arrastre. Devuelve borradores y el timer que mantiene la conexión.
pub fn bind(ui: &DesktopWindow, snapshot: Rc<RefCell<Option<SessionSnapshot>>>) -> Result<(Drafts, slint::Timer), String> {
    let client = agent_team_client::Client::new(crate::socket()?);
    let drafts = Drafts::default();
    let (send, receive) = mpsc::channel();
    let (done, updates) = mpsc::channel();
    std::thread::spawn(move || {
        for job in receive {
            match job {
                Job::Remove(id) => { let _ = client.session_call("sessions_detach", json!({"attachment":id})); }
                Job::Attach { session, path } => {
                    let result = upload(&client, &path);
                    if done.send((session, result)).is_err() { return; }
                }
                Job::Clipboard(session) => {
                    match agent_team_platform::attach::capture_clipboard(1) {
                        Ok(files) => for file in files {
                            let result = (|| {
                                let mut temporary = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
                                file.write_to(temporary.as_file_mut()).map_err(|e| e.to_string())?;
                                let mut attachment = upload(&client, temporary.path())?;
                                attachment.name = file.name;
                                Ok(attachment)
                            })();
                            if done.send((session.clone(), result)).is_err() { return; }
                        },
                        Err(error) => { if done.send((session, Err(error))).is_err() { return; } }
                    }
                }
            }
        }
    });
    {
        let send = send.clone();
        let state = snapshot.clone();
        ui.on_paste_attachment(move || {
            if let Some(session) = state.borrow().as_ref() {
                let _ = send.send(Job::Clipboard(session.summary.id.0.clone()));
            }
        });
    }
    {
        let send = send.clone();
        let state = snapshot.clone();
        ui.on_attach_path(move |path| {
            if let Some(session) = state.borrow().as_ref() {
                let _ = send.send(Job::Attach { session: session.summary.id.0.clone(), path: PathBuf::from(path.as_str()) });
            }
        });
    }
    {
        let send = send.clone();
        let state = snapshot.clone();
        ui.on_drop_files(move |paths| {
            if let Some(session) = state.borrow().as_ref() {
                for path in paths.into_iter().take(32) {
                    let _ = send.send(Job::Attach { session: session.summary.id.0.clone(), path });
                }
            }
        });
    }
    {
        let state = snapshot.clone();
        let drafts = drafts.clone();
        ui.on_remove_attachment(move || {
            let state = state.borrow();
            let Some(session) = state.as_ref() else { return };
            if let Some(attachment) = drafts.0.borrow_mut().get_mut(&session.summary.id.0).and_then(Vec::pop) {
                let _ = send.send(Job::Remove(attachment.id));
            }
        });
    }
    let weak = ui.as_weak();
    let timer = slint::Timer::default();
    let local = drafts.clone();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        for (session, result) in updates.try_iter() {
            match result {
                Ok(attachment) => local.0.borrow_mut().entry(session).or_default().push(attachment),
                Err(error) => ui.set_error(error.into()),
            }
        }
        let state = snapshot.borrow();
        let names = state.as_ref().and_then(|s| local.0.borrow().get(&s.summary.id.0)
            .map(|files| files.iter().map(|f| f.name.as_str()).collect::<Vec<_>>().join(", "))).unwrap_or_default();
        ui.set_attachment_names(names.into());
    });
    Ok((drafts, timer))
}

fn upload(client: &agent_team_client::Client, path: &std::path::Path) -> Result<Attachment, String> {
    let path = std::path::absolute(path).map_err(|e| e.to_string())?;
    let value = client.session_call("sessions_attach", json!({"path":path})).map_err(|e| e.to_string())?;
    let id = value["attachment"].as_str().ok_or("adjunto sin identificador")?.to_owned();
    let deadline = Instant::now() + Duration::from_secs(30);
    let result = (|| { loop {
        let value = client.session_call("sessions_attachment", json!({"attachment":id})).map_err(|e| e.to_string())?;
        if value["ready"] == true { return Ok(Attachment { id: id.clone(), name: value["name"].as_str().unwrap_or("Adjunto").into() }); }
        if Instant::now() >= deadline { return Err("el adjunto tardó demasiado; vuelve a intentarlo".into()); }
        std::thread::sleep(Duration::from_millis(50));
    } })();
    if result.is_err() { let _ = client.session_call("sessions_detach", json!({"attachment":id})); }
    result
}
