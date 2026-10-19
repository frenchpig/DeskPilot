//! RPC por socket Unix entre la TUI y el servidor MCP (pestañas vivas).

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::thread;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Variable de entorno con la ruta del socket (la fija la TUI al arrancar).
pub const SOCKET_ENV: &str = "AGENT_TEAM_TUI_SOCKET";

/// Petición que el hilo del socket entrega al bucle principal.
#[derive(Debug)]
pub enum RpcRequest {
    ListSessions { reply: Sender<String> },
    SendToSession { key: String, prompt: String, reply: Sender<String> },
    SessionSnapshot { key: String, reply: Sender<String> },
}

/// Estado que el bucle principal actualiza cada tick.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionSnap {
    pub key: String,
    pub label: String,
    pub cwd: String,
    pub backend: String,
    pub busy: bool,
    pub mission_id: Option<String>,
    pub plan_summary: Option<String>,
    pub last_assistant: Option<String>,
}

/// Servidor RPC; el hilo acepta conexiones y encola peticiones.
pub struct RpcServer {
    requests: Receiver<RpcRequest>,
    path: PathBuf,
}

impl RpcServer {
    /// Extrae peticiones pendientes del socket.
    pub fn drain(&self) -> Vec<RpcRequest> {
        let mut pending = Vec::new();
        drain_requests(&self.requests, &mut |r| pending.push(r));
        pending
    }
}

impl RpcServer {
    /// Enlaza `socket` en `dir` y arranca el hilo aceptador.
    pub fn bind(dir: &Path) -> std::io::Result<Self> {
        let path = dir.join("tui.sock");
        let _ = std::fs::remove_file(&path);
        let listener = UnixListener::bind(&path)?;
        listener.set_nonblocking(true)?;
        let (tx, rx) = mpsc::channel();
        let path_clone = path.clone();
        thread::spawn(move || accept_loop(listener, tx));
        // SAFETY: antes de spawn de sesiones.
        unsafe { std::env::set_var(SOCKET_ENV, path_clone.as_os_str()) };
        Ok(RpcServer { requests: rx, path })
    }

    /// Quita el socket al cerrar la TUI.
    pub fn shutdown(self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

fn accept_loop(listener: UnixListener, outbound: Sender<RpcRequest>) {
    loop {
        match listener.accept() {
            Ok((stream, _)) => {
                let tx = outbound.clone();
                thread::spawn(move || handle_client(stream, tx));
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                thread::sleep(std::time::Duration::from_millis(50));
            }
            Err(_) => break,
        }
    }
}

fn handle_client(stream: UnixStream, outbound: Sender<RpcRequest>) {
    let reader = BufReader::new(stream.try_clone().expect("clone stream"));
    let mut writer = stream;
    for line in reader.lines().map_while(Result::ok) {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(req) = serde_json::from_str::<Value>(&line) else {
            let _ = writeln!(writer, r#"{{"error":"JSON inválido"}}"#);
            continue;
        };
        let id = req.get("id").cloned().unwrap_or(Value::Null);
        let method = req["method"].as_str().unwrap_or("");
        let params = &req["params"];
        let (reply_tx, reply_rx) = mpsc::channel();
        let rpc = match method {
            "list_sessions" => RpcRequest::ListSessions { reply: reply_tx },
            "send_to_session" => {
                let key = params["key"].as_str().unwrap_or("").to_string();
                let prompt = params["prompt"].as_str().unwrap_or("").to_string();
                RpcRequest::SendToSession { key, prompt, reply: reply_tx }
            }
            "session_snapshot" => {
                let key = params["key"].as_str().unwrap_or("").to_string();
                RpcRequest::SessionSnapshot { key, reply: reply_tx }
            }
            _ => {
                let _ = writeln!(writer, r#"{{"id":{id},"error":"método desconocido"}}"#);
                continue;
            }
        };
        if outbound.send(rpc).is_err() {
            break;
        }
        let body = match reply_rx.recv_timeout(std::time::Duration::from_secs(30)) {
            Ok(text) => json!({ "id": id, "result": serde_json::from_str::<Value>(&text).unwrap_or(json!({ "text": text })) }),
            Err(_) => json!({ "id": id, "error": "timeout esperando a la TUI" }),
        };
        if writeln!(writer, "{}", body).and_then(|()| writer.flush()).is_err() {
            break;
        }
    }
}

/// Llama al RPC de la TUI desde el proceso MCP (bloqueante).
pub fn call(method: &str, params: Value) -> Result<Value, String> {
    let path = std::env::var(SOCKET_ENV).map_err(|_| "no hay TUI en marcha (falta AGENT_TEAM_TUI_SOCKET)".to_string())?;
    let mut stream = UnixStream::connect(&path).map_err(|e| format!("no se pudo conectar a la TUI: {e}"))?;
    let id = crate::store::now_secs();
    let line = json!({ "id": id, "method": method, "params": params }).to_string();
    writeln!(stream, "{line}").and_then(|()| stream.flush()).map_err(|e| e.to_string())?;
    let mut reader = BufReader::new(stream);
    let mut buf = String::new();
    reader.read_line(&mut buf).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(buf.trim()).map_err(|e| e.to_string())?;
    if let Some(err) = v.get("error") {
        return Err(err.as_str().unwrap_or("error").to_string());
    }
    Ok(v["result"].clone())
}

/// Drena peticiones RPC pendientes (desde el bucle de la app).
pub fn drain_requests(rx: &Receiver<RpcRequest>, handler: &mut impl FnMut(RpcRequest)) {
    loop {
        match rx.try_recv() {
            Ok(req) => handler(req),
            Err(TryRecvError::Empty) => break,
            Err(TryRecvError::Disconnected) => break,
        }
    }
}

