//! Diagnóstico mínimo: registra los cambios de estado del enlace en `desktop.log`
//! (solo metadatos, nunca contenido de sesiones).

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::transport::{LinkState, Supervisor};

/// Tamaño a partir del cual el registro pasa a `<nombre>.1` (que reemplaza al anterior) y se empieza uno nuevo.
const MAX_LOG_BYTES: u64 = 256 * 1024;

/// Ruta del registro rotado: la del actual con `.1` al final.
fn rotated_path(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".1");
    PathBuf::from(name)
}

/// Una línea legible por estado.
pub fn describe(state: &LinkState) -> String {
    match state {
        LinkState::Connected { info, missing } => {
            format!("connected transport={} features={} missing=[{}] started={}", info.transport, info.features.len(), missing.join(","), info.started)
        }
        LinkState::Reconnecting { attempt, retry_in_ms, reason } => format!("reconnecting attempt={attempt} retry_in_ms={retry_in_ms} reason={reason}"),
        LinkState::Down { attempt, reason } => format!("down attempt={attempt} reason={reason}"),
    }
}

/// Añade una línea con la hora Unix en milisegundos; si el archivo es grande lo rota a `.1` en vez de borrarlo.
///
/// @throws error de E/S si no se puede escribir o rotar.
pub fn append_line(path: &Path, line: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if std::fs::metadata(path).is_ok_and(|m| m.len() > MAX_LOG_BYTES) {
        std::fs::rename(path, rotated_path(path))?;
    }
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(file, "{millis} {}", line.replace('\n', " "))
}

/// Archivo marcador: si existe en el directorio de datos locales, la interfaz registra los eventos de los diálogos.
pub const DIALOG_MARKER: &str = "debug-dialogs";

/// Tope de líneas por llamada y de caracteres por línea que acepta `append_ui_lines`.
const MAX_UI_LINES: usize = 200;
const MAX_UI_LINE_CHARS: usize = 4000;

/// ¿Está activo el registro de diálogos? (existe el marcador en `data_dir`).
pub fn dialog_debug_enabled(data_dir: &Path) -> bool {
    data_dir.join(DIALOG_MARKER).exists()
}

/// Añade a `log` las líneas que manda la interfaz (con prefijo `ui `), solo si el marcador está activo.
///
/// @param data_dir directorio de datos locales donde vive el marcador.
/// @throws error de E/S si no se puede escribir.
pub fn append_ui_lines(data_dir: &Path, log: &Path, lines: &[String]) -> std::io::Result<()> {
    if !dialog_debug_enabled(data_dir) {
        return Ok(());
    }
    for line in lines.iter().take(MAX_UI_LINES) {
        let short: String = line.chars().take(MAX_UI_LINE_CHARS).collect();
        append_line(log, &format!("ui {short}"))?;
    }
    Ok(())
}

/// Escribe una línea y avisa por stderr una sola vez por racha de fallos (y al recuperarse), en vez de callar el error.
///
/// @param failing `true` mientras la escritura anterior falló; se actualiza con el resultado de esta.
fn record(path: &Path, line: &str, failing: &mut bool) {
    match append_line(path, line) {
        Ok(()) if *failing => {
            eprintln!("desktop.log: la escritura se recuperó ({})", path.display());
            *failing = false;
        }
        Ok(()) => {}
        Err(error) if !*failing => {
            eprintln!("desktop.log: no se pudo escribir en {}: {error}", path.display());
            *failing = true;
        }
        Err(_) => {}
    }
}

/// Registra en `path` cada cambio de estado del enlace mientras viva `runtime`.
pub fn spawn_link_log(link: &Supervisor, path: PathBuf, runtime: &tokio::runtime::Handle) {
    let mut states = link.state();
    runtime.spawn(async move {
        let mut failing = false;
        loop {
            let line = describe(&states.borrow_and_update().clone());
            record(&path, &line, &mut failing);
            if states.changed().await.is_err() {
                return;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn describe_no_incluye_mas_que_metadatos() {
        let state = LinkState::Reconnecting { attempt: 2, retry_in_ms: 500, reason: "wsl.exe falló".into() };
        assert_eq!(describe(&state), "reconnecting attempt=2 retry_in_ms=500 reason=wsl.exe falló");
    }

    #[test]
    fn el_registro_rota_a_uno_al_crecer_sin_perder_lo_anterior_y_aplana_saltos() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub/desktop.log");
        append_line(&path, "a\nb").unwrap();
        append_line(&path, "c").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap().lines().count(), 2);
        std::fs::write(&path, vec![b'x'; MAX_LOG_BYTES as usize + 1]).unwrap();
        append_line(&path, "nuevo").unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.lines().count() == 1 && text.contains("nuevo"));
        let rotated = rotated_path(&path);
        assert!(rotated.ends_with("desktop.log.1"));
        assert_eq!(std::fs::metadata(rotated).unwrap().len(), MAX_LOG_BYTES + 1, "el contenido anterior se conserva");
    }

    #[test]
    fn las_lineas_de_la_interfaz_solo_se_escriben_con_el_marcador() {
        let dir = tempfile::tempdir().unwrap();
        let log = dir.path().join("logs/desktop.log");
        let lines = vec!["dialog open".to_owned(), "x".repeat(MAX_UI_LINE_CHARS + 50)];
        append_ui_lines(dir.path(), &log, &lines).unwrap();
        assert!(!log.exists(), "sin marcador no se escribe nada");
        std::fs::write(dir.path().join(DIALOG_MARKER), "").unwrap();
        append_ui_lines(dir.path(), &log, &lines).unwrap();
        let text = std::fs::read_to_string(&log).unwrap();
        assert_eq!(text.lines().count(), 2);
        assert!(text.lines().all(|l| l.split_once(' ').is_some_and(|(_, rest)| rest.starts_with("ui "))));
        assert!(text.lines().nth(1).unwrap().len() < MAX_UI_LINE_CHARS + 30, "las líneas largas se recortan");
    }

    #[test]
    fn una_segunda_rotacion_reemplaza_el_registro_rotado() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("desktop.log");
        std::fs::write(rotated_path(&path), "viejo").unwrap();
        std::fs::write(&path, vec![b'y'; MAX_LOG_BYTES as usize + 1]).unwrap();
        append_line(&path, "x").unwrap();
        assert_eq!(std::fs::metadata(rotated_path(&path)).unwrap().len(), MAX_LOG_BYTES + 1);
    }

    #[test]
    fn un_fallo_de_escritura_se_registra_una_vez_y_se_recupera() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join("archivo");
        std::fs::write(&blocker, "no es carpeta").unwrap();
        let (bad, good) = (blocker.join("desktop.log"), dir.path().join("desktop.log"));
        let mut failing = false;
        record(&bad, "x", &mut failing);
        assert!(failing, "el fallo se anota, no se ignora");
        record(&bad, "x", &mut failing);
        assert!(failing);
        record(&good, "x", &mut failing);
        assert!(!failing, "al volver a escribir se limpia");
    }
}
