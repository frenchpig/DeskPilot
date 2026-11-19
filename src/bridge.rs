//! Puente stdio hacia el servicio local: `agent-team-claude bridge`.
//!
//! Lo lanza un cliente remoto (la app de escritorio vía `wsl.exe`) y habla NDJSON v1 por
//! stdin/stdout (ver `agent_team_protocol::bridge`). Cada petición abre su propia conexión
//! al socket del servicio y su respuesta vuelve envuelta sin reserializar. El puente no
//! escucha en red, nunca detiene ni reinicia el servicio (solo lo arranca si `status` falla)
//! y en los logs (stderr) solo escribe metadatos, nunca parámetros ni respuestas.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, Read, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use agent_team_client::transport::{Transport, UnixTransport};
use agent_team_client::{Error as ClientError, encode_raw};
use agent_team_protocol::bridge::{
    BRIDGE_VERSION, BridgeFrame, ErrorCode, Hello, LOCAL_METHODS, MAX_FRAME_BYTES, MAX_INFLIGHT, MAX_METHOD_BYTES, MAX_REPLY_BYTES,
    MAX_REPLY_FRAME_BYTES, METHOD_PUT_FILE, METHOD_WSLPATH, PING_INTERVAL_SECS, REJECTED_METHODS, Reply, Req, TransportError,
};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::Deserialize;
use serde_json::value::RawValue;
use serde_json::{Value, json};

use crate::service;

/// Tamaño máximo de un archivo subido por `bridge_put_file`.
const MAX_UPLOAD_BYTES: u64 = 16 * 1024 * 1024;
/// Vida de un archivo subido antes de que el puente lo borre.
const UPLOAD_TTL: Duration = Duration::from_secs(30 * 60);
/// Subidas simultáneas en curso por puente.
const MAX_ACTIVE_UPLOADS: usize = 8;
const MAX_UPLOAD_NAME_BYTES: usize = 100;
const MAX_WSLPATH_INPUT_BYTES: usize = 4096;
const WSLPATH_TIMEOUT: Duration = Duration::from_secs(5);
const WSLPATH_BIN: &str = "wslpath";
/// Espera máxima, tras EOF de stdin, a que terminen las peticiones ya enviadas al servicio.
const DRAIN_GRACE: Duration = Duration::from_secs(2);
/// Bytes que puede acumular la cola de salida antes de frenar a los workers. Una trama
/// mayor que el presupuesto entra igualmente cuando la cola está vacía.
const OUTBOX_BYTES: usize = MAX_REPLY_BYTES;
/// Cuota global del directorio de subidas (todas las subidas vivas, de cualquier puente).
const UPLOADS_QUOTA_BYTES: u64 = 128 * 1024 * 1024;
const UPLOADS_QUOTA_ENTRIES: usize = 64;
/// Bytes iniciales de una trama descartada de los que se intenta extraer el `id`.
const ID_PREFIX_BYTES: usize = 256;
const UPLOADS_SUBDIR: &str = "uploads";

pub type Recover = Box<dyn Fn() -> Result<(), String> + Send + Sync>;
type Failure = (ErrorCode, String);

/// Servicio acompañante: aloja sesiones, proyectos, ajustes y biblioteca cuando el servicio
/// habitual es anterior a las sesiones compartidas. El habitual conserva las misiones.
pub struct Companion {
    pub transport: Arc<dyn Transport>,
    pub recover: Recover,
}

/// Ajustes del puente, separados de la lógica para poder probarla con valores propios.
pub struct Settings {
    pub uploads_dir: PathBuf,
    pub wslpath_bin: PathBuf,
    pub ping_interval: Duration,
    pub upload_ttl: Duration,
    pub drain_grace: Duration,
    pub companion: Option<Companion>,
    /// Relevo del puente cuando el servicio o su propio binario fueron reemplazados.
    pub retire: Option<Retire>,
}

/// Cuándo y cómo termina el puente para que el supervisor del cliente lo relance con el binario
/// nuevo (y un `hello` con las capacidades del servicio nuevo).
pub struct Retire {
    /// Motivo para retirarse, o `None` mientras el puente siga vigente; se consulta en cada latido.
    pub reason: Box<dyn Fn() -> Option<String> + Send + Sync>,
    /// Termina el proceso; en producción `exit(0)`. Se llama tras vaciar las respuestas en curso.
    pub exit: Box<dyn Fn() + Send + Sync>,
}

impl Settings {
    /// Valores de producción para un directorio de subidas dado.
    pub fn new(uploads_dir: PathBuf) -> Self {
        Self {
            uploads_dir,
            wslpath_bin: PathBuf::from(WSLPATH_BIN),
            ping_interval: Duration::from_secs(PING_INTERVAL_SECS),
            upload_ttl: UPLOAD_TTL,
            drain_grace: DRAIN_GRACE,
            companion: None,
            retire: None,
        }
    }
}

/// `true` si el método lo atiende el servicio habitual aunque exista acompañante: misiones y equipos.
fn stays_on_primary(method: &str) -> bool {
    method.starts_with("mission_") || method.starts_with("team_")
}

/// Cola de salida acotada por bytes, consumida por el escritor único de stdout.
///
/// Los workers se frenan en `push` cuando la cola supera su presupuesto, de modo que las
/// respuestas grandes no se acumulan sin límite. Una trama mayor que el presupuesto se
/// admite cuando la cola está vacía.
struct Outbox {
    state: Mutex<OutboxState>,
    changed: Condvar,
    budget: usize,
}

#[derive(Default)]
struct OutboxState {
    lines: VecDeque<Vec<u8>>,
    bytes: usize,
    /// No se aceptarán más tramas; el escritor termina al vaciar la cola.
    closing: bool,
    /// El escritor murió: se descarta todo y nadie espera.
    dead: bool,
    /// El escritor sacó una trama y aún la está escribiendo.
    writing: bool,
}

impl Outbox {
    fn new(budget: usize) -> Self {
        Self { state: Mutex::new(OutboxState::default()), changed: Condvar::new(), budget }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, OutboxState> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Encola `line` esperando espacio y, mientras sigue dentro de la sección crítica de la
    /// cola, ejecuta `release`. Así el escritor no puede entregar la trama (y el cliente no
    /// puede reutilizar el id) antes de que `release` haya liberado la reserva.
    ///
    /// Si el escritor murió o la cola se cerró, descarta la trama pero ejecuta `release`.
    fn push(&self, line: Vec<u8>, release: impl FnOnce()) {
        let mut state = self.lock();
        while !state.dead && !state.closing && state.bytes > 0 && state.bytes + line.len() > self.budget {
            state = self.changed.wait(state).unwrap_or_else(|e| e.into_inner());
        }
        if !state.dead && !state.closing {
            state.bytes += line.len();
            state.lines.push_back(line);
            self.changed.notify_all();
        }
        release();
    }

    /// Encola `line` solo si cabe sin esperar; devuelve `false` si se descartó.
    fn try_push(&self, line: Vec<u8>) -> bool {
        let mut state = self.lock();
        if state.dead || state.closing || (state.bytes > 0 && state.bytes + line.len() > self.budget) {
            return false;
        }
        state.bytes += line.len();
        state.lines.push_back(line);
        self.changed.notify_all();
        true
    }

    /// Siguiente trama para escribir; `None` cuando la cola se cerró y quedó vacía.
    fn pop(&self) -> Option<Vec<u8>> {
        let mut state = self.lock();
        loop {
            if let Some(line) = state.lines.pop_front() {
                state.bytes -= line.len();
                state.writing = true;
                self.changed.notify_all();
                return Some(line);
            }
            if state.closing || state.dead {
                return None;
            }
            state = self.changed.wait(state).unwrap_or_else(|e| e.into_inner());
        }
    }

    /// Deja de aceptar tramas; el escritor vacía lo pendiente y termina.
    fn close(&self) {
        self.lock().closing = true;
        self.changed.notify_all();
    }

    /// El escritor terminó de escribir (o descartar) la trama que sacó.
    fn written(&self) {
        self.lock().writing = false;
        self.changed.notify_all();
    }

    /// Espera hasta `limit` a que no quede nada por escribir; `false` si venció el plazo.
    fn wait_flushed(&self, limit: Duration) -> bool {
        let deadline = Instant::now() + limit;
        let mut state = self.lock();
        while !state.dead && (!state.lines.is_empty() || state.writing) {
            let Some(left) = deadline.checked_duration_since(Instant::now()) else { return false };
            state = self.changed.wait_timeout(state, left).unwrap_or_else(|e| e.into_inner()).0;
        }
        true
    }

    /// El escritor no puede seguir: descarta lo pendiente y libera a quienes esperan.
    fn abandon(&self) {
        let mut state = self.lock();
        state.dead = true;
        state.lines.clear();
        state.bytes = 0;
        self.changed.notify_all();
    }
}

/// Registro de peticiones en curso: tope de `MAX_INFLIGHT` e ids sin repetir.
struct Inflight {
    ids: Mutex<HashSet<u64>>,
    idle: Condvar,
}

/// Reserva de un id en curso; se libera al soltarla.
struct Slot {
    inflight: Arc<Inflight>,
    id: u64,
}

impl Inflight {
    fn new() -> Arc<Self> {
        Arc::new(Self { ids: Mutex::new(HashSet::new()), idle: Condvar::new() })
    }

    /// Reserva `id`.
    ///
    /// @returns la reserva, o `Busy` si ya hay `MAX_INFLIGHT`, o `DuplicateId` si el id está en uso.
    fn acquire(self: &Arc<Self>, id: u64) -> Result<Slot, ErrorCode> {
        let mut ids = self.ids.lock().unwrap_or_else(|e| e.into_inner());
        if ids.len() >= MAX_INFLIGHT {
            return Err(ErrorCode::Busy);
        }
        if !ids.insert(id) {
            return Err(ErrorCode::DuplicateId);
        }
        Ok(Slot { inflight: Arc::clone(self), id })
    }

    /// Espera hasta `grace` a que no quede ninguna petición en curso.
    fn wait_idle(&self, grace: Duration) {
        let deadline = Instant::now() + grace;
        let mut ids = self.ids.lock().unwrap_or_else(|e| e.into_inner());
        while !ids.is_empty() {
            let Some(left) = deadline.checked_duration_since(Instant::now()) else { return };
            ids = self.idle.wait_timeout(ids, left).unwrap_or_else(|e| e.into_inner()).0;
        }
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        let mut ids = self.inflight.ids.lock().unwrap_or_else(|e| e.into_inner());
        ids.remove(&self.id);
        self.inflight.idle.notify_all();
    }
}

/// Estado compartido por el lector, los workers y el hilo de mantenimiento.
struct Shared {
    transport: Arc<dyn Transport>,
    recover: Recover,
    companion: Option<Companion>,
    recover_lock: Mutex<()>,
    uploads: Uploads,
    wslpath_bin: PathBuf,
    outbox: Arc<Outbox>,
    inflight: Arc<Inflight>,
    retire: Option<Retire>,
    drain_grace: Duration,
}

impl Shared {
    /// Si el puente debe retirarse, vacía las respuestas en curso y termina; devuelve `true` en ese caso.
    fn retire_if_stale(&self) -> bool {
        let Some(retire) = &self.retire else { return false };
        let Some(reason) = (retire.reason)() else { return false };
        log(&format!("{reason}; terminando para que el cliente lo relance"));
        self.inflight.wait_idle(self.drain_grace);
        self.outbox.close();
        self.outbox.wait_flushed(self.drain_grace);
        (retire.exit)();
        true
    }

    /// Encola una trama para el escritor, esperando espacio; si el escritor murió, se descarta.
    fn send(&self, frame: &BridgeFrame) {
        self.send_releasing(frame, || {});
    }

    /// Como `send`, pero ejecuta `release` (p. ej. soltar la reserva del id) en el mismo
    /// instante en que la trama queda encolada, antes de que el cliente pueda verla.
    fn send_releasing(&self, frame: &BridgeFrame, release: impl FnOnce()) {
        match frame.encode() {
            Ok(line) => self.outbox.push(line, release),
            Err(e) => {
                release();
                log(&format!("no se pudo codificar una trama: {e}"));
            }
        }
    }

    /// Encola una trama prescindible (latido) sin esperar; se descarta si la cola está llena.
    fn send_best_effort(&self, frame: &BridgeFrame) {
        if let Ok(line) = frame.encode() {
            self.outbox.try_push(line);
        }
    }

    fn send_error(&self, id: Option<u64>, code: ErrorCode, message: &str) {
        self.send(&BridgeFrame::TransportError(TransportError { id, code, message: message.into() }));
    }
}

/// Recorta el nombre de un método para que un cliente no pueda inflar los logs.
fn short(method: &str) -> String {
    method.chars().take(32).collect()
}

/// Escribe un metadato de diagnóstico en stderr. Nunca recibe parámetros ni cuerpos.
///
/// Ignora los errores de escritura (p. ej. EPIPE si el cliente cerró stderr): un log
/// perdido no debe tumbar el puente.
fn log(message: &str) {
    let _ = writeln!(io::stderr().lock(), "bridge: {message}");
}

/// Punto de entrada de `agent-team-claude bridge`.
///
/// @param args argumentos tras `bridge`: ninguno, `--safe` (si hay que arrancar el servicio, en modo
///   seguro) o `--kill-stale` (termina los demás puentes y sale, sin servir).
/// @returns 0 al terminar por EOF de stdin; 1 si el servicio no pudo quedar disponible; 2 por uso.
pub fn run_cli(args: &[String]) -> ExitCode {
    match args {
        [] => {}
        [flag] if flag == "--safe" => service::request_safe_start(),
        [flag] if flag == "--kill-stale" => return kill_stale_cli(),
        _ => {
            let _ = writeln!(io::stderr().lock(), "uso: agent-team-claude bridge [--safe | --kill-stale]  (habla NDJSON por stdin/stdout)");
            return ExitCode::from(2);
        }
    }
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            log(&e);
            ExitCode::from(1)
        }
    }
}

/// `bridge --kill-stale`: termina los demás puentes registrados e informa cuántos.
fn kill_stale_cli() -> ExitCode {
    match service::directory() {
        Ok(dir) => {
            let killed = crate::bridge_pids::kill_stale(&dir, std::process::id());
            log(&format!("puentes colgados terminados: {killed}"));
            ExitCode::SUCCESS
        }
        Err(e) => {
            log(&e);
            ExitCode::from(1)
        }
    }
}

/// Prepara el servicio y sirve el protocolo por la entrada y salida estándar.
///
/// @throws error si no hay directorio de estado o el servicio no está disponible.
fn run() -> Result<(), String> {
    let service_dir = service::directory()?;
    let _registration = crate::bridge_pids::register(&service_dir);
    let socket = service_dir.join("service.sock");
    let transport: Arc<dyn Transport> = Arc::new(UnixTransport::new(socket));
    let uploads_dir = crate::store::state_dir().ok_or("falta directorio de estado")?.join(UPLOADS_SUBDIR);
    let (features, started) = match handshake(transport.as_ref(), &|| service::ensure()) {
        Ok(ready) => ready,
        Err(e) => {
            let frame = BridgeFrame::TransportError(TransportError { id: None, code: ErrorCode::ServiceUnavailable, message: e.clone() });
            if let Ok(line) = frame.encode() {
                let _ = io::stdout().write_all(&line);
            }
            return Err(e);
        }
    };
    log("servicio listo; sirviendo por stdio");
    let mut settings = Settings::new(uploads_dir);
    let mut features = features;
    if needs_companion(&features) {
        match open_companion() {
            Ok((companion, extra)) => {
                log("el servicio habitual es anterior a las sesiones compartidas: las sesiones usan el servicio acompañante");
                features = merge_features(extra, features);
                settings.companion = Some(companion);
            }
            Err(e) => log(&format!("no se pudo arrancar el servicio acompañante: {e}")),
        }
    }
    let mut watched = vec![Watched::new(Arc::clone(&transport))];
    watched.extend(settings.companion.iter().map(|c| Watched::new(Arc::clone(&c.transport))));
    settings.retire = Some(Retire {
        reason: Box::new(move || stale_reason(&watched)),
        exit: Box::new(|| std::process::exit(0)),
    });
    let recover: Recover = Box::new(|| service::ensure());
    let result = serve(io::stdin().lock(), io::stdout(), transport, recover, hello(features, started), settings);
    log("stdin cerrado; el servicio no se toca");
    result
}

/// Servicio vigilado por el puente junto con la primera `instance` que se le conoció.
struct Watched {
    transport: Arc<dyn Transport>,
    /// `None` hasta que el servicio responde por primera vez; entonces se adopta y ya no se reemplaza.
    instance: Mutex<Option<String>>,
}

impl Watched {
    /// Registra la instancia actual de `transport` (`None` si no responde o no la anuncia).
    fn new(transport: Arc<dyn Transport>) -> Self {
        let instance = Mutex::new(instance_of(transport.as_ref()));
        Self { transport, instance }
    }

    /// Compara `now` con la instancia conocida, adoptándola si aún no había ninguna.
    ///
    /// @returns `true` si la instancia conocida es otra distinta de `now`.
    fn changed(&self, now: &str) -> bool {
        let mut known = self.instance.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        match known.as_deref() {
            Some(known) => known != now,
            None => {
                *known = Some(now.to_string());
                false
            }
        }
    }
}

/// `instance` que anuncia el `status` del servicio.
fn instance_of(transport: &dyn Transport) -> Option<String> {
    let status = transport.call("status", json!({})).ok()?;
    status.get("instance").and_then(Value::as_str).map(String::from)
}

/// Por qué este puente está obsoleto: su binario fue reemplazado o un servicio vigilado cambió de instancia.
///
/// Un servicio que no responde no cuenta (puede estar reiniciándose y `recover` lo levantará). Si el puente
/// arrancó con el servicio caído, adopta la primera instancia que anuncie y vigila los cambios posteriores.
///
/// @returns el motivo, o `None` si el puente sigue vigente.
fn stale_reason(watched: &[Watched]) -> Option<String> {
    if service::exe_replaced() {
        return Some("el binario del puente fue reemplazado".into());
    }
    watched.iter().find_map(|w| {
        let now = instance_of(w.transport.as_ref())?;
        w.changed(&now).then(|| "el servicio cambió de instancia".to_string())
    })
}

/// El servicio habitual no anuncia las sesiones compartidas, así que no puede alojar chats.
fn needs_companion(features: &[String]) -> bool {
    !features.iter().any(|f| f == agent_team_protocol::FEATURE)
}

/// Capacidades del puente: las del acompañante (que atiende sesiones y biblioteca) más las del habitual
/// que aquel no tiene (misiones).
fn merge_features(companion: Vec<String>, primary: Vec<String>) -> Vec<String> {
    let mut merged = companion;
    for feature in primary {
        if !merged.contains(&feature) {
            merged.push(feature);
        }
    }
    merged
}

/// Arranca el servicio acompañante si hace falta y lee sus capacidades.
///
/// @throws error si no arranca o su `status` no responde.
fn open_companion() -> Result<(Companion, Vec<String>), String> {
    service::ensure_companion()?;
    let transport: Arc<dyn Transport> = Arc::new(UnixTransport::new(service::companion_directory()?.join("service.sock")));
    let status = transport.call("status", json!({})).map_err(|e| e.to_string())?;
    let features = status.get("features").and_then(Value::as_array).map(|list| list.iter().filter_map(|f| f.as_str().map(String::from)).collect()).unwrap_or_default();
    let recover: Recover = Box::new(|| service::ensure_companion());
    Ok((Companion { transport, recover }, features))
}

/// Comprueba el servicio y, solo si `status` falla, pide arrancarlo.
///
/// @param ensure arranca el servicio (nunca lo detiene ni lo reinicia).
/// @returns `FEATURES` del servicio y si hubo que arrancarlo.
/// @throws error si tras `ensure` el servicio sigue sin responder.
fn handshake(transport: &dyn Transport, ensure: &dyn Fn() -> Result<(), String>) -> Result<(Vec<String>, bool), String> {
    let (status, started) = match transport.call("status", json!({})) {
        Ok(status) => (status, false),
        Err(_) => {
            ensure()?;
            (transport.call("status", json!({})).map_err(|e| e.to_string())?, true)
        }
    };
    let features = status.get("features").and_then(Value::as_array).map(|list| {
        list.iter().filter_map(|f| f.as_str().map(String::from)).collect()
    });
    Ok((features.unwrap_or_default(), started))
}

/// Trama `hello` con los límites efectivos del puente.
fn hello(features: Vec<String>, started: bool) -> Hello {
    Hello {
        v: BRIDGE_VERSION,
        bridge: env!("CARGO_PKG_VERSION").into(),
        max_inflight: MAX_INFLIGHT,
        max_request: MAX_FRAME_BYTES,
        max_reply: MAX_REPLY_BYTES,
        max_reply_frame: MAX_REPLY_FRAME_BYTES,
        ping_secs: PING_INTERVAL_SECS,
        local: LOCAL_METHODS.iter().map(|m| (*m).into()).collect(),
        features,
        started,
    }
}

/// Bucle principal: lee tramas `req` de `input`, las atiende en paralelo y escribe en `output`.
///
/// Un único hilo escribe en `output`. Termina al llegar EOF en `input`, esperando un plazo
/// breve a las peticiones ya enviadas; no toca el servicio.
///
/// @param recover reintenta dejar el servicio disponible cuando no acepta conexiones.
/// @throws error si falla la lectura de `input`.
fn serve<R: BufRead, W: Write + Send + 'static>(
    mut input: R,
    output: W,
    transport: Arc<dyn Transport>,
    recover: Recover,
    hello: Hello,
    settings: Settings,
) -> Result<(), String> {
    let outbox = Arc::new(Outbox::new(OUTBOX_BYTES));
    let writer = {
        let outbox = Arc::clone(&outbox);
        thread::Builder::new().name("bridge-out".into()).spawn(move || write_loop(output, &outbox)).map_err(|e| e.to_string())?
    };
    let uploads = Uploads::new(settings.uploads_dir.clone(), settings.upload_ttl);
    uploads.sweep();
    let shared = Arc::new(Shared {
        transport,
        recover,
        companion: settings.companion,
        recover_lock: Mutex::new(()),
        uploads,
        wslpath_bin: settings.wslpath_bin,
        outbox,
        inflight: Inflight::new(),
        retire: settings.retire,
        drain_grace: settings.drain_grace,
    });
    shared.send(&BridgeFrame::Hello(hello));
    let (stop_housekeeping, stop_signal) = mpsc::channel::<()>();
    let (stop_pings, ping_signal) = mpsc::channel::<()>();
    let interval = settings.ping_interval;
    let housekeeping = {
        let shared = Arc::clone(&shared);
        thread::Builder::new().name("bridge-housekeeping".into()).spawn(move || housekeeping_loop(&shared, interval, &stop_signal)).map_err(|e| e.to_string())?
    };
    let pings = {
        let shared = Arc::clone(&shared);
        thread::Builder::new().name("bridge-ping".into()).spawn(move || ping_loop(&shared, interval, &ping_signal)).map_err(|e| e.to_string())?
    };
    let result = read_loop(&mut input, &shared);
    shared.inflight.wait_idle(settings.drain_grace);
    drop(stop_pings);
    drop(stop_housekeeping);
    let _ = pings.join();
    let _ = housekeeping.join();
    shared.outbox.close();
    let _ = writer.join();
    result
}

/// Escritor único de la salida: serializa todas las tramas y vacía el búfer en cada una.
///
/// Termina al cerrarse la cola y vaciarse, o ante el primer error de escritura (entonces
/// descarta lo pendiente y libera a los workers que esperaban espacio).
fn write_loop<W: Write>(mut output: W, outbox: &Outbox) {
    while let Some(line) = outbox.pop() {
        if output.write_all(&line).and_then(|()| output.flush()).is_err() {
            log("salida cerrada; descartando tramas");
            outbox.abandon();
            return;
        }
        outbox.written();
    }
}

/// Emite `ping` cada intervalo hasta que se cierra `stop`.
///
/// Corre aparte del mantenimiento: `retire_if_stale` consulta al servicio y puede tardar decenas de
/// segundos; mientras tanto el cliente necesita seguir viendo latidos o da el enlace por caído.
fn ping_loop(shared: &Shared, interval: Duration, stop: &mpsc::Receiver<()>) {
    while let Err(RecvTimeoutError::Timeout) = stop.recv_timeout(interval) {
        let ts = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
        shared.send_best_effort(&BridgeFrame::Ping { ts });
    }
}

/// Borra subidas caducadas y comprueba si el puente debe retirarse, cada intervalo, hasta que se cierra `stop`.
fn housekeeping_loop(shared: &Shared, interval: Duration, stop: &mpsc::Receiver<()>) {
    while let Err(RecvTimeoutError::Timeout) = stop.recv_timeout(interval) {
        shared.uploads.sweep();
        if shared.retire_if_stale() {
            return;
        }
    }
}

/// Lee líneas de `input` hasta EOF y despacha cada petición.
fn read_loop<R: BufRead>(input: &mut R, shared: &Arc<Shared>) -> Result<(), String> {
    let mut line = Vec::new();
    loop {
        match read_line_bounded(input, &mut line, MAX_FRAME_BYTES).map_err(|e| e.to_string())? {
            Line::Eof => return Ok(()),
            Line::TooLong => shared.send_error(extract_id(&line), ErrorCode::TooLarge, "trama mayor que el límite de subida"),
            Line::Complete if line.iter().all(u8::is_ascii_whitespace) => {}
            Line::Complete => match BridgeFrame::decode(&line) {
                Ok(BridgeFrame::Req(req)) => dispatch(shared, req),
                Ok(BridgeFrame::Ping { .. }) => {}
                Ok(_) => shared.send_error(extract_id(&line), ErrorCode::BadFrame, "el cliente solo envía req y ping"),
                Err(e) => shared.send_error(extract_id(&line), ErrorCode::BadFrame, &e),
            },
        }
    }
}

/// Mejor esfuerzo para atribuir un error de trama a una petición: busca `"id": <número>`
/// en los primeros `ID_PREFIX_BYTES` bytes de la trama.
///
/// Si no se encuentra, el error se emite con `id` nulo y el cliente depende de su propio
/// timeout por petición; el puente no puede garantizar la atribución.
fn extract_id(frame: &[u8]) -> Option<u64> {
    let prefix = &frame[..frame.len().min(ID_PREFIX_BYTES)];
    let key = b"\"id\"";
    prefix.windows(key.len()).enumerate().filter(|(_, w)| *w == key).find_map(|(at, _)| {
        let rest = prefix[at + key.len()..].trim_ascii_start().strip_prefix(b":")?.trim_ascii_start();
        let digits = rest.iter().take_while(|b| b.is_ascii_digit()).count();
        std::str::from_utf8(&rest[..digits]).ok()?.parse().ok()
    })
}

/// Tope de una línea JSON del stdout de un proveedor (Codex, Cursor). Una línea mayor se
/// descarta entera para que un evento desmesurado no agote la memoria del proceso.
pub(crate) const MAX_PROVIDER_LINE_BYTES: usize = 16 * 1024 * 1024;

/// Recorre las líneas de `reader` hasta EOF o error de E/S sin acumular más de `limit` bytes por línea.
///
/// Las líneas que superan el límite se descartan enteras (el flujo sigue alineado con la
/// siguiente) y se avisa con `on_overflow`; nunca llegan a `on_line`.
///
/// @param reader origen de las líneas.
/// @param limit bytes máximos por línea, sin contar el salto.
/// @param on_line recibe cada línea completa sin `\n`; devuelve `false` para dejar de leer.
/// @param on_overflow se invoca una vez por cada línea descartada.
pub(crate) fn for_each_bounded_line<R: BufRead>(reader: &mut R, limit: usize, mut on_line: impl FnMut(&[u8]) -> bool, mut on_overflow: impl FnMut()) {
    let mut buf = Vec::new();
    loop {
        match read_line_bounded(reader, &mut buf, limit) {
            Ok(Line::Complete) => {
                if !on_line(&buf) {
                    return;
                }
            }
            Ok(Line::TooLong) => on_overflow(),
            Ok(Line::Eof) | Err(_) => return,
        }
    }
}

/// Resultado de leer una línea acotada.
#[derive(Debug, PartialEq, Eq)]
enum Line {
    Eof,
    Complete,
    /// Superó el límite; el resto de la línea ya se descartó y `buf` conserva solo su prefijo.
    TooLong,
}

/// Lee una línea sin el `\n` en `buf`, sin acumular más de `limit` bytes.
///
/// Si se supera el límite, descarta hasta el siguiente salto de línea y devuelve `TooLong`,
/// de modo que el flujo sigue alineado con la trama siguiente. En ese caso `buf` conserva
/// como mucho `ID_PREFIX_BYTES` bytes iniciales para poder atribuir el error.
///
/// @throws error de E/S del lector.
fn read_line_bounded<R: BufRead>(reader: &mut R, buf: &mut Vec<u8>, limit: usize) -> io::Result<Line> {
    buf.clear();
    let mut overflow = false;
    loop {
        let chunk = reader.fill_buf()?;
        if chunk.is_empty() {
            return Ok(match (overflow, buf.is_empty()) {
                (true, _) => Line::TooLong,
                (false, true) => Line::Eof,
                (false, false) => Line::Complete,
            });
        }
        let newline = chunk.iter().position(|b| *b == b'\n');
        let body = newline.map_or(chunk.len(), |i| i);
        if !overflow {
            if buf.len() + body > limit {
                overflow = true;
                let room = ID_PREFIX_BYTES.saturating_sub(buf.len());
                buf.extend_from_slice(&chunk[..body.min(room)]);
                buf.truncate(ID_PREFIX_BYTES);
            } else {
                buf.extend_from_slice(&chunk[..body]);
            }
        }
        reader.consume(newline.map_or(body, |i| i + 1));
        if newline.is_some() {
            return Ok(if overflow { Line::TooLong } else { Line::Complete });
        }
    }
}

/// Valida el método y lanza un worker; rechaza sin tocar el servicio lo que no corresponde.
fn dispatch(shared: &Arc<Shared>, req: Req) {
    let id = req.id;
    if let Err((code, message)) = validate_method(&req.method) {
        log(&format!("req id={id} method={:?} rechazado: {code:?}", short(&req.method)));
        return shared.send_error(Some(id), code, &message);
    }
    let slot = match shared.inflight.acquire(id) {
        Ok(slot) => slot,
        Err(code) => return shared.send_error(Some(id), code, "límite de peticiones simultáneas o id repetido"),
    };
    let worker = Arc::clone(shared);
    let spawned = thread::Builder::new().name("bridge-req".into()).spawn(move || {
        let started = Instant::now();
        let outcome = catch_unwind(AssertUnwindSafe(|| execute(&worker, &req)))
            .unwrap_or_else(|_| Err((ErrorCode::Internal, "fallo interno del puente".into())));
        let frame = match outcome {
            Ok(body) => match Reply::from_bytes(id, body) {
                Ok(reply) => BridgeFrame::Reply(reply),
                Err(e) => failure_frame(id, (ErrorCode::InvalidResponse, e)),
            },
            Err(failure) => {
                log(&format!("req id={id} method={:?} fallo: {:?} en {} ms", short(&req.method), failure.0, started.elapsed().as_millis()));
                failure_frame(id, failure)
            }
        };
        // El id se libera al encolar la respuesta, no antes: así el tope de peticiones también
        // frena a los workers cuando la salida está saturada, y el cliente no puede reutilizar
        // el id antes de que la reserva se haya soltado.
        worker.send_releasing(&frame, move || drop(slot));
    });
    if let Err(e) = spawned {
        shared.send_error(Some(id), ErrorCode::Internal, &e.to_string());
    }
}

fn failure_frame(id: u64, (code, message): Failure) -> BridgeFrame {
    BridgeFrame::TransportError(TransportError { id: Some(id), code, message })
}

/// Rechaza métodos reservados, vacíos, demasiado largos o con NUL.
fn validate_method(method: &str) -> Result<(), Failure> {
    if method.trim().is_empty() || method.len() > MAX_METHOD_BYTES || method.contains('\0') {
        return Err((ErrorCode::InvalidMethod, "método vacío, mayor de 128 bytes o con caracteres inválidos".into()));
    }
    if REJECTED_METHODS.contains(&method) {
        return Err((ErrorCode::MethodRejected, format!("el puente no reenvía {method}")));
    }
    Ok(())
}

/// Resuelve una petición ya validada: método local o relevo al servicio.
///
/// @returns los bytes JSON de la respuesta (sin salto de línea final).
fn execute(shared: &Shared, req: &Req) -> Result<Vec<u8>, Failure> {
    if req.method.starts_with("bridge_") {
        return Ok(local_body(local_call(shared, &req.method, req.params.as_deref())));
    }
    let params = match &req.params {
        Some(params) => params.clone(),
        None => RawValue::from_string("{}".into()).map_err(|e| (ErrorCode::Internal, e.to_string()))?,
    };
    if req.method == "status" && shared.companion.is_some() {
        return merged_status(shared, &params);
    }
    relay(shared, &req.method, &params)
}

/// `status` con acompañante: las capacidades de ambos servicios, con los datos del acompañante (sesiones).
///
/// @throws fallo del acompañante; si el habitual no responde se devuelve solo el del acompañante.
fn merged_status(shared: &Shared, params: &RawValue) -> Result<Vec<u8>, Failure> {
    let companion = relay_to(shared, true, "status", params)?;
    let Ok(primary) = relay_to(shared, false, "status", params) else { return Ok(companion) };
    let (Ok(mut body), Ok(other)) = (serde_json::from_slice::<Value>(&companion), serde_json::from_slice::<Value>(&primary)) else {
        return Ok(companion);
    };
    let features = |value: &Value| -> Vec<String> {
        value["result"]["features"].as_array().map(|l| l.iter().filter_map(|f| f.as_str().map(String::from)).collect()).unwrap_or_default()
    };
    let merged = merge_features(features(&body), features(&other));
    body["result"]["features"] = json!(merged);
    serde_json::to_vec(&body).map_err(|e| (ErrorCode::Internal, e.to_string()))
}

/// Reenvía la petición al servicio por una conexión nueva y devuelve su respuesta cruda.
///
/// Si el servicio no acepta la conexión (nada se envió) intenta recuperarlo una vez con
/// `recover`, que solo arranca y nunca reinicia, y repite. Un corte posterior a la escritura
/// no se reintenta.
fn relay(shared: &Shared, method: &str, params: &RawValue) -> Result<Vec<u8>, Failure> {
    relay_to(shared, shared.companion.is_some() && !stays_on_primary(method), method, params)
}

/// `relay` hacia el servicio acompañante (`companion`) o el habitual.
fn relay_to(shared: &Shared, companion: bool, method: &str, params: &RawValue) -> Result<Vec<u8>, Failure> {
    let line = encode_raw(method, params).map_err(|e| (ErrorCode::TooLarge, e.to_string()))?;
    let (transport, recover) = match &shared.companion {
        Some(c) if companion => (&c.transport, &c.recover),
        _ => (&shared.transport, &shared.recover),
    };
    let mut response = transport.exchange(&line);
    if matches!(response, Err(ClientError::Unavailable(_))) {
        let _guard = shared.recover_lock.lock().unwrap_or_else(|e| e.into_inner());
        recover().map_err(|e| (ErrorCode::Unavailable, e))?;
        response = transport.exchange(&line);
    }
    let mut bytes = response.map_err(client_failure)?;
    if bytes.last() != Some(&b'\n') {
        return Err((ErrorCode::OutcomeUnknown, "el servicio cerró antes de completar la respuesta".into()));
    }
    bytes.pop();
    Ok(bytes)
}

/// Traduce un error del cliente al código de transporte equivalente.
fn client_failure(error: ClientError) -> Failure {
    let code = match &error {
        ClientError::Unavailable(_) => ErrorCode::Unavailable,
        ClientError::OutcomeUnknown(_) => ErrorCode::OutcomeUnknown,
        ClientError::InvalidRequest(_) => ErrorCode::TooLarge,
        _ => ErrorCode::InvalidResponse,
    };
    (code, error.to_string())
}

/// Envuelve el resultado de un método local con la misma forma que una respuesta del servicio.
fn local_body(result: Result<Value, String>) -> Vec<u8> {
    let body = match result {
        Ok(result) => json!({"version": 1, "result": result}),
        Err(error) => json!({"version": 1, "error": error}),
    };
    body.to_string().into_bytes()
}

/// Ejecuta `bridge_put_file` o `bridge_wslpath`.
///
/// @throws error de texto si faltan parámetros o la operación falla.
fn local_call(shared: &Shared, method: &str, params: Option<&RawValue>) -> Result<Value, String> {
    let raw = params.map_or("{}", RawValue::get);
    match method {
        METHOD_PUT_FILE => {
            let chunk: PutFile = serde_json::from_str(raw).map_err(|e| format!("parámetros inválidos: {e}"))?;
            shared.uploads.put(chunk)
        }
        METHOD_WSLPATH => {
            let query: WslPath = serde_json::from_str(raw).map_err(|e| format!("parámetros inválidos: {e}"))?;
            wslpath(&shared.wslpath_bin, &query)
        }
        other => Err(format!("método local desconocido: {other}")),
    }
}

/// Trozo de una subida: el primero (sin `upload_id`) lleva `name`; el último lleva `last`.
#[derive(Deserialize)]
struct PutFile {
    upload_id: Option<String>,
    name: Option<String>,
    #[serde(default)]
    seq: u64,
    data: String,
    #[serde(default)]
    last: bool,
}

/// Subida en curso: el archivo abierto y el siguiente `seq` esperado.
struct Upload {
    file: File,
    path: PathBuf,
    next_seq: u64,
    size: u64,
    touched: SystemTime,
}

/// Almacén de subidas del puente bajo `$STATE/agent-team-claude/uploads/<uuid>/<nombre>`.
struct Uploads {
    dir: PathBuf,
    ttl: Duration,
    /// Cuota global de bytes y de subidas (directorios) presentes en `dir`.
    max_bytes: u64,
    max_entries: usize,
    active: Mutex<HashMap<String, Upload>>,
}

impl Uploads {
    fn new(dir: PathBuf, ttl: Duration) -> Self {
        Self { dir, ttl, max_bytes: UPLOADS_QUOTA_BYTES, max_entries: UPLOADS_QUOTA_ENTRIES, active: Mutex::new(HashMap::new()) }
    }

    /// Subidas y bytes que hay ahora en disco, de cualquier puente. Ignora entradas ajenas.
    fn usage(&self) -> (usize, u64) {
        let Ok(entries) = fs::read_dir(&self.dir) else { return (0, 0) };
        entries.flatten().filter(|e| e.file_name().to_str().is_some_and(is_uuid)).fold((0, 0), |(count, bytes), entry| {
            let files = fs::read_dir(entry.path()).into_iter().flatten().flatten();
            (count + 1, bytes + files.filter_map(|f| f.metadata().ok()).map(|m| m.len()).sum::<u64>())
        })
    }

    /// Recibe un trozo en orden (`seq` 0, 1, 2...) y, en el último, devuelve la ruta final.
    ///
    /// Los trozos de una misma subida deben esperarse uno a uno. Cualquier error aborta y
    /// borra la subida. El archivo final queda 0600 dentro de un directorio 0700 propio.
    ///
    /// @returns `{upload_id, received, next_seq}` o, con `last`, `{upload_id, path, size}`.
    /// @throws error si el trozo es inválido, fuera de orden o supera 16 MiB en total.
    fn put(&self, chunk: PutFile) -> Result<Value, String> {
        let data = STANDARD.decode(chunk.data.as_bytes()).map_err(|e| format!("data no es base64: {e}"))?;
        let (id, mut upload) = match chunk.upload_id {
            None => self.start(chunk.name.as_deref().unwrap_or("file"), chunk.seq)?,
            Some(id) => {
                let upload = self.take(&id)?;
                (id, upload)
            }
        };
        if let Err(e) = self.append(&mut upload, chunk.seq, &data) {
            self.abort(&id, &upload);
            return Err(e);
        }
        if chunk.last {
            return Ok(json!({"upload_id": id, "path": upload.path, "size": upload.size}));
        }
        let reply = json!({"upload_id": id, "received": upload.size, "next_seq": upload.next_seq});
        self.active.lock().unwrap_or_else(|e| e.into_inner()).insert(id, upload);
        Ok(reply)
    }

    /// Crea el directorio y el archivo de una subida nueva.
    ///
    /// @throws error si `seq` no es 0, hay demasiadas subidas o falla el disco.
    fn start(&self, name: &str, seq: u64) -> Result<(String, Upload), String> {
        if seq != 0 {
            return Err("la primera parte debe llevar seq 0".into());
        }
        self.sweep();
        if self.active.lock().unwrap_or_else(|e| e.into_inner()).len() >= MAX_ACTIVE_UPLOADS {
            return Err("demasiadas subidas en curso".into());
        }
        let (entries, bytes) = self.usage();
        if entries >= self.max_entries || bytes >= self.max_bytes {
            return Err("cuota de subidas llena; espera a que caduquen las anteriores".into());
        }
        let id = new_uuid().map_err(|e| format!("sin aleatoriedad: {e}"))?;
        let dir = self.dir.join(&id);
        fs::DirBuilder::new().recursive(true).mode(0o700).create(&self.dir).map_err(|e| e.to_string())?;
        fs::set_permissions(&self.dir, fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
        fs::DirBuilder::new().mode(0o700).create(&dir).map_err(|e| e.to_string())?;
        let path = dir.join(safe_name(name));
        let file = OpenOptions::new().write(true).create_new(true).mode(0o600).open(&path).map_err(|e| {
            let _ = fs::remove_dir_all(&dir);
            e.to_string()
        })?;
        Ok((id, Upload { file, path, next_seq: 0, size: 0, touched: SystemTime::now() }))
    }

    /// Saca una subida del registro; falla si el id es inválido o no está (o está en uso).
    fn take(&self, id: &str) -> Result<Upload, String> {
        if !is_uuid(id) {
            return Err("upload_id inválido".into());
        }
        self.active.lock().unwrap_or_else(|e| e.into_inner()).remove(id).ok_or_else(|| "subida desconocida, caducada o en uso".to_string())
    }

    /// Añade `data` al archivo si `seq` es el esperado y no se supera el máximo.
    fn append(&self, upload: &mut Upload, seq: u64, data: &[u8]) -> Result<(), String> {
        if seq != upload.next_seq {
            return Err(format!("seq inesperado: llegó {seq}, se esperaba {}", upload.next_seq));
        }
        if upload.size + data.len() as u64 > MAX_UPLOAD_BYTES {
            return Err("el archivo supera 16 MiB".into());
        }
        if self.usage().1 + data.len() as u64 > self.max_bytes {
            return Err("cuota de subidas llena; espera a que caduquen las anteriores".into());
        }
        upload.file.write_all(data).and_then(|()| upload.file.flush()).map_err(|e| e.to_string())?;
        upload.size += data.len() as u64;
        upload.next_seq += 1;
        upload.touched = SystemTime::now();
        Ok(())
    }

    /// Borra los restos de una subida fallida.
    fn abort(&self, id: &str, upload: &Upload) {
        if let Some(dir) = upload.path.parent().filter(|d| d.ends_with(id)) {
            let _ = fs::remove_dir_all(dir);
        }
    }

    /// Borra subidas terminadas o abandonadas con más de `ttl` sin actividad.
    ///
    /// También olvida las subidas en curso inactivas. Ignora entradas ajenas (no uuid).
    fn sweep(&self) {
        let now = SystemTime::now();
        let stale = |t: SystemTime| now.duration_since(t).is_ok_and(|age| age > self.ttl);
        self.active.lock().unwrap_or_else(|e| e.into_inner()).retain(|_, upload| !stale(upload.touched));
        let Ok(entries) = fs::read_dir(&self.dir) else { return };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let path = entry.path();
            let abandoned = name.to_str().is_some_and(is_uuid) && last_activity(&path).is_some_and(stale);
            let live = self.active.lock().unwrap_or_else(|e| e.into_inner()).contains_key(name.to_string_lossy().as_ref());
            if abandoned && !live {
                let _ = fs::remove_dir_all(&path);
            }
        }
    }
}

/// Instante de la última modificación del directorio o de cualquiera de sus archivos.
fn last_activity(dir: &Path) -> Option<SystemTime> {
    let own = fs::metadata(dir).and_then(|m| m.modified()).ok()?;
    let children = fs::read_dir(dir).ok()?.flatten().filter_map(|e| e.metadata().and_then(|m| m.modified()).ok());
    Some(children.fold(own, SystemTime::max))
}

/// Reduce un nombre de archivo a su último componente, con caracteres seguros y longitud acotada.
///
/// Conserva la extensión (el servicio decide por ella si es una imagen). Quita puntos
/// iniciales y finales y prefija `_` a los nombres reservados de Windows (CON, PRN, AUX,
/// NUL, COM1-9, LPT1-9, con o sin extensión) porque el archivo es visible desde Windows.
fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' })
        .collect();
    let cleaned = cleaned.trim_matches('.');
    // Todos los caracteres son ASCII, así que cortar por bytes es seguro.
    let shortened = match cleaned.rsplit_once('.').filter(|(_, ext)| ext.len() <= 10) {
        _ if cleaned.len() <= MAX_UPLOAD_NAME_BYTES => cleaned.to_string(),
        Some((stem, ext)) => format!("{}.{ext}", &stem[..MAX_UPLOAD_NAME_BYTES - ext.len() - 1]),
        None => cleaned[..MAX_UPLOAD_NAME_BYTES].to_string(),
    };
    let shortened = shortened.trim_end_matches('.');
    if shortened.is_empty() {
        return "file".into();
    }
    if is_reserved_windows_name(shortened) {
        return format!("_{shortened}");
    }
    shortened.into()
}

/// `true` si la parte previa al primer punto es un dispositivo reservado de Windows.
fn is_reserved_windows_name(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
    let numbered = |prefix: &str| stem.strip_prefix(prefix).is_some_and(|n| matches!(n.as_bytes(), [b'1'..=b'9']));
    matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || numbered("COM") || numbered("LPT")
}

/// `true` si `text` tiene la forma canónica de un UUID en minúsculas (8-4-4-4-12 hex).
fn is_uuid(text: &str) -> bool {
    text.len() == 36
        && text.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_digit() || (b'a'..=b'f').contains(&b),
        })
}

/// UUID v4 aleatorio leído de `/dev/urandom`.
///
/// @throws error de E/S si no se puede leer la fuente.
fn new_uuid() -> io::Result<String> {
    let mut b = [0u8; 16];
    File::open("/dev/urandom")?.read_exact(&mut b)?;
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let hex: String = b.iter().map(|x| format!("{x:02x}")).collect();
    Ok(format!("{}-{}-{}-{}-{}", &hex[..8], &hex[8..12], &hex[12..16], &hex[16..20], &hex[20..]))
}

/// Consulta de `bridge_wslpath`: `to` es `linux` (por defecto) o `windows`.
#[derive(Deserialize)]
struct WslPath {
    path: String,
    #[serde(default)]
    to: Option<String>,
}

/// Convierte una ruta con `wslpath -a` (y `-w` para ir a Windows), sin shell y con plazo.
///
/// @returns `{"path": "<ruta convertida>"}`.
/// @throws error si la ruta es inválida, `wslpath` no existe, falla o excede el plazo.
fn wslpath(bin: &Path, query: &WslPath) -> Result<Value, String> {
    let path = &query.path;
    if path.is_empty() || path.len() > MAX_WSLPATH_INPUT_BYTES || path.contains('\0') || path.starts_with('-') {
        return Err("ruta vacía, demasiado larga o inválida".into());
    }
    let mut command = Command::new(bin);
    command.arg("-a");
    match query.to.as_deref() {
        None | Some("linux") => {}
        Some("windows") => {
            command.arg("-w");
        }
        Some(_) => return Err("to debe ser linux o windows".into()),
    }
    let mut child = command
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("no se pudo ejecutar wslpath: {e}"))?;
    let deadline = Instant::now() + WSLPATH_TIMEOUT;
    let status = loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(status) => break status,
            None if Instant::now() >= deadline => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("wslpath excedió el plazo".into());
            }
            None => thread::sleep(Duration::from_millis(10)),
        }
    };
    if !status.success() {
        return Err("wslpath no pudo convertir la ruta".into());
    }
    let mut out = String::new();
    child.stdout.take().ok_or("sin salida de wslpath")?.take(MAX_WSLPATH_INPUT_BYTES as u64 * 2).read_to_string(&mut out).map_err(|e| e.to_string())?;
    let converted = out.trim_end_matches(['\n', '\r']);
    if converted.is_empty() {
        return Err("wslpath devolvió una ruta vacía".into());
    }
    Ok(json!({"path": converted}))
}

#[cfg(test)]
mod tests;
