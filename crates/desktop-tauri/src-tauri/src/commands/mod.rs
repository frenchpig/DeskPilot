//! Comandos de la UI. Cada uno es una función asíncrona sobre `Core`; con `--features webview`
//! se anotan además como `#[tauri::command]` (argumentos en `snake_case`, igual que el servicio).
//!
//! El conjunto completo ya está registrado en `app.rs` para que las fases de la UI no toquen
//! el núcleo. `catalog` mantiene las firmas TypeScript y un test las cruza con `app.rs`.

pub mod catalog;
pub mod library;
pub mod missions;
pub mod prompt;
pub mod prompt_spec;
pub mod sessions;
pub mod settings;
pub mod shell;
pub mod system;

use std::sync::Arc;
use std::time::{Duration, Instant};

use serde_json::Value;

use crate::core::Core;
use crate::error::CallError;

/// Estado que reciben los comandos: el `State` de Tauri o una referencia directa en las pruebas.
#[cfg(feature = "webview")]
pub type CoreState<'a> = tauri::State<'a, Arc<Core>>;
#[cfg(not(feature = "webview"))]
pub type CoreState<'a> = &'a Arc<Core>;

/// `&Core` desde el estado, sea el `State` de Tauri o la referencia de las pruebas.
pub(crate) fn inner<'a>(state: &'a CoreState<'_>) -> &'a Core {
    state
}

/// Copia del `Arc<Core>` para mover a tareas de fondo.
pub(crate) fn shared(state: &CoreState<'_>) -> Arc<Core> {
    Arc::clone(state)
}

/// Resultado de un comando: el error viaja a la UI como `CallError`.
pub type CmdResult<T> = Result<T, CallError>;

/// Intervalo y plazo con que se consultan las operaciones que el servicio completa en segundo plano.
const POLL_INTERVAL: Duration = Duration::from_millis(150);
const POLL_TIMEOUT: Duration = Duration::from_secs(20);

/// Exige un texto no vacío, sin NUL y de hasta `max` bytes.
///
/// @throws `InvalidRequest` nombrando el campo.
pub(crate) fn require(value: &str, field: &str, max: usize) -> CmdResult<()> {
    if value.trim().is_empty() || value.len() > max || value.contains('\0') {
        return Err(CallError::invalid(format!("{field} vacío o demasiado largo")));
    }
    Ok(())
}

/// Repite `method` hasta que su respuesta traiga `ready: true` (operaciones con tarea de fondo en el servicio).
///
/// @param envelope `true` si el método responde con `{ok}`/`{error}`.
/// @throws errores de la llamada, o `OutcomeUnknown` si no termina en `POLL_TIMEOUT`.
pub(crate) async fn poll_ready(core: &Core, method: &str, params: Value, envelope: bool) -> CmdResult<Value> {
    let deadline = Instant::now() + POLL_TIMEOUT;
    loop {
        let value = if envelope { core.session_rpc(method, params.clone()).await? } else { core.rpc(method, params.clone()).await? };
        if value["ready"] == true {
            return Ok(value);
        }
        if Instant::now() >= deadline {
            return Err(CallError::unknown(format!("{method} no terminó en {} s", POLL_TIMEOUT.as_secs())));
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}

/// Convierte un valor JSON del servicio en un tipo concreto.
pub(crate) fn typed<T: serde::de::DeserializeOwned>(value: Value) -> CmdResult<T> {
    serde_json::from_value(value).map_err(|e| CallError::InvalidResponse { message: e.to_string() })
}
