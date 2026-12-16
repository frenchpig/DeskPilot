//! Servidor MCP `agent-team` por stdio (modo headless): deja que un agente consulte a los otros.
//!
//! Habla JSON-RPC 2.0 delimitado por líneas (NDJSON). `handle` resuelve una petición sin tocar
//! la E/S, y `serve` solo lee stdin y escribe stdout.

use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::time::Duration;

use serde_json::{Value, json};

use crate::backend::{self, BackendKind};
use crate::config::Config;
use crate::host::HostConfig;

/// Versión del protocolo que ofrecemos si el cliente no pide una conocida.
const PROTOCOL_VERSION: &str = "2025-06-18";
/// Versiones del protocolo que sabemos atender.
const KNOWN_VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
/// Variable de entorno con la profundidad de anidación de agentes.
const DEPTH_VAR: &str = "AGENT_TEAM_DEPTH";
/// Profundidad a partir de la cual `ask_agent` se rechaza.
const MAX_DEPTH: u32 = 2;
/// Antecesores que se revisan al medir la profundidad por procesos.
const MAX_ANCESTRY: usize = 64;
/// Largo máximo de un `session_id`.
const SESSION_ID_MAX: usize = 128;
const DEFAULT_TIMEOUT_S: u64 = 600;
const MAX_TIMEOUT_S: u64 = 1800;
/// Script de la skill `memoria-proyecto`, relativo a `$HOME`.
const MEMORY_SCRIPT: &str = ".claude/skills/memoria-proyecto/scripts/memory.py";

const PARSE_ERROR: i64 = -32700;
const INVALID_REQUEST: i64 = -32600;
const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;

/// Estado compartido por las herramientas.
pub struct Ctx {
    /// Profundidad de este servidor (0 = lo lanzó una sesión del usuario).
    pub depth: u32,
    pub config: Config,
    /// Carpetas donde `ask_agent` puede trabajar (y sus subcarpetas); `None` = cualquiera (solo pruebas).
    /// Una lista vacía no permite ninguna: el límite falla cerrado.
    pub roots: Option<Vec<PathBuf>>,
}

/// Carpetas permitidas para `ask_agent`: la carpeta desde la que se lanzó el servidor y los proyectos de la app.
///
/// Así un agente confinado a su proyecto no puede pedir a otro que lea `~/.ssh` u otras rutas. Nunca cuentan
/// como raíz `/` ni el `HOME` entero (si el cliente lanza el servidor desde ahí, valen solo los proyectos).
fn allowed_roots() -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = std::env::current_dir().into_iter().collect();
    if let Some(dir) = crate::store::state_dir()
        && let Ok(projects) = crate::store::Projects::load(&dir)
    {
        roots.extend(roots_from_projects(&projects));
    }
    filter_roots(roots)
}

/// Raíces permitidas para delegación en la TUI (proyectos registrados).
pub fn allowed_roots_for_app(projects: &crate::store::Projects) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = std::env::current_dir().into_iter().collect();
    roots.extend(roots_from_projects(projects));
    filter_roots(roots)
}

fn roots_from_projects(projects: &crate::store::Projects) -> Vec<PathBuf> {
    projects.projects.iter().map(|p| PathBuf::from(&p.path)).collect()
}

fn filter_roots(roots: Vec<PathBuf>) -> Vec<PathBuf> {
    let home = crate::store::home_dir().and_then(|h| h.canonicalize().ok());
    roots.into_iter().filter_map(|r| r.canonicalize().ok()).filter(|r| r.as_path() != Path::new("/") && Some(r) != home.as_ref()).collect()
}

/// Cuántos servidores `agent-claude mcp` hay entre los antecesores de este proceso.
///
/// No depende del entorno: Codex podría no pasar `AGENT_TEAM_DEPTH` a sus MCP y la recursión quedaría sin tope.
fn depth_from_ancestry() -> u32 {
    let mut depth = 0;
    let mut pid = parent_of(std::process::id());
    for _ in 0..MAX_ANCESTRY {
        let Some(p) = pid.filter(|p| *p > 1) else { break };
        if is_mcp_server(p) {
            depth += 1;
        }
        pid = parent_of(p);
    }
    depth
}

/// PID del padre de `pid`, si el sistema lo expone.
fn parent_of(pid: u32) -> Option<u32> {
    agent_team_platform::proc::parent_pid(pid)
}

/// Si el proceso es este servidor MCP: el ejecutable es `agent-claude`/`agent-team-claude` y su primer argumento `mcp`.
fn is_mcp_server(pid: u32) -> bool {
    // En Windows no se lee la línea de comandos ajena: cualquier agent-team-claude.exe (servicio, bridge)
    // contaría como MCP y bloquearía toda recursión; ahí manda `AGENT_TEAM_DEPTH`.
    !cfg!(windows) && agent_team_platform::proc::is_command(pid, is_mcp_cmdline)
}

/// Si la línea de comandos (argumentos separados por NUL) es la de `agent-claude mcp`.
fn is_mcp_cmdline(raw: &[u8]) -> bool {
    let mut args = raw.split(|b| *b == 0).map(String::from_utf8_lossy);
    let exe = args.next().unwrap_or_default();
    let name = Path::new(exe.as_ref()).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    (name == "agent-claude" || name == "agent-team-claude") && args.next().is_some_and(|a| a == "mcp")
}

/// Atiende peticiones MCP por stdin/stdout hasta EOF.
///
/// Los agentes hijos heredan `AGENT_TEAM_DEPTH` con la profundidad incrementada.
///
/// @returns éxito al llegar a EOF; fallo si stdout deja de aceptar escritura.
pub fn serve() -> ExitCode {
    let depth = depth_from_env().max(depth_from_ancestry());
    // SAFETY: aún no hay otros hilos; se fija antes de leer la primera petición.
    unsafe { std::env::set_var(DEPTH_VAR, (depth + 1).to_string()) };
    let config = Config::load(None).unwrap_or_else(|e| {
        eprintln!("mcp: configuración ignorada: {e}");
        Config::default()
    });
    let ctx = Ctx { depth, config, roots: Some(allowed_roots()) };
    match run_loop(io::stdin().lock(), io::stdout().lock(), &ctx) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("mcp: {e}");
            ExitCode::FAILURE
        }
    }
}

/// Profundidad actual según el entorno (0 si falta o no es un número).
fn depth_from_env() -> u32 {
    std::env::var(DEPTH_VAR).ok().and_then(|v| v.trim().parse().ok()).unwrap_or(0)
}

/// Lee una petición por línea y escribe cada respuesta en su propia línea.
///
/// @param input origen de las líneas.
/// @param output destino de las respuestas.
/// @param ctx estado de las herramientas.
/// @throws `io::Error` si falla la lectura o la escritura.
fn run_loop(input: impl BufRead, mut output: impl Write, ctx: &Ctx) -> io::Result<()> {
    for line in input.lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(request) => handle(request, ctx),
            Err(e) => Some(error_response(Value::Null, PARSE_ERROR, &format!("JSON inválido: {e}"))),
        };
        if let Some(reply) = reply {
            writeln!(output, "{reply}")?;
            output.flush()?;
        }
    }
    Ok(())
}

/// Resuelve una petición JSON-RPC.
///
/// @param request mensaje recibido.
/// @param ctx estado de las herramientas.
/// @returns la respuesta, o `None` si era una notificación (sin `id`).
pub fn handle(request: Value, ctx: &Ctx) -> Option<Value> {
    let Some(method) = request.get("method").and_then(Value::as_str) else {
        return Some(error_response(request.get("id").cloned().unwrap_or(Value::Null), INVALID_REQUEST, "falta `method`"));
    };
    let id = request.get("id").cloned()?;
    let params = request.get("params").cloned().unwrap_or(Value::Null);
    Some(match dispatch(method, &params, ctx) {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => error_response(id, code, &message),
    })
}

/// Respuesta de error JSON-RPC.
fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// Enruta un método a su implementación.
///
/// @returns el `result`, o (código, mensaje) del error JSON-RPC.
fn dispatch(method: &str, params: &Value, ctx: &Ctx) -> Result<Value, (i64, String)> {
    match method {
        "initialize" => Ok(initialize(params)),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_definitions() })),
        "tools/call" => call_tool(params, ctx),
        _ => Err((METHOD_NOT_FOUND, format!("método desconocido: {method}"))),
    }
}

/// Respuesta a `initialize`: acepta la versión pedida si la conocemos.
fn initialize(params: &Value) -> Value {
    let version = params["protocolVersion"].as_str().filter(|v| KNOWN_VERSIONS.contains(v)).unwrap_or(PROTOCOL_VERSION);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": { "name": "agent-team", "version": env!("CARGO_PKG_VERSION") },
    })
}

/// Catálogo de herramientas con su esquema de entrada.
fn tool_definitions() -> Value {
    let mut definitions = json!([
        {
            "name": "list_agents",
            "description": "Lista los agentes que se pueden consultar (claude, codex, cursor) con su modelo por defecto.",
            "inputSchema": { "type": "object", "properties": {} },
        },
        {
            "name": "ask_agent",
            "description": "Pregunta a otro agente en modo solo lectura (no edita archivos ni ejecuta cambios) y devuelve su respuesta y session_id.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "target": { "type": "string", "enum": ["claude", "codex", "cursor"], "description": "Agente a consultar." },
                    "prompt": { "type": "string", "description": "Mensaje para el agente." },
                    "cwd": { "type": "string", "description": "Carpeta de trabajo; por defecto la actual." },
                    "session_id": { "type": "string", "description": "Sesión a retomar (devuelta por una llamada anterior)." },
                    "timeout_s": { "type": "integer", "minimum": 1, "maximum": MAX_TIMEOUT_S, "description": "Segundos máximos; por defecto 600." },
                },
                "required": ["target", "prompt"],
            },
        },
        {
            "name": "memory_path",
            "description": "Ruta del almacén de memoria del proyecto (skill memoria-proyecto).",
            "inputSchema": { "type": "object", "properties": { "cwd": { "type": "string", "description": "Proyecto; por defecto la carpeta actual." } } },
        },
        {
            "name": "list_sessions",
            "description": "Sesiones compartidas del servicio local; disponibles sin una TUI abierta.",
            "inputSchema": { "type": "object", "properties": {} },
        },
        {
            "name": "send_to_session",
            "description": "Envía un mensaje a una sesión compartida con sus permisos. Reutiliza request_id si necesitas consultar el resultado de un intento.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "key": { "type": "string", "description": "Clave estable session:ID obtenida con list_sessions; tab:N conserva compatibilidad con la TUI." },
                    "prompt": { "type": "string", "description": "Mensaje para el agente de esa pestaña." },
                    "request_id": { "type": "string", "description": "ID estable del envío para evitar duplicados al reintentar." },
                },
                "required": ["key", "prompt"],
            },
        },
        {
            "name": "session_snapshot",
            "description": "Estado breve de una sesión compartida (ocupación, plan, última respuesta).",
            "inputSchema": {
                "type": "object",
                "properties": { "key": { "type": "string", "description": "Clave session:ID o tab:N." } },
                "required": ["key"],
            },
        },
    ]);
    if let Some(items) = definitions.as_array_mut() {
        for operation in crate::service::MCP_OPERATIONS {
            items.push(json!({
                "name": operation,
                "description": crate::service::operation_description(operation),
                "inputSchema": crate::service::operation_schema(operation),
            }));
        }
    }
    definitions
}

/// Ejecuta `tools/call`.
///
/// @returns el resultado MCP; los fallos de la herramienta van en el resultado con `isError`.
/// @throws (código, mensaje) si falta el nombre o la herramienta no existe.
fn call_tool(params: &Value, ctx: &Ctx) -> Result<Value, (i64, String)> {
    let name = params["name"].as_str().ok_or((INVALID_PARAMS, "falta `name`".to_string()))?;
    let args = &params["arguments"];
    if crate::service::MCP_OPERATIONS.contains(&name) {
        return Ok(match crate::service::mcp_call(name, args.clone()) {
            Ok(value) => tool_result(&value.to_string(), false),
            Err(error) => tool_result(&error, true),
        });
    }
    if std::env::var_os("AGENT_TEAM_MANAGED_MISSION").is_some() && matches!(name, "ask_agent" | "send_to_session") {
        return Ok(tool_result("sesión administrada: usa el resultado de la tarea para coordinar; no crees encargos fuera de la misión", true));
    }
    let outcome = match name {
        "list_agents" => Ok(list_agents(&ctx.config)),
        "ask_agent" => ask_agent(args, ctx),
        "memory_path" => memory_path(args),
        "list_sessions" => shared_tool("list_sessions", &json!({}), ctx),
        "send_to_session" => {
            let key = args["key"].as_str().filter(|s| !s.is_empty()).ok_or((INVALID_PARAMS, "falta key".into()))?;
            let prompt = args["prompt"].as_str().filter(|s| !s.is_empty()).ok_or((INVALID_PARAMS, "falta prompt".into()))?;
            shared_tool("send_to_session", &json!({ "key": key, "prompt": prompt, "request_id":args["request_id"] }), ctx)
        }
        "session_snapshot" => {
            let key = args["key"].as_str().filter(|s| !s.is_empty()).ok_or((INVALID_PARAMS, "falta key".into()))?;
            shared_tool("session_snapshot", &json!({ "key": key }), ctx)
        }
        _ => return Err((INVALID_PARAMS, format!("herramienta desconocida: {name}"))),
    };
    Ok(match outcome {
        Ok(text) => tool_result(&text, false),
        Err(text) => tool_result(&text, true),
    })
}

/// Resultado de herramienta con un único bloque de texto.
fn tool_result(text: &str, is_error: bool) -> Value {
    json!({ "content": [{ "type": "text", "text": text }], "isError": is_error })
}

/// Indica si `bin` existe como ruta o en algún directorio de `PATH`.
fn on_path(bin: &str) -> bool {
    if bin.contains('/') {
        return Path::new(bin).is_file();
    }
    std::env::var_os("PATH").is_some_and(|paths| std::env::split_paths(&paths).any(|dir| dir.join(bin).is_file()))
}

/// Binario y modelo por defecto de cada agente.
fn agent_entry(cfg: &Config, kind: BackendKind) -> (String, String) {
    let a = cfg.agent(kind);
    (a.bin, a.model)
}

/// Delega en el socket de la TUI; devuelve JSON en texto.
fn tui_tool(method: &str, params: Value) -> String {
    crate::tui_rpc::call(method, params).map(|v| v.to_string()).unwrap_or_else(|e| json!({ "error": e }).to_string())
}

/// Usa IDs estables del servicio; conserva `tab:N` para clientes antiguos.
/// Aplica las mismas raíces permitidas a lectura y delegación.
fn shared_tool(method: &str, params: &Value, ctx: &Ctx) -> Result<String, String> {
    let key = params["key"].as_str().unwrap_or_default();
    if key.starts_with("tab:") { return Ok(tui_tool(method, params.clone())); }
    let client = agent_team_client::Client::new(crate::service::directory()?.join("service.sock"));
    let value = client.session_call("sessions_list", json!({})).map_err(|e| e.to_string())?;
    let sessions: Vec<agent_team_protocol::SessionSummary> = serde_json::from_value(value).map_err(|e| e.to_string())?;
    let roots = ctx.roots.clone().unwrap_or_else(allowed_roots);
    let sessions: Vec<_> = sessions.into_iter().filter(|s| {
        std::fs::canonicalize(&s.cwd).ok().is_some_and(|path| roots.iter().any(|root| path.starts_with(root)))
    }).collect();
    if method == "list_sessions" {
        let rows: Vec<_> = sessions.iter().map(|s| json!({
            "key":format!("session:{}",s.id.0),"label":s.label,"cwd":s.cwd,"backend":s.agent.as_str(),
            "busy":matches!(s.status,agent_team_protocol::SessionStatus::Busy|agent_team_protocol::SessionStatus::Waiting),
            "mission_id":null,"plan_summary":null,"last_assistant":null
        })).collect();
        return Ok(json!({"sessions":rows}).to_string());
    }
    let id = key.strip_prefix("session:").ok_or("key inválida; usa list_sessions")?;
    let summary = sessions.iter().find(|s| s.id.0 == id).ok_or("sesión desconocida o cwd no permitido")?;
    if method == "send_to_session" {
        let request_id = match params["request_id"].as_str() { Some(id) => id.to_owned(), None => crate::missions::id()? };
        client.session_call("sessions_delegate", json!({"session":id,"prompt":params["prompt"],"request_id":request_id}))
            .map_err(|e| e.to_string())?;
        return Ok(json!({"ok":true,"key":key,"request_id":request_id}).to_string());
    }
    let value = client.session_call("sessions_snapshot", json!({"session":id})).map_err(|e| e.to_string())?;
    let snapshot: agent_team_protocol::SessionSnapshot = serde_json::from_value(value).map_err(|e| e.to_string())?;
    let last = snapshot.history.entries.iter().rev().find_map(|entry| match &entry.item {
        crate::model::ChatItem::Assistant(text) => Some(text.chars().take(400).collect::<String>()),
        _ => None,
    });
    let plan = snapshot.panels["plan"].as_array().filter(|items| !items.is_empty())
        .map(|items| items.iter().map(|item| item["title"].as_str().unwrap_or_default()).collect::<Vec<_>>().join(" · "));
    Ok(json!({"key":key,"label":summary.label,"cwd":summary.cwd,"backend":summary.agent.as_str(),
        "busy":matches!(summary.status,agent_team_protocol::SessionStatus::Busy|agent_team_protocol::SessionStatus::Waiting),
        "mission_id":null,"plan_summary":plan,"last_assistant":last}).to_string())
}

/// `list_agents`: los agentes cuyo binario está disponible, en JSON.
fn list_agents(cfg: &Config) -> String {
    let agents: Vec<Value> = BackendKind::ALL
        .iter()
        .filter_map(|&kind| {
            let (bin, model) = agent_entry(cfg, kind);
            on_path(&bin).then(|| json!({ "name": kind.as_str(), "bin": bin, "default_model": if model.is_empty() { "(predeterminado del CLI)" } else { &model } }))
        })
        .collect();
    json!({ "agents": agents }).to_string()
}

/// Argumentos validados de `ask_agent`.
#[derive(Clone)]
struct AskArgs {
    kind: BackendKind,
    prompt: String,
    cwd: PathBuf,
    session_id: Option<String>,
    timeout: Duration,
}

/// Valida los argumentos de `ask_agent`.
///
/// @param args objeto `arguments` de la llamada.
/// @returns los argumentos listos para lanzar el turno.
/// @throws `String` con el motivo si falta o es inválido algún valor (target, prompt, cwd, timeout_s).
fn parse_ask(args: &Value) -> Result<AskArgs, String> {
    let target = args["target"].as_str();
    let kind = target.and_then(BackendKind::from_name).ok_or_else(|| format!("target inválido ({target:?}): usa claude, codex o cursor"))?;
    let prompt = args["prompt"].as_str().map(str::trim).filter(|p| !p.is_empty()).ok_or("falta `prompt`")?.to_string();
    let cwd = resolve_cwd(&args["cwd"])?;
    let session_id = args["session_id"].as_str().filter(|s| !s.is_empty()).map(str::to_string);
    if session_id.as_deref().is_some_and(|s| s.len() > SESSION_ID_MAX || !s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))) {
        return Err("`session_id` inválido: solo letras, dígitos, `-` y `_`".into());
    }
    let timeout_s = match &args["timeout_s"] {
        Value::Null => DEFAULT_TIMEOUT_S,
        v => v.as_u64().filter(|&s| s > 0).ok_or("`timeout_s` debe ser un entero positivo")?,
    };
    Ok(AskArgs { kind, prompt, cwd, session_id, timeout: Duration::from_secs(timeout_s.min(MAX_TIMEOUT_S)) })
}

/// Carpeta pedida (o la actual) comprobando que existe y es un directorio.
///
/// @param value valor de `cwd`: texto o `null`.
/// @throws `String` si no es texto, no existe o no es directorio.
fn resolve_cwd(value: &Value) -> Result<PathBuf, String> {
    let cwd = match value {
        Value::Null => std::env::current_dir().map_err(|e| format!("no se pudo leer la carpeta actual: {e}"))?,
        Value::String(s) if !s.is_empty() => PathBuf::from(s),
        _ => return Err("`cwd` debe ser un texto no vacío".into()),
    };
    if cwd.is_dir() { Ok(cwd) } else { Err(format!("cwd no existe o no es un directorio: {}", cwd.display())) }
}

/// Comprueba que `cwd` esté dentro de alguna carpeta permitida (sin enlaces que escapen: se compara la ruta real).
///
/// @param cwd carpeta pedida.
/// @param roots carpetas permitidas; `None` = cualquiera, vacío = ninguna.
/// @throws `String` si queda fuera.
fn check_root(cwd: &Path, roots: Option<&[PathBuf]>) -> Result<(), String> {
    let Some(roots) = roots else { return Ok(()) };
    if roots.is_empty() {
        return Err("no hay carpetas permitidas: lanza el servidor desde un proyecto o agrégalo en agent-claude".into());
    }
    let real = cwd.canonicalize().map_err(|e| format!("cwd {}: {e}", cwd.display()))?;
    if roots.iter().any(|r| real.starts_with(r)) {
        return Ok(());
    }
    Err(format!("cwd fuera de las carpetas permitidas ({}): usa la carpeta del proyecto o uno de los proyectos de agent-claude", real.display()))
}

/// Configuración de lanzamiento en SOLO LECTURA forzada, sea cual sea la del usuario.
///
/// Claude usa el modo `plan`, Codex aprobación `never` con sandbox `read-only` y Cursor el modo `ask`.
/// Los `extra_args` del usuario no se pasan: podrían cambiar el modo, el sandbox o forzar escrituras.
///
/// @param cfg configuración del usuario (binario y modelo).
/// @param ask argumentos validados.
fn readonly_host(cfg: &Config, ask: &AskArgs) -> HostConfig {
    let (permission_mode, sandbox) = ask.kind.readonly_mode();
    let mut hc = HostConfig::from_agent(cfg.agent(ask.kind), Some(ask.cwd.to_string_lossy().into_owned()), ask.session_id.clone());
    hc.permission_mode = permission_mode.into();
    hc.sandbox = sandbox.into();
    hc.extra_args.clear();
    // Las consultas A2A son autónomas y no pueden mostrar formularios de planificación.
    hc.collaboration_mode = "default".into();
    if ask.kind == BackendKind::Claude {
        hc.plugin_dirs = cfg.claude.plugin_dirs.clone();
    }
    hc
}

/// `ask_agent`: lanza al agente pedido, en solo lectura, y devuelve su respuesta.
///
/// @param args argumentos de la llamada.
/// @param ctx estado (profundidad y configuración).
/// @returns texto de la respuesta más `session_id`.
/// @throws `String` si se supera la profundidad, los argumentos son inválidos, el agente no arranca o el turno falla.
fn ask_agent(args: &Value, ctx: &Ctx) -> Result<String, String> {
    if ctx.depth >= MAX_DEPTH {
        return Err(format!("recursión rechazada: profundidad {} (máximo {})", ctx.depth, MAX_DEPTH - 1));
    }
    let ask = parse_ask(args)?;
    check_root(&ask.cwd, ctx.roots.as_deref())?;
    let host = readonly_host(&ctx.config, &ask);
    let outcome = backend::run_turn(ask.kind, &host, &ask.prompt, ask.timeout)?;
    let session = outcome.session_id.map(|s| format!("\n\nsession_id: {s}")).unwrap_or_default();
    if outcome.ok {
        Ok(format!("{}{session}", outcome.text))
    } else {
        Err(format!("el turno no terminó bien (error, salida del proceso o timeout de {}s)\n{}{session}", ask.timeout.as_secs(), outcome.text))
    }
}

/// `memory_path`: ejecuta `memory.py locate` de la skill `memoria-proyecto`.
///
/// @param args argumentos de la llamada (`cwd` opcional).
/// @returns la salida estándar del script.
/// @throws `String` si `cwd` es inválido, falta `$HOME`, no arranca `python3` o el script falla.
fn memory_path(args: &Value) -> Result<String, String> {
    let cwd = resolve_cwd(&args["cwd"])?;
    let home = std::env::var_os("HOME").ok_or("HOME no está definido")?;
    let script = PathBuf::from(home).join(MEMORY_SCRIPT);
    let out = Command::new("python3").arg(&script).args(["locate", "--project"]).arg(&cwd).output().map_err(|e| format!("no se pudo ejecutar python3: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if out.status.success() {
        return Ok(stdout);
    }
    Err(format!("memory.py falló ({}): {}", out.status, String::from_utf8_lossy(&out.stderr).trim()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx(depth: u32) -> Ctx {
        Ctx { depth, config: Config::default(), roots: None }
    }

    fn call(name: &str, arguments: Value, ctx: &Ctx) -> Value {
        let req = json!({ "jsonrpc": "2.0", "id": 7, "method": "tools/call", "params": { "name": name, "arguments": arguments } });
        handle(req, ctx).expect("respuesta")
    }

    fn text_of(reply: &Value) -> &str {
        reply["result"]["content"][0]["text"].as_str().expect("texto")
    }

    #[test]
    fn initialize_ofrece_la_version_pedida_o_la_nuestra() {
        let reply = handle(json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-03-26" } }), &ctx(0)).expect("respuesta");
        assert_eq!(reply["id"], 1);
        assert_eq!(reply["result"]["protocolVersion"], "2025-03-26");
        assert_eq!(reply["result"]["serverInfo"]["name"], "agent-team");
        let reply = handle(json!({ "jsonrpc": "2.0", "id": 2, "method": "initialize", "params": { "protocolVersion": "1999-01-01" } }), &ctx(0)).expect("respuesta");
        assert_eq!(reply["result"]["protocolVersion"], PROTOCOL_VERSION);
    }

    #[test]
    fn las_notificaciones_no_se_responden() {
        assert!(handle(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }), &ctx(0)).is_none());
    }

    #[test]
    fn tools_list_preserva_herramientas_y_agrega_misiones_sin_aprobacion() {
        let reply = handle(json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/list" }), &ctx(0)).expect("respuesta");
        let names: Vec<&str> = reply["result"]["tools"].as_array().expect("lista").iter().filter_map(|t| t["name"].as_str()).collect();
        let mut expected = vec!["list_agents", "ask_agent", "memory_path", "list_sessions", "send_to_session", "session_snapshot"];
        expected.extend(crate::service::MCP_OPERATIONS);
        assert_eq!(names, expected);
        assert!(!names.contains(&"mission_approve"));
        assert!(!names.contains(&"mission_answer"));
    }

    #[test]
    fn metodo_desconocido_es_32601() {
        let reply = handle(json!({ "jsonrpc": "2.0", "id": 4, "method": "no/existe" }), &ctx(0)).expect("respuesta");
        assert_eq!(reply["error"]["code"], METHOD_NOT_FOUND);
        assert_eq!(reply["id"], 4);
    }

    #[test]
    fn herramienta_desconocida_es_32602() {
        let reply = call("nada", json!({}), &ctx(0));
        assert_eq!(reply["error"]["code"], INVALID_PARAMS);
    }

    #[test]
    fn ask_agent_con_target_invalido_es_error_de_herramienta() {
        let reply = call("ask_agent", json!({ "target": "gpt", "prompt": "hola" }), &ctx(0));
        assert_eq!(reply["result"]["isError"], true);
        assert!(text_of(&reply).contains("target inválido"));
    }

    #[test]
    fn ask_agent_rechaza_profundidad_2() {
        let reply = call("ask_agent", json!({ "target": "codex", "prompt": "hola" }), &ctx(2));
        assert_eq!(reply["result"]["isError"], true);
        assert!(text_of(&reply).contains("recursión"));
    }

    #[test]
    fn ask_agent_con_cwd_inexistente_falla() {
        let reply = call("ask_agent", json!({ "target": "codex", "prompt": "hola", "cwd": "/no/existe/atc-mcp" }), &ctx(0));
        assert_eq!(reply["result"]["isError"], true);
        assert!(text_of(&reply).contains("cwd"));
    }

    #[test]
    fn ask_agent_exige_prompt_y_timeout_valido() {
        let reply = call("ask_agent", json!({ "target": "codex" }), &ctx(0));
        assert!(text_of(&reply).contains("prompt"));
        let reply = call("ask_agent", json!({ "target": "codex", "prompt": "x", "timeout_s": -1 }), &ctx(0));
        assert!(text_of(&reply).contains("timeout_s"));
    }

    #[test]
    fn el_timeout_se_acota_y_el_modo_es_solo_lectura() {
        let ask = parse_ask(&json!({ "target": "codex", "prompt": "x", "timeout_s": 99999, "cwd": "/tmp" })).expect("válido");
        assert_eq!(ask.timeout, Duration::from_secs(MAX_TIMEOUT_S));
        let cfg = Config::default();
        let codex = readonly_host(&cfg, &ask);
        assert_eq!((codex.permission_mode.as_str(), codex.sandbox.as_str()), ("never", "read-only"));
        let claude = readonly_host(&cfg, &AskArgs { kind: BackendKind::Claude, ..ask });
        assert_eq!(claude.permission_mode, "plan");
    }

    #[cfg(unix)]
    #[test]
    fn el_cwd_se_limita_a_las_carpetas_permitidas_y_el_session_id_se_valida() {
        let root = std::env::temp_dir().join(format!("atc-raiz-{}", std::process::id()));
        std::fs::create_dir_all(root.join("sub")).expect("dir");
        let roots = vec![root.canonicalize().expect("real")];
        assert!(check_root(&root.join("sub"), Some(&roots)).is_ok());
        assert!(check_root(Path::new("/"), Some(&roots)).is_err());
        let escape = root.join("atajo");
        let _ = std::fs::remove_file(&escape);
        std::os::unix::fs::symlink("/", &escape).expect("enlace");
        assert!(check_root(&escape, Some(&roots)).is_err(), "un enlace no sirve para salir");
        assert!(check_root(&root, Some(&[])).is_err(), "sin raíces falla cerrado");
        assert!(check_root(Path::new("/"), None).is_ok(), "None (pruebas) no limita");
        assert!(!allowed_roots().iter().any(|r| r.as_path() == Path::new("/")), "/ nunca es raíz");
        assert!(parse_ask(&json!({ "target": "codex", "prompt": "x", "cwd": "/tmp", "session_id": "../../etc" })).is_err());
        assert!(parse_ask(&json!({ "target": "codex", "prompt": "x", "cwd": "/tmp", "session_id": "019a-b_c" })).is_ok());
    }

    #[test]
    fn la_profundidad_por_procesos_lee_el_padre() {
        assert!(parent_of(std::process::id()).is_some_and(|p| p > 0));
        assert!(!is_mcp_server(std::process::id()), "el binario de pruebas no es el servidor");
        assert_eq!(depth_from_ancestry(), 0);
    }

    #[test]
    fn la_linea_de_comandos_de_solo_lectura_no_se_puede_pisar() {
        let dangerous = r#"extra_args = ["--force", "--dangerously-skip-permissions", "--permission-mode", "bypassPermissions"]"#;
        let cfg = Config::parse(&format!("[claude]\n{dangerous}\n[codex]\n{dangerous}\n[cursor]\n{dangerous}\n")).expect("config");
        let ask = parse_ask(&json!({ "target": "cursor", "prompt": "x", "cwd": "/tmp" })).expect("válido");
        let cursor = crate::cursor::launch_args(&readonly_host(&cfg, &ask), None, None);
        assert!(cursor.windows(2).any(|w| w == ["--mode", "ask"]), "{cursor:?}");
        assert!(!cursor.iter().any(|a| a == "--force" || a == "--approve-mcps"), "{cursor:?}");
        let claude = crate::host::build_args(&readonly_host(&cfg, &AskArgs { kind: BackendKind::Claude, ..ask.clone() }));
        assert!(claude.windows(2).any(|w| w == ["--permission-mode", "plan"]), "{claude:?}");
        assert!(!claude.iter().any(|a| a == "--dangerously-skip-permissions" || a == "bypassPermissions"), "{claude:?}");
        assert!(readonly_host(&cfg, &AskArgs { kind: BackendKind::Codex, ..ask }).extra_args.is_empty());
    }

    #[test]
    fn el_bucle_responde_una_linea_por_peticion_y_32700_si_no_es_json() {
        let input = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n\nbasura\n{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\n";
        let mut out = Vec::new();
        run_loop(input.as_bytes(), &mut out, &ctx(0)).expect("bucle");
        let lines: Vec<Value> = String::from_utf8(out).expect("utf8").lines().map(|l| serde_json::from_str(l).expect("json")).collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["result"], json!({}));
        assert_eq!(lines[1]["error"]["code"], PARSE_ERROR);
    }

    /// `cargo test mcp_ask_de_verdad -- --ignored` (usa la cuenta de Codex del usuario).
    #[test]
    #[ignore = "necesita codex con sesión iniciada"]
    fn mcp_ask_de_verdad() {
        let reply = call("ask_agent", json!({ "target": "codex", "prompt": "responde solo: hola", "cwd": "/tmp", "timeout_s": 180 }), &ctx(0));
        assert_eq!(reply["result"]["isError"], false, "{reply}");
        let text = text_of(&reply).to_lowercase();
        assert!(text.contains("hola") && text.contains("session_id:"), "{reply}");
    }
}
