//! Archivo incremental de mensajes; cada línea confirma un alta o actualización por secuencia.
use agent_team_protocol::{ChatEntry, SessionId};
use std::{fs, io::{BufRead, BufReader, Read, Write}, os::unix::fs::OpenOptionsExt, path::{Path, PathBuf}};

const MAX_RECORD: u64 = 16 * 1024 * 1024;

/// Elimina el historial local de una sesión validada; tolera reintentos tras una caída.
pub fn remove(directory: &Path, id: &SessionId) -> Result<(), String> {
    let archive = path(directory, id)?;
    for name in ["sessions.pre-v1.json", "sessions.pre-v2.json"] {
        let backup = directory.join(name);
        let bytes = match fs::read(&backup) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.to_string()),
        };
        let mut value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
        let records = if value.get("schema_version").is_some() { &mut value["sessions"] } else { &mut value };
        let records = records.as_object_mut().ok_or("copia de migración inválida")?;
        if records.remove(&id.0).is_some() {
            crate::store::write_atomic(&backup, &serde_json::to_string(&value).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        }
    }
    let trimmed = directory.join(format!("trimmed-{}.jsonl", id.0));
    for file in [archive.clone(), archive.with_extension("migration"), tool_detail_path(directory, id)?, trimmed] {
        match fs::remove_file(file) {
            Ok(()) => {},
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {},
            Err(e) => return Err(e.to_string()),
        }
    }
    fs::File::open(directory).and_then(|dir| dir.sync_all()).map_err(|e| e.to_string())
}

fn path(directory: &Path, id: &SessionId) -> Result<PathBuf, String> {
    if id.0.is_empty() || !id.0.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return Err("identificador de archivo inválido".into());
    }
    Ok(directory.join(format!("history-{}.jsonl", id.0)))
}

/// Ruta del archivo de detalle de herramientas de una sesión (`tooldetail-<id>.jsonl`), junto a su conversación.
///
/// @throws si el identificador de sesión no es válido.
pub fn tool_detail_path(directory: &Path, id: &SessionId) -> Result<PathBuf, String> {
    path(directory, id)?;
    Ok(directory.join(format!("tooldetail-{}.jsonl", id.0)))
}

/// Recupera actualizaciones completas. Un último registro cortado por una caída se trunca.
pub fn load(directory: &Path, id: &SessionId) -> Result<Vec<ChatEntry>, String> {
    let path = path(directory, id)?;
    let file = fs::OpenOptions::new().read(true).write(true).open(&path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::new(&file);
    let mut entries = Vec::<ChatEntry>::new();
    let mut committed = 0u64;
    loop {
        let mut record = Vec::new();
        let bytes = reader.by_ref().take(MAX_RECORD + 1).read_until(b'\n', &mut record).map_err(|e| e.to_string())?;
        if bytes == 0 { break; }
        if bytes as u64 > MAX_RECORD { return Err("registro de historial demasiado grande".into()); }
        if record.last() != Some(&b'\n') {
            file.set_len(committed).and_then(|()| file.sync_all()).map_err(|e| e.to_string())?;
            break;
        }
        let entry: ChatEntry = serde_json::from_slice(&record).map_err(|e| format!("historial corrupto: {e}"))?;
        let index = usize::try_from(entry.sequence).ok().and_then(|value| value.checked_sub(1)).ok_or("secuencia inválida")?;
        if index > entries.len() { return Err("secuencia de historial discontinua".into()); }
        if index == entries.len() { entries.push(entry); } else { entries[index] = entry; }
        committed += bytes as u64;
    }
    Ok(entries)
}

/// Aparta un historial ilegible a `history-<id>.jsonl.corrupt` para conservarlo sin que bloquee la sesión.
/// No hace nada si el archivo no existe.
///
/// @throws si el identificador no es válido o no se pudo renombrar.
pub fn quarantine(directory: &Path, id: &SessionId) -> Result<(), String> {
    let archive = path(directory, id)?;
    let mut target = archive.clone().into_os_string();
    target.push(".corrupt");
    match fs::rename(&archive, PathBuf::from(target)) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// Escribe únicamente los mensajes cambiados y sincroniza antes de confirmar la operación.
pub fn append<'a>(directory: &Path, id: &SessionId, entries: impl IntoIterator<Item = &'a ChatEntry>) -> Result<(), String> {
    let path = path(directory, id)?;
    let existed = path.exists();
    let mut file = fs::OpenOptions::new().create(true).append(true).mode(0o600).open(&path).map_err(|e| e.to_string())?;
    let previous = file.metadata().map_err(|e| e.to_string())?.len();
    let result = (|| -> Result<(), String> {
        for entry in entries {
            let mut record = serde_json::to_vec(entry).map_err(|e| e.to_string())?;
            record.push(b'\n');
            if record.len() as u64 > MAX_RECORD { return Err("mensaje demasiado grande para el archivo".into()); }
            file.write_all(&record).map_err(|e| e.to_string())?;
        }
        file.sync_all().map_err(|e| e.to_string())?;
        if !existed { fs::File::open(directory).and_then(|dir| dir.sync_all()).map_err(|e| e.to_string())?; }
        Ok(())
    })();
    if let Err(error) = result {
        file.set_len(previous).and_then(|()| file.sync_all()).map_err(|rollback| format!("{error}; no se pudo deshacer escritura parcial: {rollback}"))?;
        return Err(error);
    }
    Ok(())
}

/// Migra la copia completa antes de publicar el nuevo esquema; el origen se conserva.
pub fn initialize(directory: &Path, id: &SessionId, entries: &[ChatEntry]) -> Result<(), String> {
    let path = path(directory, id)?;
    let temporary = path.with_extension("migration");
    let mut file = fs::OpenOptions::new().create(true).truncate(true).write(true).mode(0o600).open(&temporary).map_err(|e| e.to_string())?;
    for entry in entries {
        serde_json::to_writer(&mut file, entry).map_err(|e| e.to_string())?;
        file.write_all(b"\n").map_err(|e| e.to_string())?;
    }
    file.sync_all().map_err(|e| e.to_string())?;
    fs::rename(temporary, path).map_err(|e| e.to_string())?;
    fs::File::open(directory).and_then(|dir| dir.sync_all()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::ChatItem;
    #[test]
    fn updates_and_incomplete_tail_recover_without_replaying() {
        let dir = std::env::temp_dir().join(format!("session-archive-{}", crate::missions::id().unwrap()));
        fs::create_dir(&dir).unwrap();
        let id = SessionId("test".into());
        let mut entry = ChatEntry { sequence: 1, item: ChatItem::Assistant("parcial".into()) };
        append(&dir, &id, [&entry]).unwrap();
        entry.item = ChatItem::Assistant("completo".into());
        append(&dir, &id, [&entry]).unwrap();
        let path = path(&dir, &id).unwrap();
        let size = fs::metadata(&path).unwrap().len();
        fs::OpenOptions::new().append(true).open(&path).unwrap().write_all(b"{\"sequence\":").unwrap();
        assert_eq!(load(&dir, &id).unwrap(), vec![entry]);
        assert_eq!(fs::metadata(&path).unwrap().len(), size);
        assert!(super::path(&dir, &SessionId("../escape".into())).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn removing_a_session_also_removes_its_trimmed_archive_and_leaves_others() {
        let dir = std::env::temp_dir().join(format!("session-archive-rm-{}", crate::missions::id().unwrap()));
        fs::create_dir(&dir).unwrap();
        let id = SessionId("viejo".into());
        for name in ["history-viejo.jsonl", "tooldetail-viejo.jsonl", "trimmed-viejo.jsonl", "trimmed-otro.jsonl"] {
            fs::write(dir.join(name), b"{}\n").unwrap();
        }
        remove(&dir, &id).unwrap();
        for name in ["history-viejo.jsonl", "tooldetail-viejo.jsonl", "trimmed-viejo.jsonl"] {
            assert!(!dir.join(name).exists(), "{name}");
        }
        assert!(dir.join("trimmed-otro.jsonl").exists(), "el de otra sesión no se toca");
        remove(&dir, &id).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
