//! Imágenes adjuntas: desde el portapapeles (Windows vía PowerShell, Wayland o X11) o desde rutas pegadas/arrastradas.

use std::path::{Path, PathBuf};
use std::process::Command;

use base64::Engine;

use crate::clipboard::which;

/// Límite de la API de Anthropic por imagen (5 MB en base64 ≈ 3,75 MB de bytes).
pub const MAX_IMAGE_BYTES: usize = 3_750_000;
const IMAGE_EXTENSIONS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];

/// Script de PowerShell que vuelca el portapapeles de Windows: `IMG <ruta>` (imagen guardada como PNG en %TEMP%),
/// `FILE <ruta>` por cada archivo copiado en el Explorador, o `NONE`.
const WINDOWS_CLIPBOARD_SCRIPT: &str = r#"[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$c = [System.Windows.Forms.Clipboard]
if ($c::ContainsImage()) {
  $p = Join-Path $env:TEMP ('agent-team-' + [guid]::NewGuid().ToString('N') + '.png')
  $c::GetImage().Save($p, [System.Drawing.Imaging.ImageFormat]::Png)
  'IMG ' + $p
} elseif ($c::ContainsFileDropList()) {
  $c::GetFileDropList() | ForEach-Object { 'FILE ' + $_ }
} else { 'NONE' }"#;

/// Una imagen lista para enviar.
#[derive(Debug, Clone, PartialEq)]
pub struct Attachment {
    /// Nombre visible (archivo o «portapapeles-N.png»).
    pub name: String,
    pub media_type: &'static str,
    /// Contenido en base64.
    pub data: String,
    /// Tamaño original en bytes.
    pub bytes: usize,
}

impl Attachment {
    /// Arma el adjunto validando formato (por los primeros bytes) y tamaño.
    ///
    /// @param name nombre visible.
    /// @param raw contenido del archivo.
    /// @returns el adjunto, o el motivo legible si no es una imagen admitida o pasa del límite.
    pub fn from_bytes(name: &str, raw: &[u8]) -> Result<Attachment, String> {
        let media_type = media_type(raw).ok_or_else(|| format!("{name}: no es PNG, JPEG, GIF ni WebP"))?;
        if raw.len() > MAX_IMAGE_BYTES {
            return Err(format!("{name}: pesa {} y el máximo es {} (recórtala o guárdala como JPEG)", human_size(raw.len()), human_size(MAX_IMAGE_BYTES)));
        }
        Ok(Attachment { name: name.to_string(), media_type, data: base64::engine::general_purpose::STANDARD.encode(raw), bytes: raw.len() })
    }

    /// Lee y valida una imagen del disco.
    pub fn from_path(path: &Path) -> Result<Attachment, String> {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string());
        // Mira el tamaño antes de leer: un archivo enorme no se carga entero.
        let len = std::fs::metadata(path).map_err(|e| format!("{name}: {e}"))?.len() as usize;
        if len > MAX_IMAGE_BYTES {
            return Err(format!("{name}: pesa {} y el máximo es {} (recórtala o guárdala como JPEG)", human_size(len), human_size(MAX_IMAGE_BYTES)));
        }
        let raw = std::fs::read(path).map_err(|e| format!("{name}: {e}"))?;
        Attachment::from_bytes(&name, &raw)
    }

    /// Bloque `image` del mensaje de usuario.
    pub fn content_block(&self) -> serde_json::Value {
        serde_json::json!({ "type": "image", "source": { "type": "base64", "media_type": self.media_type, "data": self.data } })
    }

    /// Etiqueta corta: `captura.png · 230 KB`.
    pub fn label(&self) -> String {
        format!("{} · {}", self.name, human_size(self.bytes))
    }
}

/// Tipo MIME según la firma del archivo.
fn media_type(raw: &[u8]) -> Option<&'static str> {
    match raw {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        _ => None,
    }
}

/// Tamaño legible: `850 B`, `230 KB`, `1.4 MB`.
pub fn human_size(bytes: usize) -> String {
    match bytes {
        b if b < 1024 => format!("{b} B"),
        b if b < 1024 * 1024 => format!("{} KB", b / 1024),
        b => format!("{:.1} MB", b as f64 / (1024.0 * 1024.0)),
    }
}

/// Convierte una ruta de Windows a la de WSL: `C:\a\b` → `/mnt/c/a/b`, `\\wsl.localhost\distro\home\x` → `/home/x`.
///
/// @returns la ruta convertida, o `None` si no parece una ruta de Windows.
pub fn windows_to_wsl(path: &str) -> Option<PathBuf> {
    for prefix in [r"\\wsl.localhost\", r"\\wsl$\"] {
        if let Some(rest) = path.strip_prefix(prefix) {
            let inner = rest.split_once('\\').map_or("", |(_, p)| p);
            return Some(PathBuf::from(format!("/{}", inner.replace('\\', "/"))));
        }
    }
    let mut chars = path.chars();
    let (drive, colon, sep) = (chars.next()?, chars.next()?, chars.next()?);
    if !drive.is_ascii_alphabetic() || colon != ':' || !matches!(sep, '\\' | '/') {
        return None;
    }
    Some(PathBuf::from(format!("/mnt/{}/{}", drive.to_ascii_lowercase(), path[3..].replace('\\', "/"))))
}

/// Trozos de un texto pegado: los entrecomillados van enteros y el resto se separa por espacios.
fn paste_tokens(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text.trim();
    while !rest.is_empty() {
        let (token, tail) = match rest.chars().next() {
            Some(q @ ('"' | '\'')) => match rest[1..].find(q) {
                Some(end) => (&rest[1..=end], &rest[end + 2..]),
                None => (&rest[1..], ""),
            },
            _ => rest.split_once(char::is_whitespace).unwrap_or((rest, "")),
        };
        out.push(token.to_string());
        rest = tail.trim_start();
    }
    out
}

/// Ruta local de un trozo pegado (`file://`, Windows o Unix).
fn token_path(token: &str) -> PathBuf {
    let token = token.strip_prefix("file://").unwrap_or(token);
    windows_to_wsl(token).unwrap_or_else(|| PathBuf::from(token))
}

fn has_image_extension(path: &Path) -> bool {
    path.extension().and_then(|e| e.to_str()).is_some_and(|e| IMAGE_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
}

/// Si lo pegado son solo rutas de imágenes existentes (p. ej. al arrastrar archivos a la terminal), las devuelve.
///
/// @param text texto pegado.
/// @returns las rutas, o vacío si hay cualquier otra cosa (entonces se pega como texto).
pub fn image_paths_in_paste(text: &str) -> Vec<PathBuf> {
    // Una sola ruta con espacios y sin comillas.
    let whole = token_path(text.trim());
    if has_image_extension(&whole) && whole.is_file() {
        return vec![whole];
    }
    let tokens = paste_tokens(text);
    let paths: Vec<PathBuf> = tokens.iter().map(|t| token_path(t)).collect();
    if paths.is_empty() || !paths.iter().all(|p| has_image_extension(p) && p.is_file()) {
        return Vec::new();
    }
    paths
}

/// Lee las imágenes del portapapeles del sistema (bloquea: llamarlo fuera del hilo de la interfaz).
///
/// @param index número para nombrar las capturas sin nombre.
/// @returns los adjuntos, o el motivo legible si no hay imagen o no hay herramienta de portapapeles.
pub fn capture_clipboard(index: usize) -> Result<Vec<Attachment>, String> {
    if which("powershell.exe") {
        return windows_clipboard(index);
    }
    for (bin, args) in [("wl-paste", &["--no-newline", "--type", "image/png"][..]), ("xclip", &["-selection", "clipboard", "-t", "image/png", "-o"][..])] {
        if which(bin) {
            let out = Command::new(bin).args(args).output().map_err(|e| format!("{bin}: {e}"))?;
            if !out.status.success() || out.stdout.is_empty() {
                return Err("el portapapeles no tiene una imagen".into());
            }
            return Ok(vec![Attachment::from_bytes(&format!("portapapeles-{index}.png"), &out.stdout)?]);
        }
    }
    Err("no hay herramienta de portapapeles (powershell.exe, wl-paste o xclip)".into())
}

fn windows_clipboard(index: usize) -> Result<Vec<Attachment>, String> {
    let out = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", WINDOWS_CLIPBOARD_SCRIPT])
        .output()
        .map_err(|e| format!("powershell.exe: {e}"))?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut found = Vec::new();
    for line in text.lines().map(str::trim) {
        if let Some(path) = line.strip_prefix("IMG ").and_then(windows_to_wsl) {
            let raw = std::fs::read(&path).map_err(|e| format!("no se pudo leer la captura: {e}"));
            let _ = std::fs::remove_file(&path);
            found.push(Attachment::from_bytes(&format!("portapapeles-{index}.png"), &raw?)?);
        } else if let Some(path) = line.strip_prefix("FILE ").and_then(windows_to_wsl).filter(|p| has_image_extension(p)) {
            found.push(Attachment::from_path(&path)?);
        }
    }
    if found.is_empty() {
        return Err("el portapapeles no tiene una imagen (copia una captura o un archivo de imagen)".into());
    }
    Ok(found)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG_1X1: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];

    #[test]
    fn detecta_el_formato_por_la_firma_y_limita_el_tamano() {
        let a = Attachment::from_bytes("a.png", &PNG_1X1).expect("png");
        assert_eq!((a.media_type, a.bytes), ("image/png", 8));
        assert_eq!(a.content_block()["source"]["data"], "iVBORw0KGgo=");
        assert_eq!(media_type(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(media_type(b"RIFF1234WEBPVP8 "), Some("image/webp"));
        assert!(Attachment::from_bytes("x.txt", b"hola").is_err());
        let mut big = PNG_1X1.to_vec();
        big.resize(MAX_IMAGE_BYTES + 1, 0);
        assert!(Attachment::from_bytes("big.png", &big).unwrap_err().contains("máximo"));
    }

    #[test]
    fn convierte_rutas_de_windows() {
        assert_eq!(windows_to_wsl(r"C:\Users\a\x.png"), Some(PathBuf::from("/mnt/c/Users/a/x.png")));
        assert_eq!(windows_to_wsl("d:/fotos/y.jpg"), Some(PathBuf::from("/mnt/d/fotos/y.jpg")));
        assert_eq!(windows_to_wsl(r"\\wsl.localhost\archlinux\home\u\z.png"), Some(PathBuf::from("/home/u/z.png")));
        assert_eq!(windows_to_wsl("/home/u/z.png"), None);
        assert_eq!(windows_to_wsl("C:"), None);
    }

    #[test]
    fn separa_lo_pegado_respetando_comillas() {
        assert_eq!(paste_tokens(r#""C:\Mis fotos\a.png" /tmp/b.png  'c d.gif'"#), [r"C:\Mis fotos\a.png", "/tmp/b.png", "c d.gif"]);
        assert!(paste_tokens("   ").is_empty());
    }

    #[test]
    fn solo_toma_rutas_si_todo_lo_pegado_son_imagenes_existentes() {
        let dir = std::env::temp_dir().join(format!("atc-attach-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("dir");
        let img = dir.join("mi captura.png");
        std::fs::write(&img, PNG_1X1).expect("img");
        let quoted = format!("'{}'", img.display());
        assert_eq!(image_paths_in_paste(&quoted), vec![img.clone()]);
        assert_eq!(image_paths_in_paste(&format!("file://{}", dir.join("nada.png").display())), Vec::<PathBuf>::new());
        assert!(image_paths_in_paste(&format!("mira {quoted}")).is_empty(), "texto con una ruta se pega como texto");
        assert!(image_paths_in_paste("").is_empty());
    }

    #[test]
    fn tamanos_legibles() {
        assert_eq!(human_size(850), "850 B");
        assert_eq!(human_size(230 * 1024), "230 KB");
        assert_eq!(human_size(1_468_006), "1.4 MB");
    }
}
