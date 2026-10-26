//! Diagnóstico mínimo: registra los cambios de estado del enlace en `desktop.log`
//! (solo metadatos, nunca contenido de sesiones).

use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::transport::{LinkState, Supervisor};

/// Tamaño a partir del cual el registro se vuelve a empezar.
const MAX_LOG_BYTES: u64 = 256 * 1024;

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

/// Añade una línea con la hora Unix en milisegundos; si el archivo es grande lo reinicia.
///
/// @throws error de E/S si no se puede escribir.
pub fn append_line(path: &Path, line: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    if std::fs::metadata(path).is_ok_and(|m| m.len() > MAX_LOG_BYTES) {
        std::fs::remove_file(path)?;
    }
    let millis = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(file, "{millis} {}", line.replace('\n', " "))
}

/// Registra en `path` cada cambio de estado del enlace mientras viva `runtime`.
pub fn spawn_link_log(link: &Supervisor, path: PathBuf, runtime: &tokio::runtime::Handle) {
    let mut states = link.state();
    runtime.spawn(async move {
        loop {
            let line = describe(&states.borrow_and_update().clone());
            let _ = append_line(&path, &line);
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
    fn el_registro_se_reinicia_al_crecer_y_aplana_saltos() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("sub/desktop.log");
        append_line(&path, "a\nb").unwrap();
        append_line(&path, "c").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap().lines().count(), 2);
        std::fs::write(&path, vec![b'x'; MAX_LOG_BYTES as usize + 1]).unwrap();
        append_line(&path, "nuevo").unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.lines().count() == 1 && text.contains("nuevo"));
    }
}
