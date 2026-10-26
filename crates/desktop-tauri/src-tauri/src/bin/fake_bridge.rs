//! Puente falso para las pruebas del escritorio: habla el protocolo NDJSON v1 con latencia,
//! cortes y tramas problemáticas controlados por variables de entorno.
//!
//! Variables (todas opcionales):
//! - `FAKE_BRIDGE_MODE`: `normal` (por defecto), `no_hello` (muere sin saludar y escribe un error
//!   UTF-16 a stderr), `hang` (nunca saluda), `bad_hello_version`, `silent` (saluda y calla, sin latidos).
//! - `FAKE_BRIDGE_LATENCY_MS`: espera antes de cada respuesta (en hilos: las respuestas se cruzan).
//! - `FAKE_BRIDGE_MAX_INFLIGHT`: valor anunciado en el saludo (16 por defecto).
//! - `FAKE_BRIDGE_STATE_DIR`: directorio compartido entre procesos con `received.log` y `executed.log`
//!   (hace de deduplicación durable del servicio para `session_command`).
//! - `FAKE_BRIDGE_CUT_ONCE`: si el archivo no existe, la primera `session_command` se ejecuta,
//!   se registra y el proceso muere sin responder (corte con efecto desconocido).
//! - `FAKE_BRIDGE_FEATURES`: lista separada por comas para el saludo.
//!
//! Métodos: `status`, `echo` (devuelve `params`), `sleep` (`params.ms`), `session_command`
//! (`params.request_id`), `ghost` (responde `transport_error` con `id: null`) y `die` (sale).

use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use agent_team_protocol::bridge::{BRIDGE_VERSION, BridgeFrame, ErrorCode, Hello, LOCAL_METHODS, MAX_FRAME_BYTES, MAX_REPLY_BYTES, MAX_REPLY_FRAME_BYTES, Reply, TransportError};
use serde_json::{Value, json};

type Out = Arc<Mutex<std::io::Stdout>>;

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

fn send(out: &Out, frame: &BridgeFrame) {
    let bytes = frame.encode().expect("trama serializable");
    let mut guard = out.lock().unwrap_or_else(|e| e.into_inner());
    if guard.write_all(&bytes).and_then(|()| guard.flush()).is_err() {
        std::process::exit(0);
    }
}

fn append(dir: &Option<PathBuf>, file: &str, line: &str) {
    if let Some(dir) = dir {
        let mut handle = std::fs::OpenOptions::new().create(true).append(true).open(dir.join(file)).expect("registro de prueba");
        writeln!(handle, "{line}").expect("escritura de prueba");
    }
}

fn executed_before(dir: &Option<PathBuf>, id: &str) -> bool {
    dir.as_ref().and_then(|d| std::fs::read_to_string(d.join("executed.log")).ok()).is_some_and(|text| text.lines().any(|l| l == id))
}

fn hello(max_inflight: usize) -> Hello {
    let features = env("FAKE_BRIDGE_FEATURES")
        .map(|list| list.split(',').map(str::to_owned).collect())
        .unwrap_or_else(|| ["board_rev", "sessions_watch_wait_v1", "snapshot_delta_v1", "library_v1"].map(String::from).to_vec());
    Hello {
        v: if env("FAKE_BRIDGE_MODE").as_deref() == Some("bad_hello_version") { 99 } else { BRIDGE_VERSION },
        bridge: "fake".into(),
        max_inflight,
        max_request: MAX_FRAME_BYTES,
        max_reply: MAX_REPLY_BYTES,
        max_reply_frame: MAX_REPLY_FRAME_BYTES,
        ping_secs: 10,
        local: LOCAL_METHODS.iter().map(|s| (*s).to_owned()).collect(),
        features,
        started: false,
    }
}

fn answer(method: &str, params: &Value, dir: &Option<PathBuf>) -> Value {
    match method {
        "status" => json!({"version":1,"result":{"instance":"fake","protocol":1,"pid":1,"features":hello(1).features}}),
        "echo" => json!({"version":1,"result":params}),
        "sleep" => {
            std::thread::sleep(Duration::from_millis(params["ms"].as_u64().unwrap_or(0)));
            json!({"version":1,"result":{"slept":params["ms"]}})
        }
        "session_command" => {
            let id = params["request_id"].as_str().unwrap_or("");
            let deduped = executed_before(dir, id);
            if !deduped {
                append(dir, "executed.log", id);
            }
            json!({"version":1,"result":{"ok":{"request_id":id,"deduped":deduped}}})
        }
        _ => json!({"version":1,"error":format!("método desconocido: {method}")}),
    }
}

fn main() {
    let mode = env("FAKE_BRIDGE_MODE").unwrap_or_else(|| "normal".into());
    if mode == "no_hello" {
        let text: Vec<u8> = "Wsl/Service/WSL_E_DISTRO_NOT_FOUND\r\n".encode_utf16().flat_map(u16::to_le_bytes).collect();
        let mut stderr = std::io::stderr();
        let _ = stderr.write_all(&[0xFF, 0xFE]).and_then(|()| stderr.write_all(&text));
        std::process::exit(1);
    }
    if mode == "hang" {
        std::thread::sleep(Duration::from_secs(3600));
    }
    let out: Out = Arc::new(Mutex::new(std::io::stdout()));
    let outstanding = Arc::new(AtomicUsize::new(0));
    let max_inflight = env("FAKE_BRIDGE_MAX_INFLIGHT").and_then(|v| v.parse().ok()).unwrap_or(16);
    let latency = env("FAKE_BRIDGE_LATENCY_MS").and_then(|v| v.parse::<u64>().ok()).map(Duration::from_millis);
    let dir = env("FAKE_BRIDGE_STATE_DIR").map(PathBuf::from);
    let cut_once = env("FAKE_BRIDGE_CUT_ONCE").map(PathBuf::from);
    send(&out, &BridgeFrame::Hello(hello(max_inflight)));
    if mode == "silent" {
        std::thread::sleep(Duration::from_secs(3600));
    }
    let stdin = std::io::stdin();
    for line in stdin.lock().split(b'\n') {
        let Ok(line) = line else { break };
        let Ok(BridgeFrame::Req(req)) = BridgeFrame::decode(&line) else { continue };
        let params: Value = req.params.as_ref().and_then(|raw| serde_json::from_str(raw.get()).ok()).unwrap_or(Value::Null);
        append(&dir, "received.log", &format!("{} {}", req.method, params["request_id"].as_str().unwrap_or("")));
        match req.method.as_str() {
            "die" => std::process::exit(3),
            "ghost" => {
                send(&out, &BridgeFrame::TransportError(TransportError { id: None, code: ErrorCode::BadFrame, message: "ilegible".into() }));
                continue;
            }
            "session_command" => {
                if let Some(marker) = cut_once.as_ref().filter(|m| !m.exists()) {
                    let id = params["request_id"].as_str().unwrap_or("");
                    append(&dir, "executed.log", id);
                    std::fs::write(marker, b"cortado").expect("marca de corte");
                    std::process::exit(2);
                }
            }
            _ => {}
        }
        if outstanding.fetch_add(1, Ordering::SeqCst) >= max_inflight {
            outstanding.fetch_sub(1, Ordering::SeqCst);
            send(&out, &BridgeFrame::TransportError(TransportError { id: Some(req.id), code: ErrorCode::Busy, message: "demasiadas en vuelo".into() }));
            continue;
        }
        let out = out.clone();
        let dir = dir.clone();
        let outstanding = outstanding.clone();
        std::thread::spawn(move || {
            if let Some(latency) = latency {
                std::thread::sleep(latency);
            }
            let body = answer(&req.method, &params, &dir);
            let reply = Reply::from_bytes(req.id, serde_json::to_vec(&body).expect("json")).expect("respuesta válida");
            outstanding.fetch_sub(1, Ordering::SeqCst);
            send(&out, &BridgeFrame::Reply(reply));
        });
    }
}
