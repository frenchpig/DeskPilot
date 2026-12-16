//! Estado compartido del escritorio: enlace supervisado, sincronización, caché de markdown,
//! métricas y configuración local. Es lo que los comandos reciben como estado de Tauri.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use agent_team_protocol::{Command, Request, VERSION};
use serde_json::Value;

use crate::commands::shell::ShellHub;
use crate::config::LocalConfig;
use crate::error::{CallError, unwrap_envelope};
use crate::markdown::MarkdownCache;
use crate::perf::Perf;
use crate::sync::SyncHub;
use crate::transport::stdio::{HELLO_TIMEOUT, StdioSpec, StdioTransport};
use crate::transport::{BoxFuture, CALL_TIMEOUT, Connection, Supervisor, SupervisorConfig, Transport};

/// Variable de entorno que fuerza el puente por stdio con un binario local (desarrollo y pruebas).
pub const BRIDGE_BIN_ENV: &str = "AGENT_TEAM_BRIDGE_BIN";

/// Transporte que siempre falla con un motivo claro (p. ej. WSL sin configurar); el supervisor
/// lo refleja como `Down` en lugar de impedir que la aplicación arranque.
pub struct FailedTransport(pub CallError);

impl Transport for FailedTransport {
    fn label(&self) -> String {
        "sin configurar".into()
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        let error = self.0.clone();
        Box::pin(async move { Err(error) })
    }
}

/// Elige el transporte de la plataforma.
///
/// - `AGENT_TEAM_BRIDGE_BIN` (cualquier plataforma): `<binario> bridge` por stdio.
/// - Windows: el sidecar nativo `agent-team-claude.exe bridge`, o `wsl.exe` si `wsl_mode` está activo.
/// - Unix: socket del servicio (`AGENT_TEAM_SERVICE_DIR` o el directorio de estado).
pub fn default_transport(config: &LocalConfig) -> Arc<dyn Transport> {
    if let Some(bin) = std::env::var_os(BRIDGE_BIN_ENV).filter(|v| !v.is_empty()) {
        let spec = StdioSpec {
            label: format!("bridge:{}", PathBuf::from(&bin).display()),
            program: bin,
            args: vec!["bridge".into()],
            envs: Vec::new(),
            hello_timeout: HELLO_TIMEOUT,
        };
        return Arc::new(StdioTransport::new(spec));
    }
    platform_transport(config)
}

#[cfg(windows)]
fn platform_transport(config: &LocalConfig) -> Arc<dyn Transport> {
    if config.wsl_mode {
        return match crate::transport::wsl::WslStdioTransport::new(&config.wsl) {
            Ok(transport) => Arc::new(transport),
            Err(error) => Arc::new(FailedTransport(error)),
        };
    }
    match crate::transport::native::NativeStdioTransport::new() {
        Ok(transport) => Arc::new(transport),
        Err(error) => Arc::new(FailedTransport(error)),
    }
}

#[cfg(unix)]
fn platform_transport(_config: &LocalConfig) -> Arc<dyn Transport> {
    match crate::transport::unix::UnixTransport::from_env() {
        Some(transport) => Arc::new(transport),
        None => Arc::new(FailedTransport(CallError::unavailable("no se pudo determinar el directorio del servicio"))),
    }
}

/// Estado que comparten todos los comandos.
pub struct Core {
    pub link: Supervisor,
    pub sync: SyncHub,
    pub markdown: MarkdownCache,
    pub perf: Arc<Perf>,
    pub config_dir: PathBuf,
    pub config: Mutex<LocalConfig>,
    pub runtime: tokio::runtime::Handle,
    pub shell: ShellHub,
    request_counter: AtomicU64,
}

impl Core {
    /// Crea el núcleo y arranca el supervisor de conexión.
    ///
    /// @param transport medio hacia el servicio.
    /// @param config_dir directorio de configuración local de la aplicación.
    /// @param runtime runtime de tokio donde corren supervisor y sincronización.
    pub fn new(transport: Arc<dyn Transport>, config_dir: PathBuf, config: LocalConfig, runtime: tokio::runtime::Handle) -> Arc<Self> {
        Self::with_supervisor_config(transport, SupervisorConfig::default(), config_dir, config, runtime)
    }

    pub fn with_supervisor_config(
        transport: Arc<dyn Transport>,
        supervisor: SupervisorConfig,
        config_dir: PathBuf,
        config: LocalConfig,
        runtime: tokio::runtime::Handle,
    ) -> Arc<Self> {
        let perf = Arc::new(Perf::default());
        let link = Supervisor::start(transport, supervisor, perf.clone(), &runtime);
        Arc::new(Self {
            link,
            sync: SyncHub::default(),
            markdown: MarkdownCache::default(),
            perf,
            config_dir,
            config: Mutex::new(config),
            runtime,
            shell: ShellHub::default(),
            request_counter: AtomicU64::new(0),
        })
    }

    /// Llamada al servicio sin reintentos; devuelve `result`.
    pub async fn rpc(&self, method: &str, params: Value) -> Result<Value, CallError> {
        self.link.call(method, params, CALL_TIMEOUT).await
    }

    /// Llamada a un método con envoltura `{ok}`/`{error}` (sesiones y biblioteca).
    pub async fn session_rpc(&self, method: &str, params: Value) -> Result<Value, CallError> {
        unwrap_envelope(self.rpc(method, params).await?)
    }

    /// Identificador único de petición para `session_command` (máximo 128 caracteres).
    pub fn new_request_id(&self) -> String {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos());
        format!("desktop-{:x}-{nanos:x}-{:x}", std::process::id(), self.request_counter.fetch_add(1, Ordering::Relaxed))
    }

    /// Envía una orden de sesión: valida con `Request::decode` antes de enviar y la reintenta con el
    /// mismo `request_id` si se corta la conexión (el servicio deduplica).
    ///
    /// @param request_id id propio de la UI para repetir una orden; si falta se genera uno.
    /// @throws `Protocol` (InvalidRequest/IncompatibleVersion) si la orden no valida; errores de transporte según `CallError`.
    pub async fn session_command(&self, command: Command, request_id: Option<String>) -> Result<Value, CallError> {
        let request = Request { version: VERSION, request_id: request_id.unwrap_or_else(|| self.new_request_id()), command };
        let bytes = serde_json::to_vec(&request).map_err(|e| CallError::invalid(e.to_string()))?;
        Request::decode(&bytes).map_err(|e| CallError::Protocol { code: e.code, message: e.message, retry_after_ms: None })?;
        let params = serde_json::to_value(&request).map_err(|e| CallError::invalid(e.to_string()))?;
        let reply = self.link.call_idempotent("session_command", params, CALL_TIMEOUT).await?;
        let value = unwrap_envelope(reply)?;
        self.sync.kick();
        Ok(value)
    }

    /// Indica si la conexión actual resuelve `method` en el propio puente (p. ej. `bridge_put_file`).
    pub fn has_local_method(&self, method: &str) -> bool {
        self.link.connection().is_some_and(|c| c.info().local.iter().any(|m| m == method))
    }

    /// Carpeta de configuración local (para guardar `desktop.json`).
    pub fn save_config(&self) -> Result<(), CallError> {
        self.config.lock().unwrap_or_else(|e| e.into_inner()).save(&self.config_dir)
    }
}

impl Drop for Core {
    fn drop(&mut self) {
        self.sync.stop();
        self.link.shutdown();
    }
}
