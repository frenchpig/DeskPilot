//! Cliente Unix reutilizable. Las llamadas bloqueantes se ejecutan fuera del hilo UI.

use std::io::{BufRead, BufReader, Read, Write};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::time::Duration;

use serde_json::value::RawValue;
use serde_json::{Value, json};

pub mod transport;

pub const SERVICE_VERSION: u32 = 1;
pub const MAX_REQUEST_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_RESPONSE_BYTES: usize = 32 * MAX_REQUEST_BYTES;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    InvalidRequest(String),
    Unavailable(String),
    /// La conexión falló después de intentar escribir; no reenviar ciegamente.
    OutcomeUnknown(String),
    IncompatibleVersion,
    InvalidResponse(String),
    Remote(String),
    Protocol(agent_team_protocol::ProtocolError),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidRequest(e) => write!(f, "petición inválida: {e}"),
            Self::Unavailable(e) => write!(f, "servicio no disponible: {e}"),
            Self::OutcomeUnknown(e) => write!(f, "resultado desconocido; no se reintentó: {e}"),
            Self::IncompatibleVersion => f.write_str("protocolo de servicio incompatible"),
            Self::InvalidResponse(e) => write!(f, "respuesta inválida: {e}"),
            Self::Remote(e) => f.write_str(e),
            Self::Protocol(e) => e.fmt(f),
        }
    }
}

impl std::error::Error for Error {}

#[derive(Debug, Clone)]
pub struct Client {
    socket: PathBuf,
    timeout: Duration,
    response_limit: usize,
}

impl Client {
    pub fn new(socket: PathBuf) -> Self {
        Self { socket, timeout: Duration::from_secs(45), response_limit: MAX_RESPONSE_BYTES }
    }

    /// Configura límites para llamadas de UI, watch y pruebas.
    ///
    /// Rechaza timeout nulo y respuestas sin un límite válido.
    pub fn with_limits(mut self, timeout: Duration, response_limit: usize) -> Result<Self, Error> {
        if timeout.is_zero() || response_limit == 0 || response_limit > MAX_RESPONSE_BYTES {
            return Err(Error::InvalidRequest("timeout o límite de respuesta inválido".into()));
        }
        self.timeout = timeout;
        self.response_limit = response_limit;
        Ok(self)
    }

    /// Ejecuta una llamada sin reintentos y valida tamaño, delimitación y versión.
    ///
    /// Los errores anteriores al envío son `Unavailable`; un fallo durante el
    /// intercambio es `OutcomeUnknown`. Los rechazos explícitos son `Remote`.
    pub fn call(&self, method: &str, params: Value) -> Result<Value, Error> {
        let bytes = encode(method, params)?;
        decode(&self.exchange(&bytes)?, self.response_limit)
    }

    /// Envía una petición ya codificada (una línea terminada en `\n`) y devuelve la línea
    /// de respuesta cruda, con su `\n`, sin interpretarla.
    ///
    /// Aplica los mismos límites y la misma clasificación de errores que `call`: antes de
    /// escribir es `Unavailable`; después, `OutcomeUnknown`; una respuesta mayor que el
    /// límite es `InvalidResponse`.
    pub fn exchange(&self, request: &[u8]) -> Result<Vec<u8>, Error> {
        let mut stream = UnixStream::connect(&self.socket).map_err(|e| Error::Unavailable(e.to_string()))?;
        stream.set_read_timeout(Some(self.timeout))
            .and_then(|()| stream.set_write_timeout(Some(self.timeout)))
            .map_err(|e| Error::Unavailable(e.to_string()))?;
        stream.write_all(request).map_err(|e| Error::OutcomeUnknown(e.to_string()))?;
        let mut line = Vec::new();
        BufReader::new(stream.take((self.response_limit + 1) as u64))
            .read_until(b'\n', &mut line)
            .map_err(|e| Error::OutcomeUnknown(e.to_string()))?;
        if line.len() > self.response_limit {
            return Err(Error::InvalidResponse("respuesta demasiado grande".into()));
        }
        Ok(line)
    }

    /// Anuncia capacidades reales antes de que un cliente muestre nuevas acciones.
    pub fn features(&self) -> Result<Vec<String>, Error> {
        let status = self.call("status", json!({}))?;
        serde_json::from_value(status.get("features").cloned().unwrap_or_else(|| json!([])))
            .map_err(|e| Error::InvalidResponse(e.to_string()))
    }

    /// Envía una orden tipada; la capacidad debe comprobarse antes de habilitar la UI.
    pub fn command(&self, request: &agent_team_protocol::Request) -> Result<Value, Error> {
        let bytes = serde_json::to_vec(request).map_err(|e| Error::InvalidRequest(e.to_string()))?;
        agent_team_protocol::Request::decode(&bytes).map_err(|e| Error::InvalidRequest(e.to_string()))?;
        self.session_call("session_command", serde_json::to_value(request).map_err(|e| Error::InvalidRequest(e.to_string()))?)
    }

    /// Lee o modifica sesiones usando errores tipados dentro del protocolo del servicio.
    pub fn session_call(&self, method: &str, params: Value) -> Result<Value, Error> {
        let mut response = self.call(method, params)?;
        if let Some(error) = response.get("error") {
            return Err(Error::Protocol(serde_json::from_value(error.clone())
                .map_err(|e| Error::InvalidResponse(e.to_string()))?));
        }
        response.get_mut("ok").map(Value::take)
            .ok_or_else(|| Error::InvalidResponse("falta resultado de sesión".into()))
    }
}

/// Serializa una llamada delimitada por salto de línea; rechaza tamaño o método inválidos.
fn encode(method: &str, params: Value) -> Result<Vec<u8>, Error> {
    seal(method, serde_json::to_vec(&json!({"version":SERVICE_VERSION,"method":method,"params":params})))
}

/// Como `encode`, pero reenvía `params` literal (sin reserializar); lo usa el puente.
pub fn encode_raw(method: &str, params: &RawValue) -> Result<Vec<u8>, Error> {
    #[derive(serde::Serialize)]    struct Frame<'a> {
        version: u32,
        method: &'a str,
        params: &'a RawValue,
    }
    seal(method, serde_json::to_vec(&Frame { version: SERVICE_VERSION, method, params }))
}

/// Valida el método, añade el delimitador y aplica el límite de tamaño.
fn seal(method: &str, encoded: serde_json::Result<Vec<u8>>) -> Result<Vec<u8>, Error> {
    if method.trim().is_empty() || method.len() > 128 || method.contains('\0') {
        return Err(Error::InvalidRequest("método vacío o inválido".into()));
    }
    let mut bytes = encoded.map_err(|e| Error::InvalidRequest(e.to_string()))?;
    bytes.push(b'\n');
    if bytes.len() > MAX_REQUEST_BYTES {
        return Err(Error::InvalidRequest("petición demasiado grande".into()));
    }
    Ok(bytes)
}

/// Extrae el resultado de una trama completa, distinguiendo errores remotos y de transporte.
fn decode(bytes: &[u8], limit: usize) -> Result<Value, Error> {
    if bytes.len() > limit {
        return Err(Error::InvalidResponse("respuesta demasiado grande".into()));
    }
    if bytes.last() != Some(&b'\n') {
        return Err(Error::OutcomeUnknown("el servicio cerró antes de completar la respuesta".into()));
    }
    let mut value: Value = serde_json::from_slice(bytes).map_err(|e| Error::InvalidResponse(e.to_string()))?;
    if value["version"] != SERVICE_VERSION {
        return Err(Error::IncompatibleVersion);
    }
    if let Some(error) = value.get("error") {
        let message = error.as_str().ok_or_else(|| Error::InvalidResponse("error remoto sin texto".into()))?;
        return Err(Error::Remote(message.into()));
    }
    if value.get("result").is_none() {
        return Err(Error::InvalidResponse("falta result".into()));
    }
    Ok(value["result"].take())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::UnixListener;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);

    struct Endpoint(PathBuf);

    impl Endpoint {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!("atc-client-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed)));
            std::fs::create_dir(&path).unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
            Self(path)
        }

        fn socket(&self) -> PathBuf {
            self.0.join("service.sock")
        }
    }

    impl Drop for Endpoint {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn intercambio_real_preserva_el_contrato_existente() {
        let endpoint = Endpoint::new();
        let server = UnixListener::bind(endpoint.socket()).unwrap();
        let thread = std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line).unwrap();
            let request: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(request, json!({"version":1,"method":"status","params":{}}));
            stream.write_all(b"{\"version\":1,\"result\":{\"features\":[\"board_rev\"]}}\n").unwrap();
        });
        assert_eq!(Client::new(endpoint.socket()).features().unwrap(), vec!["board_rev"]);
        thread.join().unwrap();
    }

    #[test]
    fn cierre_tras_recibir_no_se_confunde_con_rechazo() {
        let endpoint = Endpoint::new();
        let server = UnixListener::bind(endpoint.socket()).unwrap();
        let thread = std::thread::spawn(move || {
            let (stream, _) = server.accept().unwrap();
            let mut line = String::new();
            BufReader::new(stream).read_line(&mut line).unwrap();
        });
        assert!(matches!(Client::new(endpoint.socket()).call("mission_start", json!({})), Err(Error::OutcomeUnknown(_))));
        thread.join().unwrap();
    }

    #[test]
    fn encode_raw_conserva_params_y_aplica_los_mismos_limites() {
        let params = RawValue::from_string("{ \"a\" :  1 }".into()).unwrap();
        assert_eq!(encode_raw("status", &params).unwrap(), b"{\"version\":1,\"method\":\"status\",\"params\":{ \"a\" :  1 }}\n");
        assert!(encode_raw("", &params).is_err());
        assert!(encode_raw(&"m".repeat(129), &params).is_err());
        let big = RawValue::from_string(format!("\"{}\"", "x".repeat(MAX_REQUEST_BYTES))).unwrap();
        assert!(encode_raw("send", &big).is_err());
    }

    #[test]
    fn errores_versiones_y_limites_son_explicitos() {
        assert_eq!(decode(b"{\"version\":2,\"result\":null}\n", 200), Err(Error::IncompatibleVersion));
        assert_eq!(decode(b"{\"version\":1,\"error\":\"no existe\"}\n", 200), Err(Error::Remote("no existe".into())));
        assert!(matches!(decode(b"{\"version\":1}\n", 200), Err(Error::InvalidResponse(_))));
        assert!(matches!(decode(b"123456", 5), Err(Error::InvalidResponse(_))));
        assert!(matches!(decode(b"{}", 5), Err(Error::OutcomeUnknown(_))));
        assert!(encode("", json!({})).is_err());
        assert!(encode("send", json!({"text":"x".repeat(MAX_REQUEST_BYTES)})).is_err());
    }
}
