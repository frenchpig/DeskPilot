//! Transporte `WslStdioTransport`: lanza `wsl.exe -d <distro> --exec <ruta> bridge`.
//!
//! La configuración (distro y ruta del binario) es local al escritorio. `--exec` no pasa por un
//! shell, así que la ruta debe ser absoluta. `wsl.exe` escribe sus propios errores en UTF-16LE.

use std::ffi::OsString;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use ts_rs::TS;

use super::stdio::{HELLO_TIMEOUT, StdioSpec, StdioTransport};
use super::{BoxFuture, Connection, Transport};
use crate::error::CallError;

/// Nombres con los que puede estar instalado el binario dentro de la distro.
pub const BINARY_CANDIDATES: &[&str] = &[
    "$HOME/.local/bin/agent-team-claude",
    "$HOME/.local/bin/agent-claude",
    "$HOME/.cargo/bin/agent-team-claude",
    "/usr/local/bin/agent-team-claude",
];
/// Plazo de las consultas auxiliares a `wsl.exe` (listar distros, buscar el binario).
const PROBE_TIMEOUT: Duration = Duration::from_secs(20);

/// Dónde vive el servicio: distro de WSL y ruta absoluta del binario dentro de ella.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct WslConfig {
    /// `None` usa la distro predeterminada de WSL.
    pub distro: Option<String>,
    /// Ruta absoluta del binario dentro de la distro; `None` hasta que se detecte.
    pub binary: Option<String>,
}

impl WslConfig {
    /// Línea de comando del puente para esta configuración.
    ///
    /// @throws `InvalidRequest` si falta la ruta del binario o no es absoluta.
    pub fn bridge_spec(&self) -> Result<StdioSpec, CallError> {
        self.command_spec(&["bridge"])
    }

    /// Línea de comando de `wsl.exe` que ejecuta el binario del servicio con `tail` como argumentos.
    ///
    /// @throws `InvalidRequest` si falta la ruta del binario, no es absoluta o la distro es inválida.
    pub fn command_spec(&self, tail: &[&str]) -> Result<StdioSpec, CallError> {
        let binary = self.binary.as_deref().filter(|b| b.starts_with('/') && !b.contains('\0')).ok_or_else(|| {
            CallError::invalid("falta la ruta absoluta del binario agent-team-claude dentro de WSL")
        })?;
        let mut args: Vec<OsString> = Vec::new();
        if let Some(distro) = self.distro.as_deref().filter(|d| !d.is_empty()) {
            if distro.starts_with('-') || distro.contains('\0') {
                return Err(CallError::invalid("nombre de distro inválido"));
            }
            args.push("-d".into());
            args.push(distro.into());
        }
        args.extend(["--exec".into(), binary.into()]);
        args.extend(tail.iter().map(OsString::from));
        let label = format!("wsl:{}", self.distro.as_deref().unwrap_or("predeterminada"));
        Ok(StdioSpec { program: "wsl.exe".into(), args, envs: Vec::new(), label, hello_timeout: HELLO_TIMEOUT })
    }

    /// Línea de comando del puente con una opción añadida (`--safe`, `--kill-stale`).
    ///
    /// @throws `InvalidRequest` en los mismos casos que `bridge_spec`.
    pub fn bridge_spec_with(&self, flag: &str) -> Result<StdioSpec, CallError> {
        let mut spec = self.bridge_spec()?;
        spec.args.push(flag.into());
        Ok(spec)
    }
}

/// Caídas seguidas a partir de las cuales se limpian los puentes colgados antes de reconectar.
/// El puente solo mata a los huérfanos (cuyo cliente murió), así que no afecta a otro escritorio vivo.
pub const KILL_STALE_AFTER_DROPS: u32 = 3;
/// Caídas seguidas a partir de las cuales se pide el modo seguro. Es destructivo (descarta paneles y vistas),
/// así que además el servicio solo lo aplica si su arranque anterior cayó de verdad.
pub const SAFE_MODE_AFTER_DROPS: u32 = 6;
/// Plazo de la limpieza de puentes colgados.
pub(super) const KILL_STALE_TIMEOUT: Duration = Duration::from_secs(10);
/// Texto que se añade a la etiqueta del enlace mientras se usa el modo seguro.
pub(super) const SAFE_LABEL_SUFFIX: &str = " · modo seguro";

/// Qué hacer antes de reconectar tras `drops` caídas seguidas: `(limpiar puentes colgados, modo seguro)`.
pub fn reconnect_plan(drops: u32) -> (bool, bool) {
    (drops >= KILL_STALE_AFTER_DROPS, drops >= SAFE_MODE_AFTER_DROPS)
}

/// Transporte hacia el puente dentro de WSL.
pub struct WslStdioTransport {
    config: WslConfig,
    label: String,
    /// Los dos últimos intentos fallaron: el próximo puente pide arrancar el servicio en modo seguro.
    safe: AtomicBool,
}

impl WslStdioTransport {
    /// @throws `InvalidRequest` si la configuración no basta para lanzar el puente.
    pub fn new(config: &WslConfig) -> Result<Self, CallError> {
        let spec = config.bridge_spec()?;
        Ok(Self { label: spec.label, config: config.clone(), safe: AtomicBool::new(false) })
    }

    /// Ejecuta `bridge --kill-stale` dentro de la distro para terminar puentes que quedaron colgados.
    ///
    /// Es de mejor esfuerzo: un fallo no impide reconectar.
    async fn kill_stale(&self) {
        let Ok(spec) = self.config.bridge_spec_with("--kill-stale") else { return };
        let mut command = tokio::process::Command::new(&spec.program);
        command.args(&spec.args).kill_on_drop(true).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
        #[cfg(windows)]
        command.creation_flags(0x0800_0000);
        let _ = tokio::time::timeout(KILL_STALE_TIMEOUT, command.status()).await;
    }
}

/// Plazo total del reinicio por la fuerza (SIGTERM, SIGKILL y arranque del servicio nuevo).
const FORCE_RESTART_TIMEOUT: Duration = Duration::from_secs(90);

/// Argumentos de `service restart --force` con el plazo de SIGTERM dado.
pub fn force_restart_args(term_grace: Duration) -> [String; 5] {
    ["service".into(), "restart".into(), "--force".into(), "--timeout".into(), term_grace.as_secs().to_string()]
}

/// Ejecuta `command` sin consola ni entrada, con un plazo, y exige que termine con éxito.
///
/// @throws `Unavailable` si no se puede lanzar, falla o excede el plazo.
pub async fn run_force_command(mut command: tokio::process::Command) -> Result<(), CallError> {
    command.kill_on_drop(true).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    match tokio::time::timeout(FORCE_RESTART_TIMEOUT, command.status()).await {
        Err(_) => Err(CallError::unavailable("el reinicio forzado del servicio excedió el plazo")),
        Ok(Err(e)) => Err(CallError::unavailable(format!("no se pudo lanzar el reinicio forzado: {e}"))),
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(Ok(status)) => Err(CallError::unavailable(format!("el reinicio forzado del servicio falló ({status})"))),
    }
}

impl Transport for WslStdioTransport {
    fn label(&self) -> String {
        if self.safe.load(Ordering::Relaxed) { format!("{}{SAFE_LABEL_SUFFIX}", self.label) } else { self.label.clone() }
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        Box::pin(async move {
            let spec = if self.safe.load(Ordering::Relaxed) { self.config.bridge_spec_with("--safe")? } else { self.config.bridge_spec()? };
            StdioTransport::new(spec).connect().await
        })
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
            let spec = self.config.command_spec(&tail)?;
            let mut command = tokio::process::Command::new(&spec.program);
            command.args(&spec.args);
            run_force_command(command).await
        })
    }
}

/// Decodifica texto de consola: UTF-16LE (con o sin BOM) o UTF-8, sin NUL ni retornos de carro.
pub fn decode_console_text(bytes: &[u8]) -> String {
    let nuls = bytes.iter().filter(|b| **b == 0).count();
    let utf16 = bytes.starts_with(&[0xFF, 0xFE]) || (bytes.len() >= 4 && nuls * 5 >= bytes.len() * 2);
    let text = if utf16 {
        let body = bytes.strip_prefix(&[0xFF, 0xFE]).unwrap_or(bytes);
        let units: Vec<u16> = body.as_chunks::<2>().0.iter().map(|pair| u16::from_le_bytes(*pair)).collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    };
    text.chars().filter(|c| *c != '\0' && *c != '\r' && *c != '\u{feff}').collect::<String>().trim().to_owned()
}

/// Nombres de distro de la salida de `wsl.exe -l -q` (la predeterminada va primero).
pub fn parse_distro_list(text: &str) -> Vec<String> {
    text.lines().map(|l| l.trim().trim_end_matches(" (Default)").trim()).filter(|l| !l.is_empty()).map(str::to_owned).collect()
}

/// Script para `sh -c` que imprime la primera ruta ejecutable del binario, o nada.
///
/// Sin comillas: el argumento atraviesa el análisis de línea de comandos de Windows y de `wsl.exe`.
fn locate_script() -> String {
    let list = BINARY_CANDIDATES.join(" ");
    format!("for p in {list}; do if [ -x $p ]; then echo $p; exit 0; fi; done; command -v agent-team-claude agent-claude | head -n 1")
}

async fn run_wsl(args: &[&str]) -> Result<String, CallError> {
    let mut command = tokio::process::Command::new("wsl.exe");
    command.args(args).kill_on_drop(true).stdin(std::process::Stdio::null());
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    let output = tokio::time::timeout(PROBE_TIMEOUT, command.output())
        .await
        .map_err(|_| CallError::unavailable("wsl.exe no respondió a tiempo"))?
        .map_err(|e| CallError::unavailable(format!("no se pudo ejecutar wsl.exe: {e}")))?;
    if !output.status.success() {
        let detail = decode_console_text(&output.stderr);
        let detail = if detail.is_empty() { decode_console_text(&output.stdout) } else { detail };
        return Err(CallError::unavailable(format!("wsl.exe falló ({}): {detail}", output.status)));
    }
    Ok(decode_console_text(&output.stdout))
}

/// Detecta distro y binario en la primera ejecución.
///
/// @param preferred distro ya elegida por el usuario; si es `None` se usa la predeterminada de WSL.
/// @returns la configuración completa, con `binary` a `None` si no se encontró el binario.
/// @throws `Unavailable` si `wsl.exe` falta, falla o no hay distros.
pub async fn detect(preferred: Option<&str>) -> Result<WslConfig, CallError> {
    let distro = match preferred {
        Some(distro) => distro.to_owned(),
        None => parse_distro_list(&run_wsl(&["-l", "-q"]).await?)
            .into_iter()
            .next()
            .ok_or_else(|| CallError::unavailable("no hay distribuciones de WSL instaladas"))?,
    };
    let script = locate_script();
    let found = run_wsl(&["-d", &distro, "--exec", "sh", "-c", &script]).await?;
    let binary = found.lines().next().map(str::trim).filter(|l| l.starts_with('/')).map(str::to_owned);
    Ok(WslConfig { distro: Some(distro), binary })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16(text: &str, bom: bool) -> Vec<u8> {
        let mut bytes = if bom { vec![0xFF, 0xFE] } else { vec![] };
        bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
        bytes
    }

    #[test]
    fn decodifica_utf16_con_y_sin_bom_y_utf8() {
        assert_eq!(decode_console_text(&utf16("Ubuntu\r\nDebian\r\n", true)), "Ubuntu\nDebian");
        assert_eq!(decode_console_text(&utf16("Wsl/Service/WSL_E_DISTRO_NOT_FOUND", false)), "Wsl/Service/WSL_E_DISTRO_NOT_FOUND");
        assert_eq!(decode_console_text("fallo: señal\n".as_bytes()), "fallo: señal");
        assert_eq!(decode_console_text(b""), "");
    }

    #[test]
    fn la_lista_de_distros_respeta_el_orden_y_limpia_marcas() {
        let text = decode_console_text(&utf16("Ubuntu-24.04 (Default)\r\nDebian\r\n\r\n", true));
        assert_eq!(parse_distro_list(&text), vec!["Ubuntu-24.04", "Debian"]);
    }

    #[test]
    fn la_linea_de_comando_usa_exec_y_no_un_shell() {
        let config = WslConfig { distro: Some("Ubuntu".into()), binary: Some("/home/u/.local/bin/agent-claude".into()) };
        let spec = config.bridge_spec().unwrap();
        let args: Vec<_> = spec.args.iter().map(|a| a.to_str().unwrap()).collect();
        assert_eq!(spec.program, "wsl.exe");
        assert_eq!(args, ["-d", "Ubuntu", "--exec", "/home/u/.local/bin/agent-claude", "bridge"]);
        let default = WslConfig { distro: None, binary: config.binary.clone() }.bridge_spec().unwrap();
        assert_eq!(default.args.len(), 3);
    }

    #[test]
    fn rechaza_rutas_relativas_distros_con_guion_y_falta_de_binario() {
        let ok = Some("/bin/x".to_owned());
        assert!(WslConfig { distro: None, binary: None }.bridge_spec().is_err());
        assert!(WslConfig { distro: None, binary: Some("agent-claude".into()) }.bridge_spec().is_err());
        assert!(WslConfig { distro: Some("--system".into()), binary: ok }.bridge_spec().is_err());
    }

    #[test]
    fn tras_caidas_seguidas_se_limpia_y_luego_se_pide_modo_seguro() {
        assert_eq!(reconnect_plan(0), (false, false));
        assert_eq!(reconnect_plan(1), (false, false), "un tropiezo (WSL lento) no limpia nada");
        assert_eq!(reconnect_plan(2), (false, false));
        assert_eq!(reconnect_plan(KILL_STALE_AFTER_DROPS), (true, false));
        assert_eq!(reconnect_plan(SAFE_MODE_AFTER_DROPS - 1), (true, false));
        assert_eq!(reconnect_plan(SAFE_MODE_AFTER_DROPS), (true, true));
        assert_eq!(reconnect_plan(20), (true, true));
    }

    #[test]
    fn el_puente_admite_opciones_al_final_y_la_etiqueta_marca_el_modo_seguro() {
        let config = WslConfig { distro: Some("Ubuntu".into()), binary: Some("/home/u/.local/bin/agent-claude".into()) };
        let args: Vec<_> = config.bridge_spec_with("--kill-stale").unwrap().args.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(args.last().map(String::as_str), Some("--kill-stale"));
        assert_eq!(args[args.len() - 2], "bridge");
        let transport = WslStdioTransport::new(&config).unwrap();
        assert_eq!(transport.label(), "wsl:Ubuntu");
        transport.safe.store(true, Ordering::Relaxed);
        assert_eq!(transport.label(), "wsl:Ubuntu · modo seguro");
    }

    #[test]
    fn el_script_de_busqueda_cubre_los_candidatos() {
        let script = locate_script();
        for candidate in BINARY_CANDIDATES {
            assert!(script.contains(candidate));
        }
        assert!(script.contains("command -v"));
    }
}
