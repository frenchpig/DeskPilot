//! Pruebas del puente con un servicio falso sobre un socket Unix real.

use super::*;
use std::io::{BufReader, Cursor};
use std::net::Shutdown;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

fn temp_dir(tag: &str) -> PathBuf {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let dir = std::env::temp_dir().join(format!("atc-bridge-{tag}-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
    fs::create_dir_all(&dir).unwrap();
    dir
}

/// Servicio falso: una conexión por petición, respuestas con espaciado irregular a propósito.
///
/// Comportamiento por `params`: `{"ms":N}` duerme; `{"hold":true}` espera al `release`;
/// `{"cut":true}` cierra sin terminar la respuesta.
struct FakeService {
    connections: Arc<AtomicUsize>,
    methods: Arc<Mutex<Vec<String>>>,
    gate: Arc<(Mutex<bool>, Condvar)>,
    stop: Arc<AtomicBool>,
    socket: PathBuf,
}

impl FakeService {
    fn start(socket: PathBuf) -> Self {
        let listener = UnixListener::bind(&socket).unwrap();
        let service = Self {
            connections: Arc::new(AtomicUsize::new(0)),
            methods: Arc::new(Mutex::new(Vec::new())),
            gate: Arc::new((Mutex::new(false), Condvar::new())),
            stop: Arc::new(AtomicBool::new(false)),
            socket,
        };
        let (connections, methods, gate, stop) = (service.connections.clone(), service.methods.clone(), service.gate.clone(), service.stop.clone());
        thread::spawn(move || {
            for stream in listener.incoming() {
                if stop.load(Ordering::SeqCst) {
                    return;
                }
                let Ok(stream) = stream else { continue };
                connections.fetch_add(1, Ordering::SeqCst);
                let (methods, gate) = (methods.clone(), gate.clone());
                thread::spawn(move || handle_connection(stream, &methods, &gate));
            }
        });
        service
    }

    fn release(&self) {
        *self.gate.0.lock().unwrap() = true;
        self.gate.1.notify_all();
    }

    fn connections(&self) -> usize {
        self.connections.load(Ordering::SeqCst)
    }
}

impl Drop for FakeService {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = UnixStream::connect(&self.socket);
    }
}

fn handle_connection(mut stream: UnixStream, methods: &Mutex<Vec<String>>, gate: &(Mutex<bool>, Condvar)) {
    let mut line = String::new();
    BufReader::new(&stream).read_line(&mut line).unwrap();
    let request: Value = serde_json::from_str(&line).unwrap();
    let method = request["method"].as_str().unwrap().to_string();
    let params = &request["params"];
    methods.lock().unwrap().push(method.clone());
    if let Some(ms) = params["ms"].as_u64() {
        thread::sleep(Duration::from_millis(ms));
    }
    if params["hold"].as_bool() == Some(true) {
        let mut open = gate.0.lock().unwrap();
        while !*open {
            open = gate.1.wait(open).unwrap();
        }
    }
    if params["cut"].as_bool() == Some(true) {
        let _ = stream.write_all(b"{\"version\":1,\"result\":{\"par");
        return;
    }
    let n = params["n"].as_u64().unwrap_or(0);
    let reply = format!("{{\"version\":1,  \"result\":{{\"method\":{method:?},\"n\":{n},\"f\":1.50}}}}\n");
    let _ = stream.write_all(reply.as_bytes());
}

/// Extremo del cliente de una instancia de `serve` conectada por sockets.
struct Harness {
    writer: UnixStream,
    reader: BufReader<UnixStream>,
    thread: Option<thread::JoinHandle<Result<(), String>>>,
}

impl Harness {
    fn start(transport: Arc<dyn Transport>, recover: Recover, settings: Settings) -> Self {
        let (client_in, bridge_in) = UnixStream::pair().unwrap();
        let (bridge_out, client_out) = UnixStream::pair().unwrap();
        client_out.set_read_timeout(Some(Duration::from_secs(20))).unwrap();
        let thread = thread::spawn(move || serve(BufReader::new(bridge_in), bridge_out, transport, recover, hello(vec!["board_rev".into()], false), settings));
        Self { writer: client_in, reader: BufReader::new(client_out), thread: Some(thread) }
    }

    fn with_service(service: &FakeService, dir: &Path) -> Self {
        Self::start(Arc::new(UnixTransport::new(service.socket.clone())), Box::new(|| Err("no se debe recuperar".into())), settings(dir))
    }

    fn send(&mut self, line: &str) {
        self.writer.write_all(line.as_bytes()).unwrap();
        self.writer.write_all(b"\n").unwrap();
    }

    fn req(&mut self, id: u64, method: &str, params: &str) {
        let method = serde_json::to_string(method).unwrap();
        self.send(&format!("{{\"t\":\"req\",\"id\":{id},\"method\":{method},\"params\":{params}}}"));
    }

    fn recv_line(&mut self) -> String {
        let mut line = String::new();
        assert!(self.reader.read_line(&mut line).unwrap() > 0, "el puente cerró la salida");
        line
    }

    fn recv(&mut self) -> BridgeFrame {
        BridgeFrame::decode(self.recv_line().as_bytes()).unwrap()
    }

    /// Siguiente trama que no sea `ping`.
    fn recv_data(&mut self) -> BridgeFrame {
        loop {
            match self.recv() {
                BridgeFrame::Ping { .. } => {}
                other => return other,
            }
        }
    }

    fn close(&mut self) -> Result<(), String> {
        self.writer.shutdown(Shutdown::Write).unwrap();
        self.thread.take().unwrap().join().unwrap()
    }
}

fn settings(dir: &Path) -> Settings {
    let mut settings = Settings::new(dir.join("uploads"));
    settings.ping_interval = Duration::from_secs(3600);
    settings.drain_grace = Duration::from_secs(5);
    settings
}

fn reply_of(frame: BridgeFrame) -> Reply {
    match frame {
        BridgeFrame::Reply(reply) => reply,
        other => panic!("se esperaba reply: {other:?}"),
    }
}

fn error_of(frame: BridgeFrame) -> TransportError {
    match frame {
        BridgeFrame::TransportError(error) => error,
        other => panic!("se esperaba transport_error: {other:?}"),
    }
}

#[test]
fn hello_primero_y_la_respuesta_viaja_sin_reserializar() {
    let dir = temp_dir("hello");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    let BridgeFrame::Hello(hello) = bridge.recv() else { panic!("la primera trama no es hello") };
    assert_eq!((hello.v, hello.max_inflight, hello.max_request, hello.max_reply), (1, 16, 2 * 1024 * 1024, 64 * 1024 * 1024));
    assert_eq!(hello.features, ["board_rev"]);
    assert_eq!(hello.local, ["bridge_put_file", "bridge_wslpath"]);

    bridge.req(5, "mission_list", "{ \"n\" :  9 }");
    let line = bridge.recv_line();
    assert!(line.contains(r#""body":{"version":1,  "result":{"method":"mission_list","n":9,"f":1.50}}"#), "{line}");
    assert_eq!(reply_of(BridgeFrame::decode(line.as_bytes()).unwrap()).id, 5);
    bridge.close().unwrap();
    assert_eq!(service.connections(), 1);
}

#[test]
fn cien_llamadas_intercaladas_con_a_lo_sumo_16_en_vuelo() {
    let dir = temp_dir("cien");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    bridge.recv();
    let (mut sent, mut done) = (0u64, HashSet::new());
    while done.len() < 100 {
        while sent < 100 && sent - (done.len() as u64) < 16 {
            // Los ids pares duermen más que los impares: las respuestas llegan desordenadas.
            bridge.req(sent, "echo", &format!("{{\"n\":{sent},\"ms\":{}}}", if sent % 2 == 0 { 15 } else { 1 }));
            sent += 1;
        }
        let reply = reply_of(bridge.recv_data());
        let body: Value = serde_json::from_str(reply.body.get()).unwrap();
        assert_eq!(body["result"]["n"], reply.id);
        assert!(done.insert(reply.id), "id repetido {}", reply.id);
    }
    bridge.close().unwrap();
    assert_eq!(service.connections(), 100);
}

#[test]
fn rechazos_y_tramas_malas_nunca_llegan_al_servicio() {
    let dir = temp_dir("rechazos");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    bridge.recv();
    for (id, method, code) in [
        (1, "stop", ErrorCode::MethodRejected),
        (2, "service", ErrorCode::MethodRejected),
        (3, "run", ErrorCode::MethodRejected),
        (4, "m".repeat(129).leak() as &str, ErrorCode::InvalidMethod),
        (5, "", ErrorCode::InvalidMethod),
        (6, "con\0nul", ErrorCode::InvalidMethod),
    ] {
        bridge.req(id, method, "{}");
        let error = error_of(bridge.recv_data());
        assert_eq!((error.id, error.code), (Some(id), code), "{method:?}");
    }
    bridge.send("esto no es json");
    assert_eq!(error_of(bridge.recv_data()).code, ErrorCode::BadFrame);
    bridge.send(r#"{"t":"reply","id":1,"body":null}"#);
    assert_eq!(error_of(bridge.recv_data()).code, ErrorCode::BadFrame);

    // Una trama de 3 MiB se descarta entera y la siguiente sigue alineada.
    let huge = format!("{{\"t\":\"req\",\"id\":8,\"method\":\"x\",\"params\":\"{}\"}}", "a".repeat(3 * 1024 * 1024));
    bridge.send(&huge);
    let error = error_of(bridge.recv_data());
    assert_eq!((error.id, error.code), (Some(8), ErrorCode::TooLarge), "se atribuye el id del prefijo");
    bridge.send(r#"{ "t" : "req", "id" : 12, "params": {} }"#);
    let error = error_of(bridge.recv_data());
    assert_eq!((error.id, error.code), (Some(12), ErrorCode::BadFrame));
    bridge.req(9, "status", "{}");
    assert_eq!(reply_of(bridge.recv_data()).id, 9);
    bridge.close().unwrap();
    assert_eq!(service.connections(), 1);
    assert_eq!(*service.methods.lock().unwrap(), ["status"]);
}

#[test]
fn tope_de_16_en_vuelo_e_id_repetido() {
    let dir = temp_dir("tope");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    bridge.recv();
    for id in 1..=3 {
        bridge.req(id, "hold", "{\"hold\":true}");
    }
    bridge.req(2, "hold", "{\"hold\":true}");
    let error = error_of(bridge.recv_data());
    assert_eq!((error.id, error.code), (Some(2), ErrorCode::DuplicateId));
    for id in 4..=16 {
        bridge.req(id, "hold", "{\"hold\":true}");
    }
    bridge.req(100, "hold", "{\"hold\":true}");
    let error = error_of(bridge.recv_data());
    assert_eq!((error.id, error.code), (Some(100), ErrorCode::Busy));
    service.release();
    let mut ids: Vec<u64> = (0..16).map(|_| reply_of(bridge.recv_data()).id).collect();
    ids.sort_unstable();
    assert_eq!(ids, (1..=16).collect::<Vec<_>>());
    // Con los ids libres vuelve a aceptar peticiones, también las que reutilizan un id.
    bridge.req(2, "status", "{}");
    assert_eq!(reply_of(bridge.recv_data()).id, 2);
    bridge.close().unwrap();
}

#[test]
fn eof_espera_lo_enviado_y_no_toca_el_servicio() {
    let dir = temp_dir("eof");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    bridge.recv();
    bridge.req(1, "echo", "{\"ms\":150}");
    bridge.req(2, "echo", "{}");
    bridge.close().unwrap();
    // Tras cerrar stdin siguen llegando las respuestas de lo ya enviado.
    let mut ids = vec![reply_of(bridge.recv_data()).id, reply_of(bridge.recv_data()).id];
    ids.sort_unstable();
    assert_eq!(ids, [1, 2]);
    assert_eq!(service.connections(), 2);
    assert_eq!(*service.methods.lock().unwrap(), ["echo", "echo"]);
    // El servicio sigue vivo y aceptando conexiones.
    assert!(UnixTransport::new(service.socket.clone()).call("status", json!({})).is_ok());
}

#[test]
fn servicio_caido_se_recupera_una_sola_vez_y_el_corte_no_se_reintenta() {
    let dir = temp_dir("recover");
    let socket = dir.join("service.sock");
    let calls = Arc::new(AtomicUsize::new(0));
    let slot: Arc<Mutex<Option<FakeService>>> = Arc::new(Mutex::new(None));
    let recover: Recover = {
        let (calls, slot, socket) = (calls.clone(), slot.clone(), socket.clone());
        Box::new(move || {
            calls.fetch_add(1, Ordering::SeqCst);
            *slot.lock().unwrap() = Some(FakeService::start(socket.clone()));
            Ok(())
        })
    };
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(socket)), recover, settings(&dir));
    bridge.recv();
    bridge.req(1, "status", "{}");
    assert_eq!(reply_of(bridge.recv_data()).id, 1);
    bridge.req(2, "status", "{}");
    assert_eq!(reply_of(bridge.recv_data()).id, 2);
    assert_eq!(calls.load(Ordering::SeqCst), 1);

    bridge.req(3, "echo", "{\"cut\":true}");
    assert_eq!(error_of(bridge.recv_data()).code, ErrorCode::OutcomeUnknown);
    assert_eq!(calls.load(Ordering::SeqCst), 1);
    let connections = slot.lock().unwrap().as_ref().unwrap().connections();
    assert_eq!(connections, 3, "el corte a mitad de respuesta no debe reintentarse");
    bridge.close().unwrap();
}

#[test]
fn si_no_se_puede_recuperar_el_servicio_el_error_es_unavailable() {
    let dir = temp_dir("sin-servicio");
    let recover: Recover = Box::new(|| Err("no arrancó".into()));
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(dir.join("nada.sock"))), recover, settings(&dir));
    bridge.recv();
    bridge.req(1, "status", "{}");
    let error = error_of(bridge.recv_data());
    assert_eq!((error.id, error.code, error.message.as_str()), (Some(1), ErrorCode::Unavailable, "no arrancó"));
    bridge.close().unwrap();
}

#[test]
fn ping_periodico() {
    let dir = temp_dir("ping");
    let service = FakeService::start(dir.join("service.sock"));
    let mut config = settings(&dir);
    config.ping_interval = Duration::from_millis(40);
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(service.socket.clone())), Box::new(|| Ok(())), config);
    bridge.recv();
    assert!(matches!(bridge.recv(), BridgeFrame::Ping { ts } if ts > 0));
    assert!(matches!(bridge.recv(), BridgeFrame::Ping { .. }));
    bridge.close().unwrap();
}

#[test]
fn se_retira_solo_cuando_aparece_un_motivo() {
    let dir = temp_dir("retire");
    let service = FakeService::start(dir.join("service.sock"));
    let stale = Arc::new(AtomicBool::new(false));
    let (exited, exit_rx) = mpsc::channel();
    let mut config = settings(&dir);
    config.ping_interval = Duration::from_millis(40);
    config.retire = Some(Retire {
        reason: Box::new({
            let stale = Arc::clone(&stale);
            move || stale.load(Ordering::SeqCst).then(|| "servicio nuevo".to_string())
        }),
        exit: Box::new(move || exited.send(()).unwrap()),
    });
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(service.socket.clone())), Box::new(|| Ok(())), config);
    bridge.recv();
    assert!(exit_rx.recv_timeout(Duration::from_millis(300)).is_err(), "vigente: no se retira");
    stale.store(true, Ordering::SeqCst);
    exit_rx.recv_timeout(Duration::from_secs(5)).expect("obsoleto: pide terminar");
    bridge.close().unwrap();
}

#[test]
fn un_chequeo_de_retiro_lento_no_corta_los_pings() {
    let dir = temp_dir("ping-lento");
    let service = FakeService::start(dir.join("service.sock"));
    let mut config = settings(&dir);
    config.ping_interval = Duration::from_millis(40);
    config.retire = Some(Retire {
        reason: Box::new(|| {
            thread::sleep(Duration::from_millis(800));
            None
        }),
        exit: Box::new(|| {}),
    });
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(service.socket.clone())), Box::new(|| Ok(())), config);
    bridge.recv();
    let started = Instant::now();
    for _ in 0..4 {
        assert!(matches!(bridge.recv(), BridgeFrame::Ping { .. }));
    }
    assert!(started.elapsed() < Duration::from_millis(700), "los pings no esperan al chequeo de retiro: {:?}", started.elapsed());
    bridge.close().unwrap();
}

/// Servicio mínimo cuyo `status` anuncia siempre la misma `instance`.
fn serve_instance(socket: PathBuf, instance: &'static str) {
    let listener = UnixListener::bind(socket).unwrap();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut line = String::new();
            let _ = BufReader::new(&stream).read_line(&mut line);
            let _ = (&stream).write_all(format!("{{\"version\":1,\"result\":{{\"instance\":\"{instance}\"}}}}\n").as_bytes());
        }
    });
}

#[test]
fn la_instancia_del_servicio_decide_si_el_puente_esta_obsoleto() {
    let dir = temp_dir("instance");
    serve_instance(dir.join("a.sock"), "uno");
    let transport: Arc<dyn Transport> = Arc::new(UnixTransport::new(dir.join("a.sock")));
    let same = vec![Watched::new(Arc::clone(&transport))];
    assert_eq!(same[0].instance.lock().unwrap().as_deref(), Some("uno"));
    assert_eq!(stale_reason(&same), None, "sin cambios no hay motivo");
    let old = vec![Watched { transport, instance: Mutex::new(Some("anterior".into())) }];
    assert!(stale_reason(&old).is_some(), "otra instancia: se retira");
    let down = vec![Watched { transport: Arc::new(UnixTransport::new(dir.join("nada.sock"))), instance: Mutex::new(Some("x".into())) }];
    assert_eq!(stale_reason(&down), None, "un servicio caído no cuenta: lo levanta recover");
}

#[test]
fn un_puente_que_arranco_con_el_servicio_caido_adopta_la_primera_instancia_y_detecta_el_cambio() {
    let dir = temp_dir("instance-late");
    let socket = dir.join("a.sock");
    let watched = vec![Watched::new(Arc::new(UnixTransport::new(socket.clone())))];
    assert!(watched[0].instance.lock().unwrap().is_none(), "arrancó sin servicio");
    assert_eq!(stale_reason(&watched), None, "caído: no cuenta");
    serve_instance(socket.clone(), "uno");
    assert_eq!(stale_reason(&watched), None, "la primera instancia conocida se adopta");
    assert_eq!(watched[0].instance.lock().unwrap().as_deref(), Some("uno"));
    fs::remove_file(&socket).unwrap();
    serve_instance(socket, "dos");
    assert!(stale_reason(&watched).is_some(), "un cambio posterior retira el puente");
}

#[test]
fn put_file_por_el_puente_y_metodo_local_desconocido() {
    let dir = temp_dir("put");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    bridge.recv();
    let first = STANDARD.encode(b"hola ");
    bridge.req(1, METHOD_PUT_FILE, &format!("{{\"name\":\"../a b.png\",\"seq\":0,\"data\":\"{first}\"}}"));
    let reply: Value = serde_json::from_str(reply_of(bridge.recv_data()).body.get()).unwrap();
    let id = reply["result"]["upload_id"].as_str().unwrap().to_string();
    let last = STANDARD.encode(b"mundo");
    bridge.req(2, METHOD_PUT_FILE, &format!("{{\"upload_id\":\"{id}\",\"seq\":1,\"data\":\"{last}\",\"last\":true}}"));
    let reply: Value = serde_json::from_str(reply_of(bridge.recv_data()).body.get()).unwrap();
    let path = PathBuf::from(reply["result"]["path"].as_str().unwrap());
    assert_eq!(fs::read(&path).unwrap(), b"hola mundo");
    assert_eq!(path.file_name().unwrap(), "a_b.png");
    assert_eq!(reply["result"]["size"], 10);
    bridge.req(3, "bridge_otra", "{}");
    let reply: Value = serde_json::from_str(reply_of(bridge.recv_data()).body.get()).unwrap();
    assert!(reply["error"].as_str().unwrap().contains("desconocido"));
    bridge.close().unwrap();
    assert_eq!(service.connections(), 0, "los métodos locales no tocan el servicio");
}

fn chunk(upload_id: Option<&str>, seq: u64, data: &[u8], last: bool) -> PutFile {
    PutFile { upload_id: upload_id.map(String::from), name: Some("foto.png".into()), seq, data: STANDARD.encode(data), last }
}

fn uploaded(result: &Value) -> (String, PathBuf) {
    (result["upload_id"].as_str().unwrap().into(), result["path"].as_str().map(PathBuf::from).unwrap_or_default())
}

#[test]
fn subida_en_trozos_con_permisos_estrictos() {
    let dir = temp_dir("subida");
    let uploads = Uploads::new(dir.join("uploads"), UPLOAD_TTL);
    let first = uploads.put(chunk(None, 0, b"abc", false)).unwrap();
    assert_eq!((first["received"].as_u64(), first["next_seq"].as_u64()), (Some(3), Some(1)));
    let (id, _) = uploaded(&first);
    let done = uploads.put(chunk(Some(&id), 1, b"def", true)).unwrap();
    let (_, path) = uploaded(&done);
    assert_eq!(fs::read(&path).unwrap(), b"abcdef");
    assert_eq!(done["size"], 6);
    let mode = |p: &Path| fs::metadata(p).unwrap().permissions().mode() & 0o777;
    assert_eq!(mode(&path), 0o600);
    assert_eq!(mode(path.parent().unwrap()), 0o700);
    assert_eq!(mode(&dir.join("uploads")), 0o700);
    assert!(path.starts_with(dir.join("uploads").join(&id)));
    // Una subida terminada no admite más trozos.
    assert!(uploads.put(chunk(Some(&id), 2, b"x", false)).is_err());
}

#[test]
fn subida_vacia_y_validaciones() {
    let dir = temp_dir("validar");
    let uploads = Uploads::new(dir.join("uploads"), UPLOAD_TTL);
    assert_eq!(uploads.put(chunk(None, 0, b"", true)).unwrap()["size"], 0);
    assert!(uploads.put(chunk(None, 1, b"x", false)).is_err(), "el primer trozo exige seq 0");
    for bad in ["../etc", "no-es-uuid", "", "/tmp"] {
        assert!(uploads.put(chunk(Some(bad), 0, b"x", false)).is_err(), "{bad:?}");
    }
    let bad_b64 = PutFile { upload_id: None, name: None, seq: 0, data: "***".into(), last: true };
    assert!(uploads.put(bad_b64).is_err());
    // Un seq fuera de orden aborta y borra la subida.
    let (id, _) = uploaded(&uploads.put(chunk(None, 0, b"a", false)).unwrap());
    assert!(uploads.put(chunk(Some(&id), 5, b"b", false)).is_err());
    assert!(!dir.join("uploads").join(&id).exists());
    assert!(uploads.put(chunk(Some(&id), 1, b"b", false)).is_err());
}

#[test]
fn subida_supera_16_mib_y_se_aborta() {
    let dir = temp_dir("limite");
    let uploads = Uploads::new(dir.join("uploads"), UPLOAD_TTL);
    let block = vec![7u8; 1024 * 1024];
    let (id, _) = uploaded(&uploads.put(chunk(None, 0, &block, false)).unwrap());
    for seq in 1..16 {
        uploads.put(chunk(Some(&id), seq, &block, false)).unwrap();
    }
    let error = uploads.put(chunk(Some(&id), 16, b"x", true)).unwrap_err();
    assert!(error.contains("16 MiB"), "{error}");
    assert!(!dir.join("uploads").join(&id).exists());
}

#[test]
fn diez_mib_exactos_caben() {
    let dir = temp_dir("diez");
    let uploads = Uploads::new(dir.join("uploads"), UPLOAD_TTL);
    let block = vec![1u8; 1024 * 1024];
    let (id, _) = uploaded(&uploads.put(chunk(None, 0, &block, false)).unwrap());
    for seq in 1..10 {
        uploads.put(chunk(Some(&id), seq, &block, seq == 9)).unwrap();
    }
    assert_eq!(fs::metadata(dir.join("uploads").join(&id).join("foto.png")).unwrap().len(), 10 * 1024 * 1024);
}

#[test]
fn ttl_borra_subidas_viejas_y_respeta_las_ajenas() {
    let dir = temp_dir("ttl");
    let uploads = Uploads::new(dir.join("uploads"), Duration::from_millis(30));
    let (_, path) = uploaded(&uploads.put(chunk(None, 0, b"x", true)).unwrap());
    let stranger = dir.join("uploads").join("no-es-uuid");
    fs::create_dir(&stranger).unwrap();
    assert!(path.exists());
    thread::sleep(Duration::from_millis(80));
    uploads.sweep();
    assert!(!path.exists() && !path.parent().unwrap().exists());
    assert!(stranger.exists());
    // Una subida abandonada a medias también caduca y su id deja de ser válido.
    let (id, _) = uploaded(&uploads.put(chunk(None, 0, b"x", false)).unwrap());
    thread::sleep(Duration::from_millis(80));
    uploads.sweep();
    assert!(!dir.join("uploads").join(&id).exists());
    assert!(uploads.put(chunk(Some(&id), 1, b"y", true)).is_err());
}

#[test]
fn demasiadas_subidas_simultaneas() {
    let dir = temp_dir("simultaneas");
    let uploads = Uploads::new(dir.join("uploads"), UPLOAD_TTL);
    for _ in 0..MAX_ACTIVE_UPLOADS {
        uploads.put(chunk(None, 0, b"x", false)).unwrap();
    }
    assert!(uploads.put(chunk(None, 0, b"x", false)).is_err());
}

#[test]
fn nombres_seguros_y_uuid() {
    assert_eq!(safe_name("../../etc/passwd"), "passwd");
    assert_eq!(safe_name("C:\\Users\\yo\\Foto 1.PNG"), "Foto_1.PNG");
    assert_eq!(safe_name(".bashrc"), "bashrc");
    assert_eq!(safe_name(""), "file");
    assert_eq!(safe_name("ñandú.png"), "_and_.png");
    let long = format!("{}.png", "a".repeat(300));
    let cut = safe_name(&long);
    assert!(cut.len() <= MAX_UPLOAD_NAME_BYTES && cut.ends_with(".png"), "{cut}");
    let id = new_uuid().unwrap();
    assert!(is_uuid(&id), "{id}");
    assert_ne!(id, new_uuid().unwrap());
    assert!(!is_uuid("AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA") && !is_uuid("../x"));
}

/// Falso `wslpath`: imprime sus argumentos para comprobar que se pasan sin shell.
fn fake_wslpath(dir: &Path, script: &str) -> PathBuf {
    let path = dir.join("wslpath");
    fs::write(&path, script).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    path
}

#[test]
fn wslpath_sin_shell_y_con_validacion() {
    let dir = temp_dir("wslpath");
    let bin = fake_wslpath(&dir, "#!/bin/sh\nprintf '%s|' \"$@\"\necho\n");
    let query = |path: &str, to: Option<&str>| WslPath { path: path.into(), to: to.map(String::from) };
    assert_eq!(wslpath(&bin, &query("C:\\a b\\$(rm -rf x);.png", None)).unwrap()["path"], "-a|C:\\a b\\$(rm -rf x);.png|");
    assert_eq!(wslpath(&bin, &query("/tmp/x", Some("windows"))).unwrap()["path"], "-a|-w|/tmp/x|");
    for bad in ["", "-w", "con\0nul", &"x".repeat(MAX_WSLPATH_INPUT_BYTES + 1)] {
        assert!(wslpath(&bin, &query(bad, None)).is_err(), "{bad:?}");
    }
    assert!(wslpath(&bin, &query("x", Some("otro"))).is_err());
    assert!(wslpath(&dir.join("no-existe"), &query("x", None)).is_err());
    let failing = fake_wslpath(&dir, "#!/bin/sh\nexit 1\n");
    assert!(wslpath(&failing, &query("x", None)).is_err());
    let empty = fake_wslpath(&dir, "#!/bin/sh\nexit 0\n");
    assert!(wslpath(&empty, &query("x", None)).is_err());
}

#[test]
fn lectura_acotada_de_lineas() {
    let mut buf = Vec::new();
    let mut input = Cursor::new(b"uno\ndos\n\nabcdefghij\ntres\ncola".to_vec());
    let mut next = |limit| (read_line_bounded(&mut input, &mut buf, limit).unwrap(), buf.clone());
    assert_eq!(next(8), (Line::Complete, b"uno".to_vec()));
    assert_eq!(next(8), (Line::Complete, b"dos".to_vec()));
    assert_eq!(next(8), (Line::Complete, Vec::new()));
    assert_eq!(next(8).0, Line::TooLong);
    assert_eq!(next(8), (Line::Complete, b"tres".to_vec()));
    assert_eq!(next(8), (Line::Complete, b"cola".to_vec()));
    assert_eq!(next(8).0, Line::Eof);
    let mut cut = Cursor::new(b"abcdefghij".to_vec());
    assert_eq!(read_line_bounded(&mut cut, &mut buf, 4).unwrap(), Line::TooLong);
    let mut exact = Cursor::new(b"abcd\n".to_vec());
    assert_eq!(read_line_bounded(&mut exact, &mut buf, 4).unwrap(), Line::Complete);
}

#[test]
fn lectura_acotada_con_lector_de_buffer_pequeno() {
    let mut input = BufReader::with_capacity(3, Cursor::new(b"abcdefghijkl\nxy\n".to_vec()));
    let mut buf = Vec::new();
    assert_eq!(read_line_bounded(&mut input, &mut buf, 5).unwrap(), Line::TooLong);
    assert_eq!(read_line_bounded(&mut input, &mut buf, 5).unwrap(), Line::Complete);
    assert_eq!(buf, b"xy");
}

/// Transporte sin red para probar el arranque.
struct Scripted(Mutex<Vec<Result<Value, ClientError>>>);

impl Transport for Scripted {
    fn call(&self, _: &str, _: Value) -> Result<Value, ClientError> {
        self.0.lock().unwrap().remove(0)
    }

    fn exchange(&self, _: &[u8]) -> Result<Vec<u8>, ClientError> {
        unreachable!("el arranque solo llama a status")
    }
}

#[test]
fn arranque_solo_pide_ensure_si_status_falla() {
    let up = Scripted(Mutex::new(vec![Ok(json!({"features":["block","board_rev"]}))]));
    let ensured = AtomicUsize::new(0);
    let ensure = || -> Result<(), String> {
        ensured.fetch_add(1, Ordering::SeqCst);
        Ok(())
    };
    assert_eq!(handshake(&up, &ensure).unwrap(), (vec!["block".to_string(), "board_rev".to_string()], false));
    assert_eq!(ensured.load(Ordering::SeqCst), 0);

    let down = Scripted(Mutex::new(vec![Err(ClientError::Unavailable("no".into())), Ok(json!({}))]));
    assert_eq!(handshake(&down, &ensure).unwrap(), (vec![], true));
    assert_eq!(ensured.load(Ordering::SeqCst), 1);

    let broken = Scripted(Mutex::new(vec![Err(ClientError::Unavailable("no".into()))]));
    assert_eq!(handshake(&broken, &|| Err("sin binario".into())), Err("sin binario".into()));
}

#[test]
fn id_del_prefijo_de_una_trama_mala() {
    assert_eq!(extract_id(br#"{"t":"req","id":42,"method":"x"}"#), Some(42));
    assert_eq!(extract_id(br#"{"id" :  7 ,"t":"req"}"#), Some(7));
    assert_eq!(extract_id(br#"{"t":"req","method":"x"}"#), None);
    assert_eq!(extract_id(br#"{"id":"texto"}"#), None);
    assert_eq!(extract_id(br#"{"id":-3}"#), None);
    assert_eq!(extract_id(br#"{"id":99999999999999999999999}"#), None);
    let late = format!("{{\"method\":\"{}\",\"id\":5}}", "m".repeat(ID_PREFIX_BYTES));
    assert_eq!(extract_id(late.as_bytes()), None, "solo se mira el prefijo");
}

#[test]
fn trama_demasiado_larga_conserva_solo_el_prefijo() {
    let mut buf = Vec::new();
    let mut input = BufReader::with_capacity(7, Cursor::new(format!("{{\"id\":3,\"x\":\"{}\"}}\nok\n", "y".repeat(5000)).into_bytes()));
    assert_eq!(read_line_bounded(&mut input, &mut buf, 100).unwrap(), Line::TooLong);
    assert!(buf.len() <= ID_PREFIX_BYTES && buf.starts_with(b"{\"id\":3"), "{}", buf.len());
    assert_eq!(extract_id(&buf), Some(3));
    assert_eq!(read_line_bounded(&mut input, &mut buf, 100).unwrap(), Line::Complete);
    assert_eq!(buf, b"ok");
}

#[test]
fn la_salida_se_frena_por_bytes_y_el_id_se_libera_al_encolar() {
    let outbox = Arc::new(Outbox::new(100));
    let released = Arc::new(AtomicBool::new(false));
    outbox.push(vec![1; 60], || {});
    let second = {
        let (outbox, released) = (outbox.clone(), released.clone());
        thread::spawn(move || outbox.push(vec![2; 60], move || released.store(true, Ordering::SeqCst)))
    };
    thread::sleep(Duration::from_millis(150));
    assert!(!released.load(Ordering::SeqCst), "el segundo push debe esperar espacio y no soltar el id");
    assert_eq!(outbox.pop().unwrap(), vec![1; 60]);
    second.join().unwrap();
    assert!(released.load(Ordering::SeqCst));
    assert_eq!(outbox.pop().unwrap(), vec![2; 60]);
    // Una trama mayor que el presupuesto entra si la cola está vacía; los latidos no esperan.
    outbox.push(vec![3; 500], || {});
    assert!(!outbox.try_push(vec![4; 1]));
    assert_eq!(outbox.pop().unwrap().len(), 500);
    assert!(outbox.try_push(vec![4; 1]));
    outbox.close();
    assert_eq!(outbox.pop().unwrap(), vec![4]);
    assert!(outbox.pop().is_none());
}

#[test]
fn escritor_muerto_libera_a_los_workers_que_esperan() {
    let outbox = Arc::new(Outbox::new(10));
    outbox.push(vec![0; 10], || {});
    let waiting = {
        let outbox = outbox.clone();
        thread::spawn(move || outbox.push(vec![0; 10], || {}))
    };
    thread::sleep(Duration::from_millis(100));
    outbox.abandon();
    waiting.join().unwrap();
    assert!(outbox.pop().is_none());
}

#[test]
fn reutilizar_el_id_justo_tras_el_reply_nunca_da_duplicate_id() {
    let dir = temp_dir("reuso");
    let service = FakeService::start(dir.join("service.sock"));
    let mut bridge = Harness::with_service(&service, &dir);
    bridge.recv();
    for round in 0..300 {
        bridge.req(1, "echo", &format!("{{\"n\":{round}}}"));
        assert_eq!(reply_of(bridge.recv_data()).id, 1, "ronda {round}");
    }
    bridge.close().unwrap();
}

/// Transporte que entra en pánico: simula un fallo interno del worker.
struct Panicky;

impl Transport for Panicky {
    fn call(&self, _: &str, _: Value) -> Result<Value, ClientError> {
        panic!("fallo simulado");
    }

    fn exchange(&self, _: &[u8]) -> Result<Vec<u8>, ClientError> {
        panic!("fallo simulado");
    }
}

#[test]
fn un_panico_del_worker_responde_internal_y_libera_el_id() {
    let dir = temp_dir("panico");
    let mut bridge = Harness::start(Arc::new(Panicky), Box::new(|| Ok(())), settings(&dir));
    bridge.recv();
    for _ in 0..3 {
        bridge.req(4, "status", "{}");
        let error = error_of(bridge.recv_data());
        assert_eq!((error.id, error.code), (Some(4), ErrorCode::Internal));
    }
    bridge.close().unwrap();
}

#[test]
fn cuota_global_de_subidas() {
    let dir = temp_dir("cuota");
    let mut uploads = Uploads::new(dir.join("uploads"), UPLOAD_TTL);
    uploads.max_entries = 2;
    uploads.put(chunk(None, 0, b"a", true)).unwrap();
    uploads.put(chunk(None, 0, b"b", true)).unwrap();
    let error = uploads.put(chunk(None, 0, b"c", true)).unwrap_err();
    assert!(error.contains("cuota"), "{error}");

    let mut uploads = Uploads::new(dir.join("otras"), UPLOAD_TTL);
    uploads.max_bytes = 10;
    let (id, _) = uploaded(&uploads.put(chunk(None, 0, b"123456", false)).unwrap());
    let error = uploads.put(chunk(Some(&id), 1, b"7890123", false)).unwrap_err();
    assert!(error.contains("cuota"), "{error}");
    assert!(!dir.join("otras").join(&id).exists(), "la subida que excede la cuota se aborta");
    // Otra subida cabe de nuevo; y con los bytes ya llenos no se admite empezar otra.
    let (_, path) = uploaded(&uploads.put(chunk(None, 0, b"1234567890", true)).unwrap());
    assert!(path.exists());
    assert!(uploads.put(chunk(None, 0, b"x", true)).unwrap_err().contains("cuota"));
}

#[test]
fn nombres_reservados_de_windows_y_puntos_finales() {
    for (input, expected) in [
        ("CON", "_CON"),
        ("con.txt", "_con.txt"),
        ("Nul.tar.gz", "_Nul.tar.gz"),
        ("aux", "_aux"),
        ("COM1.png", "_COM1.png"),
        ("lpt9", "_lpt9"),
        ("COM0", "COM0"),
        ("COM10", "COM10"),
        ("console.png", "console.png"),
        ("foto.png.", "foto.png"),
        ("foto...", "foto"),
        ("...", "file"),
        (".. ..", "_"),
    ] {
        assert_eq!(safe_name(input), expected, "{input:?}");
    }
    let long = format!("{}.", "a".repeat(MAX_UPLOAD_NAME_BYTES - 1));
    assert!(!safe_name(&format!("{long}b")).ends_with('.'));
}

#[test]
fn el_acompanante_solo_se_pide_sin_sesiones_compartidas() {
    assert!(needs_companion(&["block".into(), "resolve".into(), "board_rev".into()]));
    assert!(needs_companion(&[]));
    assert!(!needs_companion(&["block".into(), agent_team_protocol::FEATURE.into()]));
}

#[test]
fn las_capacidades_del_acompanante_mandan_y_se_completan_con_las_del_habitual() {
    let merged = merge_features(vec!["shared_sessions_v1".into(), "library_v1".into(), "block".into()], vec!["block".into(), "board_rev".into()]);
    assert_eq!(merged, ["shared_sessions_v1", "library_v1", "block", "board_rev"]);
}

#[test]
fn misiones_y_equipos_siguen_en_el_habitual_y_lo_demas_va_al_acompanante() {
    let dir = temp_dir("companion");
    let primary = FakeService::start(dir.join("primary.sock"));
    let companion = FakeService::start(dir.join("companion.sock"));
    let mut settings = settings(&dir);
    settings.companion = Some(Companion {
        transport: Arc::new(UnixTransport::new(companion.socket.clone())),
        recover: Box::new(|| Err("no se debe recuperar".into())),
    });
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(primary.socket.clone())), Box::new(|| Err("no se debe recuperar".into())), settings);
    bridge.recv();
    for (id, method) in [(1, "mission_board"), (2, "team_list"), (3, "sessions_list"), (4, "fs_dirs"), (5, "settings_get"), (6, "mission_start")] {
        bridge.req(id, method, "{}");
        assert_eq!(reply_of(bridge.recv_data()).id, id);
    }
    bridge.close().unwrap();
    let mut seen_primary = primary.methods.lock().unwrap().clone();
    let mut seen_companion = companion.methods.lock().unwrap().clone();
    seen_primary.sort();
    seen_companion.sort();
    assert_eq!(seen_primary, ["mission_board", "mission_start", "team_list"]);
    assert_eq!(seen_companion, ["fs_dirs", "sessions_list", "settings_get"]);
}

#[test]
fn status_con_acompanante_junta_las_capacidades_de_ambos() {
    let dir = temp_dir("status");
    let primary = FakeService::start(dir.join("primary.sock"));
    let companion = FakeService::start(dir.join("companion.sock"));
    let mut settings = settings(&dir);
    settings.companion = Some(Companion {
        transport: Arc::new(UnixTransport::new(companion.socket.clone())),
        recover: Box::new(|| Err("no se debe recuperar".into())),
    });
    let mut bridge = Harness::start(Arc::new(UnixTransport::new(primary.socket.clone())), Box::new(|| Err("no se debe recuperar".into())), settings);
    bridge.recv();
    bridge.req(1, "status", "{}");
    let reply = reply_of(bridge.recv_data());
    assert!(reply.body.get().contains("\"features\":[]"), "{}", reply.body.get());
    bridge.close().unwrap();
    assert_eq!(primary.methods.lock().unwrap().as_slice(), ["status"]);
    assert_eq!(companion.methods.lock().unwrap().as_slice(), ["status"]);
}
