//! Transporte `NativeStdioTransport`: lanza el `agent-team-claude bridge` que viaja junto al escritorio.
//!
//! Es el modo por defecto en Windows (sin WSL): el puente habla NDJSON por stdio y él arranca el
//! servicio desacoplado si no está en marcha. El binario es el sidecar que instala el empaquetado.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use super::stdio::{HELLO_TIMEOUT, StdioSpec, StdioTransport};
use super::wsl::{KILL_STALE_TIMEOUT, SAFE_LABEL_SUFFIX, force_restart_args, reconnect_plan, run_force_command};
use super::{BoxFuture, Connection, Transport};
use crate::error::CallError;

/// Nombre del sidecar junto al ejecutable del escritorio.
#[cfg(windows)]
pub const SIDECAR_NAME: &str = "agent-team-claude.exe";
/// Nombre del sidecar junto al ejecutable del escritorio.
#[cfg(not(windows))]
pub const SIDECAR_NAME: &str = "agent-team-claude";
/// Texto de la etiqueta del enlace (`native:<ruta>`).
const LABEL_PREFIX: &str = "native:";

/// Ruta del sidecar: la carpeta del ejecutable actual más [`SIDECAR_NAME`].
///
/// @throws `Unavailable` si no se puede conocer la ruta del ejecutable o el sidecar no está.
pub fn sidecar_path() -> Result<PathBuf, CallError> {
    let exe = std::env::current_exe().map_err(|e| CallError::unavailable(format!("no se pudo ubicar el ejecutable: {e}")))?;
    sidecar_beside(&exe)
}

/// Sidecar situado junto a `exe`.
///
/// @throws `Unavailable` si `exe` no tiene carpeta o el archivo no existe.
fn sidecar_beside(exe: &Path) -> Result<PathBuf, CallError> {
    let path = exe.parent().ok_or_else(|| CallError::unavailable("el ejecutable no tiene carpeta"))?.join(SIDECAR_NAME);
    if path.is_file() {
        Ok(path)
    } else {
        Err(CallError::unavailable(format!("falta el servicio {SIDECAR_NAME} junto a la aplicación: reinstala DeskPilot")))
    }
}

/// Línea de comando del sidecar con `tail` como argumentos.
fn command_spec(binary: &Path, tail: &[&str]) -> StdioSpec {
    let args: Vec<OsString> = tail.iter().map(OsString::from).collect();
    StdioSpec { program: binary.as_os_str().to_owned(), args, envs: Vec::new(), label: format!("{LABEL_PREFIX}{}", binary.display()), hello_timeout: HELLO_TIMEOUT }
}

/// Transporte hacia el puente nativo.
pub struct NativeStdioTransport {
    binary: PathBuf,
    /// Los dos últimos intentos fallaron: el próximo puente pide arrancar el servicio en modo seguro.
    safe: AtomicBool,
}

impl NativeStdioTransport {
    /// Transporte con el sidecar que acompaña a este ejecutable.
    ///
    /// @throws `Unavailable` si el sidecar no se encuentra.
    pub fn new() -> Result<Self, CallError> {
        Ok(Self::with_binary(sidecar_path()?))
    }

    /// Transporte con un binario concreto.
    pub fn with_binary(binary: PathBuf) -> Self {
        Self { binary, safe: AtomicBool::new(false) }
    }

    fn bridge_spec(&self) -> StdioSpec {
        let tail: &[&str] = if self.safe.load(Ordering::Relaxed) { &["bridge", "--safe"] } else { &["bridge"] };
        command_spec(&self.binary, tail)
    }

    /// Ejecuta `bridge --kill-stale` para terminar puentes que quedaron colgados (mejor esfuerzo).
    async fn kill_stale(&self) {
        let spec = command_spec(&self.binary, &["bridge", "--kill-stale"]);
        let mut command = tokio::process::Command::new(&spec.program);
        command.args(&spec.args).kill_on_drop(true).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        command.creation_flags(0x0800_0000);
        let _ = tokio::time::timeout(KILL_STALE_TIMEOUT, command.status()).await;
    }
}

impl Transport for NativeStdioTransport {
    fn label(&self) -> String {
        let label = command_spec(&self.binary, &[]).label;
        if self.safe.load(Ordering::Relaxed) { format!("{label}{SAFE_LABEL_SUFFIX}") } else { label }
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        Box::pin(async move { StdioTransport::new(self.bridge_spec()).connect().await })
    }

    fn prepare_connect(&self, consecutive_drops: u32) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            let (clean, safe) = reconnect_plan(consecutive_drops);
            self.safe.store(safe, Ordering::Relaxed);
            if clean {
                self.kill_stale().await;
            }
        })
    }

    fn force_restart(&self, term_grace: Duration) -> BoxFuture<'_, Result<(), CallError>> {
        Box::pin(async move {
            let args = force_restart_args(term_grace);
            let tail: Vec<&str> = args.iter().map(String::as_str).collect();
            let spec = command_spec(&self.binary, &tail);
            let mut command = tokio::process::Command::new(&spec.program);
            command.args(&spec.args);
            run_force_command(command).await
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_puente_usa_el_binario_dado_sin_shell_y_pide_modo_seguro_al_final() {
        let transport = NativeStdioTransport::with_binary(PathBuf::from("/app/agent-team-claude"));
        let spec = transport.bridge_spec();
        assert_eq!((spec.program.to_str(), spec.args.len()), (Some("/app/agent-team-claude"), 1));
        transport.safe.store(true, Ordering::Relaxed);
        let args: Vec<_> = transport.bridge_spec().args.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(args, ["bridge", "--safe"]);
        assert_eq!(transport.label(), "native:/app/agent-team-claude · modo seguro");
    }

    #[test]
    fn el_sidecar_se_busca_junto_al_ejecutable_y_su_falta_se_explica() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("agent-team-desktop");
        assert!(sidecar_beside(&exe).unwrap_err().to_string().contains("reinstala"));
        std::fs::write(dir.path().join(SIDECAR_NAME), b"").unwrap();
        assert_eq!(sidecar_beside(&exe).unwrap(), dir.path().join(SIDECAR_NAME));
    }
}
