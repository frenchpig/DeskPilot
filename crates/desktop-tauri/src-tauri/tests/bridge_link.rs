//! Enlace por stdio contra un puente falso como proceso hijo, con latencia y cortes.

use std::ffi::OsString;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use agent_team_desktop::error::CallError;
use agent_team_desktop::perf::Perf;
use agent_team_desktop::transport::stdio::{StdioSpec, StdioTransport};
use agent_team_desktop::transport::{Connection, LinkState, SUSPEND_CLOSE_REASON, Supervisor, SupervisorConfig, Transport};
use serde_json::{Value, json};

const FAKE: &str = env!("CARGO_BIN_EXE_fake-bridge");

fn spec(envs: &[(&str, &str)]) -> StdioSpec {
    StdioSpec {
        program: OsString::from(FAKE),
        args: Vec::new(),
        envs: envs.iter().map(|(k, v)| (OsString::from(k), OsString::from(v))).collect(),
        label: "fake-bridge".into(),
        hello_timeout: Duration::from_secs(5),
    }
}

async fn connect(envs: &[(&str, &str)]) -> Arc<dyn Connection> {
    StdioTransport::new(spec(envs)).connect().await.expect("el puente falso saluda")
}

fn lines(path: &Path) -> Vec<String> {
    std::fs::read_to_string(path).map(|text| text.lines().map(str::to_owned).collect()).unwrap_or_default()
}

fn fast_supervisor() -> SupervisorConfig {
    let mut cfg = SupervisorConfig::default();
    cfg.backoff.initial = Duration::from_millis(30);
    cfg.backoff.max = Duration::from_millis(120);
    cfg.idempotent_deadline = Duration::from_secs(10);
    cfg
}

#[tokio::test]
async fn el_saludo_trae_limites_y_capacidades() {
    let conn = connect(&[("FAKE_BRIDGE_FEATURES", "board_rev,library_v1")]).await;
    let info = conn.info();
    assert_eq!((info.max_inflight, info.started), (16, false));
    assert_eq!(info.features, ["board_rev", "library_v1"]);
    assert!(info.local.iter().any(|m| m == "bridge_put_file") && info.local.iter().any(|m| m == "bridge_wslpath"));
    assert_eq!(info.missing(), ["sessions_watch_wait_v1", "snapshot_delta_v1"]);
}

#[tokio::test]
async fn cien_llamadas_intercaladas_con_latencia_no_se_cruzan() {
    let conn = connect(&[("FAKE_BRIDGE_LATENCY_MS", "20")]).await;
    let started = Instant::now();
    let calls = (0..100).map(|i| {
        let conn = conn.clone();
        async move { (i, conn.call("echo", json!({"n": i, "pad": "x".repeat(i * 7)}), Duration::from_secs(10)).await) }
    });
    for (i, result) in futures_join_all(calls).await {
        let value = result.unwrap_or_else(|e| panic!("llamada {i}: {e}"));
        assert_eq!(value["n"], i, "la respuesta {i} llegó cruzada: {value}");
    }
    assert!(started.elapsed() < Duration::from_secs(8), "multiplexado, no secuencial: {:?}", started.elapsed());
}

/// `join_all` mínimo para no añadir la dependencia `futures` solo a las pruebas.
async fn futures_join_all<T, F: std::future::Future<Output = T> + Send + 'static>(futures: impl Iterator<Item = F>) -> Vec<T>
where
    T: Send + 'static,
{
    let handles: Vec<_> = futures.map(tokio::spawn).collect();
    let mut out = Vec::new();
    for handle in handles {
        out.push(handle.await.unwrap());
    }
    out
}

#[tokio::test]
async fn nunca_hay_mas_peticiones_en_vuelo_que_max_inflight() {
    let conn = connect(&[("FAKE_BRIDGE_MAX_INFLIGHT", "4")]).await;
    assert_eq!(conn.info().max_inflight, 4);
    let started = Instant::now();
    let calls = (0..20).map(|_| {
        let conn = conn.clone();
        async move { conn.call("sleep", json!({"ms": 100}), Duration::from_secs(20)).await }
    });
    for result in futures_join_all(calls).await {
        result.expect("el puente falso responde Busy si se excede el límite");
    }
    assert!(started.elapsed() >= Duration::from_millis(480), "20 llamadas de 100 ms con 4 en vuelo: {:?}", started.elapsed());
}

#[tokio::test]
async fn un_corte_a_mitad_deja_resultado_desconocido_y_cierra_la_conexion() {
    let conn = connect(&[]).await;
    let slow = {
        let conn = conn.clone();
        tokio::spawn(async move { conn.call("sleep", json!({"ms": 1500}), Duration::from_secs(10)).await })
    };
    tokio::time::sleep(Duration::from_millis(100)).await;
    let cut = conn.call("die", json!({}), Duration::from_secs(10)).await;
    assert!(matches!(cut, Err(CallError::OutcomeUnknown { .. })), "{cut:?}");
    assert!(matches!(slow.await.unwrap(), Err(CallError::OutcomeUnknown { .. })));
    let reason = tokio::time::timeout(Duration::from_secs(5), conn.closed()).await.expect("avisa del cierre");
    assert!(reason.contains("terminó") || reason.contains("cerró"), "{reason}");
    assert!(matches!(conn.call("echo", json!({}), Duration::from_secs(1)).await, Err(CallError::Unavailable { .. })));
}

#[tokio::test]
async fn un_transport_error_sin_id_se_resuelve_por_el_plazo_propio() {
    let conn = connect(&[]).await;
    let started = Instant::now();
    let result = conn.call("ghost", json!({}), Duration::from_millis(300)).await;
    assert!(matches!(result, Err(CallError::OutcomeUnknown { .. })), "{result:?}");
    assert!(started.elapsed() < Duration::from_secs(2));
    assert_eq!(conn.call("echo", json!({"ok": true}), Duration::from_secs(2)).await.unwrap(), json!({"ok": true}));
}

#[tokio::test]
async fn metodos_reservados_ni_siquiera_salen() {
    let conn = connect(&[]).await;
    for method in ["stop", "service", "run"] {
        let result = conn.call(method, json!({}), Duration::from_secs(1)).await;
        assert!(matches!(result, Err(CallError::InvalidRequest { .. })), "{method}: {result:?}");
    }
}

#[tokio::test]
async fn peticiones_enormes_se_rechazan_antes_de_enviar() {
    let conn = connect(&[]).await;
    let big = json!({"x": "a".repeat(conn.info().max_request)});
    assert!(matches!(conn.call("echo", big, Duration::from_secs(5)).await, Err(CallError::InvalidRequest { .. })));
}

#[tokio::test]
async fn errores_de_arranque_son_legibles() {
    let no_hello = StdioTransport::new(spec(&[("FAKE_BRIDGE_MODE", "no_hello")])).connect().await.err().expect("falla");
    assert!(matches!(&no_hello, CallError::Unavailable { message, .. } if message.contains("WSL_E_DISTRO_NOT_FOUND")), "stderr UTF-16 decodificado: {no_hello:?}");

    let version = StdioTransport::new(spec(&[("FAKE_BRIDGE_MODE", "bad_hello_version")])).connect().await.err().expect("falla");
    assert_eq!(version, CallError::IncompatibleVersion);

    let mut slow = spec(&[("FAKE_BRIDGE_MODE", "hang")]);
    slow.hello_timeout = Duration::from_millis(300);
    let hang = StdioTransport::new(slow).connect().await.err().expect("falla");
    assert!(matches!(&hang, CallError::Unavailable { message, .. } if message.contains("no saludó")), "{hang:?}");

    let mut missing = spec(&[]);
    missing.program = "/no/existe/puente".into();
    assert!(matches!(StdioTransport::new(missing).connect().await, Err(CallError::Unavailable { .. })));
}

#[tokio::test]
async fn el_supervisor_reconecta_y_session_command_no_se_duplica() {
    let dir = tempfile::tempdir().unwrap();
    let marker = dir.path().join("corte");
    let envs = [
        ("FAKE_BRIDGE_STATE_DIR", dir.path().to_str().unwrap()),
        ("FAKE_BRIDGE_CUT_ONCE", marker.to_str().unwrap()),
    ];
    let transport = Arc::new(StdioTransport::new(spec(&envs)));
    let link = Supervisor::start(transport, fast_supervisor(), Arc::new(Perf::default()), &tokio::runtime::Handle::current());
    link.wait_connected(Duration::from_secs(5)).await.expect("conecta");

    let params = json!({"version": 1, "request_id": "req-1", "command": {"type": "send", "data": {}}});
    let reply = link.call_idempotent("session_command", params, Duration::from_secs(5)).await.expect("se reintenta tras el corte");
    assert_eq!(reply["ok"]["request_id"], "req-1");
    assert_eq!(reply["ok"]["deduped"], true, "el segundo envío lo reconoce el servicio: no se ejecuta dos veces");
    assert_eq!(lines(&dir.path().join("executed.log")), ["req-1"], "una sola ejecución");
    assert_eq!(lines(&dir.path().join("received.log")), ["session_command req-1", "session_command req-1"], "mismo request_id en ambos envíos");
    assert!(link.current_state().is_connected());
    link.shutdown();
}

#[tokio::test]
async fn una_llamada_normal_no_se_reintenta_tras_un_corte() {
    let dir = tempfile::tempdir().unwrap();
    let marker = dir.path().join("corte");
    let envs = [("FAKE_BRIDGE_STATE_DIR", dir.path().to_str().unwrap()), ("FAKE_BRIDGE_CUT_ONCE", marker.to_str().unwrap())];
    let link = Supervisor::start(Arc::new(StdioTransport::new(spec(&envs))), fast_supervisor(), Arc::new(Perf::default()), &tokio::runtime::Handle::current());
    link.wait_connected(Duration::from_secs(5)).await.unwrap();
    let params = json!({"request_id": "req-2"});
    let result = link.call("session_command", params, Duration::from_secs(5)).await;
    assert!(matches!(result, Err(CallError::OutcomeUnknown { .. })), "{result:?}");
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(lines(&dir.path().join("received.log")), ["session_command req-2"], "sin reintento automático");
    assert!(link.wait_connected(Duration::from_secs(5)).await.is_some(), "pero la conexión se recupera");
    let echo: Value = link.call("echo", json!({"v": 1}), Duration::from_secs(5)).await.unwrap();
    assert_eq!(echo, json!({"v": 1}));
    link.shutdown();
}

#[tokio::test]
async fn una_suspension_del_equipo_reconecta_sin_contar_intentos_ni_pasar_a_down() {
    let link = Supervisor::start(Arc::new(StdioTransport::new(spec(&[]))), fast_supervisor(), Arc::new(Perf::default()), &tokio::runtime::Handle::current());
    let mut states = link.state();
    let rounds = fast_supervisor().down_after + 2;
    for _ in 0..rounds {
        let conn = link.wait_connected(Duration::from_secs(5)).await.unwrap();
        conn.close(SUSPEND_CLOSE_REASON);
        let mut left_connected = false;
        let deadline = Instant::now() + Duration::from_secs(5);
        while Instant::now() < deadline && !(left_connected && link.current_state().is_connected()) {
            let _ = tokio::time::timeout(Duration::from_millis(100), states.changed()).await;
            match states.borrow_and_update().clone() {
                LinkState::Down { .. } => panic!("una suspensión no puede mostrarse como sin conexión"),
                LinkState::Reconnecting { attempt, .. } => {
                    assert_eq!(attempt, 0, "la suspensión no cuenta como intento fallido");
                    left_connected = true;
                }
                LinkState::Connected { .. } => {}
            }
        }
        assert!(link.current_state().is_connected(), "vuelve a conectar");
    }
    link.shutdown();
}

#[tokio::test]
async fn el_estado_pasa_por_reconnecting_y_vuelve_a_connected() {
    let link = Supervisor::start(Arc::new(StdioTransport::new(spec(&[]))), fast_supervisor(), Arc::new(Perf::default()), &tokio::runtime::Handle::current());
    let mut states = link.state();
    let conn = link.wait_connected(Duration::from_secs(5)).await.unwrap();
    assert!(link.current_state().is_connected());
    conn.close("prueba");
    let mut seen = Vec::new();
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        let _ = tokio::time::timeout(Duration::from_millis(200), states.changed()).await;
        let state = states.borrow_and_update().clone();
        seen.push(std::mem::discriminant(&state));
        if matches!(state, LinkState::Connected { .. }) && seen.len() > 2 {
            break;
        }
    }
    assert!(link.current_state().is_connected(), "vuelve a conectar");
    let reconnecting = std::mem::discriminant(&LinkState::Reconnecting { attempt: 0, retry_in_ms: 0, reason: String::new() });
    assert!(seen.contains(&reconnecting), "pasó por Reconnecting");
    link.shutdown();
}
