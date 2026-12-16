//! Registro durable de comandos: reservar antes del efecto y confirmar después.
//!
//! Una reserva sin resultado nunca autoriza a repetir un efecto tras un reinicio.
use crate::{ErrorCode, ProtocolError, Request};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Clone, Serialize, Deserialize)]
struct Receipt {
    request: Request,
    outcome: Option<Result<Value, ProtocolError>>,
}

#[derive(Default, Serialize, Deserialize)]
struct Database {
    version: u32,
    receipts: BTreeMap<String, Receipt>,
}

/// Resultado de consultar una petición. Solo `Reserved` permite ejecutarla.
#[derive(Debug, PartialEq)]
pub enum Reservation {
    Reserved,
    Completed(Result<Value, ProtocolError>),
}

/// Un único escritor debe poseer el registro bajo el lock del servicio.
pub struct Receipts {
    path: PathBuf,
    database: Database,
}

impl Receipts {
    /// Abre el registro sin ejecutar comandos; rechaza corrupción/versiones desconocidas.
    pub fn open(path: impl Into<PathBuf>) -> Result<Self, ProtocolError> {
        let path = path.into();
        let database = match fs::read(&path) {
            Ok(bytes) => {
                let db: Database = serde_json::from_slice(&bytes).map_err(storage_error)?;
                if db.version != 1 {
                    return Err(ProtocolError::new(ErrorCode::IncompatibleVersion, "registro de comandos incompatible"));
                }
                db
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Database { version: 1, ..Database::default() },
            Err(e) => return Err(storage_error(e)),
        };
        Ok(Self { path, database })
    }

    /// Persiste la reserva antes del efecto; un ID reutilizado con otro comando es conflicto.
    /// Devuelve resultado previo o incertidumbre si hubo caída entre reserva y confirmación.
    pub fn reserve(&mut self, request: &Request) -> Result<Reservation, ProtocolError> {
        let bytes = serde_json::to_vec(request).map_err(storage_error)?;
        Request::decode(&bytes)?;
        if let Some(receipt) = self.database.receipts.get(&request.request_id) {
            if receipt.request != *request {
                return Err(ProtocolError::new(ErrorCode::Conflict, "request_id ya pertenece a otro comando"));
            }
            return match &receipt.outcome {
                Some(outcome) => Ok(Reservation::Completed(outcome.clone())),
                None => Err(ProtocolError::new(ErrorCode::OutcomeUnknown, "el comando fue reservado; concilia su resultado antes de iniciar otro")),
            };
        }
        self.database.receipts.insert(request.request_id.clone(), Receipt { request: request.clone(), outcome: None });
        // Si falla fsync/rename la reserva permanece incierta también en memoria.
        self.persist()?;
        Ok(Reservation::Reserved)
    }

    /// Confirma el resultado de una reserva; no permite sobrescribir resultados ni IDs ajenos.
    pub fn complete(&mut self, request_id: &str, outcome: Result<Value, ProtocolError>) -> Result<(), ProtocolError> {
        let receipt = self.database.receipts.get_mut(request_id)
            .ok_or_else(|| ProtocolError::new(ErrorCode::NotFound, "comando no reservado"))?;
        if let Some(previous) = &receipt.outcome {
            return if previous == &outcome { Ok(()) } else {
                Err(ProtocolError::new(ErrorCode::Conflict, "el comando ya tiene resultado"))
            };
        }
        receipt.outcome = Some(outcome);
        if let Err(error) = self.persist() {
            // No devolver un resultado que no ha quedado confirmado en disco.
            self.database.receipts.get_mut(request_id).expect("reserva existente").outcome = None;
            return Err(error);
        }
        Ok(())
    }

    fn persist(&self) -> Result<(), ProtocolError> {
        let bytes = serde_json::to_vec(&self.database).map_err(storage_error)?;
        atomic_write(&self.path, &bytes).map_err(storage_error)
    }
}

/// Escribe con permisos privados y sincroniza archivo y directorio antes de confirmar.
fn atomic_write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)
        .map_err(std::io::Error::other)?.as_nanos();
    let temp = path.with_extension(format!("{}.{nonce}.pending", std::process::id()));
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&temp)?;
    let result = (|| {
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&temp, path)?;
        sync_directory(parent)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

/// Sincroniza el directorio para fijar el `rename`; Windows no permite abrir carpetas como archivo.
fn sync_directory(parent: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    return fs::File::open(parent)?.sync_all();
    #[cfg(not(unix))]
    {
        let _ = parent;
        Ok(())
    }
}

fn storage_error(error: impl std::fmt::Display) -> ProtocolError {
    ProtocolError::new(ErrorCode::Unavailable, format!("registro de comandos: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Command, SessionId, VERSION};
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(0);

    struct Fixture(PathBuf);
    impl Fixture {
        fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("agent-receipts-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            fs::create_dir(&dir).unwrap();
            Self(dir)
        }
        fn path(&self) -> PathBuf { self.0.join("receipts.json") }
    }
    impl Drop for Fixture {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }
    fn request() -> Request {
        Request { version: VERSION, request_id: "send-1".into(), command: Command::Interrupt { session: SessionId("s1".into()) } }
    }

    #[test]
    fn crash_after_reservation_never_repeats_effect() {
        let fixture = Fixture::new();
        let mut ledger = Receipts::open(fixture.path()).unwrap();
        assert_eq!(ledger.reserve(&request()).unwrap(), Reservation::Reserved);
        drop(ledger);
        let mut reopened = Receipts::open(fixture.path()).unwrap();
        assert_eq!(reopened.reserve(&request()).unwrap_err().code, ErrorCode::OutcomeUnknown);
    }

    #[test]
    fn confirmed_result_survives_restart_and_rejects_changed_payload() {
        let fixture = Fixture::new();
        let mut ledger = Receipts::open(fixture.path()).unwrap();
        let req = request();
        ledger.reserve(&req).unwrap();
        ledger.complete(&req.request_id, Ok(serde_json::json!({"accepted":true}))).unwrap();
        drop(ledger);
        let mut reopened = Receipts::open(fixture.path()).unwrap();
        assert_eq!(reopened.reserve(&req).unwrap(), Reservation::Completed(Ok(serde_json::json!({"accepted":true}))));
        let mut changed = req;
        changed.command = Command::Finish { session: SessionId("s1".into()) };
        assert_eq!(reopened.reserve(&changed).unwrap_err().code, ErrorCode::Conflict);
    }

    #[test]
    fn invalid_request_is_not_reserved() {
        let fixture = Fixture::new();
        let mut ledger = Receipts::open(fixture.path()).unwrap();
        let mut req = request();
        req.version += 1;
        assert_eq!(ledger.reserve(&req).unwrap_err().code, ErrorCode::IncompatibleVersion);
        assert!(!fixture.path().exists());
    }
}
