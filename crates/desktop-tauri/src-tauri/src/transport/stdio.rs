//! Conexión multiplexada con el puente `agent-team-claude bridge` por stdin/stdout de un proceso
//! hijo (en Windows, `wsl.exe -d <distro> --exec <ruta> bridge`).
//!
//! Una línea NDJSON por trama (`protocol::bridge`). Las peticiones se multiplexan por `id`
//! respetando `max_inflight` del saludo. Un `transport_error` sin `id` no se puede atribuir, por eso
//! cada llamada tiene su propio plazo. Nada de lo que hay aquí envía `stop`, `service` o `run`.

use std::collections::HashMap;
use std::ffi::OsString;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use agent_team_protocol::bridge::{
    BRIDGE_VERSION, BridgeFrame, ErrorCode, MAX_REPLY_FRAME_BYTES, Req, TransportError,
};
use serde_json::Value;
use serde_json::value::RawValue;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Notify, OwnedSemaphorePermit, Semaphore, mpsc, oneshot, watch};

use super::wsl::decode_console_text;
use super::{BoxFuture, Connection, LinkInfo, Transport, validate_method};
use crate::error::{CallError, decode_service_body};

/// Espera máxima al saludo (incluye el arranque en frío de WSL y, si hace falta, del servicio).
pub const HELLO_TIMEOUT: Duration = Duration::from_secs(25);
/// Una entrada abandonada por plazo vencido se descarta si el puente no responde en este tiempo.
const ABANDON_TTL: Duration = Duration::from_secs(60);
/// Bytes de stderr que se conservan para diagnóstico.
const STDERR_TAIL_BYTES: usize = 16 * 1024;
/// Cola de salida hacia el puente.
const WRITE_QUEUE: usize = 64;
/// Banderas de creación de proceso para que `wsl.exe` no abra una consola.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Cómo lanzar el proceso del puente.
#[derive(Debug, Clone)]
pub struct StdioSpec {
    pub program: OsString,
    pub args: Vec<OsString>,
    pub envs: Vec<(OsString, OsString)>,
    pub label: String,
    pub hello_timeout: Duration,
}

/// Transporte que lanza el puente como proceso hijo.
#[derive(Debug, Clone)]
pub struct StdioTransport {
    spec: StdioSpec,
}

impl StdioTransport {
    pub fn new(spec: StdioSpec) -> Self {
        Self { spec }
    }
}

impl Transport for StdioTransport {
    fn label(&self) -> String {
        self.spec.label.clone()
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        Box::pin(async move { Ok(StdioConnection::spawn(&self.spec).await? as Arc<dyn Connection>) })
    }
}

enum Outcome {
    Reply(Box<RawValue>),
    Error(TransportError),
}

struct Slot {
    tx: Option<oneshot::Sender<Outcome>>,
    /// El permiso se libera al responder el puente (no al vencer el plazo del cliente).
    _permit: OwnedSemaphorePermit,
    abandoned: Option<Instant>,
}

struct Shared {
    pending: Mutex<HashMap<u64, Slot>>,
    closed: watch::Sender<Option<String>>,
    kill: Notify,
    last_frame: Mutex<Instant>,
    stderr: Mutex<Vec<u8>>,
}

impl Shared {
    fn closed_reason(&self) -> Option<String> {
        self.closed.borrow().clone()
    }

    /// Marca la conexión como cerrada, descarta lo pendiente y pide matar el proceso.
    fn close(&self, reason: impl Into<String>) {
        let reason = reason.into();
        self.closed.send_if_modified(|current| {
            if current.is_some() {
                return false;
            }
            *current = Some(reason);
            true
        });
        self.kill.notify_one();
        let drained = std::mem::take(&mut *self.pending.lock().unwrap_or_else(|e| e.into_inner()));
        drop(drained);
    }

    fn stderr_text(&self) -> String {
        decode_console_text(&self.stderr.lock().unwrap_or_else(|e| e.into_inner()))
    }

    fn resolve(&self, id: u64, outcome: Outcome) {
        let slot = self.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
        if let Some(Slot { tx: Some(tx), .. }) = slot {
            let _ = tx.send(outcome);
        }
    }
}

/// Conexión viva con un puente por stdio.
pub struct StdioConnection {
    info: LinkInfo,
    shared: Arc<Shared>,
    writer: mpsc::Sender<Vec<u8>>,
    slots: Arc<Semaphore>,
    next_id: AtomicU64,
}

impl Drop for StdioConnection {
    fn drop(&mut self) {
        self.shared.close("conexión descartada");
    }
}

/// Lee una línea acotada sin el salto final.
///
/// @param limit bytes máximos de la línea.
/// @returns `false` si el flujo terminó (una línea incompleta se descarta).
/// @throws `InvalidData` si la línea supera `limit`.
pub async fn read_frame<R: AsyncBufRead + Unpin>(reader: &mut R, buf: &mut Vec<u8>, limit: usize) -> std::io::Result<bool> {
    buf.clear();
    loop {
        let available = reader.fill_buf().await?;
        if available.is_empty() {
            return Ok(false);
        }
        let newline = available.iter().position(|b| *b == b'\n');
        let take = newline.unwrap_or(available.len());
        if buf.len() + take > limit {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "trama del puente demasiado grande"));
        }
        buf.extend_from_slice(&available[..take]);
        reader.consume(take + usize::from(newline.is_some()));
        if newline.is_some() {
            return Ok(true);
        }
    }
}

impl StdioConnection {
    /// Lanza el proceso, espera el saludo y arranca las tareas lectora, escritora y de vigilancia.
    ///
    /// @throws `Unavailable` si no arranca, no saluda a tiempo o termina antes del saludo
    ///   (incluye el stderr decodificado); `IncompatibleVersion` si la versión del puente no coincide.
    pub async fn spawn(spec: &StdioSpec) -> Result<Arc<Self>, CallError> {
        let mut command = Command::new(&spec.program);
        command.args(&spec.args).envs(spec.envs.iter().map(|(k, v)| (k, v))).kill_on_drop(true);
        command.stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped());
        #[cfg(windows)]
        command.creation_flags(CREATE_NO_WINDOW);
        let mut child = command.spawn().map_err(|e| CallError::unavailable(format!("no se pudo iniciar {}: {e}", spec.label)))?;
        let (stdin, stdout, stderr) = match (child.stdin.take(), child.stdout.take(), child.stderr.take()) {
            (Some(i), Some(o), Some(e)) => (i, o, e),
            _ => return Err(CallError::unavailable("el proceso del puente no expone stdio")),
        };
        let (closed, _) = watch::channel(None);
        let shared = Arc::new(Shared {
            pending: Mutex::default(),
            closed,
            kill: Notify::new(),
            last_frame: Mutex::new(Instant::now()),
            stderr: Mutex::default(),
        });
        let stderr_task = tokio::spawn(collect_stderr(stderr, shared.clone()));
        let mut reader = BufReader::with_capacity(64 * 1024, stdout);
        let mut line = Vec::new();
        let hello = match tokio::time::timeout(spec.hello_timeout, read_frame(&mut reader, &mut line, 1024 * 1024)).await {
            Ok(Ok(true)) => BridgeFrame::decode(&line),
            Ok(Ok(false)) => Err("el puente cerró la salida antes del saludo".to_owned()),
            Ok(Err(error)) => Err(error.to_string()),
            Err(_) => Err(format!("el puente no saludó en {} s", spec.hello_timeout.as_secs())),
        };
        let hello = match hello {
            Ok(BridgeFrame::Hello(hello)) => hello,
            other => {
                let reason = match other {
                    Ok(_) => "la primera trama del puente no es un saludo".to_owned(),
                    Err(reason) => reason,
                };
                let status = tokio::time::timeout(Duration::from_millis(400), child.wait()).await;
                let _ = child.start_kill();
                let _ = tokio::time::timeout(Duration::from_millis(300), stderr_task).await;
                let detail = shared.stderr_text();
                let exit = match status {
                    Ok(Ok(status)) => format!(" ({status})"),
                    _ => String::new(),
                };
                let suffix = if detail.is_empty() { String::new() } else { format!(": {detail}") };
                return Err(CallError::unavailable(format!("{} — {reason}{exit}{suffix}", spec.label)));
            }
        };
        if hello.v != BRIDGE_VERSION {
            let _ = child.start_kill();
            return Err(CallError::IncompatibleVersion);
        }
        let max_inflight = hello.max_inflight.clamp(1, 64);
        let info = LinkInfo {
            max_inflight,
            features: hello.features.clone(),
            started: hello.started,
            transport: spec.label.clone(),
            local: hello.local.clone(),
            max_request: hello.max_request,
        };
        let frame_limit = hello.max_reply_frame.clamp(1024 * 1024, MAX_REPLY_FRAME_BYTES);
        let stale_after = Duration::from_secs(hello.ping_secs.max(1).saturating_mul(3)).max(Duration::from_secs(15));
        let (writer, queue) = mpsc::channel(WRITE_QUEUE);
        tokio::spawn(write_frames(stdin, queue, shared.clone()));
        tokio::spawn(read_frames(reader, frame_limit, shared.clone()));
        tokio::spawn(watch_child(child, shared.clone()));
        tokio::spawn(watchdog(shared.clone(), stale_after));
        Ok(Arc::new(Self { info, shared, writer, slots: Arc::new(Semaphore::new(max_inflight)), next_id: AtomicU64::new(1) }))
    }

    async fn call_inner(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, CallError> {
        validate_method(method)?;
        if let Some(reason) = self.shared.closed_reason() {
            return Err(CallError::unavailable(reason));
        }
        let deadline = tokio::time::Instant::now() + timeout;
        let raw = serde_json::to_string(&params).ok().and_then(|text| RawValue::from_string(text).ok()).ok_or_else(|| CallError::invalid("parámetros no serializables"))?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let frame = BridgeFrame::Req(Req { id, method: method.to_owned(), params: Some(raw) })
            .encode()
            .map_err(|e| CallError::invalid(e.to_string()))?;
        if frame.len() > self.info.max_request {
            return Err(CallError::invalid("petición demasiado grande"));
        }
        let permit = match tokio::time::timeout_at(deadline, self.slots.clone().acquire_owned()).await {
            Ok(Ok(permit)) => permit,
            _ => return Err(CallError::unavailable("el puente está saturado")),
        };
        let (tx, rx) = oneshot::channel();
        self.shared.pending.lock().unwrap_or_else(|e| e.into_inner()).insert(id, Slot { tx: Some(tx), _permit: permit, abandoned: None });
        if self.writer.send(frame).await.is_err() {
            self.shared.pending.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
            return Err(CallError::unavailable(self.shared.closed_reason().unwrap_or_else(|| "puente cerrado".into())));
        }
        match tokio::time::timeout_at(deadline, rx).await {
            Ok(Ok(Outcome::Reply(body))) => decode_service_body(body.get()),
            Ok(Ok(Outcome::Error(error))) => Err(map_transport_error(&error)),
            Ok(Err(_)) => Err(CallError::unknown(self.shared.closed_reason().unwrap_or_else(|| "se perdió la conexión con el puente".into()))),
            Err(_) => {
                if let Some(slot) = self.shared.pending.lock().unwrap_or_else(|e| e.into_inner()).get_mut(&id) {
                    slot.abandoned = Some(Instant::now());
                }
                Err(CallError::unknown(format!("sin respuesta de {method} en {} ms", timeout.as_millis())))
            }
        }
    }
}

impl Connection for StdioConnection {
    fn info(&self) -> &LinkInfo {
        &self.info
    }

    fn call(&self, method: &str, params: Value, timeout: Duration) -> BoxFuture<'_, Result<Value, CallError>> {
        let method = method.to_owned();
        Box::pin(async move { self.call_inner(&method, params, timeout).await })
    }

    fn closed(&self) -> BoxFuture<'_, String> {
        let mut rx = self.shared.closed.subscribe();
        Box::pin(async move {
            loop {
                if let Some(reason) = rx.borrow_and_update().clone() {
                    return reason;
                }
                if rx.changed().await.is_err() {
                    return "conexión descartada".to_owned();
                }
            }
        })
    }

    fn is_closed(&self) -> bool {
        self.shared.closed_reason().is_some()
    }

    fn close(&self, reason: &str) {
        self.shared.close(reason);
    }
}

/// Traduce un `transport_error` del puente a la clasificación de reintentos del escritorio.
fn map_transport_error(error: &TransportError) -> CallError {
    let message = if error.message.is_empty() { format!("{:?}", error.code) } else { error.message.clone() };
    match error.code {
        ErrorCode::Unavailable | ErrorCode::Busy | ErrorCode::ServiceUnavailable => CallError::Unavailable { message, retry_after_ms: None },
        ErrorCode::BadFrame | ErrorCode::TooLarge | ErrorCode::MethodRejected | ErrorCode::InvalidMethod | ErrorCode::DuplicateId => {
            CallError::InvalidRequest { message }
        }
        ErrorCode::InvalidResponse => CallError::InvalidResponse { message },
        ErrorCode::OutcomeUnknown | ErrorCode::Internal | ErrorCode::Unknown => CallError::OutcomeUnknown { message },
    }
}

async fn write_frames(mut stdin: tokio::process::ChildStdin, mut queue: mpsc::Receiver<Vec<u8>>, shared: Arc<Shared>) {
    while let Some(frame) = queue.recv().await {
        if let Err(error) = stdin.write_all(&frame).await.and(stdin.flush().await) {
            shared.close(format!("no se pudo escribir al puente: {error}"));
            return;
        }
    }
}

async fn read_frames(mut reader: BufReader<tokio::process::ChildStdout>, limit: usize, shared: Arc<Shared>) {
    let mut line = Vec::new();
    loop {
        match read_frame(&mut reader, &mut line, limit).await {
            Ok(true) => {}
            Ok(false) => return shared.close(format!("el puente cerró la salida{}", stderr_suffix(&shared))),
            Err(error) => return shared.close(format!("lectura del puente: {error}")),
        }
        if line.is_empty() {
            continue;
        }
        *shared.last_frame.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
        match BridgeFrame::decode(&line) {
            Ok(BridgeFrame::Reply(reply)) => shared.resolve(reply.id, Outcome::Reply(reply.body)),
            Ok(BridgeFrame::TransportError(error)) => {
                if let Some(id) = error.id {
                    shared.resolve(id, Outcome::Error(error));
                }
            }
            Ok(_) => {}
            Err(error) => return shared.close(format!("trama inválida del puente: {error}")),
        }
    }
}

fn stderr_suffix(shared: &Shared) -> String {
    let text = shared.stderr_text();
    if text.is_empty() { String::new() } else { format!(": {text}") }
}

async fn collect_stderr(mut stderr: tokio::process::ChildStderr, shared: Arc<Shared>) {
    let mut chunk = [0u8; 2048];
    loop {
        match stderr.read(&mut chunk).await {
            Ok(0) | Err(_) => return,
            Ok(n) => {
                let mut tail = shared.stderr.lock().unwrap_or_else(|e| e.into_inner());
                tail.extend_from_slice(&chunk[..n]);
                if tail.len() > STDERR_TAIL_BYTES {
                    let excess = tail.len() - STDERR_TAIL_BYTES;
                    tail.drain(..excess);
                }
            }
        }
    }
}

async fn watch_child(mut child: tokio::process::Child, shared: Arc<Shared>) {
    tokio::select! {
        status = child.wait() => {
            let detail = match status {
                Ok(status) => status.to_string(),
                Err(error) => error.to_string(),
            };
            tokio::time::sleep(Duration::from_millis(50)).await;
            shared.close(format!("el puente terminó ({detail}){}", stderr_suffix(&shared)));
        }
        () = shared.kill.notified() => {
            let _ = child.start_kill();
            let _ = child.wait().await;
        }
    }
}

/// Cierra si el puente deja de enviar latidos y descarta peticiones abandonadas hace tiempo.
async fn watchdog(shared: Arc<Shared>, stale_after: Duration) {
    let mut tick = tokio::time::interval(Duration::from_secs(1));
    loop {
        tick.tick().await;
        if shared.closed_reason().is_some() {
            return;
        }
        let silent = shared.last_frame.lock().unwrap_or_else(|e| e.into_inner()).elapsed();
        if silent > stale_after {
            return shared.close(format!("el puente no envía latidos desde hace {} s", silent.as_secs()));
        }
        shared.pending.lock().unwrap_or_else(|e| e.into_inner()).retain(|_, slot| slot.abandoned.is_none_or(|at| at.elapsed() < ABANDON_TTL));
    }
}
