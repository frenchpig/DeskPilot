//! Conexión de una pestaña TUI al servicio; cerrar el canal solo desacopla el cliente.
use agent_team_client::Client;
use agent_team_protocol::{Command, Interaction, InteractionReply, Request, SessionId, SessionSummary, VERSION};
use crate::{attach::Attachment, backend::BackendKind, config::Config, model::{PermissionReply, State}};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{io, sync::mpsc::{self, Receiver, Sender}, time::Duration};

#[derive(Deserialize)]
pub struct View {
    pub state: State,
    pub summary: SessionSummary,
    pub interactions: Vec<Interaction>,
}

pub enum Update {
    View(Box<View>),
    Error(String),
    Rejected { text: String, images: Vec<Attachment>, error: String },
}

enum Operation {
    Command(Box<Command>),
    Send(String, Vec<Attachment>),
}

pub struct RemoteSession {
    pub id: SessionId,
    pub updates: Receiver<Update>,
    sender: Sender<Operation>,
    pub interactions: Vec<Interaction>,
}

impl RemoteSession {
    /// Crea o vuelve a acoplar una sesión; los efectos posteriores se ejecutan en otro hilo.
    /// `resume` con prefijo `shared:` referencia una sesión del servicio.
    pub fn open(cfg: &Config, kind: BackendKind, cwd: &str, resume: Option<String>, profile: Option<&std::path::Path>) -> Result<Self, String> {
        crate::service::ensure()?;
        let client = Client::new(crate::service::directory()?.join("service.sock"))
            .with_limits(Duration::from_secs(5), agent_team_client::MAX_RESPONSE_BYTES).map_err(|e| e.to_string())?;
        if !client.features().map_err(|e| e.to_string())?.iter().any(|f| f == agent_team_protocol::FEATURE) {
            return Err("reinicia el servicio antiguo para usar sesiones compartidas".into());
        }
        let id = if let Some(id) = resume.as_ref().and_then(|s| s.strip_prefix("shared:")) {
            client.session_call("sessions_snapshot", json!({"session":id})).map_err(|e| e.to_string())?;
            SessionId(id.into())
        } else {
            let request = Request {
                version: VERSION, request_id: crate::missions::id()?,
                command: Command::Create {
                    agent: kind, cwd: cwd.into(), config: profile.filter(|p| p.exists()).map(|p| p.to_string_lossy().into_owned()), resume, options: Some(cfg.agent(kind)),
                },
            };
            let result = client.command(&request).map_err(|e| e.to_string())?;
            serde_json::from_value(result["session"].clone()).map_err(|e| e.to_string())?
        };
        let (sender, receiver) = mpsc::channel();
        let (events, updates) = mpsc::channel();
        let session = id.clone();
        std::thread::spawn(move || run(client, session, receiver, events));
        Ok(Self { id, updates, sender, interactions: vec![] })
    }

    pub fn command(&self, command: Command) -> io::Result<()> {
        self.sender.send(Operation::Command(Box::new(command))).map_err(io::Error::other)
    }
    pub fn send(&self, text: &str, images: &[Attachment]) -> io::Result<()> {
        self.sender.send(Operation::Send(text.into(), images.to_vec())).map_err(io::Error::other)
    }
    pub fn permission(&self, id: &str, reply: PermissionReply) -> io::Result<()> {
        let reply = match reply {
            PermissionReply::Allow(updates) => InteractionReply::Allow { updates },
            PermissionReply::Deny(reason) => InteractionReply::Deny { reason },
        };
        self.resolve(id, reply)
    }
    pub fn question(&self, id: &str, response: Value) -> io::Result<()> {
        let reply = if response["behavior"] == "deny" {
            InteractionReply::Deny { reason: "Pregunta cancelada".into() }
        } else { InteractionReply::Answers { answers: response["updatedInput"]["answers"].clone() } };
        self.resolve(id, reply)
    }
    fn resolve(&self, id: &str, reply: InteractionReply) -> io::Result<()> {
        let interaction = self.interactions.iter().find(|i| i.id == id)
            .ok_or_else(|| io::Error::other("la interacción ya no está vigente"))?;
        self.command(Command::Resolve {
            session: self.id.clone(), interaction_id: id.into(), expected_revision: interaction.revision, reply,
        })
    }
}

/// Procesa una orden a la vez y no reintenta efectos. Los errores restituyen el borrador.
fn run(client: Client, id: SessionId, input: Receiver<Operation>, output: Sender<Update>) {
    let mut last_revision = None;
    let mut last_error = String::new();
    loop {
        match input.recv_timeout(Duration::from_millis(100)) {
            Ok(operation) => {
                let result = execute(&client, &id, &operation);
                if let Err(error) = result {
                    let update = match operation {
                        Operation::Send(text, images) => Update::Rejected { text, images, error },
                        Operation::Command(_) => Update::Error(error),
                    };
                    if output.send(update).is_err() { return; }
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => return,
        }
        let result = client.session_call("sessions_state", json!({"session":id})).map_err(|e| e.to_string())
            .and_then(|value| serde_json::from_value::<View>(value).map_err(|e| e.to_string()));
        match result {
            Ok(view) => {
                last_error.clear();
                if last_revision != Some(view.summary.revision) {
                    last_revision = Some(view.summary.revision);
                    if output.send(Update::View(Box::new(view))).is_err() { return; }
                }
            }
            Err(error) if error != last_error => {
                last_error = error.clone();
                if output.send(Update::Error(error)).is_err() { return; }
            }
            Err(_) => {}
        }
    }
}

fn execute(client: &Client, id: &SessionId, operation: &Operation) -> Result<(), String> {
    let command = match operation {
        Operation::Command(command) => (**command).clone(),
        Operation::Send(text, images) => {
            let mut attachments = Vec::new();
            for path in crate::backend::write_images(images).map_err(|e| e.to_string())? {
                let value = client.session_call("sessions_attach", json!({"path":path})).map_err(|e| e.to_string())?;
                let attachment = value["attachment"].as_str().ok_or("adjunto sin identificador")?.to_owned();
                let deadline = std::time::Instant::now() + Duration::from_secs(30);
                loop {
                    let status = client.session_call("sessions_attachment", json!({"attachment":attachment})).map_err(|e| e.to_string())?;
                    if status["ready"] == true { break; }
                    if std::time::Instant::now() >= deadline { return Err("el adjunto tardó demasiado; vuelve a intentarlo".into()); }
                    std::thread::sleep(Duration::from_millis(50));
                }
                attachments.push(attachment);
            }
            Command::Send { session: id.clone(), text: text.clone(), attachments }
        }
    };
    let request = Request { version: VERSION, request_id: crate::missions::id()?, command };
    client.command(&request).map(|_| ()).map_err(|e| e.to_string())
}
