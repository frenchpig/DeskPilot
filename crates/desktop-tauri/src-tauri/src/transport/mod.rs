//! Transporte asíncrono hacia el servicio: sockets Unix en Linux y el puente `bridge` por stdio en
//! Windows (el sidecar nativo o, en modo WSL, a través de `wsl.exe`), con un supervisor común que
//! reconecta con backoff.

pub mod native;
pub mod stdio;
pub mod supervisor;
pub mod wsl;
#[cfg(unix)]
pub mod unix;

use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

use crate::error::CallError;

pub use supervisor::{Backoff, Supervisor, SupervisorConfig};

pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// `FEATURES` del servicio que el escritorio aprovecha cuando existen.
pub const FEATURE_WATCH_WAIT: &str = "sessions_watch_wait_v1";
pub const FEATURE_SNAPSHOT_DELTA: &str = "snapshot_delta_v1";
pub const FEATURE_LIBRARY: &str = "library_v1";
pub const FEATURE_BOARD_REV: &str = "board_rev";
pub const WANTED_FEATURES: &[&str] = &[FEATURE_WATCH_WAIT, FEATURE_SNAPSHOT_DELTA, FEATURE_LIBRARY, FEATURE_BOARD_REV];

/// Plazo de una llamada corta (todo lo que no es una espera larga).
pub const CALL_TIMEOUT: Duration = Duration::from_secs(20);

/// Motivo con el que un transporte cierra una conexión que no dio señales porque el equipo estuvo suspendido.
/// No es una caída del servicio: el supervisor reconecta enseguida, sin contar el intento ni pasar a `Down`.
pub const SUSPEND_CLOSE_REASON: &str = "el equipo estuvo suspendido";

/// ¿El motivo de cierre es el de una suspensión del equipo?
pub fn is_suspend_close(reason: &str) -> bool {
    reason.starts_with(SUSPEND_CLOSE_REASON)
}

/// Capacidades y límites de una conexión viva.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct LinkInfo {
    /// Peticiones simultáneas que admite el transporte.
    pub max_inflight: usize,
    /// `FEATURES` anunciadas por el servicio.
    pub features: Vec<String>,
    /// El transporte tuvo que arrancar el servicio.
    pub started: bool,
    /// Etiqueta legible del medio (`unix:/ruta`, `wsl:Ubuntu`).
    pub transport: String,
    /// Métodos que resuelve el propio puente sin pasar por el servicio.
    pub local: Vec<String>,
    /// Tamaño máximo de una petición codificada.
    pub max_request: usize,
}

impl LinkInfo {
    pub fn has(&self, feature: &str) -> bool {
        self.features.iter().any(|f| f == feature)
    }

    /// Funciones de `WANTED_FEATURES` que el servicio no anuncia (modo degradado).
    pub fn missing(&self) -> Vec<String> {
        WANTED_FEATURES.iter().filter(|f| !self.has(f)).map(|f| (*f).to_owned()).collect()
    }
}

/// Estado del enlace que la UI muestra en la barra de estado.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum LinkState {
    Connected { info: LinkInfo, missing: Vec<String> },
    Reconnecting { attempt: u32, retry_in_ms: u64, reason: String },
    Down { attempt: u32, reason: String },
}

impl LinkState {
    pub fn is_connected(&self) -> bool {
        matches!(self, Self::Connected { .. })
    }
}

/// Conexión viva y multiplexada con el servicio.
pub trait Connection: Send + Sync {
    fn info(&self) -> &LinkInfo;

    /// Llamada al servicio: devuelve `result` ya extraído de la línea del servicio.
    ///
    /// `timeout` acota la espera total; si vence tras enviar, el resultado es `OutcomeUnknown`.
    fn call(&self, method: &str, params: Value, timeout: Duration) -> BoxFuture<'_, Result<Value, CallError>>;

    /// Resuelve con el motivo cuando la conexión deja de ser utilizable.
    fn closed(&self) -> BoxFuture<'_, String>;

    fn is_closed(&self) -> bool;

    /// Cierra la conexión (y el proceso del puente, si lo hay) sin tocar el servicio.
    fn close(&self, reason: &str);
}

/// Medio por el que se abren conexiones.
pub trait Transport: Send + Sync + 'static {
    fn label(&self) -> String;

    /// Abre una conexión nueva y completa el saludo.
    ///
    /// @throws `Unavailable` si el servicio o el puente no responden; `IncompatibleVersion` si hablan otra versión.
    fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>>;

    /// Se llama antes de cada intento de conexión con las caídas o fallos seguidos hasta ahora
    /// (0 en el arranque o tras una conexión estable). Un transporte con puente propio puede limpiar
    /// puentes colgados o pedir el modo seguro del servicio; por defecto no hace nada.
    fn prepare_connect(&self, _consecutive_drops: u32) -> BoxFuture<'_, ()> {
        Box::pin(async {})
    }

    /// Reinicia el servicio por la fuerza (`service restart --force`): SIGTERM, SIGKILL pasado `term_grace` y
    /// relanzado. Corta los turnos en curso; es el último recurso cuando el servicio no responde al drenaje.
    ///
    /// @throws `Unavailable` si el transporte no puede hacerlo o el reinicio falla.
    fn force_restart(&self, _term_grace: Duration) -> BoxFuture<'_, Result<(), CallError>> {
        Box::pin(async { Err(CallError::unavailable("este transporte no puede reiniciar el servicio por la fuerza")) })
    }
}

/// Clasifica un fallo de método reservado o trama del puente como error de petición local.
pub fn is_blocked_method(method: &str) -> bool {
    agent_team_protocol::bridge::REJECTED_METHODS.contains(&method)
}

/// Valida el nombre de un método antes de enviarlo (mismas reglas que `Client`).
///
/// @throws `InvalidRequest` si está vacío, es demasiado largo, tiene caracteres de control o es un método reservado.
pub fn validate_method(method: &str) -> Result<(), CallError> {
    let valid_chars = method.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'.' || b == b'-');
    if method.is_empty() || method.len() > agent_team_protocol::bridge::MAX_METHOD_BYTES || !valid_chars {
        return Err(CallError::invalid("método vacío o inválido"));
    }
    if is_blocked_method(method) {
        return Err(CallError::invalid(format!("el método {method} no está disponible desde el escritorio")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metodos_invalidos_o_reservados_se_rechazan_antes_de_enviar() {
        assert!(validate_method("sessions_watch").is_ok());
        for bad in ["", "stop", "service", "run", "con espacio", "a\0b", &"m".repeat(129)] {
            assert!(validate_method(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn faltantes_se_calculan_contra_lo_anunciado() {
        let info = LinkInfo {
            max_inflight: 16, features: vec!["board_rev".into(), FEATURE_LIBRARY.into()], started: false,
            transport: "x".into(), local: vec![], max_request: 1,
        };
        assert_eq!(info.missing(), vec![FEATURE_WATCH_WAIT, FEATURE_SNAPSHOT_DELTA]);
    }
}
