//! Adjuntos: imágenes y PDF desde el portapapeles (Windows vía PowerShell, Wayland o X11) o desde rutas pegadas/arrastradas.
//!
//! Una imagen que pasa del límite de la API o es muy grande se reduce y se recomprime en JPEG en vez de rechazarse.

use std::io::Cursor;
use std::path::{Path, PathBuf};
use crate::console::HideWindow;
use std::process::Command;

use base64::Engine;

use crate::clipboard::which;

/// Límite de la API de Anthropic por imagen (5 MB en base64 ≈ 3,75 MB de bytes).
pub const MAX_IMAGE_BYTES: usize = 3_750_000;
/// Límite de un PDF adjunto (la petición entera no puede pasar de 32 MB en base64).
pub const MAX_PDF_BYTES: usize = 20 * 1024 * 1024;
/// Archivos más grandes que esto no se intentan leer.
const MAX_SOURCE_BYTES: u64 = 60 * 1024 * 1024;
/// Lado más largo con que se envía una imagen reducida (la API no usa más resolución que esta).
pub const MAX_SIDE: u32 = 1568;
/// Una imagen dentro del límite de bytes se reduce igual si su lado más largo pasa de esto.
const RESIZE_ABOVE: u32 = MAX_SIDE * 2;
/// Lado máximo y memoria máxima al decodificar una imagen para reducirla.
const MAX_DECODE_SIDE: u32 = 16_384;
const MAX_DECODE_BYTES: u64 = 512 * 1024 * 1024;
/// Calidades JPEG que se prueban, de mejor a peor, hasta entrar en el límite.
const JPEG_QUALITIES: [u8; 3] = [85, 70, 55];
const IMAGE_EXTENSIONS: [&str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "pdf"];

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

/// Un adjunto listo para enviar: una imagen o un PDF.
#[derive(Debug, Clone, PartialEq)]
pub struct Attachment {
    /// Nombre visible (archivo o «portapapeles-N.png»).
    pub name: String,
    pub media_type: &'static str,
    /// Contenido en base64.
    pub data: String,
    /// Tamaño en bytes de lo que se envía.
    pub bytes: usize,
    /// Dimensiones si es una imagen legible, y si se redujo para enviarla.
    pub size: Option<(u32, u32)>,
    pub resized: bool,
}

const PDF: &str = "application/pdf";

impl Attachment {
    /// Escribe el contenido validado en un archivo temporal privado del cliente.
    pub fn write_to(&self, destination: &mut impl std::io::Write) -> std::io::Result<()> {
        let bytes = base64::engine::general_purpose::STANDARD.decode(&self.data).map_err(std::io::Error::other)?;
        destination.write_all(&bytes)
    }
    /// Arma el adjunto validando formato (por los primeros bytes); una imagen grande se reduce en vez de rechazarse.
    ///
    /// @param name nombre visible.
    /// @param raw contenido del archivo.
    /// @returns el adjunto, o el motivo legible si no es una imagen o PDF admitido, o no entra ni reducido.
    pub fn from_bytes(name: &str, raw: &[u8]) -> Result<Attachment, String> {
        let media_type = media_type(raw).ok_or_else(|| format!("{name}: no es una imagen (PNG, JPEG, GIF, WebP) ni un PDF"))?;
        if media_type == PDF {
            if raw.len() > MAX_PDF_BYTES {
                return Err(format!("{name}: pesa {} y el máximo para un PDF es {}", human_size(raw.len()), human_size(MAX_PDF_BYTES)));
            }
            return Ok(Attachment::encode(name, PDF, raw, None, false));
        }
        let dims = dimensions(raw);
        let too_big = raw.len() > MAX_IMAGE_BYTES || dims.is_some_and(|(w, h)| w.max(h) > RESIZE_ABOVE);
        if !too_big {
            return Ok(Attachment::encode(name, media_type, raw, dims, false));
        }
        let (jpeg, size) = shrink(raw).map_err(|e| format!("{name}: pesa {} y no se pudo reducir ({e})", human_size(raw.len())))?;
        Ok(Attachment::encode(&jpeg_name(name), "image/jpeg", &jpeg, Some(size), true))
    }

    fn encode(name: &str, media_type: &'static str, raw: &[u8], size: Option<(u32, u32)>, resized: bool) -> Attachment {
        Attachment { name: name.to_string(), media_type, data: base64::engine::general_purpose::STANDARD.encode(raw), bytes: raw.len(), size, resized }
    }

    /// Lee y valida un adjunto del disco.
    pub fn from_path(path: &Path) -> Result<Attachment, String> {
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string());
        // Mira el tamaño antes de leer: un archivo desmesurado no se carga entero.
        let len = std::fs::metadata(path).map_err(|e| format!("{name}: {e}"))?.len();
        if len > MAX_SOURCE_BYTES {
            return Err(format!("{name}: pesa {} y no se adjuntan archivos de más de {}", human_size(len as usize), human_size(MAX_SOURCE_BYTES as usize)));
        }
        let raw = std::fs::read(path).map_err(|e| format!("{name}: {e}"))?;
        Attachment::from_bytes(&name, &raw)
    }

    pub fn is_pdf(&self) -> bool {
        self.media_type == PDF
    }

    /// Bloque del mensaje de usuario: `image` o `document` (PDF).
    pub fn content_block(&self) -> serde_json::Value {
        let kind = if self.is_pdf() { "document" } else { "image" };
        serde_json::json!({ "type": kind, "source": { "type": "base64", "media_type": self.media_type, "data": self.data } })
    }

    /// Etiqueta corta: `captura.png · 1920×1080 · 230 KB`, con `reducida` si se achicó.
    pub fn label(&self) -> String {
        let dims = self.size.map(|(w, h)| format!(" · {w}×{h}")).unwrap_or_default();
        let resized = if self.resized { " · reducida" } else { "" };
        format!("{}{dims} · {}{resized}", self.name, human_size(self.bytes))
    }
}

/// Dimensiones de una imagen leyendo solo su cabecera.
fn dimensions(raw: &[u8]) -> Option<(u32, u32)> {
    image::ImageReader::new(Cursor::new(raw)).with_guessed_format().ok()?.into_dimensions().ok()
}

/// Reduce la imagen a `MAX_SIDE` de lado y la recomprime en JPEG, bajando la calidad hasta entrar en `MAX_IMAGE_BYTES`.
///
/// @returns los bytes JPEG y las dimensiones finales.
/// @throws el motivo si no se puede decodificar o ni la peor calidad entra.
fn shrink(raw: &[u8]) -> Result<(Vec<u8>, (u32, u32)), String> {
    let img = decode(raw)?;
    let img = if img.width().max(img.height()) > MAX_SIDE { img.resize(MAX_SIDE, MAX_SIDE, image::imageops::FilterType::Triangle) } else { img };
    let rgb = img.to_rgb8();
    for quality in JPEG_QUALITIES {
        let mut out = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality).encode_image(&rgb).map_err(|e| e.to_string())?;
        if out.len() <= MAX_IMAGE_BYTES {
            return Ok((out, (rgb.width(), rgb.height())));
        }
    }
    Err("sigue pasando del límite".into())
}

/// Decodifica con límites de tamaño y memoria: una «bomba» (archivo chico con dimensiones enormes) se rechaza en vez de agotar la RAM.
fn decode(raw: &[u8]) -> Result<image::DynamicImage, String> {
    let mut reader = image::ImageReader::new(Cursor::new(raw)).with_guessed_format().map_err(|e| e.to_string())?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_DECODE_SIDE);
    limits.max_image_height = Some(MAX_DECODE_SIDE);
    limits.max_alloc = Some(MAX_DECODE_BYTES);
    reader.limits(limits);
    reader.decode().map_err(|e| e.to_string())
}

/// Nombre con extensión `.jpg` para una imagen recomprimida.
fn jpeg_name(name: &str) -> String {
    let stem = Path::new(name).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| name.to_string());
    format!("{stem}.jpg")
}

/// Tipo MIME según la firma del archivo.
fn media_type(raw: &[u8]) -> Option<&'static str> {
    match raw {
        [0x89, b'P', b'N', b'G', ..] => Some("image/png"),
        [0xFF, 0xD8, 0xFF, ..] => Some("image/jpeg"),
        [b'G', b'I', b'F', b'8', ..] => Some("image/gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("image/webp"),
        [b'%', b'P', b'D', b'F', b'-', ..] => Some(PDF),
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
    if which("wl-paste") {
        return unix_clipboard(index, "wl-paste", &["--list-types"], |t| vec!["--no-newline".into(), "--type".into(), t.into()]);
    }
    if which("xclip") {
        let base = ["-selection", "clipboard", "-o", "-t"];
        return unix_clipboard(index, "xclip", &["-selection", "clipboard", "-o", "-t", "TARGETS"], |t| base.iter().map(|s| s.to_string()).chain([t.to_string()]).collect());
    }
    Err("no hay herramienta de portapapeles (powershell.exe, wl-paste o xclip)".into())
}

/// Tipos de imagen del portapapeles en orden de preferencia (sin pérdida primero).
const CLIPBOARD_TYPES: [&str; 5] = ["image/png", "image/webp", "image/jpeg", "image/gif", "image/bmp"];

/// Lee la imagen del portapapeles de Wayland o X11 eligiendo el mejor tipo que ofrezca.
///
/// @param list_args argumentos que listan los tipos disponibles.
/// @param read_args argumentos que leen un tipo concreto.
fn unix_clipboard(index: usize, bin: &str, list_args: &[&str], read_args: impl Fn(&str) -> Vec<String>) -> Result<Vec<Attachment>, String> {
    let listed = Command::new(bin).args(list_args).output().map_err(|e| format!("{bin}: {e}"))?;
    let types = String::from_utf8_lossy(&listed.stdout).to_string();
    let wanted = CLIPBOARD_TYPES.iter().find(|t| types.lines().any(|l| l.trim() == **t)).ok_or("el portapapeles no tiene una imagen")?;
    let out = Command::new(bin).args(read_args(wanted)).output().map_err(|e| format!("{bin}: {e}"))?;
    if !out.status.success() || out.stdout.is_empty() {
        return Err("el portapapeles no tiene una imagen".into());
    }
    let raw = if *wanted == "image/bmp" { to_png(&out.stdout)? } else { out.stdout };
    Ok(vec![Attachment::from_bytes(&format!("portapapeles-{index}.png"), &raw)?])
}

/// Convierte a PNG una imagen en un formato que la API no acepta (p. ej. BMP).
fn to_png(raw: &[u8]) -> Result<Vec<u8>, String> {
    let img = decode(raw).map_err(|e| format!("formato de imagen no admitido: {e}"))?;
    let mut out = Vec::new();
    img.write_to(&mut Cursor::new(&mut out), image::ImageFormat::Png).map_err(|e| e.to_string())?;
    Ok(out)
}

fn windows_clipboard(index: usize) -> Result<Vec<Attachment>, String> {
    let out = Command::new("powershell.exe")
        .hide_window()
        .args(["-NoProfile", "-NonInteractive", "-STA", "-Command", WINDOWS_CLIPBOARD_SCRIPT])
        .output()
        .map_err(|e| format!("powershell.exe: {e}"))?;
    let text = String::from_utf8_lossy(&out.stdout);
    let mut found = Vec::new();
    let mut skipped = Vec::new();
    for line in text.lines().map(str::trim) {
        if let Some(path) = line.strip_prefix("IMG ").and_then(windows_to_wsl) {
            let raw = std::fs::read(&path).map_err(|e| format!("no se pudo leer la captura: {e}"));
            let _ = std::fs::remove_file(&path);
            found.push(Attachment::from_bytes(&format!("portapapeles-{index}.png"), &raw?)?);
        } else if let Some(path) = line.strip_prefix("FILE ").and_then(windows_to_wsl) {
            if has_image_extension(&path) {
                found.push(Attachment::from_path(&path)?);
            } else {
                skipped.push(path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
            }
        }
    }
    match (found.is_empty(), skipped.is_empty()) {
        (true, true) => Err("el portapapeles no tiene una imagen (copia una captura, una imagen o un PDF)".into()),
        (true, false) => Err(format!("solo se adjuntan imágenes y PDF; se omitió: {}", skipped.join(", "))),
        _ => Ok(found),
    }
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
        assert!(Attachment::from_bytes("big.png", &big).unwrap_err().contains("no se pudo reducir"), "una imagen grande y corrupta no se manda");
    }

    /// PNG real de `w`×`h` con ruido (para que no se comprima a casi nada).
    fn noisy_png(w: u32, h: u32) -> Vec<u8> {
        let img = image::RgbImage::from_fn(w, h, |x, y| image::Rgb([((x * 31) ^ (y * 17)) as u8, (x * y) as u8, (x + y * 7) as u8]));
        let mut out = Vec::new();
        image::DynamicImage::ImageRgb8(img).write_to(&mut Cursor::new(&mut out), image::ImageFormat::Png).expect("png");
        out
    }

    #[test]
    fn una_imagen_grande_se_reduce_en_vez_de_rechazarse() {
        let raw = noisy_png(4000, 1200);
        let a = Attachment::from_bytes("enorme.png", &raw).expect("se reduce");
        assert!(a.resized && a.media_type == "image/jpeg" && a.name == "enorme.jpg");
        assert_eq!(a.size, Some((MAX_SIDE, 470)), "conserva la proporción");
        assert!(a.bytes <= MAX_IMAGE_BYTES);
        assert!(a.label().contains("1568×470") && a.label().contains("reducida"), "{}", a.label());
        let small = Attachment::from_bytes("chica.png", &noisy_png(200, 100)).expect("chica");
        assert!(!small.resized && small.media_type == "image/png" && small.size == Some((200, 100)));
    }

    #[test]
    fn un_pdf_va_como_documento() {
        let a = Attachment::from_bytes("informe.pdf", b"%PDF-1.7\n...").expect("pdf");
        assert!(a.is_pdf());
        assert_eq!(a.content_block()["type"], "document");
        assert_eq!(a.content_block()["source"]["media_type"], "application/pdf");
        assert!(Attachment::from_bytes("x.docx", b"PK\x03\x04").unwrap_err().contains("ni un PDF"));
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
