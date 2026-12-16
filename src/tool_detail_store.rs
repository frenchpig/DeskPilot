//! Detalle de herramientas junto al archivo de conversación: `tooldetail-<id>.jsonl`, un `ToolDetail` por línea.
//!
//! Es una caché de consulta, no el registro de la sesión: se escribe sin `fsync` y un archivo ilegible
//! solo hace que el detalle no esté disponible.

use agent_team_platform::fsx::PrivateOpen;
use std::{fs, io::{BufRead, BufReader, Write}, path::Path};

use agent_team_core::model::MAX_CHAT;
use agent_team_core::tool_detail::ToolDetail;
use agent_team_protocol::SessionId;

/// Tamaño a partir del cual el archivo se compacta a los últimos `MAX_CHAT` detalles.
const MAX_FILE: u64 = 16 * 1024 * 1024;

/// Añade detalles al archivo de la sesión y lo compacta si creció demasiado.
///
/// @param directory carpeta de estado del servicio.
/// @param id sesión.
/// @param details detalles cerrados, del más antiguo al más reciente.
/// @throws si el identificador no es válido o falla la escritura.
pub fn append(directory: &Path, id: &SessionId, details: &[ToolDetail]) -> Result<(), String> {
    if details.is_empty() {
        return Ok(());
    }
    let path = crate::session_archive::tool_detail_path(directory, id)?;
    let mut file = fs::OpenOptions::new().create(true).append(true).private().open(&path).map_err(|e| e.to_string())?;
    let mut buffer = Vec::new();
    for detail in details {
        serde_json::to_writer(&mut buffer, detail).map_err(|e| e.to_string())?;
        buffer.push(b'\n');
    }
    file.write_all(&buffer).map_err(|e| e.to_string())?;
    if file.metadata().map_err(|e| e.to_string())?.len() > MAX_FILE {
        compact(&path)?;
    }
    Ok(())
}

/// Busca el detalle más reciente de una herramienta.
///
/// @returns `None` si el archivo no existe o no contiene la herramienta; las líneas ilegibles se saltan.
/// @throws si el identificador de sesión no es válido.
pub fn find(directory: &Path, id: &SessionId, tool_id: &str) -> Result<Option<ToolDetail>, String> {
    let path = crate::session_archive::tool_detail_path(directory, id)?;
    let Ok(file) = fs::File::open(path) else { return Ok(None) };
    let found = BufReader::new(file)
        .lines()
        .map_while(Result::ok)
        .filter_map(|line| serde_json::from_str::<ToolDetail>(&line).ok())
        .filter(|detail| detail.id == tool_id)
        .last();
    Ok(found)
}

/// Reescribe el archivo con los últimos `MAX_CHAT` registros.
fn compact(path: &Path) -> Result<(), String> {
    let file = fs::File::open(path).map_err(|e| e.to_string())?;
    let lines: Vec<String> = BufReader::new(file).lines().map_while(Result::ok).collect();
    let keep = lines.len().saturating_sub(MAX_CHAT);
    let mut text = lines[keep..].join("\n");
    text.push('\n');
    crate::store::write_atomic(path, &text).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn detail(id: &str, output: &str) -> ToolDetail {
        ToolDetail { id: id.into(), name: "Bash".into(), input: "{}".into(), output: output.into(), input_bytes: 2, output_bytes: output.len() as u64, truncated: false }
    }

    fn dir(name: &str) -> std::path::PathBuf {
        let path = std::env::temp_dir().join(format!("atc-tdetail-{name}-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn guarda_y_encuentra_el_detalle_mas_reciente() {
        let d = dir("find");
        let id = SessionId("s-1".into());
        append(&d, &id, &[detail("a", "uno"), detail("b", "dos")]).unwrap();
        append(&d, &id, &[detail("a", "tres")]).unwrap();
        assert_eq!(find(&d, &id, "a").unwrap().unwrap().output, "tres");
        assert_eq!(find(&d, &id, "b").unwrap().unwrap().output, "dos");
        assert!(find(&d, &id, "zz").unwrap().is_none());
        assert!(find(&d, &SessionId("otra".into()), "a").unwrap().is_none());
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn rechaza_identificadores_de_sesion_invalidos_y_tolera_lineas_rotas() {
        let d = dir("bad");
        assert!(append(&d, &SessionId("../x".into()), &[detail("a", "x")]).is_err());
        let id = SessionId("s-2".into());
        append(&d, &id, &[detail("a", "ok")]).unwrap();
        let path = crate::session_archive::tool_detail_path(&d, &id).unwrap();
        fs::OpenOptions::new().append(true).open(&path).unwrap().write_all(b"basura\n").unwrap();
        assert_eq!(find(&d, &id, "a").unwrap().unwrap().output, "ok");
        fs::remove_dir_all(d).unwrap();
    }

    #[test]
    fn compacta_a_los_ultimos_registros() {
        let d = dir("compact");
        let id = SessionId("s-3".into());
        let path = crate::session_archive::tool_detail_path(&d, &id).unwrap();
        let many: Vec<ToolDetail> = (0..MAX_CHAT + 20).map(|i| detail(&format!("t{i}"), "x")).collect();
        append(&d, &id, &many).unwrap();
        compact(&path).unwrap();
        assert!(find(&d, &id, "t0").unwrap().is_none());
        assert!(find(&d, &id, &format!("t{}", MAX_CHAT + 19)).unwrap().is_some());
        fs::remove_dir_all(d).unwrap();
    }
}
