//! Integración contra un servicio real y aislado (`AGENT_TEAM_SERVICE_DIR` temporal) con un
//! proveedor falso: nunca toca el servicio habitual del usuario. Solo Linux/Unix.
#![cfg(unix)]

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command as Process;
use std::sync::{Arc, Once};
use std::time::{Duration, Instant};

use agent_team_core::agent::BackendKind;
use agent_team_core::model::ChatItem;
use agent_team_desktop::attachments;
use agent_team_desktop::config::LocalConfig;
use agent_team_desktop::core::Core;
use agent_team_desktop::sync::{ConnState, Sink, SyncMsg, Tuning};
use agent_team_desktop::transport::stdio::{HELLO_TIMEOUT, StdioSpec, StdioTransport};
use agent_team_desktop::transport::unix::UnixTransport;
use agent_team_desktop::transport::{LinkState, SupervisorConfig, Transport};
use agent_team_protocol::Command;
use serde_json::{Value, json};
use tokio::sync::mpsc;

static BUILD: Once = Once::new();

/// PNG de 1x1 píxel.
const TINY_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xF8, 0xFF, 0xFF, 0x3F,
    0x00, 0x05, 0xFE, 0x02, 0xFE, 0xA7, 0x35, 0x81, 0x84, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
];

/// Binario del servicio (`agent-team-claude`), compilado si hace falta.
fn service_binary() -> PathBuf {
    let exe = std::env::current_exe().unwrap();
    let profile_dir = exe.parent().unwrap().parent().unwrap();
    let binary = profile_dir.join("agent-team-claude");
    BUILD.call_once(|| {
        // Siempre se invoca cargo: es incremental y evita probar contra un binario viejo.
        let cargo = std::env::var_os("CARGO").unwrap_or_else(|| "cargo".into());
        let status = Process::new(cargo)
            .args(["build", "-p", "agent-team-claude", "--bin", "agent-team-claude"])
            .current_dir(env!("CARGO_MANIFEST_DIR"))
            .status()
            .expect("cargo build");
        assert!(status.success(), "no se pudo compilar el servicio");
    });
    assert!(binary.exists(), "falta {}", binary.display());
    binary
}

/// Servicio temporal con proveedor falso; se detiene al soltarlo.
struct TestService {
    root: tempfile::TempDir,
    binary: PathBuf,
    envs: Vec<(OsString, OsString)>,
}

impl TestService {
    fn start() -> Self {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().to_path_buf();
        assert!(path.starts_with(std::env::temp_dir()), "el servicio de prueba debe ser temporal");
        let fixtures = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../tests/fixtures/mission-agent.py");
        let fake = path.join("agent");
        let script = format!(
            "#!/usr/bin/env python3\n{}",
            std::fs::read_to_string(&fixtures).unwrap().trim_start_matches("#!/usr/bin/python3\n")
        );
        std::fs::write(&fake, script).unwrap();
        std::fs::set_permissions(&fake, std::os::unix::fs::PermissionsExt::from_mode(0o700)).unwrap();
        let providers: String = ["claude", "codex", "cursor"].iter().map(|p| format!("[{p}]\nbin={:?}\nmodel=\"test\"\n", fake.to_str().unwrap())).collect();
        std::fs::write(path.join("profile.toml"), format!("[sync]\non_start=\"off\"\n{providers}")).unwrap();
        let env = |k: &str, v: PathBuf| (OsString::from(k), v.into_os_string());
        let envs = vec![
            env("HOME", path.clone()),
            env("XDG_CONFIG_HOME", path.join("config")),
            env("XDG_STATE_HOME", path.join("state")),
            env("AGENT_TEAM_SERVICE_DIR", path.join("service")),
            env("CLAUDE_CONFIG_DIR", path.join("claude")),
        ];
        let service = Self { root, binary: service_binary(), envs };
        let started = service.cli(&["service", "start"]);
        assert!(started.status.success(), "service start: {}", String::from_utf8_lossy(&started.stderr));
        service
    }

    fn cli(&self, args: &[&str]) -> std::process::Output {
        let mut command = Process::new(&self.binary);
        command.args(args).current_dir(self.root.path()).envs(self.envs.iter().map(|(k, v)| (k, v)));
        command.env_remove("AGENT_TEAM_TUI_SOCKET").env_remove("AGENT_TEAM_MANAGED_MISSION");
        command.output().expect("ejecutar agent-team-claude")
    }

    fn socket(&self) -> PathBuf {
        self.root.path().join("service/service.sock")
    }

    fn profile(&self) -> String {
        self.root.path().join("profile.toml").to_string_lossy().into_owned()
    }

    fn cwd(&self) -> String {
        self.root.path().to_string_lossy().into_owned()
    }

    fn pid(&self) -> u64 {
        let out = self.cli(&["service", "status"]);
        serde_json::from_slice::<Value>(&out.stdout).expect("status JSON")["pid"].as_u64().expect("pid")
    }

    fn unix_transport(&self) -> Arc<dyn Transport> {
        Arc::new(UnixTransport::new(self.socket()))
    }

    fn bridge_transport(&self) -> Arc<dyn Transport> {
        let mut envs = self.envs.clone();
        envs.push(("PATH".into(), std::env::var_os("PATH").unwrap_or_default()));
        Arc::new(StdioTransport::new(StdioSpec {
            program: self.binary.clone().into_os_string(),
            args: vec!["bridge".into()],
            envs,
            label: "bridge:test".into(),
            hello_timeout: HELLO_TIMEOUT,
        }))
    }
}

impl Drop for TestService {
    fn drop(&mut self) {
        let _ = self.cli(&["service", "stop"]);
    }
}

struct Session {
    core: Arc<Core>,
    rx: mpsc::UnboundedReceiver<SyncMsg>,
    profile: String,
    cwd: String,
    _config: tempfile::TempDir,
}

fn open(service: &TestService, transport: Arc<dyn Transport>) -> Session {
    let config = tempfile::tempdir().unwrap();
    let mut supervisor = SupervisorConfig::default();
    supervisor.backoff.initial = Duration::from_millis(50);
    supervisor.backoff.max = Duration::from_millis(400);
    let core = Core::with_supervisor_config(transport, supervisor, config.path().to_path_buf(), LocalConfig::default(), tokio::runtime::Handle::current());
    let (tx, rx) = mpsc::unbounded_channel();
    let sink: Sink = Arc::new(move |msg| tx.send(msg).is_ok());
    core.sync.start(core.link.clone(), core.perf.clone(), sink, Tuning::default(), &core.runtime);
    Session { core, rx, profile: service.profile(), cwd: service.cwd(), _config: config }
}

impl Session {
    /// Recoge mensajes hasta que `done` se cumpla con lo acumulado o venza el plazo.
    async fn collect_until(&mut self, seen: &mut Vec<SyncMsg>, limit: Duration, done: impl Fn(&[SyncMsg]) -> bool) {
        let deadline = Instant::now() + limit;
        while !done(seen) {
            let left = deadline.saturating_duration_since(Instant::now());
            match tokio::time::timeout(left, self.rx.recv()).await {
                Ok(Some(msg)) => seen.push(msg),
                _ => panic!("plazo vencido esperando el estado; mensajes: {}", seen.len()),
            }
        }
    }

    async fn create(&self, id: &str) -> String {
        let command = Command::Create { agent: BackendKind::Claude, cwd: self.cwd.clone(), config: Some(self.profile.clone()), resume: None, options: None };
        let reply = self.core.session_command(command, Some(id.into())).await.expect("create");
        reply["session"].as_str().expect("id de sesión").to_owned()
    }

    async fn send(&self, session: &str, text: &str, attachments: Vec<String>, request_id: &str) {
        let command = Command::Send { session: agent_team_protocol::SessionId(session.into()), text: text.into(), attachments };
        self.core.session_command(command, Some(request_id.into())).await.expect("send");
    }
}

fn assistant_count(msgs: &[SyncMsg]) -> usize {
    msgs.iter()
        .filter_map(|m| if let SyncMsg::Delta(delta) = m { Some(delta) } else { None })
        .flat_map(|d| d.snapshot.history.entries.iter())
        .filter(|e| matches!(e.item, ChatItem::Assistant(_)))
        .count()
}

/// Secuencias recibidas por deltas, partiendo de cero tras cada reemplazo completo.
fn assert_no_duplicates(msgs: &[SyncMsg]) -> Vec<u64> {
    let mut sequences: Vec<u64> = Vec::new();
    for msg in msgs {
        let SyncMsg::Delta(delta) = msg else { continue };
        if !delta.snapshot.delta {
            sequences.clear();
        }
        for entry in &delta.snapshot.history.entries {
            assert!(!sequences.contains(&entry.sequence), "entrada {} duplicada", entry.sequence);
            sequences.push(entry.sequence);
        }
    }
    sequences
}

async fn run_flow(service: &TestService, transport: Arc<dyn Transport>, bridge: bool) {
    let pid_before = service.pid();
    let mut session = open(service, transport);
    session.core.link.wait_connected(Duration::from_secs(20)).await.expect("conecta con el servicio");
    let LinkState::Connected { info, missing } = session.core.link.current_state() else { panic!("no conectó") };
    assert!(missing.is_empty(), "el servicio reciente anuncia todas las features: {missing:?}");
    assert_eq!(info.local.is_empty(), !bridge, "solo el puente resuelve métodos locales");

    let id = session.create("create-1").await;
    assert_eq!(session.create("create-1").await, id, "el mismo request_id no crea otra sesión");

    session.core.sync.select_session(Some(id.clone()));
    session.send(&id, "Describe el plan", vec![], "send-1").await;
    let mut seen = Vec::new();
    session.collect_until(&mut seen, Duration::from_secs(20), |m| assistant_count(m) >= 1).await;
    assert!(seen.iter().any(|m| matches!(m, SyncMsg::Sessions(list) if list.iter().any(|s| s.id.0 == id))));
    assert!(seen.iter().any(|m| matches!(m, SyncMsg::Delta(d) if d.snapshot.panels.is_some())), "los paneles llegan con la primera carga");
    assert!(seen.iter().any(|m| matches!(m, SyncMsg::Missions(_))), "el tablero llega sin misiones activas");
    assert!(seen.iter().any(|m| matches!(m, SyncMsg::Status(s) if s.state == ConnState::Connected)));
    assert_no_duplicates(&seen);

    let text = seen
        .iter()
        .filter_map(|m| if let SyncMsg::Delta(delta) = m { Some(delta) } else { None })
        .flat_map(|d| d.snapshot.history.entries.iter())
        .find_map(|e| if let ChatItem::Assistant(t) = &e.item { Some(t.clone()) } else { None })
        .unwrap();
    let blocks = session.core.markdown.render(None, &text);
    assert!(!blocks.is_empty());

    // El servicio solo admite imágenes y PDF: se prueba con un PNG mínimo y un archivo de texto rechazado.
    let rejected = attachments::add_bytes(&session.core, "nota.txt", b"hola").await.unwrap_err();
    assert!(matches!(rejected, agent_team_desktop::error::CallError::Protocol { .. }), "{rejected:?}");
    let file = attachments::add_bytes(&session.core, "pixel de prueba.png", TINY_PNG).await.expect("adjunto");
    assert_eq!((file.bytes, file.name.as_str(), file.media_type.as_str()), (TINY_PNG.len() as u64, "pixel_de_prueba.png", "image/png"));
    session.send(&id, "Con adjunto", vec![file.id.clone()], "send-2").await;
    session.collect_until(&mut seen, Duration::from_secs(20), |m| assistant_count(m) >= 2).await;
    assert_no_duplicates(&seen);

    let cwd = service.cwd();
    for (method, params) in [("plans_list", json!({"cwd": cwd})), ("docs_list", json!({"cwd": cwd})), ("fs_dirs", json!({"path": cwd})), ("usage_get", json!({}))] {
        session.core.session_rpc(method, params).await.unwrap_or_else(|e| panic!("{method}: {e}"));
    }
    assert!(session.core.rpc("projects_get", json!({})).await.unwrap()["projects"].is_array());
    assert_eq!(service.pid(), pid_before, "el escritorio nunca reinicia el servicio");
    let dump = session.core.perf.dump();
    assert!(dump.latency.get("delta").is_some_and(|l| l.count > 0), "{dump:?}");
}

#[tokio::test]
async fn sincroniza_una_sesion_real_por_el_socket_unix() {
    let _guard = SERIAL.lock().await;
    let service = TestService::start();
    run_flow(&service, service.unix_transport(), false).await;
}

#[tokio::test]
async fn sincroniza_una_sesion_real_por_el_puente_stdio() {
    let _guard = SERIAL.lock().await;
    let service = TestService::start();
    run_flow(&service, service.bridge_transport(), true).await;
}

#[tokio::test]
async fn un_corte_del_puente_real_no_duplica_ni_pierde_entradas() {
    let _guard = SERIAL.lock().await;
    let service = TestService::start();
    let pid_before = service.pid();
    let mut session = open(&service, service.bridge_transport());
    session.core.link.wait_connected(Duration::from_secs(20)).await.expect("conecta");
    let id = session.create("create-cut").await;
    session.core.sync.select_session(Some(id.clone()));
    session.send(&id, "Primero", vec![], "cut-1").await;
    let mut seen = Vec::new();
    session.collect_until(&mut seen, Duration::from_secs(20), |m| assistant_count(m) >= 1).await;

    // Se mata el proceso del puente en caliente; el supervisor debe reconectar y la sincronización seguir.
    session.core.link.connection().expect("conexión viva").close("corte de prueba");
    session.core.link.wait_connected(Duration::from_secs(1)).await;
    tokio::time::sleep(Duration::from_millis(100)).await;
    let reconnected = session.core.link.wait_connected(Duration::from_secs(20)).await.expect("reconecta");
    assert!(!reconnected.is_closed());
    session.send(&id, "Segundo", vec![], "cut-2").await;
    session.collect_until(&mut seen, Duration::from_secs(20), |m| assistant_count(m) >= 2).await;

    let sequences = assert_no_duplicates(&seen);
    assert!(sequences.windows(2).all(|w| w[0] < w[1]), "orden estable sin repeticiones: {sequences:?}");
    assert!(seen.iter().any(|m| matches!(m, SyncMsg::Status(s) if s.state == ConnState::Reconnecting)), "se notificó la reconexión");
    assert_eq!(service.pid(), pid_before, "reconectar no reinicia el servicio");
}

/// Lo que usa la UI de sesiones y chat (Fase 5): renombrar, cola, modos, resolver con revisión obsoleta,
/// catálogo de proyectos con revisión, búsqueda, índice de archivos para `@`, sesiones anteriores y finalizar.
#[tokio::test]
async fn los_flujos_de_sesiones_y_chat_funcionan_contra_el_servicio_real() {
    use agent_team_desktop::commands::{library, sessions};
    use agent_team_desktop::error::CallError;
    use agent_team_protocol::{ErrorCode, SessionId, SessionStatus};

    let _guard = SERIAL.lock().await;
    let service = TestService::start();
    let pid_before = service.pid();
    let mut session = open(&service, service.unix_transport());
    session.core.link.wait_connected(Duration::from_secs(20)).await.expect("conecta");
    let id = session.create("flow-create").await;
    let sid = || SessionId(id.clone());
    session.core.sync.select_session(Some(id.clone()));
    session.send(&id, "Busca esto", vec![], "flow-send").await;
    let mut seen = Vec::new();
    session.collect_until(&mut seen, Duration::from_secs(20), |m| assistant_count(m) >= 1).await;

    // Renombrar: el resumen lo refleja.
    session.core.session_command(Command::Rename { session: sid(), label: "sesión renombrada".into() }, Some("flow-rename".into())).await.expect("rename");
    let snapshot = sessions::sessions_snapshot(&session.core, id.clone(), None, None, None).await.expect("snapshot");
    assert_eq!(snapshot.summary.label, "sesión renombrada");
    assert!(snapshot.panels.as_ref().is_some_and(|p| p["queue"]["items"].is_array()), "la cola viaja en los paneles: {:?}", snapshot.panels);

    // Modos de permisos: uno no habilitado en el perfil se rechaza con su motivo.
    let bad = session.core.session_command(Command::SetPermissionMode { session: sid(), mode: "no-existe".into() }, Some("flow-mode".into())).await.unwrap_err();
    assert!(matches!(bad, CallError::Protocol { code: ErrorCode::InvalidRequest, .. }), "{bad:?}");

    // Cola: pausar y reanudar; descartar un mensaje que ya no está es un conflicto, no un error silencioso.
    session.core.session_command(Command::PauseQueue { session: sid() }, Some("flow-pause".into())).await.expect("pausa");
    let paused = sessions::sessions_snapshot(&session.core, id.clone(), None, None, None).await.unwrap();
    assert_eq!(paused.panels.as_ref().map(|p| p["queue"]["paused"].clone()), Some(json!(true)));
    session.core.session_command(Command::ResumeQueue { session: sid() }, Some("flow-resume".into())).await.expect("reanuda");
    let gone = session.core.session_command(Command::DiscardQueued { session: sid(), entry: "no-esta".into() }, Some("flow-discard".into())).await.unwrap_err();
    assert!(matches!(gone, CallError::Protocol { code: ErrorCode::Conflict, .. }), "{gone:?}");

    // Resolver una interacción que ya no existe: conflicto (la UI vuelve a pedir el estado real).
    let stale = Command::Resolve { session: sid(), interaction_id: "ya-resuelta".into(), expected_revision: 1, reply: agent_team_protocol::InteractionReply::Deny { reason: String::new() } };
    let err = session.core.session_command(stale, Some("flow-resolve".into())).await.unwrap_err();
    assert!(matches!(err, CallError::Protocol { code: ErrorCode::Conflict, .. }), "{err:?}");

    // Búsqueda en el chat y páginas de historial.
    let found = sessions::session_search(&session.core, id.clone(), "busca".into()).await.expect("búsqueda");
    assert!(found.entries.iter().any(|e| matches!(&e.item, ChatItem::User(t) if t.contains("Busca esto"))), "{found:?}");
    let page = sessions::sessions_history(&session.core, id.clone(), None, Some(50)).await.expect("historial");
    assert!(page.entries.len() >= 2);

    // Índice de archivos para `@archivo` y sesiones anteriores de la carpeta.
    std::fs::write(service.root.path().join("LEEME.md"), "x").unwrap();
    let files = sessions::session_panel(&session.core, id.clone(), "file_index".into()).await.expect("índice");
    assert!(files.content.as_array().is_some_and(|f| f.iter().any(|n| n == "LEEME.md")), "{files:?}");
    assert!(files.items.is_none(), "el índice de archivos no trae items");
    let models = sessions::models_list(&session.core, "claude".into(), Some(service.profile())).await.expect("modelos");
    assert_eq!(models.agent, "claude");
    assert!(models.models.iter().any(|m| m == "test"), "{models:?}");
    let bad = sessions::models_list(&session.core, "nadie".into(), None).await.unwrap_err();
    assert!(matches!(bad, CallError::InvalidRequest { .. }), "{bad:?}");
    let previous = sessions::sessions_previous(&session.core, service.cwd()).await.expect("anteriores");
    assert!(previous.len() <= 100);

    // Catálogo de proyectos con revisión: la edición obsoleta se rechaza y no pisa lo ajeno.
    let catalog = library::projects_get(&session.core).await.expect("catálogo");
    let revision = catalog.revision.clone();
    let added = library::projects_add(&session.core, revision.clone(), service.cwd(), Some("proyecto de prueba".into())).await.expect("añadir");
    assert_eq!(added.projects.len(), 1);
    let stale_add = library::projects_add(&session.core, revision, service.cwd(), None).await.unwrap_err();
    assert!(stale_add.to_string().contains("el catálogo cambió"), "{stale_add}");
    let fresh = added.revision.clone();
    let renamed = library::projects_rename(&session.core, fresh, service.cwd(), "otro nombre".into()).await.expect("renombrar");
    assert_eq!(renamed.projects[0].name, "otro nombre");
    let rev = renamed.revision.clone();
    let removed = library::projects_remove(&session.core, rev, service.cwd()).await.expect("quitar");
    assert!(removed.projects.is_empty());

    // Finalizar la sesión la deja terminada sin tocar al servicio.
    session.core.session_command(Command::Finish { session: sid() }, Some("flow-finish".into())).await.expect("finalizar");
    let ended = sessions::sessions_snapshot(&session.core, id.clone(), None, None, None).await.unwrap();
    assert_eq!(ended.summary.status, SessionStatus::Ended);
    assert_eq!(service.pid(), pid_before, "el escritorio nunca reinicia el servicio");
}

/// Un solo servicio de prueba a la vez: comparten variables de entorno del proceso de pruebas.
static SERIAL: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
