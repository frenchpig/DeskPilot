//! Transporte `WslStdioTransport`: lanza `wsl.exe -d <distro> --exec <ruta> bridge`.
//!
//! La configuración (distro y ruta del binario) es local al escritorio. `--exec` no pasa por un
//! shell, así que la ruta debe ser absoluta. `wsl.exe` escribe sus propios errores en UTF-16LE.

use std::ffi::OsString;
use std::sync::Arc;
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
        args.extend(["--exec".into(), binary.into(), "bridge".into()]);
        let label = format!("wsl:{}", self.distro.as_deref().unwrap_or("predeterminada"));
        Ok(StdioSpec { program: "wsl.exe".into(), args, envs: Vec::new(), label, hello_timeout: HELLO_TIMEOUT })
    }
}

/// Transporte hacia el puente dentro de WSL.
pub struct WslStdioTransport {
    inner: StdioTransport,
    label: String,
}

impl WslStdioTransport {
    /// @throws `InvalidRequest` si la configuración no basta para lanzar el puente.
    pub fn new(config: &WslConfig) -> Result<Self, CallError> {
        let spec = config.bridge_spec()?;
        Ok(Self { label: spec.label.clone(), inner: StdioTransport::new(spec) })
    }
}

impl Transport for WslStdioTransport {
    fn label(&self) -> String {
        self.label.clone()
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        self.inner.connect()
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
    fn el_script_de_busqueda_cubre_los_candidatos() {
        let script = locate_script();
        for candidate in BINARY_CANDIDATES {
            assert!(script.contains(candidate));
        }
        assert!(script.contains("command -v"));
    }
}
