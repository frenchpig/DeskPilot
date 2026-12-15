//! Motor de dictado local: transcribe con `whisper-cli` (whisper.cpp) como proceso aparte.
//!
//! La interfaz graba el micrófono, lo convierte a WAV PCM de 16 bits, mono y 16 kHz y lo envía
//! aquí. El binario y el modelo se descargan una sola vez al directorio de configuración de la
//! aplicación (versiones fijadas por URL) y después todo funciona sin conexión. Solo existe en
//! Windows: el binario publicado es `whisper-cli.exe`. Sin GPU basta el modelo `small` cuantizado.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use crate::error::CallError;

/// Binario de whisper.cpp para CPU (etiqueta fija; no cambia con las versiones nuevas).
pub const BIN_URL: &str = "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip";
/// SHA-256 del zip del binario: se comprueba antes de extraerlo y ejecutarlo.
pub const BIN_SHA256: &str = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b";
/// Modelo `small` cuantizado a 5 bits (unos 190 MB): buen español en CPU. Fijado a un commit del repositorio.
pub const MODEL_URL: &str =
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin";
/// SHA-256 del modelo: se comprueba antes de darlo por instalado.
pub const MODEL_SHA256: &str = "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb";
/// Idioma que se fuerza al transcribir (evita que Whisper adivine mal con frases cortas).
pub const LANGUAGE: &str = "es";
/// Duración máxima de un dictado.
pub const MAX_SECONDS: usize = 120;
/// Espera máxima de una transcripción.
pub const TRANSCRIBE_TIMEOUT: Duration = Duration::from_secs(180);
/// Espera máxima de la descarga completa.
pub const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(1800);

const SAMPLE_RATE: u32 = 16_000;
const WAV_HEADER: usize = 44;
const CLI_RELATIVE: [&str; 2] = ["Release", "whisper-cli.exe"];
const MODEL_FILE: &str = "ggml-small-q5_1.bin";
/// Máximo de hilos para whisper: más no acelera y deja la interfaz sin CPU.
const MAX_THREADS: usize = 8;

/// Impide dos descargas simultáneas (doble clic, dos ventanas).
static INSTALLING: AtomicBool = AtomicBool::new(false);
/// Numera los WAV temporales para que dos dictados seguidos no se pisen.
static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// Directorio del motor dentro del directorio de configuración.
pub fn engine_dir(config_dir: &Path) -> PathBuf {
    config_dir.join("speech")
}

fn cli_path(dir: &Path) -> PathBuf {
    CLI_RELATIVE.iter().fold(dir.to_path_buf(), |path, part| path.join(part))
}

fn model_path(dir: &Path) -> PathBuf {
    dir.join(MODEL_FILE)
}

/// Estado del motor para la interfaz: `unsupported` (no es Windows), `missing` o `ready`.
pub fn status(config_dir: &Path) -> &'static str {
    if !cfg!(windows) {
        return "unsupported";
    }
    let dir = engine_dir(config_dir);
    if cli_path(&dir).is_file() && model_path(&dir).is_file() {
        "ready"
    } else {
        "missing"
    }
}

/// Comprueba que los bytes sean un WAV PCM de 16 bits, mono, 16 kHz, con datos y dentro del límite.
///
/// @param bytes contenido completo del archivo WAV.
/// @throws `InvalidRequest` si el formato no es el esperado o excede la duración máxima.
pub fn validate_wav(bytes: &[u8]) -> Result<(), CallError> {
    let bad = |why: &str| CallError::invalid(format!("audio no válido: {why}"));
    if bytes.len() <= WAV_HEADER {
        return Err(bad("vacío"));
    }
    if &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" || &bytes[12..16] != b"fmt " {
        return Err(bad("no es WAV"));
    }
    let u16_at = |at: usize| u16::from_le_bytes([bytes[at], bytes[at + 1]]);
    let u32_at = |at: usize| u32::from_le_bytes([bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]]);
    if u16_at(20) != 1 || u16_at(22) != 1 || u32_at(24) != SAMPLE_RATE || u16_at(34) != 16 {
        return Err(bad("debe ser PCM de 16 bits, mono y 16 kHz"));
    }
    let max_bytes = WAV_HEADER + SAMPLE_RATE as usize * 2 * MAX_SECONDS;
    if bytes.len() > max_bytes {
        return Err(bad("supera la duración máxima"));
    }
    Ok(())
}

/// Deja solo el texto dictado: quita las marcas de Whisper (`[BLANK_AUDIO]`, `(música)`) y
/// colapsa espacios y saltos de línea.
pub fn clean_transcript(raw: &str) -> String {
    let mut text = String::with_capacity(raw.len());
    let mut depth = 0usize;
    for ch in raw.chars() {
        match ch {
            '[' | '(' => depth += 1,
            ']' | ')' => depth = depth.saturating_sub(1),
            _ if depth == 0 => text.push(ch),
            _ => {}
        }
    }
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Argumentos de `whisper-cli`: modelo, audio, idioma fijo, sin marcas de tiempo ni trazas.
fn cli_args(model: &Path, wav: &Path, threads: usize) -> Vec<OsString> {
    let mut args: Vec<OsString> = Vec::new();
    for (flag, value) in [("-m", model.as_os_str()), ("-f", wav.as_os_str())] {
        args.push(flag.into());
        args.push(value.to_os_string());
    }
    args.extend(["-l", LANGUAGE, "-nt", "-np", "-t"].map(OsString::from));
    args.push(threads.to_string().into());
    args
}

/// Descarga el binario y el modelo si faltan.
///
/// @param config_dir directorio de configuración de la aplicación.
/// @throws `Unavailable` fuera de Windows, sin red, con otra descarga en curso o si falla la extracción.
pub async fn install(config_dir: &Path) -> Result<(), CallError> {
    if !cfg!(windows) {
        return Err(CallError::unavailable("el dictado local solo está disponible en Windows"));
    }
    if INSTALLING.swap(true, Ordering::SeqCst) {
        return Err(CallError::unavailable("ya hay una descarga del motor de dictado en curso"));
    }
    let _guard = InstallGuard;
    let dir = engine_dir(config_dir);
    let result = tokio::time::timeout(DOWNLOAD_TIMEOUT, fetch_missing(&dir)).await;
    result.unwrap_or_else(|_| Err(CallError::unavailable("la descarga del motor de dictado tardó demasiado")))
}

/// Libera `INSTALLING` al terminar, también si la tarea se cancela a mitad de la descarga.
struct InstallGuard;

impl Drop for InstallGuard {
    fn drop(&mut self) {
        INSTALLING.store(false, Ordering::SeqCst);
    }
}

async fn fetch_missing(dir: &Path) -> Result<(), CallError> {
    let io = |e: std::io::Error| CallError::unavailable(format!("no se pudo preparar el dictado: {e}"));
    tokio::fs::create_dir_all(dir).await.map_err(io)?;
    if !cli_path(dir).is_file() {
        let zip = dir.join("whisper-bin.zip");
        download(BIN_URL, &zip, BIN_SHA256).await?;
        run_tool("tar.exe", &[OsString::from("-xf"), zip.clone().into(), OsString::from("-C"), dir.into()]).await?;
        let _ = tokio::fs::remove_file(&zip).await;
        if !cli_path(dir).is_file() {
            return Err(CallError::unavailable("el paquete descargado no trae whisper-cli.exe"));
        }
    }
    if !model_path(dir).is_file() {
        download(MODEL_URL, &model_path(dir), MODEL_SHA256).await?;
    }
    Ok(())
}

/// Descarga a un `.part`, verifica su SHA-256 y lo renombra al terminar: nunca queda un archivo
/// truncado o alterado como válido.
async fn download(url: &str, target: &Path, sha256: &str) -> Result<(), CallError> {
    let part = target.with_extension("part");
    let args = ["-L", "--fail", "--silent", "--show-error", "-o"].map(OsString::from);
    let mut all: Vec<OsString> = args.to_vec();
    all.extend([part.clone().into(), OsString::from(url)]);
    let fetched = match run_tool("curl.exe", &all).await {
        Ok(_) => verify_sha256(&part, sha256).await,
        Err(e) => Err(e),
    };
    if let Err(e) = fetched {
        let _ = tokio::fs::remove_file(&part).await;
        return Err(e);
    }
    tokio::fs::rename(&part, target).await.map_err(|e| CallError::unavailable(format!("no se pudo guardar la descarga: {e}")))
}

/// Comprueba el SHA-256 de un archivo con `certutil` (incluido en Windows).
///
/// @throws `Unavailable` si no se puede calcular o no coincide con el esperado.
async fn verify_sha256(path: &Path, expected: &str) -> Result<(), CallError> {
    let args = [OsString::from("-hashfile"), path.into(), OsString::from("SHA256")];
    let out = run_tool("certutil.exe", &args).await?;
    match parse_certutil_hash(&out) {
        Some(hash) if hash.eq_ignore_ascii_case(expected) => Ok(()),
        _ => Err(CallError::unavailable("la descarga no coincide con la huella esperada; se descartó")),
    }
}

/// Extrae el hash de la salida de `certutil -hashfile` (una línea de 64 hexadecimales, a veces con espacios).
fn parse_certutil_hash(output: &str) -> Option<String> {
    output
        .lines()
        .map(|line| line.split_whitespace().collect::<String>())
        .find(|line| line.len() == 64 && line.chars().all(|c| c.is_ascii_hexdigit()))
}

/// Ejecuta una herramienta del sistema sin shell y devuelve su salida estándar.
async fn run_tool(program: &str, args: &[OsString]) -> Result<String, CallError> {
    let mut command = tokio::process::Command::new(program);
    command.args(args).stdin(std::process::Stdio::null()).kill_on_drop(true);
    hide_window(&mut command);
    let output = command.output().await.map_err(|e| CallError::unavailable(format!("no se pudo ejecutar {program}: {e}")))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail = stderr.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("sin detalle");
        return Err(CallError::unavailable(format!("{program} falló: {detail}")));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Evita que Windows abra una consola al lanzar el proceso.
fn hide_window(command: &mut tokio::process::Command) {
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(windows))]
    let _ = command;
}

/// Transcribe un WAV con el motor local.
///
/// @param config_dir directorio de configuración de la aplicación.
/// @param wav WAV PCM de 16 bits, mono y 16 kHz.
/// @return texto dictado, vacío si no se oyó voz.
/// @throws `InvalidRequest` si el audio no es válido; `Unavailable` si falta el motor o falla/tarda.
pub async fn transcribe(config_dir: &Path, wav: &[u8]) -> Result<String, CallError> {
    validate_wav(wav)?;
    if status(config_dir) != "ready" {
        return Err(CallError::unavailable("el motor de dictado no está instalado"));
    }
    let dir = engine_dir(config_dir);
    let temp = dir.join(format!("dictado-{}-{}.wav", std::process::id(), TEMP_SEQ.fetch_add(1, Ordering::Relaxed)));
    tokio::fs::write(&temp, wav).await.map_err(|e| CallError::unavailable(format!("no se pudo guardar el audio: {e}")))?;
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).min(MAX_THREADS);
    let args = cli_args(&model_path(&dir), &temp, threads);
    let run = tokio::time::timeout(TRANSCRIBE_TIMEOUT, run_tool(cli_path(&dir).to_string_lossy().as_ref(), &args)).await;
    let _ = tokio::fs::remove_file(&temp).await;
    let raw = run.map_err(|_| CallError::unavailable("la transcripción tardó demasiado"))??;
    Ok(clean_transcript(&raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav(channels: u16, rate: u32, bits: u16, samples: usize) -> Vec<u8> {
        let data = samples * 2;
        let mut out = Vec::new();
        out.extend(b"RIFF");
        out.extend((36 + data as u32).to_le_bytes());
        out.extend(b"WAVEfmt ");
        out.extend(16u32.to_le_bytes());
        out.extend(1u16.to_le_bytes());
        out.extend(channels.to_le_bytes());
        out.extend(rate.to_le_bytes());
        out.extend((rate * 2).to_le_bytes());
        out.extend(2u16.to_le_bytes());
        out.extend(bits.to_le_bytes());
        out.extend(b"data");
        out.extend((data as u32).to_le_bytes());
        out.extend(vec![0u8; data]);
        out
    }

    #[test]
    fn acepta_wav_mono_16k_y_rechaza_el_resto() {
        assert!(validate_wav(&wav(1, 16_000, 16, 1600)).is_ok());
        assert!(validate_wav(&wav(2, 16_000, 16, 1600)).is_err());
        assert!(validate_wav(&wav(1, 44_100, 16, 1600)).is_err());
        assert!(validate_wav(&wav(1, 16_000, 8, 1600)).is_err());
        assert!(validate_wav(&[]).is_err());
        assert!(validate_wav(&wav(1, 16_000, 16, 0)).is_err());
        assert!(validate_wav(b"no es un wav, pero es largo: xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx").is_err());
    }

    #[test]
    fn rechaza_audio_mas_largo_que_el_limite() {
        assert!(validate_wav(&wav(1, 16_000, 16, SAMPLE_RATE as usize * MAX_SECONDS)).is_ok());
        assert!(validate_wav(&wav(1, 16_000, 16, SAMPLE_RATE as usize * MAX_SECONDS + 1)).is_err());
    }

    #[test]
    fn limpia_marcas_y_espacios_del_texto() {
        assert_eq!(clean_transcript(" Hola   mundo\n"), "Hola mundo");
        assert_eq!(clean_transcript("[BLANK_AUDIO]\n"), "");
        assert_eq!(clean_transcript("Hola (música) qué tal [BLANK_AUDIO]"), "Hola qué tal");
        assert_eq!(clean_transcript(""), "");
    }

    #[test]
    fn argumentos_fijan_modelo_audio_e_idioma() {
        let args = cli_args(Path::new("m.bin"), Path::new("a.wav"), 4);
        let text: Vec<String> = args.iter().map(|a| a.to_string_lossy().into_owned()).collect();
        assert_eq!(text, ["-m", "m.bin", "-f", "a.wav", "-l", "es", "-nt", "-np", "-t", "4"]);
    }

    #[test]
    fn extrae_el_hash_de_certutil_con_o_sin_espacios() {
        let hash = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b";
        let plain = format!("SHA256 hash of w.zip:\r\n{hash}\r\nCertUtil: -hashfile command completed successfully.");
        assert_eq!(parse_certutil_hash(&plain).as_deref(), Some(hash));
        let spaced = format!("SHA256 hash of w.zip:\n{}\nCertUtil: ok", hash.as_bytes().chunks(2).map(|c| std::str::from_utf8(c).unwrap()).collect::<Vec<_>>().join(" "));
        assert_eq!(parse_certutil_hash(&spaced).as_deref(), Some(hash));
        assert_eq!(parse_certutil_hash("sin hash"), None);
    }

    #[test]
    fn sin_motor_el_estado_no_es_ready() {
        let dir = tempfile::tempdir().unwrap();
        assert_ne!(status(dir.path()), "ready");
    }

    #[tokio::test]
    async fn transcribir_sin_motor_falla_sin_ejecutar_nada() {
        let dir = tempfile::tempdir().unwrap();
        let err = transcribe(dir.path(), &wav(1, 16_000, 16, 1600)).await.unwrap_err();
        assert!(matches!(err, CallError::Unavailable { .. }));
        let invalid = transcribe(dir.path(), b"basura").await.unwrap_err();
        assert!(matches!(invalid, CallError::InvalidRequest { .. }));
    }
}
