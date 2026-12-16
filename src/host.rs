//! Proceso hijo `claude -p` con `stream-json` bidireccional.
//!
//! Un hilo lee stdout y manda líneas por un canal; la app escribe mensajes de usuario,
//! interrupciones y respuestas de permiso por stdin. El argv se arma sin shell.

use std::io::{BufReader, Write};
use std::process::{ChildStdin, Command};
use std::sync::mpsc::{self, Receiver};
use std::thread;

use serde_json::json;

use crate::attach::Attachment;
use crate::backend::{ChildProc, exit_reporter, forward_stderr_then, spawn_owned};
use crate::bridge::{MAX_PROVIDER_LINE_BYTES, for_each_bounded_line};
use crate::event::{Event, parse_line};
use crate::model::PermissionReply;

/// Id de la sesión del servicio a la que pertenece el agente; lo inyecta el servicio a cada agente suyo.
pub const ENV_SESSION_ID: &str = "AGENT_TEAM_SESSION_ID";
/// Marca privada del proceso de `service restart --graceful` ya separado; nunca debe llegar a un agente
/// ni al servicio, o una CLI lanzada desde ellos se creería ese proceso.
pub const ENV_RESTART_CHILD: &str = "AGENT_TEAM_RESTART_CHILD";

/// Lo que el hilo lector entrega a la app.
#[derive(Debug)]
pub enum HostMsg {
    /// Eventos ya traducidos de una línea (o mensaje) del backend.
    Events(Vec<Event>),
    /// Una línea de stderr (sirve para explicar por qué terminó `claude`).
    Stderr(String),
    /// El proceso terminó; trae cómo, si se pudo recoger a tiempo.
    Exited {
        /// Código de salida; `None` si murió por una señal o no se llegó a recoger.
        code: Option<i32>,
        /// Señal que lo mató; `None` si salió por su cuenta o no se llegó a recoger.
        signal: Option<i32>,
        /// Última línea no vacía de su stderr.
        stderr_tail: Option<String>,
    },
}

/// Cómo se lanza `claude`.
#[derive(Debug, Clone)]
pub struct HostConfig {
    pub service_owned: bool,
    /// Sesión compartida a la que sirve este agente; se exporta como `AGENT_TEAM_SESSION_ID`.
    pub session_id: Option<String>,
    pub managed_mission: Option<String>,
    pub bin: String,
    pub model: String,
    pub permission_mode: String,
    pub resume: Option<String>,
    pub cwd: Option<String>,
    pub extra_args: Vec<String>,
    /// Rutas de plugins que el hijo carga (`CLAUDE_CODE_PLUGIN_DIRS`); vacío quita la variable heredada.
    pub plugin_dirs: Vec<String>,
    /// Texto que se añade al prompt de sistema; vacío no añade nada.
    pub system_prompt: String,
    /// Sandbox de Codex (`read-only`, `workspace-write`…); Claude y Cursor lo ignoran.
    pub sandbox: String,
    pub collaboration_mode: String,
    pub reasoning_effort: String,
}

impl HostConfig {
    /// Lanzamiento con la configuración común de un agente (sin plugins ni prompt de sistema).
    ///
    /// @param agent configuración efectiva (`Config::agent`).
    /// @param cwd carpeta de trabajo.
    /// @param resume sesión a retomar.
    pub fn from_agent(agent: crate::config::AgentCfg, cwd: Option<String>, resume: Option<String>) -> HostConfig {
        HostConfig {
            service_owned: false,
            session_id: None,
            managed_mission: None,
            bin: agent.bin,
            model: agent.model,
            permission_mode: agent.permission_mode,
            resume,
            cwd,
            extra_args: agent.extra_args,
            plugin_dirs: Vec::new(),
            system_prompt: String::new(),
            sandbox: agent.sandbox,
            collaboration_mode: agent.collaboration_mode,
            reasoning_effort: agent.reasoning_effort,
        }
    }
}

/// Hilo lector de stdout: traduce cada línea y, al cerrarse, avisa del fin con su causa.
///
/// Lee con líneas acotadas y tolera bytes que no son UTF-8 (se sustituyen), de modo que una línea
/// rara no corta la lectura en silencio ni deja la sesión sin aviso de fin.
///
/// @param stdout salida del hijo.
/// @param tx canal hacia la app.
/// @param finish produce el `HostMsg::Exited` una vez cerrado el stdout (ver `exit_reporter`).
fn read_stdout(stdout: impl std::io::Read, tx: &mpsc::Sender<HostMsg>, finish: impl FnOnce() -> HostMsg) {
    let mut receiver_gone = false;
    for_each_bounded_line(
        &mut BufReader::new(stdout),
        MAX_PROVIDER_LINE_BYTES,
        |line| {
            let events = parse_line(&String::from_utf8_lossy(line));
            receiver_gone = !events.is_empty() && tx.send(HostMsg::Events(events)).is_err();
            !receiver_gone
        },
        || {
            let _ = tx.send(HostMsg::Stderr(format!("línea de Claude descartada: supera {MAX_PROVIDER_LINE_BYTES} bytes")));
        },
    );
    if !receiver_gone {
        let _ = tx.send(finish());
    }
}

pub struct Host {
    /// Se conserva para matarlo y recogerlo al cerrar la pestaña.
    _child: ChildProc,
    stdin: ChildStdin,
    /// Contador para los ids de nuestras `control_request`.
    next_id: u64,
}

/// Identifica hijos administrados para que MCP les ofrezca solo lectura de su misión.
///
/// Además fija el entorno de servicio de todo agente: `AGENT_TEAM_SESSION_ID` solo existe si el agente
/// sirve a una sesión (se quita si el entorno heredado la traía de otra) y `AGENT_TEAM_RESTART_CHILD`
/// nunca se hereda.
pub fn configure_mission_env(command: &mut Command, cfg: &HostConfig) {
    command.env_remove(ENV_RESTART_CHILD);
    match &cfg.session_id {
        Some(id) => command.env(ENV_SESSION_ID, id),
        None => command.env_remove(ENV_SESSION_ID),
    };
    if let Some(id) = &cfg.managed_mission {
        command.env("AGENT_TEAM_MANAGED_MISSION", id);
    }
    if cfg.service_owned { command.env("AGENT_TEAM_SERVICE_OWNED", "1"); }
    #[cfg(unix)]
    if cfg.managed_mission.is_some() || cfg.service_owned {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
        #[cfg(target_os = "linux")]
        {
            let parent = std::process::id();
            // SAFETY: el hook solo usa syscalls async-signal-safe antes de exec.
            unsafe {
                command.pre_exec(move || {
                    if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) != 0 { return Err(std::io::Error::last_os_error()); }
                    if libc::getppid() as u32 != parent { return Err(std::io::Error::from_raw_os_error(libc::ECHILD)); }
                    Ok(())
                });
            }
        }
    }
}

/// Separador de las rutas de `CLAUDE_CODE_PLUGIN_DIRS`: el del PATH de cada sistema.
#[cfg(unix)]
const PLUGIN_DIRS_SEPARATOR: &str = ":";
/// Separador de las rutas de `CLAUDE_CODE_PLUGIN_DIRS`: el del PATH de cada sistema.
#[cfg(windows)]
const PLUGIN_DIRS_SEPARATOR: &str = ";";

/// Argumentos fijos del modo bidireccional más los configurables.
pub(crate) fn build_args(cfg: &HostConfig) -> Vec<String> {
    let mut args: Vec<String> = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-prompt-tool", "stdio"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    if !cfg.model.is_empty() {
        args.extend(["--model".into(), cfg.model.clone()]);
    }
    if !cfg.permission_mode.is_empty() {
        args.extend(["--permission-mode".into(), cfg.permission_mode.clone()]);
    }
    if let Some(id) = &cfg.resume {
        args.extend(["--resume".into(), id.clone()]);
    }
    // Los mods se cargan desde `env` de ~/.claude/settings.json; `--settings` tiene prioridad y fija los del hijo.
    let overrides = json!({ "env": { "CLAUDE_CODE_PLUGIN_DIRS": cfg.plugin_dirs.join(PLUGIN_DIRS_SEPARATOR) } });
    args.extend(["--settings".into(), overrides.to_string()]);
    if !cfg.system_prompt.is_empty() {
        args.extend(["--append-system-prompt".into(), cfg.system_prompt.clone()]);
    }
    args.extend(cfg.extra_args.iter().cloned());
    args
}

impl Host {
    /// Lanza `claude` y devuelve el anfitrión con el canal de líneas.
    ///
    /// @param cfg binario, modelo, modo de permisos y argumentos extra.
    /// @returns el anfitrión y el receptor de mensajes.
    /// @throws `io::Error` si el ejecutable no existe o no arranca.
    pub fn spawn(cfg: &HostConfig) -> std::io::Result<(Host, Receiver<HostMsg>)> {
        let mut command = crate::cli_resolve::command(&cfg.bin)?;
        configure_mission_env(&mut command, cfg);
        command.args(build_args(cfg));
        if cfg.plugin_dirs.is_empty() {
            command.env_remove("CLAUDE_CODE_PLUGIN_DIRS");
        } else {
            command.env("CLAUDE_CODE_PLUGIN_DIRS", cfg.plugin_dirs.join(PLUGIN_DIRS_SEPARATOR));
        }
        if let Some(dir) = &cfg.cwd {
            command.current_dir(dir);
        }
        let (child, stdin, stdout, stderr) = spawn_owned(&mut command)?;
        let (tx, rx) = mpsc::channel();
        let (err_done_tx, err_done) = mpsc::channel::<()>();
        let tail = forward_stderr_then(stderr, tx.clone(), Some(err_done_tx));
        let finish = exit_reporter(&child, tail, err_done);
        thread::spawn(move || read_stdout(stdout, &tx, finish));
        let mut host = Host { _child: child, stdin, next_id: 0 };
        // Pide la lista de comandos y el modo vigente sin esperar al primer mensaje. Si el hijo ya murió,
        // la escritura falla y el motivo llega por stderr y `Exited`: no es un error de arranque.
        let _ = host.control(json!({ "subtype": "initialize" }));
        Ok((host, rx))
    }

    /// Estado de salida si el proceso ya terminó, sin esperar.
    pub fn poll_exit(&self) -> Option<std::process::ExitStatus> {
        self._child.poll_exit()
    }

    fn send(&mut self, value: serde_json::Value) -> std::io::Result<()> {
        writeln!(self.stdin, "{value}")?;
        self.stdin.flush()
    }

    /// Envía un mensaje de usuario (también sirve para dar órdenes en medio de la sesión).
    pub fn send_user(&mut self, text: &str) -> std::io::Result<()> {
        self.send(json!({ "type": "user", "message": { "role": "user", "content": text } }))
    }

    /// Envía un mensaje de usuario con imágenes adjuntas (texto primero, luego un bloque `image` por adjunto).
    pub fn send_user_with_images(&mut self, text: &str, images: &[Attachment]) -> std::io::Result<()> {
        self.send(json!({ "type": "user", "message": { "role": "user", "content": user_content(text, images) } }))
    }

    /// Envía una petición de control con un id único; Claude responde con `control_response` (éxito o error).
    ///
    /// @param request objeto `{subtype, ...}`.
    /// @returns el id de la petición, para reconocer su respuesta.
    fn control(&mut self, request: serde_json::Value) -> std::io::Result<String> {
        self.next_id += 1;
        let request_id = format!("atc-{}", self.next_id);
        self.send(json!({ "type": "control_request", "request_id": request_id, "request": request }))?;
        Ok(request_id)
    }

    /// Interrumpe el turno en curso; la sesión sigue viva.
    pub fn interrupt(&mut self) -> std::io::Result<()> {
        self.control(json!({ "subtype": "interrupt" })).map(drop)
    }

    /// Cambia el modo de permisos de la sesión sin reiniciarla.
    ///
    /// @param mode modo de Claude (`default`, `acceptEdits`, `plan`, `auto`…); si no es válido, Claude responde con error.
    pub fn set_permission_mode(&mut self, mode: &str) -> std::io::Result<()> {
        self.control(json!({ "subtype": "set_permission_mode", "mode": mode })).map(drop)
    }

    /// Cambia el modelo de la sesión sin reiniciarla.
    ///
    /// @param model alias (`opus`, `sonnet`, `haiku`) o id completo.
    /// @returns el id de la petición, para saber si Claude la aceptó.
    pub fn set_model(&mut self, model: &str) -> std::io::Result<String> {
        self.control(json!({ "subtype": "set_model", "model": model }))
    }

    /// Responde una petición de control con una respuesta ya armada (permiso o pregunta).
    ///
    /// @param request_id id de la `control_request` recibida.
    /// @param response objeto `{behavior, updatedInput | message}`.
    pub fn respond(&mut self, request_id: &str, response: serde_json::Value) -> std::io::Result<()> {
        self.send(json!({ "type": "control_response", "response": { "subtype": "success", "request_id": request_id, "response": response } }))
    }

    /// Responde una petición de permiso.
    ///
    /// @param request_id id de la `control_request` recibida.
    /// @param reply permitir (con actualizaciones de permisos opcionales) o denegar con motivo.
    /// @param input entrada de la herramienta tal como llegó.
    pub fn answer_permission(&mut self, request_id: &str, reply: &PermissionReply, input: &serde_json::Value) -> std::io::Result<()> {
        self.respond(request_id, permission_response(reply, input))
    }
}

const DEFAULT_DENY: &str = "Denegado por el usuario";

/// Contenido de un mensaje con imágenes: el texto (si lo hay) y luego las imágenes.
fn user_content(text: &str, images: &[Attachment]) -> serde_json::Value {
    let mut blocks = Vec::with_capacity(images.len() + 1);
    if !text.trim().is_empty() {
        blocks.push(json!({ "type": "text", "text": text }));
    }
    blocks.extend(images.iter().map(Attachment::content_block));
    serde_json::Value::Array(blocks)
}

/// Cuerpo de la respuesta a un `can_use_tool`.
///
/// @param reply decisión del usuario.
/// @param input entrada de la herramienta tal como llegó.
/// @returns `{behavior: allow, updatedInput, updatedPermissions?}` o `{behavior: deny, message}`.
fn permission_response(reply: &PermissionReply, input: &serde_json::Value) -> serde_json::Value {
    match reply {
        PermissionReply::Allow(updates) if updates.is_empty() => json!({ "behavior": "allow", "updatedInput": input }),
        PermissionReply::Allow(updates) => json!({ "behavior": "allow", "updatedInput": input, "updatedPermissions": updates }),
        PermissionReply::Deny(reason) => json!({ "behavior": "deny", "message": if reason.trim().is_empty() { DEFAULT_DENY } else { reason.trim() } }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cfg() -> HostConfig {
        HostConfig { service_owned: false, session_id: None, managed_mission: None, bin: "claude".into(), model: "haiku".into(), permission_mode: "default".into(), resume: Some("abc".into()), cwd: None, extra_args: vec!["--strict-mcp-config".into()], plugin_dirs: Vec::new(), system_prompt: "plan".into(), sandbox: String::new(), collaboration_mode: String::new(), reasoning_effort: String::new() }
    }

    #[test]
    fn el_argv_incluye_modo_bidireccional_y_opciones() {
        let args = build_args(&cfg());
        assert!(args.windows(2).any(|w| w == ["--input-format", "stream-json"]));
        assert!(args.windows(2).any(|w| w == ["--permission-prompt-tool", "stdio"]));
        assert!(args.windows(2).any(|w| w == ["--resume", "abc"]));
        assert!(args.windows(2).any(|w| w == ["--append-system-prompt", "plan"]));
        assert!(args.windows(2).any(|w| w == ["--settings", r#"{"env":{"CLAUDE_CODE_PLUGIN_DIRS":""}}"#]), "sin plugins por defecto");
        assert_eq!(args.last().map(String::as_str), Some("--strict-mcp-config"));
    }

    fn env_of(command: &Command, key: &str) -> Option<Option<String>> {
        command.get_envs().find(|(k, _)| *k == key).map(|(_, v)| v.map(|v| v.to_string_lossy().into_owned()))
    }

    #[test]
    fn el_agente_recibe_su_sesion_y_nunca_la_marca_del_reinicio() {
        let mut command = Command::new("claude");
        let mut c = cfg();
        c.session_id = Some("s-1".into());
        configure_mission_env(&mut command, &c);
        assert_eq!(env_of(&command, ENV_SESSION_ID), Some(Some("s-1".into())));
        assert_eq!(env_of(&command, ENV_RESTART_CHILD), Some(None), "se quita la marca heredada");
        let mut other = Command::new("claude");
        c.session_id = None;
        configure_mission_env(&mut other, &c);
        assert_eq!(env_of(&other, ENV_SESSION_ID), Some(None), "sin sesión se quita la heredada");
    }

    #[cfg(unix)]
    fn script_cfg(name: &str, body: &str) -> (HostConfig, std::path::PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("host-exit-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("agent.sh");
        std::fs::write(&script, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
        let mut c = cfg();
        c.bin = script.to_string_lossy().into_owned();
        c.resume = None;
        (c, dir)
    }

    #[cfg(unix)]

    fn wait_exit(rx: &Receiver<HostMsg>) -> HostMsg {
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        loop {
            match rx.recv_timeout(deadline.saturating_duration_since(std::time::Instant::now())) {
                Ok(exited @ HostMsg::Exited { .. }) => return exited,
                Ok(_) => {}
                Err(error) => panic!("no llegó Exited: {error}"),
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn la_salida_lleva_el_codigo_y_la_ultima_linea_de_stderr() {
        let (c, dir) = script_cfg("code", "echo 'primera' >&2\necho 'sin red' >&2\nexit 3");
        let (_host, rx) = Host::spawn(&c).unwrap();
        match wait_exit(&rx) {
            HostMsg::Exited { code, signal, stderr_tail } => {
                assert_eq!((code, signal), (Some(3), None));
                assert_eq!(stderr_tail.as_deref(), Some("sin red"));
            }
            other => panic!("{other:?}"),
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn la_salida_por_senal_informa_la_senal() {
        let (c, dir) = script_cfg("signal", "kill -9 $$");
        let (_host, rx) = Host::spawn(&c).unwrap();
        match wait_exit(&rx) {
            HostMsg::Exited { code, signal, .. } => assert_eq!((code, signal), (None, Some(9))),
            other => panic!("{other:?}"),
        }
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn bytes_que_no_son_utf8_no_cortan_la_lectura_y_el_fin_se_informa() {
        let (tx, rx) = mpsc::channel();
        let input = b"\xff\xfe\n{\"type\":\"system\",\"subtype\":\"init\",\"session_id\":\"s\",\"model\":\"m\"}\n".to_vec();
        read_stdout(std::io::Cursor::new(input), &tx, || HostMsg::Exited { code: Some(0), signal: None, stderr_tail: None });
        let messages: Vec<HostMsg> = rx.try_iter().collect();
        assert!(messages.iter().any(|m| matches!(m, HostMsg::Events(_))), "la línea válida posterior llega: {messages:?}");
        assert!(matches!(messages.last(), Some(HostMsg::Exited { code: Some(0), .. })));
    }

    #[test]
    fn sin_modelo_ni_resume_no_los_pasa() {
        let mut c = cfg();
        c.model.clear();
        c.resume = None;
        let args = build_args(&c);
        assert!(!args.contains(&"--model".to_string()));
        assert!(!args.contains(&"--resume".to_string()));
    }

    #[test]
    fn el_mensaje_con_imagenes_lleva_texto_y_bloques_image() {
        let img = Attachment::from_bytes("a.png", &[0x89, b'P', b'N', b'G']).expect("png");
        let content = user_content("¿qué ves?", std::slice::from_ref(&img));
        assert_eq!(content[0], json!({"type": "text", "text": "¿qué ves?"}));
        assert_eq!(content[1]["source"]["media_type"], "image/png");
        assert_eq!(user_content("  ", &[img]).as_array().map(Vec::len), Some(1), "sin texto solo va la imagen");
    }

    #[test]
    fn las_respuestas_de_permiso_llevan_reglas_y_motivo() {
        let input = json!({"command": "ls"});
        assert_eq!(permission_response(&PermissionReply::Allow(Vec::new()), &input), json!({"behavior": "allow", "updatedInput": {"command": "ls"}}));
        let rule = json!({"type": "addRules", "destination": "localSettings"});
        assert_eq!(permission_response(&PermissionReply::Allow(vec![rule.clone()]), &input)["updatedPermissions"], json!([rule]));
        assert_eq!(permission_response(&PermissionReply::Deny(" usa rg ".into()), &input), json!({"behavior": "deny", "message": "usa rg"}));
        assert_eq!(permission_response(&PermissionReply::Deny(String::new()), &input)["message"], DEFAULT_DENY);
    }
}
