//! Transporte `UnixTransport`: habla directo con el socket del servicio (Linux/WSLg y pruebas).
//!
//! Cada llamada bloqueante de `agent_team_client::Client` corre en `spawn_blocking`, con un
//! máximo de peticiones simultáneas igual al del puente. Una conexión se da por muerta cuando
//! el socket rechaza conectar (`Unavailable`), lo que hace reconectar al supervisor.

use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use agent_team_client::{Client, Error, MAX_RESPONSE_BYTES};
use agent_team_protocol::bridge::{MAX_FRAME_BYTES, MAX_INFLIGHT};
use serde_json::{Value, json};
use tokio::sync::{Semaphore, watch};

use super::{BoxFuture, Connection, LinkInfo, Transport, validate_method};
use crate::error::CallError;

/// Directorio del servicio: `AGENT_TEAM_SERVICE_DIR` o `$XDG_STATE_HOME/agent-team-claude/service`.
pub fn service_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("AGENT_TEAM_SERVICE_DIR").filter(|v| !v.is_empty()) {
        return Some(PathBuf::from(dir));
    }
    let state = std::env::var_os("XDG_STATE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local").join("state")))?;
    Some(state.join("agent-team-claude").join("service"))
}

/// Transporte sobre el socket Unix del servicio.
#[derive(Debug, Clone)]
pub struct UnixTransport {
    socket: PathBuf,
}

impl UnixTransport {
    pub fn new(socket: PathBuf) -> Self {
        Self { socket }
    }

    /// Transporte para el servicio habitual (o el de `AGENT_TEAM_SERVICE_DIR`).
    pub fn from_env() -> Option<Self> {
        service_dir().map(|dir| Self::new(dir.join("service.sock")))
    }
}

impl Transport for UnixTransport {
    fn label(&self) -> String {
        format!("unix:{}", self.socket.display())
    }

    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
        Box::pin(async move {
            let client = Client::new(self.socket.clone());
            let status = {
                let client = client.clone();
                tokio::task::spawn_blocking(move || client.call("status", json!({})))
                    .await
                    .map_err(|e| CallError::unavailable(e.to_string()))?
                    .map_err(map_error)?
            };
            let features = status["features"].as_array().map(|list| list.iter().filter_map(|f| f.as_str().map(str::to_owned)).collect()).unwrap_or_default();
            let info = LinkInfo {
                max_inflight: MAX_INFLIGHT,
                features,
                started: false,
                transport: self.label(),
                local: Vec::new(),
                max_request: MAX_FRAME_BYTES,
            };
            let (closed, _) = watch::channel(None);
            Ok(Arc::new(UnixConnection { socket: self.socket.clone(), info, slots: Arc::new(Semaphore::new(MAX_INFLIGHT)), closed }) as Arc<dyn Connection>)
        })
    }

    fn force_restart(&self, term_grace: Duration) -> BoxFuture<'_, Result<(), CallError>> {
        Box::pin(async move {
            let dir = self.socket.parent().ok_or_else(|| CallError::unavailable("el socket no tiene directorio"))?;
            let binary = std::env::var_os(SERVICE_BIN_ENV).filter(|v| !v.is_empty()).unwrap_or_else(|| DEFAULT_SERVICE_BIN.into());
            let mut command = tokio::process::Command::new(binary);
            command.args(super::wsl::force_restart_args(term_grace)).env("AGENT_TEAM_SERVICE_DIR", dir);
            super::wsl::run_force_command(command).await
        })
    }
}

/// Variable con la ruta del binario del servicio (la misma que usa el reinicio gracioso).
const SERVICE_BIN_ENV: &str = "AGENT_TEAM_SERVICE_BIN";
/// Binario del servicio si no hay variable: se busca en el `PATH`.
const DEFAULT_SERVICE_BIN: &str = "agent-team-claude";

/// Conexión lógica: no mantiene un socket abierto, abre uno por petición como el resto de clientes.
pub struct UnixConnection {
    socket: PathBuf,
    info: LinkInfo,
    slots: Arc<Semaphore>,
    closed: watch::Sender<Option<String>>,
}

impl UnixConnection {
    async fn call_inner(&self, method: &str, params: Value, timeout: Duration) -> Result<Value, CallError> {
        validate_method(method)?;
        if let Some(reason) = self.closed.borrow().clone() {
            return Err(CallError::unavailable(reason));
        }
        let permit = tokio::time::timeout(timeout, self.slots.clone().acquire_owned())
            .await
            .map_err(|_| CallError::unavailable("demasiadas peticiones en curso"))?
            .map_err(|e| CallError::unavailable(e.to_string()))?;
        let client = Client::new(self.socket.clone()).with_limits(timeout, MAX_RESPONSE_BYTES).map_err(map_error)?;
        let method = method.to_owned();
        let joined = tokio::task::spawn_blocking(move || {
            let result = client.call(&method, params);
            drop(permit);
            result
        });
        let result = joined.await.map_err(|e| CallError::unknown(e.to_string()))?.map_err(map_error);
        if let Err(CallError::Unavailable { message, .. }) = &result {
            self.closed.send_if_modified(|current| {
                if current.is_some() {
                    return false;
                }
                *current = Some(message.clone());
                true
            });
        }
        result
    }
}

impl Connection for UnixConnection {
    fn info(&self) -> &LinkInfo {
        &self.info
    }

    fn call(&self, method: &str, params: Value, timeout: Duration) -> BoxFuture<'_, Result<Value, CallError>> {
        let method = method.to_owned();
        Box::pin(async move { self.call_inner(&method, params, timeout).await })
    }

    fn closed(&self) -> BoxFuture<'_, String> {
        let mut rx = self.closed.subscribe();
        Box::pin(async move {
            loop {
                if let Some(reason) = rx.borrow_and_update().clone() {
                    return reason;
                }
                if rx.changed().await.is_err() {
                    return "conexión descartada".to_owned();
                }
            }
        })
    }

    fn is_closed(&self) -> bool {
        self.closed.borrow().is_some()
    }

    fn close(&self, reason: &str) {
        self.closed.send_if_modified(|current| {
            if current.is_some() {
                return false;
            }
            *current = Some(reason.to_owned());
            true
        });
    }
}

/// Traduce el error del cliente síncrono conservando la clasificación de reintentos.
fn map_error(error: Error) -> CallError {
    match error {
        Error::InvalidRequest(message) => CallError::InvalidRequest { message },
        Error::Unavailable(message) => CallError::Unavailable { message, retry_after_ms: None },
        Error::OutcomeUnknown(message) => CallError::OutcomeUnknown { message },
        Error::IncompatibleVersion => CallError::IncompatibleVersion,
        Error::InvalidResponse(message) => CallError::InvalidResponse { message },
        Error::Remote(message) => CallError::Remote { message },
        Error::Protocol(error) => CallError::Protocol { code: error.code, message: error.message, retry_after_ms: None },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn la_clasificacion_del_cliente_se_conserva() {
        assert!(matches!(map_error(Error::Unavailable("x".into())), CallError::Unavailable { .. }));
        assert!(matches!(map_error(Error::OutcomeUnknown("x".into())), CallError::OutcomeUnknown { .. }));
        assert!(matches!(map_error(Error::Remote("x".into())), CallError::Remote { .. }));
        assert_eq!(map_error(Error::IncompatibleVersion), CallError::IncompatibleVersion);
    }
}
