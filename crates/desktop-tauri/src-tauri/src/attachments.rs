//! Adjuntos: el servicio solo acepta rutas del lado donde corre (WSL), así que en Windows el
//! archivo se sube por el puente (`bridge_put_file`, por trozos) y luego se registra con
//! `sessions_attach`. Con el socket Unix local se escribe a una carpeta temporal privada. En Windows
//! nativo el puente corre en la misma máquina, así que lo que sube queda en una ruta que el servicio lee.

use std::path::Path;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use crate::core::Core;
use crate::error::CallError;
use agent_team_protocol::bridge::METHOD_PUT_FILE;

/// Tamaño máximo de un adjunto (igual que el servicio y el puente).
pub const MAX_BYTES: usize = 16 * 1024 * 1024;
/// Bytes crudos por trozo: en base64 caben holgadamente en la trama de subida de 2 MiB.
pub const CHUNK_BYTES: usize = 1024 * 1024;
/// Intervalo y plazo de espera a que el servicio termine de leer el adjunto.
const READY_POLL: Duration = Duration::from_millis(120);
const READY_TIMEOUT: Duration = Duration::from_secs(30);

/// Adjunto ya cargado en el servicio; `id` va en `Send.attachments`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub bytes: u64,
    pub media_type: String,
}

/// Nombre de archivo seguro para mostrar y para el sistema de archivos de destino.
pub fn clean_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') { c } else { '_' }).collect();
    let cleaned = cleaned.trim_matches('.');
    if cleaned.is_empty() { "adjunto".to_owned() } else { cleaned.chars().take(100).collect() }
}

/// Sube `data` y la registra como adjunto.
///
/// @param name nombre original (se limpia).
/// @throws `InvalidRequest` si supera `MAX_BYTES` o está vacío; errores del servicio o del puente.
pub async fn add_bytes(core: &Core, name: &str, data: &[u8]) -> Result<Attachment, CallError> {
    if data.is_empty() || data.len() > MAX_BYTES {
        return Err(CallError::invalid(format!("el adjunto debe pesar entre 1 B y {} MiB", MAX_BYTES / 1024 / 1024)));
    }
    let name = clean_name(name);
    let (remote_path, cleanup) = if core.has_local_method(METHOD_PUT_FILE) {
        (upload_through_bridge(core, &name, data).await?, None)
    } else {
        let path = write_local(&name, data).await?;
        (path.to_string_lossy().into_owned(), Some(path))
    };
    let result = register(core, &remote_path).await;
    if let Some(path) = cleanup {
        let _ = tokio::fs::remove_dir_all(path.parent().unwrap_or(&path)).await;
    }
    result
}

/// Lee un archivo local (ruta de Windows o de Linux) y lo adjunta.
///
/// @throws `InvalidRequest` si no es un archivo regular o supera `MAX_BYTES`.
pub async fn add_path(core: &Core, path: &Path) -> Result<Attachment, CallError> {
    let meta = tokio::fs::metadata(path).await.map_err(|e| CallError::invalid(format!("no se puede leer el archivo: {e}")))?;
    if !meta.is_file() || meta.len() > MAX_BYTES as u64 {
        return Err(CallError::invalid(format!("el adjunto debe ser un archivo de hasta {} MiB", MAX_BYTES / 1024 / 1024)));
    }
    let data = tokio::fs::read(path).await.map_err(|e| CallError::invalid(format!("no se puede leer el archivo: {e}")))?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    add_bytes(core, &name, &data).await
}

/// Quita un adjunto del servicio.
pub async fn remove(core: &Core, id: &str) -> Result<(), CallError> {
    core.session_rpc("sessions_detach", json!({"attachment": id})).await.map(|_| ())
}

async fn upload_through_bridge(core: &Core, name: &str, data: &[u8]) -> Result<String, CallError> {
    let mut upload_id: Option<String> = None;
    let chunks = data.chunks(CHUNK_BYTES).count();
    for (seq, chunk) in data.chunks(CHUNK_BYTES).enumerate() {
        let mut params = json!({"seq": seq, "data": STANDARD.encode(chunk), "last": seq + 1 == chunks});
        match &upload_id {
            Some(id) => params["upload_id"] = json!(id),
            None => params["name"] = json!(name),
        }
        let reply = core.rpc(METHOD_PUT_FILE, params).await?;
        upload_id = reply["upload_id"].as_str().map(str::to_owned).or(upload_id);
        if seq + 1 == chunks {
            return reply["path"].as_str().map(str::to_owned).ok_or_else(|| CallError::InvalidResponse { message: "el puente no devolvió la ruta subida".into() });
        }
    }
    Err(CallError::invalid("adjunto vacío"))
}

#[cfg(unix)]
async fn write_local(name: &str, data: &[u8]) -> Result<std::path::PathBuf, CallError> {
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
    let dir = std::env::temp_dir().join(format!("atc-desktop-{}-{:x}", std::process::id(), std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_nanos())));
    let path = dir.join(name);
    let (dir_for_task, path_for_task, data) = (dir.clone(), path.clone(), data.to_vec());
    tokio::task::spawn_blocking(move || {
        std::fs::DirBuilder::new().mode(0o700).create(&dir_for_task)?;
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&path_for_task)?;
        std::io::Write::write_all(&mut file, &data)
    })
    .await
    .map_err(|e| CallError::unavailable(e.to_string()))?
    .map_err(|e| CallError::unavailable(format!("no se pudo preparar el adjunto: {e}")))?;
    Ok(path)
}

#[cfg(not(unix))]
async fn write_local(_name: &str, _data: &[u8]) -> Result<std::path::PathBuf, CallError> {
    Err(CallError::unavailable("el puente no admite subidas; actualiza agent-team-claude en WSL"))
}

/// `sessions_attach` + espera a que el servicio termine de leer el archivo.
async fn register(core: &Core, path: &str) -> Result<Attachment, CallError> {
    let started = core.session_rpc("sessions_attach", json!({"path": path})).await?;
    let id = started["attachment"].as_str().ok_or_else(|| CallError::InvalidResponse { message: "falta el id del adjunto".into() })?.to_owned();
    let deadline = Instant::now() + READY_TIMEOUT;
    loop {
        let state = core.session_rpc("sessions_attachment", json!({"attachment": id})).await?;
        if let Some(attachment) = ready_attachment(&id, &state) {
            return Ok(attachment);
        }
        if Instant::now() >= deadline {
            let _ = remove(core, &id).await;
            return Err(CallError::unknown("el servicio no terminó de procesar el adjunto a tiempo"));
        }
        tokio::time::sleep(READY_POLL).await;
    }
}

/// Interpreta la respuesta de `sessions_attachment`; `None` mientras sigue cargando.
pub fn ready_attachment(id: &str, state: &Value) -> Option<Attachment> {
    (state["ready"] == true).then(|| Attachment {
        id: id.to_owned(),
        name: state["name"].as_str().unwrap_or_default().to_owned(),
        bytes: state["bytes"].as_u64().unwrap_or_default(),
        media_type: state["media_type"].as_str().unwrap_or_default().to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_nombre_se_limpia_y_nunca_queda_vacio() {
        assert_eq!(clean_name("C:\\Users\\a\\foto de verano (1).png"), "foto_de_verano__1_.png");
        assert_eq!(clean_name("../../etc/passwd"), "passwd");
        assert_eq!(clean_name("..."), "adjunto");
        assert_eq!(clean_name(""), "adjunto");
        assert_eq!(clean_name(&"a".repeat(300)).len(), 100);
    }

    #[test]
    fn ready_solo_cuando_el_servicio_termino() {
        assert!(ready_attachment("x", &json!({"attachment":"x","ready":false})).is_none());
        let done = ready_attachment("x", &json!({"ready":true,"name":"a.png","bytes":3,"media_type":"image/png"})).unwrap();
        assert_eq!((done.name.as_str(), done.bytes), ("a.png", 3));
    }
}
