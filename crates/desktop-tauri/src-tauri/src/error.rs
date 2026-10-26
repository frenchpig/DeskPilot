//! Errores de las llamadas al servicio, clasificados como en `agent_team_client::Error` y
//! serializables hacia la UI.

use agent_team_protocol::ErrorCode;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;

/// Fallo de una llamada. La clasificación decide si reintentar es seguro:
/// `Unavailable` no llegó a enviarse; `OutcomeUnknown` pudo haberse ejecutado.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CallError {
    /// La petición no es válida; no se envió.
    InvalidRequest { message: String },
    /// El servicio o el puente no estaban disponibles; no se envió nada.
    Unavailable { message: String, retry_after_ms: Option<u64> },
    /// La conexión falló tras escribir: el efecto es desconocido y no se reintenta a ciegas.
    OutcomeUnknown { message: String },
    /// El servicio habla otra versión del protocolo.
    IncompatibleVersion,
    /// La respuesta no es JSON válido, supera el límite o le falta el resultado.
    InvalidResponse { message: String },
    /// Rechazo textual del servicio (misiones, ajustes, proyectos).
    Remote { message: String },
    /// Rechazo tipado de las sesiones compartidas o de la biblioteca.
    Protocol { code: ErrorCode, message: String, retry_after_ms: Option<u64> },
}

impl CallError {
    pub fn invalid(message: impl Into<String>) -> Self {
        Self::InvalidRequest { message: message.into() }
    }

    pub fn unavailable(message: impl Into<String>) -> Self {
        Self::Unavailable { message: message.into(), retry_after_ms: None }
    }

    pub fn unknown(message: impl Into<String>) -> Self {
        Self::OutcomeUnknown { message: message.into() }
    }

    /// Indica si la petición nunca llegó a ejecutarse y repetirla no puede duplicar efectos.
    pub fn is_unsent(&self) -> bool {
        matches!(self, Self::InvalidRequest { .. } | Self::Unavailable { .. })
    }

    /// Espera sugerida por el servicio antes de reintentar, si la hay.
    pub fn retry_after_ms(&self) -> Option<u64> {
        match self {
            Self::Unavailable { retry_after_ms, .. } | Self::Protocol { retry_after_ms, .. } => *retry_after_ms,
            _ => None,
        }
    }
}

impl std::fmt::Display for CallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidRequest { message } => write!(f, "petición inválida: {message}"),
            Self::Unavailable { message, .. } => write!(f, "servicio no disponible: {message}"),
            Self::OutcomeUnknown { message } => write!(f, "resultado desconocido; no se reintentó: {message}"),
            Self::IncompatibleVersion => f.write_str("protocolo de servicio incompatible"),
            Self::InvalidResponse { message } => write!(f, "respuesta inválida: {message}"),
            Self::Remote { message } | Self::Protocol { message, .. } => f.write_str(message),
        }
    }
}

impl std::error::Error for CallError {}

/// Versión del protocolo de servicio (`{"version":1,...}`).
pub const SERVICE_VERSION: u64 = 1;

/// Extrae `result` de la línea JSON del servicio, distinguiendo versión y errores remotos.
///
/// @param body línea completa `{"version":1,"result":..}` o `{"version":1,"error":".."}`.
/// @throws `InvalidResponse`, `IncompatibleVersion` o `Remote` según el contenido.
pub fn decode_service_body(body: &str) -> Result<Value, CallError> {
    let mut value: Value = serde_json::from_str(body).map_err(|e| CallError::InvalidResponse { message: e.to_string() })?;
    if value["version"] != SERVICE_VERSION {
        return Err(CallError::IncompatibleVersion);
    }
    if let Some(error) = value.get("error") {
        let message = error.as_str().ok_or_else(|| CallError::InvalidResponse { message: "error remoto sin texto".into() })?;
        return Err(CallError::Remote { message: message.into() });
    }
    match value.get_mut("result") {
        Some(result) => Ok(result.take()),
        None => Err(CallError::InvalidResponse { message: "falta result".into() }),
    }
}

/// Desenvuelve la envoltura `{"ok":..}` / `{"error":ProtocolError}` de sesiones y biblioteca.
///
/// @throws `Protocol` con el código tipado (y `retry_after_ms` si el servicio lo indica) o `InvalidResponse`.
pub fn unwrap_envelope(mut value: Value) -> Result<Value, CallError> {
    if let Some(error) = value.get("error") {
        let code: ErrorCode = serde_json::from_value(error["code"].clone())
            .map_err(|e| CallError::InvalidResponse { message: format!("código de error desconocido: {e}") })?;
        let message = error["message"].as_str().unwrap_or("error del servicio").to_owned();
        return Err(CallError::Protocol { code, message, retry_after_ms: error["retry_after_ms"].as_u64() });
    }
    match value.get_mut("ok") {
        Some(ok) => Ok(ok.take()),
        None => Err(CallError::InvalidResponse { message: "falta resultado de sesión".into() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn decodifica_resultado_version_y_errores() {
        assert_eq!(decode_service_body(r#"{"version":1,"result":{"a":1}}"#).unwrap(), json!({"a":1}));
        assert_eq!(decode_service_body(r#"{"version":2,"result":1}"#), Err(CallError::IncompatibleVersion));
        assert_eq!(decode_service_body(r#"{"version":1,"error":"no existe"}"#), Err(CallError::Remote { message: "no existe".into() }));
        assert!(matches!(decode_service_body(r#"{"version":1}"#), Err(CallError::InvalidResponse { .. })));
        assert!(matches!(decode_service_body("no json"), Err(CallError::InvalidResponse { .. })));
    }

    #[test]
    fn la_envoltura_conserva_codigo_y_espera() {
        assert_eq!(unwrap_envelope(json!({"ok":[1]})).unwrap(), json!([1]));
        let busy = json!({"error":{"code":"unavailable","message":"ocupado","retry_after_ms":1000}});
        let error = unwrap_envelope(busy).unwrap_err();
        assert_eq!(error.retry_after_ms(), Some(1000));
        assert!(matches!(error, CallError::Protocol { code: ErrorCode::Unavailable, .. }));
        assert!(unwrap_envelope(json!({})).is_err());
    }

    #[test]
    fn solo_lo_no_enviado_es_seguro_de_repetir() {
        assert!(CallError::unavailable("x").is_unsent());
        assert!(CallError::invalid("x").is_unsent());
        assert!(!CallError::unknown("x").is_unsent());
        assert!(!CallError::Remote { message: "x".into() }.is_unsent());
    }
}
