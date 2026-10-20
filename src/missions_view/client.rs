//! Conexión de la vista de misiones con el servicio: tablero en espera larga y acciones en segundo plano.

use std::collections::BTreeMap;
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::{Value, json};

use crate::missions::{Attention, Mission, Stage, State};
use crate::task::{Task, take_ready};

/// Espera antes de reintentar si el servicio no responde (o no está en marcha).
const RETRY: Duration = Duration::from_secs(5);
/// Separación mínima entre consultas, por si el servicio responde sin esperar (cupo de esperas lleno).
const MIN_GAP: Duration = Duration::from_millis(500);

/// Fila del resumen de una misión (`Mission::overview`).
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Row {
    pub id: String,
    pub team: String,
    pub objective: String,
    pub stage: Stage,
    pub paused: bool,
    pub canceled: bool,
    #[serde(default)]
    pub version: u64,
    pub done: usize,
    pub total: usize,
    pub cost_usd: f64,
    pub updated_at: u64,
    pub attention: Attention,
}

/// Permiso o pregunta de un agente que espera respuesta.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Pending {
    pub task_id: String,
    pub request_id: String,
    pub input: Value,
    pub question: bool,
    #[serde(default)]
    pub tool: String,
}

/// Herramienta usada hace poco por una tarea en marcha.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct LiveTool {
    pub at: u64,
    pub label: String,
}

/// Lo que devuelve `mission_board`: todas las misiones resumidas y, si se pidió, una completa.
#[derive(Clone, Debug, Default, Deserialize)]
pub struct Board {
    #[serde(default)]
    pub revision: Option<u64>,
    #[serde(default)]
    pub activity: Option<u64>,
    #[serde(default)]
    pub overview: Vec<Row>,
    #[serde(default)]
    pub mission: Option<Mission>,
    #[serde(default)]
    pub pending: Vec<Pending>,
    #[serde(default)]
    pub active: Vec<String>,
    #[serde(default)]
    pub live: BTreeMap<String, Vec<LiveTool>>,
    /// La misión pedida no cambió desde `mission_revision`: se conserva la anterior.
    #[serde(default)]
    pub mission_unchanged: bool,
    /// Capacidades del servicio (`service::FEATURES`); vacío en uno de una versión anterior.
    #[serde(default)]
    pub features: Vec<String>,
}

impl Board {
    /// El servicio anuncia una capacidad del protocolo.
    pub fn supports(&self, feature: &str) -> bool {
        self.features.iter().any(|f| f == feature)
    }
}

/// De dónde salió el último tablero.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// Servicio actual: `mission_board` con espera larga y eventos en vivo.
    Board,
    /// Servicio de una versión anterior (sin `mission_board`): resumen del archivo y `mission_get`, consultados cada poco.
    Legacy,
    /// Sin servicio: solo el resumen leído del archivo de estado.
    File,
}

/// Resultado de una consulta: misión pedida, tablero y de dónde salió.
type Fetch = (Option<String>, Result<Board, String>, Source);

/// Cada cuánto se consulta un servicio de una versión anterior, que no sabe esperar cambios.
const LEGACY_POLL: Duration = Duration::from_secs(2);

/// Llama al servicio (arrancándolo si hace falta). En las pruebas nunca toca el servicio real.
#[cfg(not(test))]
fn rpc(method: &str, params: Value, start: bool) -> Result<Value, String> {
    let ready = if start { crate::service::ensure() } else { Ok(()) };
    ready.and_then(|()| crate::service::call(method, params))
}

#[cfg(test)]
fn rpc(_method: &str, _params: Value, _start: bool) -> Result<Value, String> {
    Err("sin servicio en las pruebas".into())
}

/// Resumen leído del archivo de estado (en las pruebas, vacío).
fn offline() -> Result<Value, String> {
    if cfg!(test) { Ok(json!({"overview": []})) } else { crate::service::offline_board() }
}

/// Pide el tablero; sin servicio y sin permiso para arrancarlo, lee el archivo de estado.
///
/// @param mission misión que se quiere completa y la revisión suya que ya se tiene.
/// @param seen revisión y actividad ya vistas (la consulta espera hasta que cambien).
/// @param start arrancar el servicio si no está en marcha.
fn fetch(mission: Option<String>, mission_rev: Option<u64>, seen: Option<(u64, u64)>, start: bool) -> Fetch {
    let mut params = json!({});
    if let Some(m) = &mission {
        params["mission_id"] = json!(m);
    }
    if let Some(rev) = mission_rev {
        params["mission_revision"] = json!(rev);
    }
    if let Some((revision, activity)) = seen {
        (params["revision"], params["activity"]) = (json!(revision), json!(activity));
    }
    match rpc("mission_board", params, start) {
        Ok(value) => (mission, serde_json::from_value(value).map_err(|e| e.to_string()), Source::Board),
        Err(e) if e.contains("mission_board") => {
            let board = legacy(mission.as_deref());
            (mission, board, Source::Legacy)
        }
        Err(e) if !start => {
            let board = offline().and_then(|v| serde_json::from_value(v).map_err(|e| e.to_string()));
            (mission, board.map_err(|_| e), Source::File)
        }
        Err(e) => (mission, Err(e), Source::File),
    }
}

/// Tablero armado con un servicio de una versión anterior: resumen del archivo de estado y la misión con `mission_get`.
///
/// @param mission misión que se quiere completa.
/// @throws si no se puede leer el archivo o el servicio rechaza la consulta.
fn legacy(mission: Option<&str>) -> Result<Board, String> {
    let mut board: Board = offline().and_then(|v| serde_json::from_value(v).map_err(|e| e.to_string()))?;
    let Some(mid) = mission else { return Ok(board) };
    let got = rpc("mission_get", json!({ "mission_id": mid }), false)?;
    board.mission = Some(serde_json::from_value(got["mission"].clone()).map_err(|e| e.to_string())?);
    board.pending = serde_json::from_value(got["pending"].clone()).unwrap_or_default();
    // Sin el dato del servicio, se toma como en marcha lo que no terminó ni está en cola.
    let busy = |s: &State| matches!(s, State::Working | State::AuthRequired | State::InputRequired);
    board.active = board.mission.iter().flat_map(|m| m.current_tasks()).filter(|t| busy(&t.status.state)).map(|t| t.id.clone()).collect();
    Ok(board)
}

/// Mantiene el tablero al día con una consulta en espera larga cada vez.
pub struct Watcher {
    task: Option<Task<Fetch>>,
    next_at: Instant,
    seen: Option<(u64, u64)>,
    mission: Option<String>,
    /// Revisión de la misión seguida que ya se recibió completa.
    mission_rev: Option<u64>,
    sent_at: Instant,
    /// Arrancar el servicio si hace falta (tras abrir la vista).
    pub start: bool,
    /// De dónde salió la última respuesta.
    pub source: Source,
}

impl Watcher {
    pub fn new() -> Watcher {
        let now = Instant::now();
        Watcher { task: None, next_at: now, seen: None, mission: None, mission_rev: None, sent_at: now, start: false, source: Source::File }
    }

    /// Cambia la misión que se pide completa; la próxima consulta sale sin esperar.
    pub fn follow(&mut self, mission: Option<&str>) {
        if self.mission.as_deref() != mission {
            self.mission = mission.map(str::to_string);
            self.mission_rev = None;
            self.refresh();
        }
    }

    /// Pide la misión completa en la próxima consulta (la vista la perdió).
    pub fn forget_mission(&mut self) {
        if self.mission_rev.take().is_some() {
            self.refresh();
        }
    }

    /// Descarta la consulta en curso y pide el estado actual al momento.
    pub fn refresh(&mut self) {
        self.task = None;
        self.seen = None;
        self.next_at = Instant::now();
    }

    /// Recoge una respuesta y lanza la siguiente consulta si toca.
    ///
    /// @param now instante actual.
    /// @returns el tablero nuevo o el error de la consulta, si llegó algo.
    pub fn tick(&mut self, now: Instant) -> Option<Result<Board, String>> {
        let got = take_ready(&mut self.task).map(|r| r.unwrap_or_else(|()| (self.mission.clone(), Err("la consulta al servicio se interrumpió".into()), Source::File)));
        let out = got.and_then(|(mission, result, source)| self.absorb(mission, result, source, now));
        if self.task.is_none() && now >= self.next_at {
            let (mission, rev, seen, start) = (self.mission.clone(), self.mission_rev, self.seen, self.start);
            self.sent_at = now;
            self.task = Some(Task::spawn(move || fetch(mission, rev, seen, start)));
        }
        out
    }

    /// Guarda lo visto y programa la próxima consulta; descarta respuestas de otra misión.
    fn absorb(&mut self, mission: Option<String>, result: Result<Board, String>, source: Source, now: Instant) -> Option<Result<Board, String>> {
        if mission != self.mission {
            self.next_at = now;
            return None;
        }
        self.source = source;
        match (&result, source) {
            (Ok(board), Source::Board) => {
                self.seen = board.revision.zip(board.activity);
                if let Some(m) = &board.mission {
                    self.mission_rev = Some(m.revision);
                }
                let quick = now.duration_since(self.sent_at) < MIN_GAP;
                self.next_at = if quick { now + MIN_GAP } else { now };
            }
            (Ok(_), Source::Legacy) => {
                self.seen = None;
                self.next_at = now + LEGACY_POLL;
            }
            _ => {
                self.seen = None;
                self.next_at = now + RETRY;
            }
        }
        Some(result)
    }
}

/// Órdenes al servicio, de una en una y sin bloquear el teclado.
pub struct Actions {
    task: Option<Task<(String, Result<Value, String>)>>,
}

impl Actions {
    pub fn new() -> Actions {
        Actions { task: None }
    }

    /// Hay una orden en curso.
    pub fn busy(&self) -> bool {
        self.task.is_some()
    }

    /// Envía una orden si no hay otra en curso.
    ///
    /// @returns false si había otra en curso (la nueva no se envía).
    pub fn send(&mut self, method: &str, params: Value) -> bool {
        if self.task.is_some() {
            return false;
        }
        let method = method.to_string();
        self.task = Some(Task::spawn(move || {
            let result = rpc(&method, params, true);
            (method, result)
        }));
        true
    }

    /// Resultado de la orden en curso, si terminó: (método, respuesta).
    pub fn tick(&mut self) -> Option<(String, Result<Value, String>)> {
        take_ready(&mut self.task).map(|r| r.unwrap_or_else(|()| (String::new(), Err("la orden al servicio se interrumpió".into()))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_tablero_se_lee_del_servicio_con_campos_opcionales() {
        let board: Board = serde_json::from_value(json!({
            "revision": 4, "activity": 1,
            "overview": [{"id":"m","team":"T","objective":"o","stage":"executing","paused":false,"canceled":false,"done":1,"total":3,"cost_usd":0.5,"updated_at":9,"attention":"permission"}],
            "pending": [{"task_id":"t","request_id":"r","input":{"command":"ls"},"question":false,"tool":"Bash"}],
            "live": {"t": [{"at": 3, "label": "ejecutando ls"}]}
        }))
        .expect("tablero");
        assert_eq!(board.overview[0].attention, Attention::Permission);
        assert_eq!(board.pending[0].tool, "Bash");
        assert_eq!(board.live["t"][0].label, "ejecutando ls");
        let offline: Board = serde_json::from_value(json!({"overview": []})).expect("sin servicio");
        assert!(offline.revision.is_none() && offline.mission.is_none());
    }

    #[test]
    fn descarta_respuestas_de_otra_mision_y_espera_tras_un_error() {
        let mut w = Watcher::new();
        w.follow(Some("a"));
        let now = Instant::now();
        assert!(w.absorb(Some("b".into()), Ok(Board::default()), Source::Board, now).is_none(), "respuesta vieja");
        let board = Board { revision: Some(3), activity: Some(0), ..Board::default() };
        w.sent_at = now - Duration::from_secs(10);
        assert!(w.absorb(Some("a".into()), Ok(board), Source::Board, now).is_some());
        assert_eq!((w.seen, w.next_at), (Some((3, 0)), now), "espera larga: la siguiente sale ya");
        assert!(w.absorb(Some("a".into()), Err("caído".into()), Source::File, now).is_some_and(|r| r.is_err()));
        assert!(w.seen.is_none() && w.next_at > now, "reintenta más tarde");
    }

    #[test]
    fn con_un_servicio_antiguo_consulta_cada_poco_sin_espera_larga() {
        let mut w = Watcher::new();
        w.follow(Some("a"));
        let now = Instant::now();
        assert!(w.absorb(Some("a".into()), Ok(Board::default()), Source::Legacy, now).is_some_and(|r| r.is_ok()));
        assert_eq!((w.seen, w.next_at, w.source), (None, now + LEGACY_POLL, Source::Legacy), "no entra en bucle ni espera revisiones");
    }
}
