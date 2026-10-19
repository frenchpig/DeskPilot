//! Estado persistente de misiones. Un escritor y reemplazo atómico por transacción.
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

pub type Result<T> = std::result::Result<T, String>;

/// Identificador aleatorio persistente; falla si no hay entropía del sistema.
pub fn id() -> Result<String> {
    let mut bytes = [0u8; 16];
    File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Agent {
    pub backend: String,
    pub model: String,
}

impl Agent {
    pub fn validate(&self) -> Result<()> {
        if !["claude", "codex", "cursor"].contains(&self.backend.as_str())
            || self.model.trim().is_empty()
        {
            return Err("elige proveedor (claude/codex/cursor) y modelo explícitos".into());
        }
        Ok(())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Member {
    pub id: String,
    pub label: String,
    pub path: String,
    pub agent: Agent,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Team {
    pub id: String,
    pub name: String,
    pub members: Vec<Member>,
}

impl Team {
    /// Valida identidades, modelos y carpetas; normaliza rutas reales para bloquear escrituras concurrentes.
    pub fn validate(&mut self) -> Result<()> {
        if self.id.trim().is_empty() || self.name.trim().is_empty() || self.members.is_empty() {
            return Err("equipo: id, nombre y al menos un miembro requeridos".into());
        }
        let mut ids = BTreeSet::new();
        for member in &mut self.members {
            member.agent.validate()?;
            if member.id.trim().is_empty()
                || member.id == "coordinator"
                || !ids.insert(member.id.clone())
                || member.label.trim().is_empty()
            {
                return Err("cada miembro necesita id único y nombre".into());
            }
            let expanded =
                crate::store::expand_tilde_with(&member.path, crate::store::home_dir().as_deref());
            if !expanded.is_absolute() {
                return Err("usa una ruta absoluta o ~/ para el proyecto".into());
            }
            let path = fs::canonicalize(&expanded).map_err(|e| format!("{}: {e}", member.path))?;
            if !path.is_dir() {
                return Err("el proyecto debe ser una carpeta".into());
            }
            member.path = path.to_string_lossy().into_owned();
        }
        Ok(())
    }
}

/// Estados de Task definidos por A2A. Las etapas de la misión se guardan aparte.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum State {
    Submitted,
    Working,
    InputRequired,
    AuthRequired,
    Completed,
    Failed,
    Canceled,
    Rejected,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Status {
    pub state: State,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Part {
    Text { text: String },
    Data { data: Value },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Message {
    pub role: String,
    pub parts: Vec<Part>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Artifact {
    pub id: String,
    pub name: String,
    pub parts: Vec<Part>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Routing,
    Planning,
    Consolidating,
    Approval,
    Executing,
    Reviewing,
    Done,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub member_id: String,
    pub status: Status,
    pub stage: Stage,
    pub instruction: String,
    pub dependencies: Vec<String>,
    pub artifacts: Vec<Artifact>,
    pub messages: Vec<Message>,
    pub session_id: String,
    pub provider_session: Option<String>,
    pub error: Option<String>,
    pub input_tokens: Option<u64>,
    pub output_tokens: Option<u64>,
    pub cost_usd: Option<f64>,
}

impl Task {
    pub fn new(
        member: &str,
        stage: Stage,
        instruction: String,
        dependencies: Vec<String>,
    ) -> Result<Self> {
        Ok(Self {
            id: id()?,
            member_id: member.into(),
            status: Status {
                state: State::Submitted,
            },
            stage,
            instruction,
            dependencies,
            artifacts: vec![],
            messages: vec![],
            session_id: id()?,
            provider_session: None,
            error: None,
            input_tokens: None,
            output_tokens: None,
            cost_usd: None,
        })
    }
    pub fn output(&self) -> String {
        self.artifacts
            .last()
            .into_iter()
            .flat_map(|a| &a.parts)
            .filter_map(|p| match p {
                Part::Text { text } => Some(text.as_str()),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join("\n")
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Approval {
    pub version: u64,
    pub fingerprint: String,
    pub at: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Mission {
    pub id: String,
    pub team: Team,
    pub coordinator: Agent,
    pub objective: String,
    pub stage: Stage,
    pub paused: bool,
    pub canceled: bool,
    pub version: u64,
    pub fingerprint: String,
    pub plan: String,
    pub approval: Option<Approval>,
    pub tasks: Vec<Task>,
    pub messages: Vec<Message>,
    pub report: Option<String>,
    pub created_at: u64,
}

impl Mission {
    pub fn plan_fingerprint(&self) -> Result<String> {
        let tasks: Vec<_> = self
            .tasks
            .iter()
            .filter(|t| t.stage == Stage::Executing)
            .map(|t| (&t.id, &t.member_id, &t.instruction, &t.dependencies))
            .collect();
        let bytes =
            serde_json::to_vec(&(&self.plan, self.version, tasks)).map_err(|e| e.to_string())?;
        Ok(format!("{:x}", Sha256::digest(bytes)))
    }
    pub fn approved(&self) -> bool {
        self.approval.as_ref().is_some_and(|a| {
            a.version == self.version
                && a.fingerprint == self.fingerprint
                && self.plan_fingerprint().ok().as_deref() == Some(&self.fingerprint)
        })
    }
    /// Aprueba solo la versión observada por el usuario; rechaza planes sustituidos y misiones canceladas.
    pub fn approve(&mut self, version: u64, fingerprint: &str) -> Result<()> {
        if self.stage != Stage::Approval
            || self.canceled
            || self.paused
            || version != self.version
            || fingerprint != self.fingerprint
            || self.plan_fingerprint()? != fingerprint
        {
            return Err("el plan cambió o la misión no espera aprobación".into());
        }
        self.approval = Some(Approval {
            version,
            fingerprint: fingerprint.into(),
            at: crate::store::now_secs(),
        });
        self.stage = Stage::Executing;
        Ok(())
    }
    pub fn member(&self, member: &str) -> Result<&Member> {
        self.team
            .members
            .iter()
            .find(|m| m.id == member)
            .ok_or_else(|| format!("miembro desconocido: {member}"))
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Database {
    pub schema: u32,
    #[serde(default)]
    pub revision: u64,
    pub teams: BTreeMap<String, Team>,
    pub missions: BTreeMap<String, Mission>,
    pub requests: BTreeMap<String, String>,
}

pub struct Store {
    pub data: Database,
    path: PathBuf,
}

impl Store {
    /// Abre el estado del único escritor. Datos inválidos bloquean el arranque sin sobrescribirlos.
    pub fn open(dir: &Path) -> Result<Self> {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        fs::set_permissions(dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
        let path = dir.join("missions.json");
        let data = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<Database>(&bytes)
                .map_err(|e| format!("estado inválido: {e}"))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Database {
                schema: 1,
                ..Database::default()
            },
            Err(e) => return Err(e.to_string()),
        };
        if data.schema != 1 {
            return Err("versión de estado no compatible".into());
        }
        Ok(Self { data, path })
    }

    /// Transacción de estado: escribe y sincroniza antes de publicar; en error restaura memoria.
    pub fn transaction<T>(&mut self, change: impl FnOnce(&mut Database) -> Result<T>) -> Result<T> {
        let mut next = self.data.clone();
        let result = change(&mut next)?;
        next.revision = next
            .revision
            .checked_add(1)
            .ok_or("contador de eventos agotado")?;
        let bytes = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        let tmp = self.path.with_extension("json.tmp");
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(|e| e.to_string())?;
        file.write_all(&bytes)
            .and_then(|()| file.sync_all())
            .map_err(|e| e.to_string())?;
        fs::rename(&tmp, &self.path).map_err(|e| e.to_string())?;
        self.data = next;
        File::open(self.path.parent().ok_or("sin directorio de estado")?)
            .and_then(|f| f.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(result)
    }

    /// Tras reinicio, nunca se repite una tarea cuyo envío o ejecución pueda haber ocurrido.
    pub fn recover(&mut self) -> Result<()> {
        self.transaction(|db| {
            for mission in db
                .missions
                .values_mut()
                .filter(|m| m.stage != Stage::Done && !m.canceled)
            {
                mission.paused = true;
                for task in &mut mission.tasks {
                    if matches!(
                        task.status.state,
                        State::Working | State::AuthRequired | State::InputRequired
                    ) {
                        task.status.state = State::InputRequired;
                        task.error = Some(
                            "servicio reiniciado: conciliar efectos antes de reintentar".into(),
                        );
                    }
                }
            }
            Ok(())
        })
    }
}

/// Rechaza referencias inexistentes y ciclos antes de mostrar el plan al usuario.
pub fn validate_dependencies(tasks: &[Task]) -> Result<()> {
    let ids: BTreeSet<_> = tasks.iter().map(|t| t.id.as_str()).collect();
    if ids.len() != tasks.len() {
        return Err("ids de tarea repetidos".into());
    }
    let mut done = BTreeSet::new();
    loop {
        let before = done.len();
        for task in tasks {
            if task.dependencies.iter().any(|d| !ids.contains(d.as_str())) {
                return Err("dependencia desconocida".into());
            }
            if task.dependencies.iter().all(|d| done.contains(d.as_str())) {
                done.insert(task.id.as_str());
            }
        }
        if done.len() == tasks.len() {
            return Ok(());
        }
        if done.len() == before {
            return Err("dependencias cíclicas".into());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cycles_and_unknown_dependencies_are_rejected() {
        let mut a = Task::new("a", Stage::Executing, "a".into(), vec![]).unwrap();
        let b = Task::new("b", Stage::Executing, "b".into(), vec![a.id.clone()]).unwrap();
        assert!(validate_dependencies(&[a.clone(), b.clone()]).is_ok());
        a.dependencies.push(b.id.clone());
        assert!(validate_dependencies(&[a.clone(), b]).is_err());
        assert!(validate_dependencies(&[a]).is_err());
    }
    #[test]
    fn failed_transaction_does_not_publish() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let result: Result<()> = store.transaction(|db| {
            db.schema = 99;
            Err("fallo".into())
        });
        assert!(result.is_err());
        assert_eq!(store.data.schema, 1);
        store
            .transaction(|db| {
                db.requests.insert("a".into(), "b".into());
                Ok(())
            })
            .unwrap();
        assert_eq!(Store::open(&dir).unwrap().data.requests["a"], "b");
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn restart_pauses_and_marks_uncertain_work_without_replaying() {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let mut mission = crate::mission_flow::tests::planned();
        mission
            .approve(mission.version, &mission.fingerprint.clone())
            .unwrap();
        mission.tasks.last_mut().unwrap().status.state = State::Working;
        let mid = mission.id.clone();
        store
            .transaction(|db| {
                db.missions.insert(mid.clone(), mission);
                Ok(())
            })
            .unwrap();
        let mut restored = Store::open(&dir).unwrap();
        restored.recover().unwrap();
        let mission = &restored.data.missions[&mid];
        assert!(mission.paused);
        assert_eq!(
            mission.tasks.last().unwrap().status.state,
            State::InputRequired
        );
        assert!(!crate::mission_runtime::ready(
            mission,
            mission.tasks.last().unwrap()
        ));
        fs::remove_dir_all(dir).unwrap();
    }
}
