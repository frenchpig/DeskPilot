//! Portapapeles compartido: Windows desde WSL, Wayland, X11 y OSC 52 para terminales.

use std::io::Write;
use crate::console::HideWindow;
use std::process::{Command, Stdio};

use base64::Engine;

/// Lee stdin como UTF-8 y lo deja en el portapapeles de Windows (`clip.exe` estropea los acentos).
const WINDOWS_COPY_SCRIPT: &str = "[Console]::InputEncoding = [Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())";

/// Si `bin` está en el `PATH`.
pub fn which(bin: &str) -> bool {
    std::env::var_os("PATH").is_some_and(|paths| std::env::split_paths(&paths).any(|dir| dir.join(bin).is_file()))
}

/// Secuencia OSC 52 que pide a la terminal copiar `text`.
pub fn osc52(text: &str) -> String {
    format!("\x1b]52;c;{}\x07", base64::engine::general_purpose::STANDARD.encode(text))
}

/// Pasa `text` por la entrada estándar de un programa y espera a que termine.
fn pipe_to(bin: &str, args: &[&str], text: &str) -> Result<(), String> {
    let mut child = Command::new(bin).args(args).hide_window().stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|e| format!("{bin}: {e}"))?;
    child.stdin.take().ok_or_else(|| format!("{bin}: sin stdin"))?.write_all(text.as_bytes()).map_err(|e| format!("{bin}: {e}"))?;
    let status = child.wait().map_err(|e| format!("{bin}: {e}"))?;
    if status.success() { Ok(()) } else { Err(format!("{bin} terminó con {status}")) }
}

/// Copia `text` con la primera herramienta disponible (bloquea: llamarlo fuera del hilo de la interfaz).
///
/// @param text texto a copiar.
/// @returns `Ok(true)` si lo copió un programa, `Ok(false)` si no hay ninguno (usar OSC 52), o el error del programa.
pub fn copy_with_tool(text: &str) -> Result<bool, String> {
    if which("powershell.exe") {
        return pipe_to("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", WINDOWS_COPY_SCRIPT], text).map(|()| true);
    }
    if which("wl-copy") {
        return pipe_to("wl-copy", &[], text).map(|()| true);
    }
    if which("xclip") {
        return pipe_to("xclip", &["-selection", "clipboard"], text).map(|()| true);
    }
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn osc52_codifica_en_base64() {
        assert_eq!(osc52("hola ñ"), "\x1b]52;c;aG9sYSDDsQ==\x07");
    }

    #[test]
    fn pipe_to_informa_errores() {
        assert!(pipe_to("cat", &[], "x").is_ok());
        assert!(pipe_to("sh", &["-c", "cat >/dev/null; exit 1"], "x").is_err());
        assert!(pipe_to("/no/existe", &[], "x").is_err());
    }
}
