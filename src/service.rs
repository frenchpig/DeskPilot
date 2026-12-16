//! Servicio local privado: un escritor, IPC versionado y clientes CLI/MCP/TUI.
use crate::mission_runtime::Runtime;
use crate::missions::*;
use crate::service_guard::{PERSISTENT_FAILURES, RetryGate};
use crate::shared_sessions::Sessions;
use agent_team_protocol::EndReason;
#[path = "service_force.rs"]
mod service_force;
#[path = "service_library.rs"]
mod service_library;
#[path = "service_path.rs"]
mod service_path;
#[path = "service_restart.rs"]
mod service_restart;
use serde_json::{Value, json};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, IsTerminal, Read, Write};
use agent_team_client::ipc::{self, Listener, Stream};
use agent_team_platform::fsx::{self, PrivateOpen};
use std::path::PathBuf;
use std::process::{Command, ExitCode, Stdio};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::Arc;
use std::time::{Duration, Instant};

const PROTOCOL: u64 = 1;
/// Capacidades aditivas del protocolo 1; un cliente nuevo oculta lo que un servicio antiguo no anuncia.
pub const FEATURES: &[&str] = &[
    "block", "resolve", "board_rev", "followup", agent_team_protocol::FEATURE,
    "sessions_watch_wait_v1", "snapshot_delta_v1", "library_v1",
    "panel_data_v2", "panel_items_v1", "task_blocker_v1", "models_v1",
    "conversation_delete_v1", "queue_edit_v1", "agent_activity_v1", "followup", "drain_v1",
    "permissions_v1", "tool_detail_v1", "worktrees_cleanup_v1", "compact_instructions_v1",
];
/// Espera máxima de las peticiones aparcadas de misiones (`mission_watch`, `mission_board`).
const MISSION_WAIT: Duration = Duration::from_secs(30);
/// Esperas aparcadas simultáneas, con cupos independientes para que unas no dejen sin sitio a las otras.
const MAX_MISSION_WATCHERS: usize = 32;
const MAX_SESSION_WATCHERS: usize = 32;
/// Reintento que se indica a un `sessions_watch` rechazado por falta de cupo.
const SESSION_RETRY_AFTER: Duration = Duration::from_secs(1);
/// Métodos atendidos por las sesiones compartidas.
const SESSION_METHODS: &[&str] = &[
    "session_command", "sessions_list", "sessions_previous", "sessions_snapshot", "sessions_history",
    "sessions_search", "sessions_watch", "sessions_state", "sessions_attach", "sessions_attachment",
    "sessions_detach", "sessions_delegate", "sessions_panel", "models_list", "session_tool_detail",
    "worktrees_cleanup",
];
const MAX_REQUEST: u64 = 2 * 1024 * 1024;
/// Tope de una respuesta serializada; por encima se devuelve `too_large` en vez de enviarla.
const MAX_RESPONSE: usize = 8 * 1024 * 1024;
/// Espera máxima entre reintentos tras un fallo del tick (el bucle sigue atendiendo peticiones).
const TICK_RETRY_MAX: Duration = Duration::from_secs(5);
const IO_TIMEOUT: Duration = Duration::from_secs(45);
const TICK: Duration = Duration::from_millis(50);
pub const MCP_OPERATIONS: &[&str] = &[
    "team_list",
    "team_put",
    "mission_start",
    "mission_list",
    "mission_get",
    "mission_watch",
    "mission_artifact",
    "mission_message",
    "mission_pause",
    "mission_resume",
    "mission_cancel",
    "mission_retry",
];

pub fn operation_description(name: &str) -> &'static str {
    match name {
        "team_list" => "Lista equipos persistentes y sus miembros, proyectos y modelos.",
        "team_put" => {
            "Crea o actualiza un equipo. Cada miembro necesita id estable, label, path y agent {backend, model}."
        }
        "mission_start" => {
            "Inicia PLANIFICACIÓN en sesiones propias. Elige coordinador separado y modelo. request_id único hace idempotente el inicio. La ejecución requiere aprobación humana en TUI o CLI."
        }
        "mission_list" => "Lista misiones y su etapa sin cargar conversaciones.",
        "mission_get" => {
            "Consulta misión, plan versionado, tareas, resultados y permisos pendientes. No aprueba ni ejecuta."
        }
        "mission_watch" => {
            "Espera hasta 30 segundos por cambios desde revision. Devuelve estados y referencias; evita consultar repetidamente agentes ocupados."
        }
        "mission_artifact" => "Lee un Artifact A2A por identificador dentro de la misión.",
        "mission_message" => {
            "Revisa el objetivo y replantea el trabajo; invalida aprobación. Requiere turnos detenidos."
        }
        "mission_pause" => "Pausa nuevos encargos; los turnos actuales terminan.",
        "mission_resume" => {
            "Reanuda el despacho; las tareas inciertas siguen pendientes de conciliación."
        }
        "mission_cancel" => {
            "Cancela encargos e interrumpe agentes; conserva los cambios ya hechos."
        }
        "mission_retry" => {
            "Reintenta una tarea fallida o detenida tras conciliar sus efectos (reconciled=true). text añade indicaciones, fresh=true empieza sesión nueva y agent sustituye proveedor/modelo. No reanuda una misión en pausa. Las tareas de ejecución que pudieron escribir solo las reintenta una persona."
        }
        _ => "Operación de misión",
    }
}

pub fn operation_schema(name: &str) -> Value {
    let agent = json!({"type":"object","properties":{"backend":{"type":"string","enum":["claude","codex","cursor"]},"model":{"type":"string","minLength":1}},"required":["backend","model"],"additionalProperties":false});
    let mut properties = json!({});
    let required: Vec<&str> = match name {
        "team_list" | "mission_list" => vec![],
        "team_put" => {
            properties["team"] = json!({"type":"object","properties":{"id":{"type":"string"},"name":{"type":"string"},"members":{"type":"array","minItems":1,"items":{"type":"object","properties":{"id":{"type":"string"},"label":{"type":"string"},"path":{"type":"string"},"agent":agent},"required":["id","label","path","agent"]}}},"required":["id","name","members"]});
            vec!["team"]
        }
        "mission_start" => {
            properties = json!({"request_id":{"type":"string"},"team_id":{"type":"string"},"coordinator":agent,"objective":{"type":"string"}});
            vec!["request_id", "team_id", "coordinator", "objective"]
        }
        _ => {
            properties["mission_id"] = json!({"type":"string"});
            match name {
                "mission_watch" => {
                    properties["revision"] = json!({"type":"integer","minimum":0});
                    vec!["mission_id", "revision"]
                }
                "mission_artifact" => {
                    properties["artifact_id"] = json!({"type":"string"});
                    vec!["mission_id", "artifact_id"]
                }
                "mission_message" => {
                    properties["text"] = json!({"type":"string"});
                    vec!["mission_id", "text"]
                }
                "mission_retry" => {
                    properties["task_id"] = json!({"type":"string"});
                    properties["reconciled"] = json!({"type":"boolean"});
                    properties["text"] = json!({"type":"string"});
                    properties["fresh"] = json!({"type":"boolean"});
                    properties["agent"] = agent;
                    vec!["mission_id", "task_id", "reconciled"]
                }
                _ => vec!["mission_id"],
            }
        }
    };
    json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
}

pub fn directory() -> Result<PathBuf> {
    std::env::var_os("AGENT_TEAM_SERVICE_DIR")
        .map(PathBuf::from)
        .or_else(|| crate::store::state_dir().map(|p| p.join("service")))
        .ok_or("falta directorio de estado".into())
}

/// RPC local acotado; propaga errores de protocolo y del servicio sin aparentar éxito.
pub fn call(method: &str, params: Value) -> Result<Value> {
    agent_team_client::Client::new(directory()?.join("service.sock"))
        .call(method, params)
        .map_err(|e| e.to_string())
}

/// Arranca una instancia desacoplada. El lock del servidor resuelve arranques simultáneos.
/// Resumen de misiones leído del archivo de estado, para cuando el servicio no está en marcha. No escribe nada.
///
/// @returns `{"overview": [...]}`; vacío si aún no hay estado.
/// @throws si el archivo existe pero no se puede leer o interpretar.
pub fn offline_board() -> Result<Value> {
    let path = directory()?.join("missions.json");
    let db: Database = match fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| format!("estado inválido: {e}"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Database::default(),
        Err(e) => return Err(e.to_string()),
    };
    Ok(json!({"overview": db.missions.values().map(Mission::overview).collect::<Vec<_>>()}))
}

/// Directorio del servicio acompañante del escritorio, hermano del habitual (`service-desktop`).
///
/// Lo arranca el puente cuando el servicio habitual es anterior a las sesiones compartidas y no
/// puede alojar chats; el habitual no se toca.
///
/// @throws si no hay directorio de estado.
pub fn companion_directory() -> Result<PathBuf> {
    let dir = directory()?;
    let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "service".into());
    Ok(dir.with_file_name(format!("{name}-desktop")))
}

fn call_at(dir: &std::path::Path, method: &str, params: Value) -> Result<Value> {
    agent_team_client::Client::new(dir.join("service.sock"))
        .call(method, params)
        .map_err(|e| e.to_string())
}

pub fn ensure() -> Result<()> {
    ensure_at(&directory()?)
}

/// Como `ensure`, para el servicio acompañante (nunca para el habitual).
pub fn ensure_companion() -> Result<()> {
    ensure_at(&companion_directory()?)
}

/// `true` si el ejecutable de este proceso fue borrado o reemplazado desde que arrancó.
pub fn exe_replaced() -> bool {
    service_restart::exe_replaced()
}

/// Comando que ejecuta el servicio de `dir`.
///
/// El cliente que lo lanza puede ser el reinicio gracioso o un agente de otro servicio; el servicio
/// no hereda sus marcas privadas (`AGENT_TEAM_RESTART_CHILD`, `AGENT_TEAM_SESSION_ID`), o las CLI que
/// lancen sus agentes se confundirían con ese proceso.
fn service_command(binary: PathBuf, dir: &std::path::Path, home: &std::path::Path) -> Command {
    let mut command = Command::new(binary);
    command.args(["service", "run"]);
    // El modo seguro descarta paneles y vistas: solo si el servicio anterior cayó de verdad, no por una conexión lenta.
    if SAFE_START.load(Ordering::SeqCst) && service_force::previous_run_crashed(dir) {
        command.arg(SAFE_FLAG);
    }
    command
        .env("AGENT_TEAM_SERVICE_DIR", dir)
        .env("PATH", service_path::service_path(home))
        .env_remove(crate::host::ENV_RESTART_CHILD)
        .env_remove(crate::host::ENV_SESSION_ID)
        .current_dir(home);
    command
}

/// Opción de `service run` que arranca sin restaurar paneles ni vistas y sin reanudar sesiones.
const SAFE_FLAG: &str = "--safe";
/// Variable de entorno equivalente a `--safe` (para quien no controla los argumentos).
const SAFE_ENV: &str = "AGENT_TEAM_SAFE_MODE";
/// El proceso pidió que el servicio que arranque lo haga en modo seguro (`bridge --safe`).
static SAFE_START: AtomicBool = AtomicBool::new(false);

/// Pide que el próximo servicio que arranque este proceso (con `ensure`) use el modo seguro.
pub fn request_safe_start() {
    SAFE_START.store(true, Ordering::SeqCst);
}

/// El modo seguro está pedido por argumento (`--safe`) o por entorno.
///
/// @param args argumentos de `service run`.
fn safe_requested(args: &[String]) -> bool {
    args.iter().any(|arg| arg == SAFE_FLAG) || std::env::var(SAFE_ENV).is_ok_and(|v| v == "1")
}

/// Tamaño a partir del cual `service.log` pasa a `service.log.1` al arrancar el servicio.
const SERVICE_LOG_MAX_BYTES: u64 = 5 * 1024 * 1024;

/// Rota el registro del servicio a `<archivo>.1` (sustituyendo el anterior) si supera `max_bytes`.
///
/// Es de mejor esfuerzo: si no se puede renombrar, el registro sigue creciendo y el arranque no se detiene.
fn rotate_log(path: &std::path::Path, max_bytes: u64) {
    if fs::metadata(path).is_ok_and(|meta| meta.len() > max_bytes) {
        let mut rotated = path.as_os_str().to_owned();
        rotated.push(".1");
        let _ = fs::rename(path, PathBuf::from(rotated));
    }
}

/// Arranca el servicio que vive en `dir` si no responde; nunca lo detiene ni lo reinicia.
fn ensure_at(dir: &std::path::Path) -> Result<()> {
    let call = |method: &str, params: Value| call_at(dir, method, params);
    if call("status", json!({})).is_ok() {
        return Ok(());
    }
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fsx::restrict_dir(dir).map_err(|e| e.to_string())?;
    rotate_log(&dir.join("service.log"), SERVICE_LOG_MAX_BYTES);
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .private()
        .open(dir.join("service.log"))
        .map_err(|e| e.to_string())?;
    let home = crate::store::home_dir().ok_or("directorio del usuario no definido")?;
    let mut command = service_command(service_restart::service_binary()?, dir, &home);
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(log);
    let mut child = service_restart::spawn_detached(&mut command).map_err(|e| e.to_string())?;
    for _ in 0..60 {
        if call("status", json!({})).is_ok() {
            std::thread::spawn(move || {
                let _ = child.wait();
            });
            return Ok(());
        }
        if child.try_wait().map_err(|e| e.to_string())?.is_some() {
            // Otro cliente pudo ganar el lock.
            if call("status", json!({})).is_ok() {
                return Ok(());
            }
            return Err(format!(
                "el servicio no arrancó; consulta {}",
                dir.join("service.log").display()
            ));
        }
        std::thread::sleep(TICK);
    }
    Err("el servicio no respondió al arranque".into())
}

struct Request {
    method: String,
    params: Value,
    reply: Sender<Value>,
}

/// Conexiones simultáneas que atiende el aceptador antes de dejar las demás en la cola del socket.
const MAX_CONNECTIONS: usize = 64;

/// Libera su plaza en el contador de conexiones vivas al terminar el hilo, incluso con pánico.
struct ConnectionSlot(Arc<AtomicUsize>);

impl Drop for ConnectionSlot {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Acepta conexiones bloqueando en `accept` y lanza un hilo `receive` por cada una; así una
/// petición nueva llega al bucle principal sin esperar al siguiente tick.
///
/// Termina cuando `closing` está activo (el servicio abre una conexión para despertarlo) o si
/// `accept` falla de forma irrecuperable; el bucle principal detecta el segundo caso.
fn accept_loop(listener: Listener, tx: Sender<Request>, closing: Arc<AtomicBool>) {
    let live = Arc::new(AtomicUsize::new(0));
    loop {
        if live.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
            std::thread::sleep(TICK);
            if closing.load(Ordering::SeqCst) {
                return;
            }
            continue;
        }
        let stream = match listener.accept() {
            Ok(stream) => stream,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => {
                eprintln!("accept falló: {e}");
                return;
            }
        };
        if closing.load(Ordering::SeqCst) {
            return;
        }
        live.fetch_add(1, Ordering::SeqCst);
        let slot = ConnectionSlot(Arc::clone(&live));
        let tx = tx.clone();
        std::thread::spawn(move || {
            let _slot = slot;
            receive(stream, tx);
        });
    }
}

/// Sirve una petición por conexión, con límites de tamaño y tiempo.
fn receive(mut stream: Stream, tx: Sender<Request>) {
    let mut method_name = String::new();
    let result = (|| -> Result<Value> {
        stream.set_timeouts(Some(IO_TIMEOUT)).map_err(|e| e.to_string())?;
        let mut line = String::new();
        BufReader::new((&stream).take(MAX_REQUEST + 1))
            .read_line(&mut line)
            .map_err(|e| e.to_string())?;
        let (method, params) = decode_request(&line)?;
        method_name.clone_from(&method);
        if service_library::OFFLOADED.contains(&method.as_str()) {
            return Ok(json!({"version":PROTOCOL,"result":service_library::read(&method, &params)}));
        }
        let (reply, rx) = mpsc::channel();
        tx.send(Request {
            method,
            params,
            reply,
        })
        .map_err(|e| e.to_string())?;
        rx.recv_timeout(IO_TIMEOUT).map_err(|e| e.to_string())
    })();
    let response = match result {
        Ok(value) => value,
        Err(error) => json!({"version":PROTOCOL,"error":error}),
    };
    let _ = writeln!(stream, "{}", cap_response(&method_name, response, MAX_RESPONSE));
}

/// Serializa una respuesta y, si supera `max` bytes, la sustituye por un error `too_large`.
///
/// Los métodos de sesiones y de la biblioteca usan la envoltura tipada `{result:{error:{code,message}}}`
/// (que el cliente no reintenta); el resto, el error textual de siempre.
///
/// @param method método de la petición, para elegir la forma del error.
/// @param response respuesta completa `{version, result|error}`.
/// @param max tope en bytes de la línea serializada.
fn cap_response(method: &str, response: Value, max: usize) -> String {
    let text = response.to_string();
    if text.len() <= max {
        return text;
    }
    let message = format!("respuesta de {method} demasiado grande ({} bytes; tope {max}); pide una porción menor", text.len());
    crate::lifecycle::log(None, "response_too_large", format_args!("method={method} bytes={} max={max}", text.len()));
    let typed = SESSION_METHODS.contains(&method) || service_library::METHODS.contains(&method) || service_library::OFFLOADED.contains(&method);
    if typed {
        json!({"version":PROTOCOL,"result":{"error":{"code":"too_large","message":message}}}).to_string()
    } else {
        json!({"version":PROTOCOL,"error":message}).to_string()
    }
}

/// Valida tamaño, JSON y versión antes de que una petición alcance el estado o los procesos.
fn decode_request(line: &str) -> Result<(String, Value)> {
    if line.len() as u64 > MAX_REQUEST {
        return Err("petición demasiado grande".into());
    }
    let value: Value = serde_json::from_str(line).map_err(|e| e.to_string())?;
    if value["version"] != PROTOCOL {
        return Err("versión de protocolo incompatible".into());
    }
    let method = value["method"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("falta método")?
        .to_string();
    Ok((method, value["params"].clone()))
}

/// Se activa al recibir una parada del sistema (SIGTERM/SIGHUP, o cierre/apagado en Windows); el
/// bucle principal lo trata como un `stop` ordenado.
static STOP_SIGNALED: AtomicBool = AtomicBool::new(false);

/// Instala el cierre ordenado ante la parada del sistema para que se guarde lo diferido de `Sessions`.
fn install_stop_handlers() {
    agent_team_platform::proc::install_stop_handler(&STOP_SIGNALED);
}

/// Mete el servicio en un Job Object `KILL_ON_JOB_CLOSE`: todos los agentes lo heredan y mueren
/// con él, como con `PR_SET_PDEATHSIG` en Linux. Si no se puede (p. ej. un job ajeno restrictivo)
/// el servicio sigue sin esa garantía y lo deja en el registro.
#[cfg(windows)]
fn adopt_service_job() {
    static JOB: std::sync::OnceLock<agent_team_platform::job::Job> = std::sync::OnceLock::new();
    let adopted = agent_team_platform::job::Job::new_kill_on_close().and_then(|job| job.assign_current_process().map(|()| job));
    match adopted {
        Ok(job) => {
            let _ = JOB.set(job);
        }
        Err(error) => eprintln!("no se pudo crear el job del servicio; los agentes pueden sobrevivirle: {error}"),
    }
}

/// Bucle del único propietario de procesos y estado. El lock vive hasta después de cerrar procesos.
///
/// Al terminar el bucle guarda lo diferido de las sesiones antes de soltar el lock, para que un
/// servicio nuevo lea `sessions.json` completo.
///
/// En modo `safe` las sesiones se abren sin restaurar paneles ni vista y sin reanudar ninguna
/// (lo retirado se archiva); sirve para recuperar un servicio que se cae al arrancar.
///
/// @param safe arrancar en modo seguro.
/// @throws si falla el arranque, el guardado final o el cierre del socket.
fn serve(safe: bool) -> Result<()> {
    let dir = directory()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fsx::restrict_dir(&dir).map_err(|e| e.to_string())?;
    let lock = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .private()
        .open(dir.join("service.lock"))
        .map_err(|e| e.to_string())?;
    lock.try_lock()
        .map_err(|_| "ya existe un servicio activo")?;
    let socket = dir.join("service.sock");
    let listener = Listener::bind(&socket).map_err(|e| e.to_string())?;
    service_force::write_pidfile(&dir)?;
    let mut store = Store::open(&dir)?;
    import_teams(&mut store)?;
    let graceful_start = service_restart::take_graceful(&dir);
    recover_missions(&mut store, graceful_start)?;
    let cfg = crate::config::Config::load(None)?;
    let mut runtime = Runtime::new(cfg);
    let mut sessions = crate::shared_sessions::Sessions::open_with(&dir, safe).map_err(|e| e.to_string())?;
    let interrupted_on_start = sessions.interrupted_on_start();
    let start_cause = start_cause(graceful_start, interrupted_on_start);
    crate::lifecycle::log(None, "service_start", format_args!("pid={} cause={start_cause} interrupted_on_start={interrupted_on_start} safe_mode={safe}", std::process::id()));
    let instance = id()?;
    let (tx, rx) = mpsc::channel();
    let closing = Arc::new(AtomicBool::new(false));
    let acceptor = {
        let (tx, closing) = (tx.clone(), Arc::clone(&closing));
        std::thread::spawn(move || accept_loop(listener, tx, closing))
    };
    install_stop_handlers();
    #[cfg(windows)]
    adopt_service_job();
    let mut stop = false;
    let mut drain: Option<service_restart::Drain> = None;
    let mut graceful_exit = false;
    let mut shutdown = ShutdownKind::Stop;
    let mut library = service_library::Library::default();
    let mut published: Option<u64> = None;
    let mut watchers: Vec<(Request, Instant)> = Vec::new();
    let mut woken: Option<Request> = None;
    let mut runtime_gate = RetryGate::new(TICK_RETRY_MAX);
    let mut sessions_gate = RetryGate::new(TICK_RETRY_MAX);
    while !stop {
        if acceptor.is_finished() {
            return Err("el aceptador de conexiones terminó".into());
        }
        if STOP_SIGNALED.load(Ordering::SeqCst) && !stop {
            stop = true;
            shutdown = ShutdownKind::Signal;
        }
        for req in woken.take().into_iter().chain(rx.try_iter().take(64)) {
            if parkable(&req, &store, &runtime, &sessions) {
                let is_session = req.method == "sessions_watch";
                let (parked, cap) = if is_session {
                    (watchers.iter().filter(|(w, _)| w.method == "sessions_watch").count(), MAX_SESSION_WATCHERS)
                } else {
                    (watchers.iter().filter(|(w, _)| w.method != "sessions_watch").count(), MAX_MISSION_WATCHERS)
                };
                if parked < cap {
                    let deadline = Instant::now() + park_limit(&req, &sessions);
                    watchers.push((req, deadline));
                    continue;
                }
                if is_session {
                    let busy = json!({"error":{"code":"unavailable","message":"demasiadas esperas de sesiones; reintenta","retry_after_ms":SESSION_RETRY_AFTER.as_millis() as u64}});
                    let _ = req.reply.send(json!({"version":PROTOCOL,"result":busy}));
                    continue;
                }
            }
            let result = if req.method == "status" {
                let busy = sessions.active_turns() + runtime.running_count();
                let (persist_failures, degraded, rss) = sessions.health();
                let failures = runtime_gate.failures().max(sessions_gate.failures()).max(persist_failures);
                Ok(json!({"instance":instance,"protocol":PROTOCOL,"pid":std::process::id(),"features":FEATURES,"draining":drain.is_some(),"drain_busy":busy,"start_cause":start_cause,"interrupted_on_start":interrupted_on_start,
                    "health":{"safe_mode":safe,"degraded":degraded,"consecutive_failures":failures,"persistent_failure":failures >= PERSISTENT_FAILURES,"rss_bytes":rss}}))
            } else if req.method == "drain" {
                start_drain(&req.params, &mut drain, &mut sessions, &mut runtime)
            } else if req.method == "stop" {
                stop = true;
                Ok(json!({"stopping":true}))
            } else if matches!(req.method.as_str(), "settings_get" | "settings_preview" | "settings_save") {
                crate::desktop_settings::dispatch(&req.method, &req.params)
            } else if matches!(req.method.as_str(), "projects_get" | "projects_add" | "projects_rename" | "projects_remove") {
                crate::desktop_projects::dispatch(&req.method, &req.params)
            } else if matches!(req.method.as_str(), "permissions_get" | "permissions_update") {
                crate::permission_rules::dispatch(&req.method, &req.params)
            } else if SESSION_METHODS.contains(&req.method.as_str()) {
                Ok(sessions_reply(&mut sessions, &req))
            } else if service_library::METHODS.contains(&req.method.as_str()) {
                Ok(library.dispatch(&req.method, &req.params, sessions.usage()))
            } else {
                dispatch(&mut store, &mut runtime, &req.method, &req.params)
            };
            let response = match result {
                Ok(result) => json!({"version":PROTOCOL,"result":result}),
                Err(error) => json!({"version":PROTOCOL,"error":error}),
            };
            let _ = req.reply.send(response);
        }
        if let Some(active) = drain.as_ref().filter(|_| !stop) {
            let busy = sessions.active_turns() + runtime.running_count();
            if active.finished(busy, Instant::now()) {
                graceful_exit = mark_graceful_exit(&dir);
                stop = true;
                shutdown = ShutdownKind::Drained;
            }
        }
        if !stop {
            let now = Instant::now();
            if runtime_gate.ready(now) {
                match tick_missions(&mut runtime, &mut store, &mut sessions, &mut published) {
                    Ok(()) => runtime_gate.succeeded(),
                    Err(error) => runtime_gate.failed(now, "runtime_tick", error),
                }
            }
            if sessions_gate.ready(now) {
                match sessions.tick() {
                    Ok(()) => sessions_gate.succeeded(),
                    Err(error) => sessions_gate.failed(now, "sessions_tick", error),
                }
            }
            library.tick();
        }
        let mut remaining = Vec::new();
        for (req, deadline) in watchers.drain(..) {
            if stop || Instant::now() >= deadline || !parkable(&req, &store, &runtime, &sessions) {
                let result = if req.method == "sessions_watch" {
                    Ok(sessions_reply(&mut sessions, &req))
                } else {
                    dispatch(&mut store, &mut runtime, &req.method, &req.params)
                };
                let response = match result {
                    Ok(result) => json!({"version":PROTOCOL,"result":result}),
                    Err(error) => json!({"version":PROTOCOL,"error":error}),
                };
                let _ = req.reply.send(response);
            } else {
                remaining.push((req, deadline));
            }
        }
        watchers = remaining;
        if !stop {
            woken = rx.recv_timeout(TICK).ok();
        }
    }
    crate::lifecycle::log(None, "service_stop", format_args!("kind={shutdown:?}"));
    match shutdown {
        ShutdownKind::Drained => sessions.mark_resume_on_start(),
        ShutdownKind::Signal => sessions.close_orderly(EndReason::ServiceShutdown, true),
        ShutdownKind::Stop => sessions.close_orderly(EndReason::ServiceShutdown, false),
    }.map_err(|e| e.to_string())?;
    recover_missions(&mut store, graceful_exit)?;
    drop(runtime);
    drop(sessions);
    closing.store(true, Ordering::SeqCst);
    let _ = ipc::connect(&socket);
    let _ = acceptor.join();
    Listener::cleanup(&socket).map_err(|e| e.to_string())?;
    service_force::remove_pidfile(&dir);
    drop(lock);
    Ok(())
}

/// Cómo termina el bucle del servicio; decide el motivo con el que quedan las sesiones vivas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ShutdownKind {
    /// Petición `stop` explícita: las sesiones no se reanudan solas.
    Stop,
    /// SIGTERM o SIGHUP (reinicio de la máquina, del gestor de servicios o cierre de la terminal).
    Signal,
    /// Reinicio gracioso (`drain`) completado.
    Drained,
}

/// Deja la constancia de cierre ordenado que consume el siguiente arranque para las misiones.
///
/// @returns `true` si quedó escrita; si no, las misiones se pausarán como tras una caída.
fn mark_graceful_exit(dir: &std::path::Path) -> bool {
    match service_restart::mark_graceful(dir) {
        Ok(()) => true,
        Err(error) => {
            eprintln!("no se pudo marcar el reinicio ordenado; las misiones quedarán en pausa: {error}");
            false
        }
    }
}

/// Por qué arrancó este servicio: tras un reinicio gracioso, tras una caída (había sesiones vivas sin
/// constancia de cierre) o desde cero.
///
/// @param graceful el servicio anterior dejó la constancia de cierre ordenado.
/// @param interrupted_on_start sesiones que `Sessions::open` encontró vivas en disco sin cierre ordenado.
fn start_cause(graceful: bool, interrupted_on_start: u32) -> &'static str {
    if graceful { "graceful_restart" } else if interrupted_on_start > 0 { "after_crash" } else { "fresh" }
}

/// Concilia las misiones al arrancar y al cerrar.
///
/// Tras un cierre ordenado (`graceful`, por drenaje) solo se pausan las misiones con tareas cortadas;
/// el resto sigue sola. Tras un crash o `service stop` se pausan todas las no terminadas.
///
/// @throws si falla el guardado.
fn recover_missions(store: &mut Store, graceful: bool) -> Result<()> {
    if graceful { store.recover_graceful() } else { store.recover() }
}

/// Método `drain`: entra en modo drenaje (o acorta el plazo si ya lo estaba).
///
/// Las sesiones encolan lo nuevo sin entregarlo y las misiones dejan de despachar; el bucle cierra el
/// servicio cuando no queda trabajo en curso o vence el plazo. La sesión indicada en `caller_session`
/// (la del agente que lanzó el reinicio) no cuenta para la espera.
///
/// @param params `timeout_s` opcional (por defecto 60) y `caller_session` opcional.
/// @returns `{draining, busy, timeout_s}` con los turnos activos y el plazo restante.
/// @throws si `timeout_s` es inválido.
fn start_drain(params: &Value, drain: &mut Option<service_restart::Drain>, sessions: &mut Sessions, runtime: &mut Runtime) -> Result<Value> {
    let timeout = service_restart::drain_timeout(params)?;
    let now = Instant::now();
    match drain {
        Some(active) => active.shorten(now, timeout),
        None => {
            sessions.begin_drain(service_restart::drain_caller(params).map(agent_team_protocol::SessionId));
            runtime.begin_drain();
            *drain = Some(service_restart::Drain::start(now, timeout));
        }
    }
    let busy = sessions.active_turns() + runtime.running_count();
    let remaining = drain.as_ref().map_or(0, |d| d.remaining(now).as_secs());
    Ok(json!({"draining":true,"busy":busy,"timeout_s":remaining}))
}

/// Avanza el motor de misiones y publica los equipos si cambiaron.
///
/// @throws si falla el guardado del almacén o la publicación; el bucle lo registra y reintenta.
fn tick_missions(runtime: &mut Runtime, store: &mut Store, sessions: &mut Sessions, published: &mut Option<u64>) -> Result<()> {
    runtime.tick(store)?;
    if *published != Some(store.data.revision) {
        publish_teams(store, sessions)?;
        *published = Some(store.data.revision);
    }
    Ok(())
}

/// Una espera (`mission_watch` o `mission_board`) que ya vio el estado actual y puede aparcarse.
fn up_to_date(req: &Request, store: &Store, runtime: &Runtime) -> bool {
    let seen = |key: &str, now: u64| req.params[key].as_u64().is_some_and(|r| r >= now);
    match req.method.as_str() {
        "mission_watch" => seen("revision", store.data.revision),
        "mission_board" => seen("revision", store.data.revision) && seen("activity", runtime.activity_seq),
        _ => false,
    }
}

/// Una espera de misiones o un `sessions_watch` con `wait_ms` que no tiene nada nuevo que entregar.
fn parkable(req: &Request, store: &Store, runtime: &Runtime, sessions: &Sessions) -> bool {
    match req.method.as_str() {
        "sessions_watch" => sessions.watch_parkable(&req.params).is_some(),
        _ => up_to_date(req, store, runtime),
    }
}

/// Tiempo máximo que una petición aparcada espera antes de responder sin novedades.
fn park_limit(req: &Request, sessions: &Sessions) -> Duration {
    match req.method.as_str() {
        "sessions_watch" => sessions.watch_parkable(&req.params).unwrap_or_default(),
        _ => MISSION_WAIT,
    }
}

/// Entrega a las sesiones los equipos de las misiones abiertas para su panel `team`.
fn publish_teams(store: &Store, sessions: &mut Sessions) -> Result<()> {
    let views = store.data.missions.values().filter_map(crate::panel_items::TeamView::of_mission).collect();
    sessions.set_team_views(views).map_err(|e| e.to_string())
}

/// Atiende una petición de sesiones y la envuelve como `{ok}` o `{error}`.
fn sessions_reply(sessions: &mut Sessions, req: &Request) -> Value {
    match sessions.dispatch(&req.method, &req.params) {
        Ok(value) => json!({"ok":value}),
        Err(error) => json!({"error":error}),
    }
}

/// Mensajes por tarea que viajan en el tablero; la TUI muestra los últimos.
const BOARD_MESSAGES: usize = 4;
/// Caracteres del último artefacto de cada tarea que viajan en el tablero.
const BOARD_ARTIFACT_CHARS: usize = 2000;

/// Tablero de la TUI: resumen de todas las misiones y, si se pide, una completa con su actividad en vivo.
///
/// Si el cliente ya tiene la revisión de la misión (`mission_revision`), no la reenvía y marca
/// `mission_unchanged`; pendientes, procesos y actividad viajan siempre porque cambian sin revisión.
fn board(store: &Store, runtime: &Runtime, p: &Value) -> Value {
    let overview: Vec<Value> = store.data.missions.values().map(Mission::overview).collect();
    let open = p["mission_id"].as_str().and_then(|mid| store.data.missions.get(mid));
    let mut out = json!({"revision": store.data.revision, "activity": runtime.activity_seq, "overview": overview, "features": FEATURES});
    if let Some(m) = open {
        if p["mission_revision"].as_u64() == Some(m.revision) {
            out["mission_unchanged"] = json!(true);
        } else {
            out["mission"] = board_mission(m);
        }
        out["pending"] = json!(runtime.pending(&m.id));
        out["active"] = json!(runtime.active_tasks(&m.id));
        out["live"] = runtime.live(&m.id);
    }
    out
}

/// Misión aligerada para la TUI: últimos mensajes por tarea y solo el último artefacto con texto (recortado).
fn board_mission(m: &Mission) -> Value {
    let mut light = m.clone();
    for task in &mut light.tasks {
        let extra = task.messages.len().saturating_sub(BOARD_MESSAGES);
        task.messages.drain(..extra);
        let last = task.artifacts.len().saturating_sub(1);
        for (i, artifact) in task.artifacts.iter_mut().enumerate() {
            if i < last {
                artifact.parts.clear();
                continue;
            }
            for part in &mut artifact.parts {
                if let Part::Text { text } = part {
                    *text = text.chars().take(BOARD_ARTIFACT_CHARS).collect();
                }
            }
        }
    }
    let mut out = json!(light);
    for (task, wire) in m.tasks.iter().zip(out["tasks"].as_array_mut().into_iter().flatten()) {
        wire["blocked_by"] = task_blocker(m, task);
    }
    out
}

/// Qué impide arrancar a una tarea en cola y necesita a la persona (`null` si nada): una dependencia
/// detenida (`kind:"dependency"`) o una tarea de escritura sin conciliar en su carpeta (`kind:"folder"`).
fn task_blocker(m: &Mission, task: &Task) -> Value {
    use crate::missions_view::derive::{self, Blocker};
    let Some(blocker) = derive::blocked_by(m, task) else { return Value::Null };
    let other = blocker.task();
    let kind = match blocker { Blocker::Dependency(_) => "dependency", Blocker::Folder(_) => "folder" };
    json!({
        "kind": kind, "task_id": other.id, "member_id": other.member_id,
        "label": derive::task_label(other, 60), "state": derive::task_state_label(m, other),
        "folder": crate::mission_runtime::folder(m, other),
    })
}

fn import_teams(store: &mut Store) -> Result<()> {
    if !store.data.teams.is_empty() {
        return Ok(());
    }
    let Some(dir) = crate::store::state_dir() else {
        return Ok(());
    };
    let old = crate::team::Teams::load(&dir).map_err(|e| e.to_string())?;
    let cfg = crate::config::Config::load(None)?;
    store.transaction(|db| {
        for team in old.teams {
            let mut members = Vec::new();
            for m in team.members {
                let kind = m.kind();
                let model = cfg.agent(kind).model;
                members.push(Member {
                    id: id()?,
                    label: m.label,
                    path: m.path,
                    agent: Agent {
                        backend: kind.as_str().into(),
                        model,
                    },
                });
            }
            db.teams.insert(
                team.id.clone(),
                Team {
                    id: team.id,
                    name: team.name,
                    members,
                },
            );
        }
        Ok(())
    })
}

fn string<'a>(p: &'a Value, key: &str) -> Result<&'a str> {
    p[key]
        .as_str()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("falta {key}"))
}

/// API de dominio común a CLI, TUI y MCP; las aprobaciones se reservan al cliente humano.
fn dispatch(store: &mut Store, runtime: &mut Runtime, method: &str, p: &Value) -> Result<Value> {
    match method {
        "team_list" => Ok(json!(store.data.teams.values().collect::<Vec<_>>())),
        "team_put" => {
            let mut team: Team = serde_json::from_value(p["team"].clone()).map_err(|e| e.to_string())?;
            team.validate()?;
            store.transaction(|db| { db.teams.insert(team.id.clone(), team.clone()); Ok(json!(team)) })
        }
        "mission_start" => {
            let request_id = string(p, "request_id")?;
            if let Some(mid) = store.data.requests.get(request_id) {
                let prior = &store.data.missions[mid];
                if p["team_id"] != prior.team.id || p["objective"] != prior.objective || p["coordinator"] != json!(prior.coordinator) { return Err("request_id ya utilizado para otra petición".into()); }
                return Ok(json!({"mission_id":mid}));
            }
            let mut team = store.data.teams.get(string(p, "team_id")?).ok_or("equipo desconocido")?.clone();
            team.validate()?;
            let coordinator = serde_json::from_value(p["coordinator"].clone()).map_err(|e| e.to_string())?;
            let mission = crate::mission_flow::create(team, coordinator, string(p, "objective")?.into())?;
            let mid = mission.id.clone();
            store.transaction(|db| { db.requests.insert(request_id.into(), mid.clone()); db.missions.insert(mid.clone(), mission); Ok(json!({"mission_id":mid})) })
        }
        "mission_list" => Ok(json!(store.data.missions.values().map(|m| json!({"id":m.id,"team":m.team.name,"objective":m.objective,"stage":m.stage,"paused":m.paused,"canceled":m.canceled,"version":m.version})).collect::<Vec<_>>())),
        "mission_board" => Ok(board(store, runtime, p)),
        "mission_get" => {
            let mid = string(p, "mission_id")?;
            let mission = store.data.missions.get(mid).ok_or("misión desconocida")?;
            Ok(json!({"mission":mission,"pending":runtime.pending(mid),"revision":store.data.revision}))
        }
        "mission_watch" => {
            let m = store.data.missions.get(string(p, "mission_id")?).ok_or("misión desconocida")?;
            Ok(json!({"revision":store.data.revision,"mission_id":m.id,"stage":m.stage,"paused":m.paused,"tasks":m.tasks.iter().map(|t|json!({"id":t.id,"status":t.status,"artifacts":t.artifacts.iter().map(|a|&a.id).collect::<Vec<_>>()})).collect::<Vec<_>>()}))
        }
        "mission_artifact" => {
            let mission = store.data.missions.get(string(p, "mission_id")?).ok_or("misión desconocida")?;
            let artifact = mission.tasks.iter().flat_map(|t| &t.artifacts).find(|a| Some(a.id.as_str()) == p["artifact_id"].as_str()).ok_or("artefacto desconocido")?;
            Ok(json!(artifact))
        }
        "mission_answer" => {
            let reason = p["reason"].as_str().filter(|r| !r.trim().is_empty());
            runtime.answer(store, string(p, "mission_id")?, string(p, "task_id")?, string(p, "request_id")?, (p["allow"] == true, reason), p["answer"].clone())?;
            Ok(json!({"answered":true}))
        }
        _ => mutate_mission(store, runtime, method, p),
    }
}

/// Órdenes que cambian una misión: parsea, valida con `mission_actions` y aplica en una transacción.
fn mutate_mission(
    store: &mut Store,
    runtime: &mut Runtime,
    method: &str,
    p: &Value,
) -> Result<Value> {
    let mid = string(p, "mission_id")?;
    if !store.data.missions.contains_key(mid) {
        return Err("misión desconocida".into());
    }
    let busy = runtime.active(mid);
    let task_active = p["task_id"].as_str().is_some_and(|t| runtime.task_active(t));
    let result = store.transaction(|db| {
        let mission = db.missions.get_mut(mid).ok_or("misión desconocida")?;
        apply(mission, method, p, busy, task_active)?;
        Ok(json!({"mission_id":mid,"stage":mission.stage,"paused":mission.paused}))
    })?;
    if method == "mission_cancel" {
        runtime.interrupt(mid);
    }
    Ok(result)
}

/// Rechaza una orden si llegó por MCP (`origin=mcp`).
fn human_only(p: &Value, why: &str) -> Result<()> {
    if p["origin"] == "mcp" {
        return Err(why.into());
    }
    Ok(())
}

/// Aplica una orden validada a la misión. Pausar y reanudar son idempotentes.
///
/// @param busy si la misión tiene turnos en marcha.
/// @param task_active si la tarea indicada en `p` tiene proceso en marcha.
/// @throws el motivo de `mission_actions` si la orden no está disponible.
fn apply(mission: &mut Mission, method: &str, p: &Value, busy: bool, task_active: bool) -> Result<()> {
    use crate::mission_actions::{Action, mission_action};
    match method {
        "mission_approve" => {
            mission_action(mission, Action::Approve, busy).check()?;
            mission.approve(p["version"].as_u64().ok_or("falta versión")?, string(p, "fingerprint")?)
        }
        "mission_pause" if mission.paused => Ok(()),
        "mission_pause" => mission_action(mission, Action::Pause, busy).check().map(|()| mission.paused = true),
        "mission_resume" if !mission.paused && !mission.canceled => Ok(()),
        "mission_resume" => mission_action(mission, Action::Resume, busy).check().map(|()| mission.paused = false),
        "mission_cancel" => mission_action(mission, Action::Cancel, busy).check().map(|()| crate::mission_flow::cancel(mission)),
        "mission_message" => {
            mission_action(mission, Action::Message, busy).check()?;
            crate::mission_flow::revise(mission, string(p, "text")?)
        }
        "mission_accept" => {
            human_only(p, "el cierre del informe lo confirma una persona")?;
            mission_action(mission, Action::AcceptReview, busy).check()?;
            crate::mission_flow::accept_review(mission)
        }
        "mission_followup" => {
            human_only(p, "la indicación al coordinador la envía una persona")?;
            mission_action(mission, Action::Followup, busy).check()?;
            crate::mission_flow::followup(mission, string(p, "text")?)
        }
        "mission_retry" => retry(mission, p, task_active),
        "mission_resolve" => resolve(mission, p, task_active),
        _ => Err(format!("operación desconocida: {method}")),
    }
}

/// Tarea indicada en `task_id` dentro de la misión.
fn task_of<'a>(mission: &'a Mission, p: &Value) -> Result<&'a Task> {
    let tid = string(p, "task_id")?;
    mission.tasks.iter().find(|t| t.id == tid).ok_or_else(|| "tarea desconocida".into())
}

/// Reintento tras conciliar. Por MCP no se reintentan escrituras sin conciliar: lo decide una persona.
fn retry(mission: &mut Mission, p: &Value, task_active: bool) -> Result<()> {
    use crate::mission_actions::{Action, task_action};
    let task = task_of(mission, p)?;
    task_action(mission, task, Action::Retry, task_active).check()?;
    if p["reconciled"] != true {
        return Err("confirma reconciled=true tras revisar efectos y artefactos".into());
    }
    if p["origin"] == "mcp" && task.stage == Stage::Executing && task.needs_reconcile() {
        return Err("esta tarea pudo escribir en la carpeta: el reintento requiere confirmación humana (tecla t en la TUI o `mission retry`)".into());
    }
    let agent = match p.get("agent").filter(|v| !v.is_null()) {
        Some(value) => Some(serde_json::from_value::<Agent>(value.clone()).map_err(|e| e.to_string())?),
        None => None,
    };
    let opts = crate::mission_flow::RetryOpts {
        text: p["text"].as_str().map(str::to_string),
        fresh: p["fresh"] == true,
        agent,
    };
    let tid = task.id.clone();
    crate::mission_flow::retry_task(mission, &tid, opts)
}

/// Cierre manual de una tarea, solo para personas: exige `confirm` igual al id de la tarea.
fn resolve(mission: &mut Mission, p: &Value, task_active: bool) -> Result<()> {
    use crate::mission_actions::{Action, task_action};
    let task = task_of(mission, p)?;
    let (outcome, action) = match p["outcome"].as_str() {
        Some("completed") => (Outcome::Completed, Action::Resolve),
        Some("skipped") => (Outcome::Skipped, Action::Skip),
        _ => return Err("outcome debe ser completed o skipped".into()),
    };
    task_action(mission, task, action, task_active).check()?;
    if p["origin"] == "mcp" || p["confirm"] != task.id.as_str() {
        return Err("el cierre manual lo confirma una persona (confirm = id de la tarea)".into());
    }
    let tid = task.id.clone();
    crate::mission_flow::resolve_task(mission, &tid, outcome, string(p, "summary")?)
}

/// Puerta MCP: ningún agente administrado puede iniciar misiones, aprobar ni modificar el trabajo.
pub fn mcp_call(method: &str, params: Value) -> Result<Value> {
    if !MCP_OPERATIONS.contains(&method) {
        return Err("operación no disponible para agentes".into());
    }
    if let Ok(mid) = std::env::var("AGENT_TEAM_MANAGED_MISSION")
        && (!["mission_get", "mission_watch", "mission_artifact"].contains(&method)
            || params["mission_id"] != mid)
    {
        return Err("sesión administrada: solo lectura de su misión".into());
    }
    ensure()?;
    let mut params = params;
    if let Some(obj) = params.as_object_mut() {
        obj.insert("origin".into(), json!("mcp"));
    }
    let mut value = call(method, params)?;
    if method == "mission_get" {
        if let Some(mission) = value["mission"].as_object_mut() {
            mission.remove("messages");
            mission.remove("events");
        }
        if let Some(tasks) = value["mission"]["tasks"].as_array_mut() {
            for task in tasks {
                if let Some(obj) = task.as_object_mut() {
                    obj.remove("messages");
                }
                for artifact in task["artifacts"].as_array_mut().into_iter().flatten() {
                    if let Some(obj) = artifact.as_object_mut() {
                        obj.remove("parts");
                    }
                }
            }
        }
    }
    Ok(value)
}

/// Interacción humana local: no lee confirmaciones de stdin redirigido ni de sesiones administradas.
pub fn confirm(prompt: &str, expected: &str) -> Result<()> {
    if std::env::var_os("AGENT_TEAM_MANAGED_MISSION").is_some() {
        return Err("un agente de misión no puede aprobar".into());
    }
    let mut tty = OpenOptions::new()
        .read(true)
        .write(true)
        .open("/dev/tty")
        .map_err(|_| "se necesita un terminal interactivo")?;
    if !tty.is_terminal() {
        return Err("se necesita un terminal interactivo".into());
    }
    writeln!(tty, "{prompt}\nEscribe {expected} para confirmar:").map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new(&tty)
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    if line.trim() != expected {
        return Err("confirmación cancelada".into());
    }
    Ok(())
}

pub fn run_cli(args: &[String]) -> ExitCode {
    let result = cli(args);
    match result {
        Ok(value) => {
            println!("{value}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

fn cli(args: &[String]) -> Result<Value> {
    let verb = args.get(1).map(String::as_str).unwrap_or("status");
    if args.first().is_some_and(|s| s == "service") {
        return match verb {
            "run" => serve(safe_requested(args)).map(|()| json!({"stopped":true})),
            "start" => {
                ensure()?;
                call("status", json!({}))
            }
            "status" | "stop" => call(verb, json!({})),
            "restart" => service_restart::restart_cli(args),
            _ => Err("uso: service start|status|stop|restart --graceful|--force [--timeout S]|run [--safe]".into()),
        };
    }
    ensure()?;
    let arg = |i: usize| {
        args.get(i)
            .map(String::as_str)
            .ok_or_else(|| format!("falta argumento {i}"))
    };
    match verb {
        "list" => call("mission_list", json!({})),
        "teams" => call("team_list", json!({})),
        "team-put" => {
            let bytes = fs::read(arg(2)?).map_err(|e| e.to_string())?;
            let team: Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
            call("team_put", json!({"team":team}))
        }
        "start" => call("mission_start", json!({"request_id":id()?,"team_id":arg(2)?,"coordinator":{"backend":arg(3)?,"model":arg(4)?},"objective":args.get(5..).ok_or("falta objetivo")?.join(" ")})),
        "get" => call("mission_get", json!({"mission_id":arg(2)?})),
        "approve" => {
            let value = call("mission_get", json!({"mission_id":arg(2)?}))?;
            let m = &value["mission"];
            let code = m["fingerprint"].as_str().ok_or("no hay plan")?;
            confirm(&format!("Plan v{}:\n{}\nTareas:\n{}",m["version"],m["plan"].as_str().unwrap_or(""),m["tasks"]), code)?;
            call("mission_approve", json!({"mission_id":arg(2)?,"version":m["version"],"fingerprint":code}))
        }
        "pause" | "resume" | "cancel" => call(&format!("mission_{verb}"), json!({"mission_id":arg(2)?})),
        "accept" => call("mission_accept", json!({"mission_id":arg(2)?})),
        "followup" => call("mission_followup", json!({"mission_id":arg(2)?,"text":args.get(3..).ok_or("falta indicación")?.join(" ")})),
        "revise" => call("mission_message", json!({"mission_id":arg(2)?,"text":args.get(3..).ok_or("falta revisión")?.join(" ")})),
        "retry" => {
            confirm("¿Revisaste los efectos del intento anterior y es seguro reintentar?", "reintentar")?;
            let text = args.get(4..).filter(|a| !a.is_empty()).map(|a| a.join(" "));
            let result = call("mission_retry", json!({"mission_id":arg(2)?,"task_id":arg(3)?,"reconciled":true,"text":text}))?;
            if result["paused"] == true {
                return call("mission_resume", json!({"mission_id":arg(2)?}));
            }
            Ok(result)
        }
        "resolve" => {
            let outcome = arg(4)?;
            let summary = args.get(5..).filter(|a| !a.is_empty()).ok_or("falta resumen")?.join(" ");
            confirm(&format!("Cerrar a mano la tarea {} como {outcome}: {summary}", arg(3)?), arg(3)?)?;
            call("mission_resolve", json!({"mission_id":arg(2)?,"task_id":arg(3)?,"outcome":outcome,"summary":summary,"confirm":arg(3)?}))
        }
        "answer" => {
            let value = call("mission_get", json!({"mission_id":arg(2)?}))?;
            let pending = value["pending"].as_array().and_then(|a| a.iter().find(|p| p["task_id"] == arg(3).unwrap_or(""))).ok_or("no hay solicitud vigente")?;
            let answer: Value = serde_json::from_str(arg(4)?).map_err(|e| e.to_string())?;
            confirm(&format!("Solicitud: {pending}\nRespuesta: {answer}"), "responder")?;
            call("mission_answer", json!({"mission_id":arg(2)?,"task_id":arg(3)?,"request_id":pending["request_id"],"allow":answer["allow"],"answer":answer}))
        }
        _ => Err("uso: mission teams|team-put ARCHIVO|start EQUIPO PROVEEDOR MODELO OBJETIVO|list|get ID|approve ID|pause ID|resume ID|cancel ID|accept ID|followup ID TEXTO|revise ID TEXTO|retry ID TAREA [INDICACIONES]|resolve ID TAREA completed|skipped RESUMEN|answer ID TAREA JSON".into()),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use crate::config::Config;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn the_service_never_inherits_the_restart_marker_nor_a_session_id() {
        let command = service_command(PathBuf::from("/bin/true"), std::path::Path::new("/tmp/svc"), std::path::Path::new("/tmp"));
        let removed = |key: &str| command.get_envs().any(|(k, v)| k == key && v.is_none());
        assert!(removed(crate::host::ENV_RESTART_CHILD), "una CLI lanzada por un agente no debe creerse el hijo del reinicio");
        assert!(removed(crate::host::ENV_SESSION_ID));
        assert!(command.get_envs().any(|(k, v)| k == "AGENT_TEAM_SERVICE_DIR" && v == Some(std::ffi::OsStr::new("/tmp/svc"))));
    }

    #[test]
    fn start_cause_distinguishes_a_graceful_restart_a_crash_and_a_fresh_start() {
        assert_eq!(start_cause(true, 0), "graceful_restart");
        assert_eq!(start_cause(true, 2), "graceful_restart", "la constancia de cierre ordenado manda");
        assert_eq!(start_cause(false, 2), "after_crash");
        assert_eq!(start_cause(false, 0), "fresh");
    }

    #[test]
    fn a_response_over_the_cap_becomes_a_typed_too_large_error() {
        let big = json!({"version":PROTOCOL,"result":{"ok":"x".repeat(200)}});
        assert_eq!(cap_response("sessions_watch", big.clone(), 10_000), big.to_string(), "bajo el tope pasa tal cual");
        let capped: Value = serde_json::from_str(&cap_response("sessions_watch", big.clone(), 100)).unwrap();
        assert_eq!(capped["result"]["error"]["code"], "too_large");
        assert!(capped["result"].get("ok").is_none());
        let textual: Value = serde_json::from_str(&cap_response("mission_get", big, 100)).unwrap();
        assert!(textual["error"].as_str().unwrap().contains("demasiado grande"));
    }

    #[test]
    fn the_service_log_rotates_to_dot_one_only_past_the_limit() {
        let dir = std::env::temp_dir().join(format!("service-log-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let log = dir.join("service.log");
        fs::write(&log, "0123456789").unwrap();
        rotate_log(&log, 10);
        assert!(log.exists(), "en el límite no rota");
        fs::write(&log, "0123456789x").unwrap();
        rotate_log(&log, 10);
        assert!(!log.exists());
        assert_eq!(fs::read_to_string(dir.join("service.log.1")).unwrap(), "0123456789x");
        fs::remove_dir_all(dir).unwrap();
    }

    struct Fixture {
        dir: PathBuf,
        store: Store,
        runtime: Runtime,
    }
    impl Fixture {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("mission-core-{}", id().unwrap()));
            fs::create_dir_all(&dir).unwrap();
            let fake = dir.join("agent");
            fs::write(&fake, include_str!("../tests/fixtures/mission-agent.py")).unwrap();
            fs::set_permissions(&fake, fs::Permissions::from_mode(0o700)).unwrap();
            let cfg = Config::parse(&format!(
                "[claude]\nbin={fake:?}\n[codex]\nbin={fake:?}\n[cursor]\nbin={fake:?}\n"
            ))
            .unwrap();
            let mut fixture = Self {
                store: Store::open(&dir.join("state")).unwrap(),
                runtime: Runtime::new(cfg),
                dir,
            };
            let mut members = vec![];
            for (id, backend) in [("a", "claude"), ("b", "codex"), ("c", "cursor")] {
                let path = fixture.dir.join(id);
                fs::create_dir(&path).unwrap();
                members.push(json!({"id":id,"label":id,"path":path,"agent":{"backend":backend,"model":"test"}}));
            }
            fixture
                .call(
                    "team_put",
                    json!({"team":{"id":"test","name":"Test","members":members}}),
                )
                .unwrap();
            fixture
        }
        fn call(&mut self, method: &str, params: Value) -> Result<Value> {
            dispatch(&mut self.store, &mut self.runtime, method, &params)
        }
        fn wait(&mut self, mid: &str, stage: Stage) {
            let deadline = Instant::now() + Duration::from_secs(15);
            while Instant::now() < deadline {
                self.runtime.tick(&mut self.store).unwrap();
                let mission = &self.store.data.missions[mid];
                if mission.stage == stage {
                    return;
                }
                assert!(!mission.paused, "{:?}", mission.report);
                assert!(
                    !mission
                        .tasks
                        .iter()
                        .any(|t| t.status.state == State::Failed),
                    "{:?}",
                    mission.tasks
                );
                std::thread::sleep(Duration::from_millis(10));
            }
            panic!("timeout {stage:?}: {:?}", self.store.data.missions[mid]);
        }
        /// Misión aprobada y en ejecución.
        fn executing(&mut self, request: &str) -> String {
            let started = self.call("mission_start", json!({"request_id":request,"team_id":"test","coordinator":{"backend":"codex","model":"test"},"objective":"integrar"})).unwrap();
            let mid = started["mission_id"].as_str().unwrap().to_string();
            self.wait(&mid, Stage::Approval);
            let m = &self.store.data.missions[&mid];
            let approval = json!({"mission_id":mid,"version":m.version,"fingerprint":m.fingerprint});
            self.call("mission_approve", approval).unwrap();
            mid
        }
        /// Avanza el servicio hasta que se cumpla `done` (o falla a los 10 s).
        fn tick_until(&mut self, mid: &str, done: impl Fn(&Mission) -> bool) {
            let deadline = Instant::now() + Duration::from_secs(10);
            while Instant::now() < deadline {
                self.runtime.tick(&mut self.store).unwrap();
                if done(&self.store.data.missions[mid]) && !self.runtime.active(mid) {
                    return;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            panic!("timeout: {:?}", self.store.data.missions[mid]);
        }
        /// Tarea de ejecución del miembro indicado.
        fn member_task(&self, mid: &str, member: &str) -> Task {
            self.store.data.missions[mid].tasks.iter().find(|t| t.stage == Stage::Executing && t.member_id == member).unwrap().clone()
        }
        /// Inserta una misión ya construida (para órdenes de revisión sin simular todo el runtime).
        fn plant(&mut self, mission: Mission) -> String {
            let mid = mission.id.clone();
            self.store
                .transaction(|db| {
                    db.missions.insert(mid.clone(), mission);
                    Ok(())
                })
                .unwrap();
            mid
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            for mid in self.store.data.missions.keys() {
                self.runtime.interrupt(mid);
            }
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn three_coordinators_drive_mixed_providers_with_human_gate() {
        let mut f = Fixture::new();
        for backend in ["claude", "codex", "cursor"] {
            for member in ["a", "b", "c"] {
                let _ = fs::remove_file(f.dir.join(member).join("result.txt"));
            }
            let params = json!({"request_id":backend,"team_id":"test","coordinator":{"backend":backend,"model":"test"},"objective":"integrar"});
            let started = f.call("mission_start", params.clone()).unwrap();
            assert_eq!(f.call("mission_start", params.clone()).unwrap(), started);
            let mut different = params.clone();
            different["objective"] = json!("otra petición");
            assert!(f.call("mission_start", different).is_err());
            let mid = started["mission_id"].as_str().unwrap();
            f.wait(mid, Stage::Approval);
            for member in ["a", "b", "c"] {
                assert!(!f.dir.join(member).join("result.txt").exists());
            }
            let m = &f.store.data.missions[mid];
            let approval =
                json!({"mission_id":mid,"version":m.version,"fingerprint":m.fingerprint});
            let mut stale = approval.clone();
            stale["version"] = json!(999);
            assert!(f.call("mission_approve", stale).is_err());
            f.call("mission_approve", approval).unwrap();
            f.wait(mid, Stage::Done);
            for member in ["a", "b", "c"] {
                assert_eq!(
                    fs::read_to_string(f.dir.join(member).join("result.txt")).unwrap(),
                    "implementado y probado\n"
                );
            }
            let m = &f.store.data.missions[mid];
            assert!(m.report.as_ref().is_some_and(|r| r.contains("comprobados")));
            for member in ["a", "b", "c"] {
                let sessions: std::collections::BTreeSet<_> = m
                    .tasks
                    .iter()
                    .filter(|t| t.member_id == member)
                    .map(|t| &t.session_id)
                    .collect();
                assert_eq!(
                    sessions.len(),
                    1,
                    "identidad de sesión estable para {member}"
                );
            }
            let board = f.call("mission_board", json!({"mission_id": mid})).unwrap();
            assert!(board["overview"].as_array().unwrap().iter().any(|r| r["id"] == mid && r["attention"] == "done" && r["done"] == r["total"]));
            assert_eq!(board["mission"]["id"], mid);
            assert!(board["pending"].as_array().is_some_and(Vec::is_empty) && board["active"].as_array().is_some_and(Vec::is_empty));
            let m = &f.store.data.missions[mid];
            let stages: Vec<Stage> = m.stage_log.iter().map(|s| s.stage.clone()).collect();
            assert_eq!(stages, Stage::ALL.to_vec(), "{backend}: todas las etapas con su hora");
            assert!(m.tasks.iter().all(|t| t.started_at.is_some() && t.finished_at.is_some() && t.turns >= 1), "{backend}: horas y turnos por tarea");
            let rev = board["revision"].as_u64().unwrap();
            let parked = Request { method: "mission_board".into(), params: json!({"revision": rev, "activity": board["activity"]}), reply: mpsc::channel().0 };
            assert!(up_to_date(&parked, &f.store, &f.runtime), "sin cambios el tablero espera");
        }
    }

    #[test]
    fn canceled_mission_cannot_resume_and_bad_team_preserves_state() {
        let mut f = Fixture::new();
        let before = f.store.data.teams["test"].clone();
        let mut bad = json!(before);
        bad["members"][0]["agent"]["backend"] = json!("inventado");
        assert!(f.call("team_put", json!({"team":bad})).is_err());
        assert_eq!(
            f.store.data.teams["test"].members[0].agent.backend,
            "claude"
        );
        let value = f.call("mission_start", json!({"request_id":"cancel","team_id":"test","coordinator":{"backend":"codex","model":"test"},"objective":"x"})).unwrap();
        let mid = &value["mission_id"];
        f.call("mission_cancel", json!({"mission_id":mid})).unwrap();
        assert!(f.call("mission_resume", json!({"mission_id":mid})).is_err());
    }

    #[test]
    fn schemas_never_expose_human_approval_or_permission_answers() {
        assert!(!MCP_OPERATIONS.contains(&"mission_approve"));
        assert!(!MCP_OPERATIONS.contains(&"mission_answer"));
        assert!(!MCP_OPERATIONS.contains(&"mission_accept"));
        assert!(!MCP_OPERATIONS.contains(&"mission_followup"));
        assert!(!MCP_OPERATIONS.contains(&"mission_board"), "el tablero lleva conversaciones y eventos");
        for name in MCP_OPERATIONS {
            assert_eq!(operation_schema(name)["type"], "object");
        }
    }

    #[test]
    fn failed_work_blocks_dependents_but_not_independent_projects_and_can_retry() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("a/fail"), "fallar").unwrap();
        let started = f.call("mission_start", json!({"request_id":"fail","team_id":"test","coordinator":{"backend":"codex","model":"test"},"objective":"integrar"})).unwrap();
        let mid = started["mission_id"].as_str().unwrap();
        f.wait(mid, Stage::Approval);
        let m = &f.store.data.missions[mid];
        let approval = json!({"mission_id":mid,"version":m.version,"fingerprint":m.fingerprint});
        f.call("mission_approve", approval).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline
            && (!f.dir.join("c/result.txt").exists() || f.runtime.active(mid))
        {
            f.runtime.tick(&mut f.store).unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
        assert!(
            f.dir.join("c/result.txt").exists(),
            "el proyecto independiente debe terminar"
        );
        assert!(
            !f.dir.join("b/result.txt").exists(),
            "el dependiente no debe empezar"
        );
        let task = f.store.data.missions[mid]
            .tasks
            .iter()
            .find(|t| t.stage == Stage::Executing && t.member_id == "a")
            .unwrap();
        assert_eq!(task.status.state, State::InputRequired);
        let retry = json!({"mission_id":mid,"task_id":task.id,"reconciled":true});
        fs::remove_file(f.dir.join("a/fail")).unwrap();
        f.call("mission_retry", retry).unwrap();
        f.wait(mid, Stage::Done);
        assert!(f.dir.join("b/result.txt").exists());
    }

    #[test]
    fn provider_permission_waits_for_human_and_rejects_expired_answer() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("a/require-permission"), "pedir").unwrap();
        let started = f.call("mission_start", json!({"request_id":"permission","team_id":"test","coordinator":{"backend":"codex","model":"test"},"objective":"integrar"})).unwrap();
        let mid = started["mission_id"].as_str().unwrap();
        f.wait(mid, Stage::Approval);
        let m = &f.store.data.missions[mid];
        let approval = json!({"mission_id":mid,"version":m.version,"fingerprint":m.fingerprint});
        f.call("mission_approve", approval).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline && f.runtime.pending(mid).is_empty() {
            f.runtime.tick(&mut f.store).unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
        let pending = f.runtime.pending(mid);
        assert_eq!(pending.len(), 1);
        assert!(pending[0]["tool"].as_str().is_some_and(|t| !t.is_empty()), "la tarjeta sabe qué herramienta pide permiso");
        let board = f.call("mission_board", json!({"mission_id": mid})).unwrap();
        assert!(board["overview"].as_array().unwrap().iter().any(|r| r["attention"] == "permission"));
        assert!(f.store.data.missions[mid].events.iter().any(|e| matches!(e.kind, EventKind::Permission { question: false, .. })));
        assert!(!f.dir.join("a/result.txt").exists());
        let answer = json!({"mission_id":mid,"task_id":pending[0]["task_id"],"request_id":pending[0]["request_id"],"allow":true});
        let mut expired = answer.clone();
        expired["request_id"] = json!("antigua");
        assert!(f.call("mission_answer", expired).is_err());
        f.call("mission_answer", answer).unwrap();
        f.wait(mid, Stage::Done);
    }

    #[test]
    fn protocol_rejects_incompatible_version_and_oversized_frames() {
        assert!(
            decode_request(&json!({"version":999,"method":"mission_approve"}).to_string())
                .unwrap_err()
                .contains("incompatible")
        );
        assert!(
            decode_request(&"x".repeat(MAX_REQUEST as usize + 1))
                .unwrap_err()
                .contains("grande")
        );
        assert!(decode_request("{").is_err());
        let (method, params) = decode_request(
            &json!({"version":1,"method":"mission_get","params":{"mission_id":"m"}}).to_string(),
        )
        .unwrap();
        assert_eq!(method, "mission_get");
        assert_eq!(params["mission_id"], "m");
    }

    #[test]
    fn cursor_question_survives_end_of_turn_and_resumes_same_task() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("c/require-question"), "preguntar").unwrap();
        let started = f.call("mission_start", json!({"request_id":"question","team_id":"test","coordinator":{"backend":"codex","model":"test"},"objective":"integrar"})).unwrap();
        let mid = started["mission_id"].as_str().unwrap();
        f.wait(mid, Stage::Approval);
        let m = &f.store.data.missions[mid];
        let approval = json!({"mission_id":mid,"version":m.version,"fingerprint":m.fingerprint});
        f.call("mission_approve", approval).unwrap();
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline && f.runtime.pending(mid).is_empty() {
            f.runtime.tick(&mut f.store).unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
        for _ in 0..10 {
            f.runtime.tick(&mut f.store).unwrap();
            std::thread::sleep(Duration::from_millis(10));
        }
        let pending = f.runtime.pending(mid);
        assert_eq!(
            pending.len(),
            1,
            "la pregunta sigue disponible tras terminar el proceso Cursor"
        );
        assert!(!f.dir.join("c/result.txt").exists());
        let answer = json!({"mission_id":mid,"task_id":pending[0]["task_id"],"request_id":pending[0]["request_id"],"answer":{"answers":{"choice":"respuesta-e2e"}}});
        f.call("mission_answer", answer).unwrap();
        f.wait(mid, Stage::Done);
        assert!(f.dir.join("c/result.txt").exists());
    }

    #[test]
    fn turno_vacio_registra_causa_y_se_reintenta_con_indicaciones() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("a/empty"), "vacío").unwrap();
        let mid = f.executing("empty");
        f.tick_until(&mid, |m| m.tasks.iter().any(|t| t.member_id == "a" && t.stage == Stage::Executing && t.status.state == State::InputRequired));
        let task = f.member_task(&mid, "a");
        match &task.block {
            Some(BlockReason::EmptyOutput { stop_reason, .. }) => assert_eq!(stop_reason.as_deref(), Some("end_turn")),
            other => panic!("causa inesperada: {other:?}"),
        }
        assert!(task.error.as_deref().is_some_and(|e| e.contains("sin texto final")), "{:?}", task.error);
        assert!(task.artifacts.is_empty(), "no se guarda un resultado vacío");
        assert_eq!(f.store.data.missions[&mid].attention(), Attention::Reconcile);
        assert!(!f.dir.join("b/result.txt").exists(), "el dependiente espera");
        let retry = json!({"mission_id":mid,"task_id":task.id,"reconciled":true,"text":"continúa desde el estado actual"});
        let mut via_mcp = retry.clone();
        via_mcp["origin"] = json!("mcp");
        assert!(f.call("mission_retry", via_mcp).unwrap_err().contains("confirmación humana"), "un agente no reintenta escrituras sin conciliar");
        f.call("mission_retry", retry).unwrap();
        let task = f.member_task(&mid, "a");
        assert!(task.block.is_none() && task.error.is_none());
        f.wait(&mid, Stage::Done);
        assert!(f.dir.join("b/result.txt").exists());
    }

    #[test]
    fn reintento_no_despausa_valida_etapa_y_sesion_nueva_olvida_la_anterior() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("a/fail"), "fallar").unwrap();
        let mid = f.executing("retry-rules");
        f.tick_until(&mid, |m| m.tasks.iter().any(|t| t.member_id == "a" && t.stage == Stage::Executing && t.status.state == State::InputRequired));
        let task = f.member_task(&mid, "a");
        assert_eq!(task.block, Some(BlockReason::Incomplete));
        f.call("mission_pause", json!({"mission_id":mid})).unwrap();
        f.call("mission_pause", json!({"mission_id":mid})).expect("pausar dos veces no falla");
        let planning = f.store.data.missions[&mid].tasks.iter().find(|t| t.stage == Stage::Planning).unwrap().id.clone();
        assert!(f.call("mission_retry", json!({"mission_id":mid,"task_id":planning,"reconciled":true})).is_err(), "tarea terminada de otra etapa");
        assert!(f.call("mission_retry", json!({"mission_id":mid,"task_id":task.id})).unwrap_err().contains("reconciled"));
        let result = f.call("mission_retry", json!({"mission_id":mid,"task_id":task.id,"reconciled":true,"fresh":true})).unwrap();
        assert_eq!(result["paused"], true, "reintentar no reanuda la misión");
        let m = &f.store.data.missions[&mid];
        assert!(m.tasks.iter().filter(|t| t.member_id == "a").all(|t| t.provider_session.is_none()), "sesión nueva");
        assert!(m.events.iter().any(|e| e.kind == EventKind::Note { text: "reintento en sesión nueva".into() }));
    }

    #[test]
    fn cierre_manual_solo_humano_desbloquea_dependientes_y_llega_a_la_revision() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("a/fail"), "fallar").unwrap();
        let mid = f.executing("resolve");
        f.tick_until(&mid, |m| m.tasks.iter().any(|t| t.member_id == "a" && t.stage == Stage::Executing && t.status.state == State::InputRequired));
        let tid = f.member_task(&mid, "a").id;
        let params = json!({"mission_id":mid,"task_id":tid,"outcome":"skipped","summary":"lo hice a mano en la rama","confirm":tid});
        let mut unconfirmed = params.clone();
        unconfirmed["confirm"] = json!("otra");
        assert!(f.call("mission_resolve", unconfirmed).is_err());
        let mut via_mcp = params.clone();
        via_mcp["origin"] = json!("mcp");
        assert!(f.call("mission_resolve", via_mcp).is_err());
        let mut empty = params.clone();
        empty["summary"] = json!("  ");
        assert!(f.call("mission_resolve", empty).is_err(), "sin resumen no se cierra");
        assert!(mcp_call("mission_resolve", json!({})).unwrap_err().contains("no disponible"));
        assert!(mcp_call("mission_accept", json!({})).unwrap_err().contains("no disponible"));
        assert!(mcp_call("mission_followup", json!({})).unwrap_err().contains("no disponible"));
        f.call("mission_resolve", params).unwrap();
        let task = f.member_task(&mid, "a");
        assert!(task.satisfied() && task.resolution.as_ref().is_some_and(|r| r.outcome == Outcome::Skipped));
        assert!(f.store.data.missions[&mid].events.iter().any(|e| matches!(e.kind, EventKind::Resolved { outcome: Outcome::Skipped, .. })));
        f.wait(&mid, Stage::Done);
        assert!(f.dir.join("b/result.txt").exists(), "el dependiente arrancó");
        let review = f.store.data.missions[&mid].tasks.iter().find(|t| t.stage == Stage::Reviewing).unwrap();
        assert!(review.instruction.contains("resolved_manually"), "la revisión sabe que se cerró a mano");
    }

    #[test]
    fn accept_y_followup_solo_humanos_y_siguen_las_reglas_de_revision() {
        let mut f = Fixture::new();
        let mid = f.plant(crate::mission_flow::tests::reviewing_incomplete());
        let mut via_mcp = json!({"mission_id": mid, "origin": "mcp"});
        assert!(f.call("mission_accept", via_mcp.clone()).unwrap_err().contains("persona"));
        via_mcp["text"] = json!("sigue con el contrato");
        assert!(f.call("mission_followup", via_mcp).unwrap_err().contains("persona"));
        assert!(mcp_call("mission_accept", json!({"mission_id": mid})).unwrap_err().contains("no disponible"));
        assert!(mcp_call("mission_followup", json!({"mission_id": mid, "text": "x"})).unwrap_err().contains("no disponible"));

        let mut m = crate::mission_flow::tests::reviewing_incomplete();
        assert_eq!(apply(&mut m, "mission_accept", &json!({}), true, false).unwrap_err(), "espera que terminen sus turnos");
        m.report = None;
        assert_eq!(apply(&mut m, "mission_accept", &json!({}), false, false).unwrap_err(), "no hay informe que aceptar");
        m.report = Some("falta contrato".into());
        m.stage = Stage::Executing;
        assert_eq!(apply(&mut m, "mission_accept", &json!({}), false, false).unwrap_err(), "la misión no está en revisión");
        assert_eq!(apply(&mut m, "mission_followup", &json!({"text": "sigue"}), false, false).unwrap_err(), "la misión no está en revisión");

        let mut m = crate::mission_flow::tests::reviewing_incomplete();
        let sessions: Vec<_> = m.tasks.iter().map(|t| (t.id.clone(), t.provider_session.clone(), t.status.state.clone())).collect();
        apply(&mut m, "mission_followup", &json!({"text": "completa el contrato"}), true, false).unwrap();
        assert_eq!(m.stage, Stage::Reviewing);
        assert!(!m.paused);
        assert!(m.tasks.iter().all(|t| t.status.state != State::Canceled), "followup no llama revise");
        for (id, session, state) in &sessions {
            let t = m.tasks.iter().find(|t| t.id == *id).unwrap();
            assert_eq!(&t.provider_session, session);
            assert_eq!(&t.status.state, state);
        }
        apply(&mut crate::mission_flow::tests::reviewing_incomplete(), "mission_accept", &json!({}), false, false).unwrap();
        f.call("mission_accept", json!({"mission_id": mid})).unwrap();
        assert_eq!(f.store.data.missions[&mid].stage, Stage::Done);
        assert!(f.store.data.missions[&mid].events.iter().any(|e| matches!(e.kind, EventKind::AcceptedManually { .. })));
    }

    #[test]
    fn revision_invalida_queda_para_reintentar_sin_bucle_de_pausa() {
        let mut f = Fixture::new();
        fs::write(f.dir.join("a/bad-review"), "mal").unwrap();
        let mid = f.executing("bad-review");
        f.tick_until(&mid, |m| m.stage == Stage::Reviewing && m.tasks.iter().any(|t| t.stage == Stage::Reviewing && t.status.state == State::InputRequired));
        let m = &f.store.data.missions[&mid];
        assert!(!m.paused, "no se pausa: la tarea del coordinador queda detenida");
        let review = m.tasks.iter().find(|t| t.stage == Stage::Reviewing).unwrap().clone();
        assert!(matches!(review.block, Some(BlockReason::ReviewInvalid { .. })));
        let before = f.store.data.revision;
        for _ in 0..5 {
            f.runtime.tick(&mut f.store).unwrap();
        }
        assert_eq!(f.store.data.revision, before, "en reposo el tick no escribe");
        f.call("mission_retry", json!({"mission_id":mid,"task_id":review.id,"reconciled":true})).unwrap();
        f.wait(&mid, Stage::Done);
    }

    #[test]
    fn el_tablero_omite_la_mision_sin_cambios_y_aligera_artefactos() {
        let mut f = Fixture::new();
        let mid = f.executing("board");
        f.wait(&mid, Stage::Done);
        let board = f.call("mission_board", json!({"mission_id": mid})).unwrap();
        assert!(board["features"].as_array().is_some_and(|a| a.iter().any(|x| x == "resolve")));
        let tasks = board["mission"]["tasks"].as_array().unwrap();
        assert!(tasks.iter().all(|t| t["messages"].as_array().is_some_and(|m| m.len() <= BOARD_MESSAGES)));
        let rev = board["mission"]["revision"].as_u64().unwrap();
        let again = f.call("mission_board", json!({"mission_id": mid, "mission_revision": rev})).unwrap();
        assert_eq!(again["mission_unchanged"], true);
        assert!(again.get("mission").is_none() && again["pending"].is_array());
    }

    #[test]
    fn el_tablero_expone_el_bloqueo_por_dependencia_y_por_carpeta() {
        let mut m = crate::mission_flow::tests::planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let api = m.tasks.iter().position(|t| t.instruction == "implementar API").unwrap();
        let client = m.tasks.iter().position(|t| t.instruction == "implementar cliente").unwrap();
        let wire = board_mission(&m);
        assert!(wire["tasks"].as_array().unwrap().iter().all(|t| t["blocked_by"].is_null()), "esperar en cola no bloquea");
        m.tasks[api].block(BlockReason::EmptyOutput { stop_reason: None, last_tool: None }, State::InputRequired);
        let wire = board_mission(&m);
        assert_eq!(wire["tasks"][client]["blocked_by"]["kind"], "dependency");
        assert_eq!(wire["tasks"][client]["blocked_by"]["task_id"], m.tasks[api].id.as_str());
        assert!(wire["tasks"][api]["blocked_by"].is_null());
        m.tasks[client].dependencies.clear();
        let wire = board_mission(&m);
        let blocker = &wire["tasks"][client]["blocked_by"];
        assert_eq!((blocker["kind"].as_str(), blocker["folder"].as_str()), (Some("folder"), Some("/tmp")));
        assert_eq!(blocker["task_id"], m.tasks[api].id.as_str());
    }

    #[test]
    fn mission_board_por_rpc_entrega_el_bloqueo_por_carpeta_sin_conciliar() {
        let mut f = Fixture::new();
        let mut m = crate::mission_flow::tests::planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let api = m.tasks.iter().position(|t| t.instruction == "implementar API").unwrap();
        let client = m.tasks.iter().position(|t| t.instruction == "implementar cliente").unwrap();
        m.tasks[api].block(BlockReason::EmptyOutput { stop_reason: None, last_tool: None }, State::InputRequired);
        m.tasks[client].dependencies.clear();
        let (mid, api_id) = (m.id.clone(), m.tasks[api].id.clone());
        f.store.transaction(|db| { db.missions.insert(mid.clone(), m); Ok(()) }).unwrap();
        let board = f.call("mission_board", json!({"mission_id": mid})).unwrap();
        assert!(board["features"].as_array().unwrap().iter().any(|x| x == "task_blocker_v1"));
        let blocked = &board["mission"]["tasks"][client]["blocked_by"];
        assert_eq!((blocked["kind"].as_str(), blocked["task_id"].as_str(), blocked["folder"].as_str()), (Some("folder"), Some(api_id.as_str()), Some("/tmp")));
        assert!(board["mission"]["tasks"][api]["blocked_by"].is_null());
    }

    #[test]
    fn el_servicio_anuncia_las_capacidades_nuevas() {
        for feature in ["followup", "panel_data_v2", "panel_items_v1", "task_blocker_v1", "models_v1", "worktrees_cleanup_v1", "compact_instructions_v1"] {
            assert!(FEATURES.contains(&feature), "{feature}");
        }
        assert!(SESSION_METHODS.contains(&"models_list"));
        assert!(SESSION_METHODS.contains(&"worktrees_cleanup"));
    }
}
