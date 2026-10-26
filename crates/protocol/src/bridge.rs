//! Marcos NDJSON v1 del puente `agent-team-claude bridge`.
//!
//! Una línea JSON por trama, con la etiqueta `t`. El cliente envía `req`; el puente
//! responde `hello` una vez, `reply`/`transport_error` por petición (multiplexadas por
//! `id`) y `ping` periódico. El cuerpo de `reply` son los bytes JSON del servicio sin
//! reserializar.
//!
//! Un `transport_error` con `id: null` no se puede atribuir a una petición (trama ilegible
//! o sobredimensionada sin `id` localizable): el cliente debe aplicar su propio timeout por
//! petición y no confiar en que el puente siempre conteste a cada id.

use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;

pub const BRIDGE_VERSION: u32 = 1;
/// Peticiones simultáneas máximas por puente.
pub const MAX_INFLIGHT: usize = 16;
pub const PING_INTERVAL_SECS: u64 = 10;
/// Tamaño máximo de una trama de subida (igual que el límite de petición del servicio).
pub const MAX_FRAME_BYTES: usize = 2 * 1024 * 1024;
/// Tamaño máximo de un `reply` de bajada.
pub const MAX_REPLY_BYTES: usize = 64 * 1024 * 1024;
/// Margen del envoltorio `{"t":"reply","id":N,"body":..}\n` sobre el cuerpo.
pub const REPLY_ENVELOPE_BYTES: usize = 256;
/// Tamaño máximo de la línea de un `reply`: el límite de lectura del cliente debe ser al menos este.
pub const MAX_REPLY_FRAME_BYTES: usize = MAX_REPLY_BYTES + REPLY_ENVELOPE_BYTES;
pub const MAX_METHOD_BYTES: usize = 128;
/// Métodos que el puente nunca reenvía: gestionan el ciclo de vida del servicio.
pub const REJECTED_METHODS: &[&str] = &["stop", "service", "run"];
pub const METHOD_PUT_FILE: &str = "bridge_put_file";
pub const METHOD_WSLPATH: &str = "bridge_wslpath";
/// Métodos resueltos por el propio puente, sin pasar por el servicio.
pub const LOCAL_METHODS: &[&str] = &[METHOD_PUT_FILE, METHOD_WSLPATH];

/// Causa de un `transport_error`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// La línea no es una trama válida.
    BadFrame,
    /// La trama o la petición codificada supera el límite de subida.
    TooLarge,
    /// Método reservado (`stop`, `service`, `run`).
    MethodRejected,
    /// Método vacío, demasiado largo o con caracteres no válidos.
    InvalidMethod,
    /// Ya hay `MAX_INFLIGHT` peticiones en curso.
    Busy,
    /// Otro request en curso usa el mismo `id`.
    DuplicateId,
    /// El servicio no aceptó la conexión; nada se envió y reintentar es seguro.
    Unavailable,
    /// Se perdió la conexión tras escribir; el efecto es desconocido.
    OutcomeUnknown,
    /// La respuesta del servicio es inválida o supera el límite de bajada.
    InvalidResponse,
    /// El puente no pudo dejar el servicio disponible al arrancar.
    ServiceUnavailable,
    /// Fallo interno del puente.
    Internal,
    #[serde(other)]
    Unknown,
}

/// Primera trama del puente: límites y capacidades.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Hello {
    pub v: u32,
    pub bridge: String,
    pub max_inflight: usize,
    pub max_request: usize,
    /// Máximo del cuerpo de un `reply` (línea del servicio con su salto de línea).
    pub max_reply: usize,
    /// Máximo de la línea completa de un `reply`: `max_reply` más el envoltorio.
    pub max_reply_frame: usize,
    pub ping_secs: u64,
    pub local: Vec<String>,
    /// `FEATURES` anunciadas por el servicio.
    pub features: Vec<String>,
    /// `true` si este puente tuvo que arrancar el servicio.
    pub started: bool,
}

/// Petición del cliente. `params` viaja tal cual hasta el servicio.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Req {
    pub id: u64,
    pub method: String,
    #[serde(default)]
    pub params: Option<Box<RawValue>>,
}

/// Respuesta: `body` es la línea JSON del servicio (`{"version":1,"result":..}`) sin reserializar.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Reply {
    pub id: u64,
    pub body: Box<RawValue>,
}

impl Reply {
    /// Envuelve los bytes de una respuesta del servicio.
    ///
    /// @param id identificador de la petición.
    /// @param body bytes JSON del servicio sin el salto de línea final.
    /// @throws error si no son UTF-8 ni JSON válido.
    pub fn from_bytes(id: u64, body: Vec<u8>) -> Result<Self, String> {
        let text = String::from_utf8(body).map_err(|e| e.to_string())?;
        let body = RawValue::from_string(text).map_err(|e| e.to_string())?;
        Ok(Self { id, body })
    }
}

/// Fallo del transporte; `id` es `None` cuando no se pudo atribuir a una petición.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransportError {
    pub id: Option<u64>,
    pub code: ErrorCode,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum BridgeFrame {
    Hello(Hello),
    Req(Req),
    Reply(Reply),
    /// Latido; `ts` en milisegundos Unix.
    Ping { ts: u64 },
    TransportError(TransportError),
}

impl BridgeFrame {
    /// Serializa la trama como una línea NDJSON terminada en salto de línea.
    ///
    /// @throws error de serde_json si algún campo no es serializable.
    pub fn encode(&self) -> Result<Vec<u8>, serde_json::Error> {
        let mut bytes = serde_json::to_vec(self)?;
        bytes.push(b'\n');
        Ok(bytes)
    }

    /// Interpreta una línea (con o sin salto final) según su etiqueta `t`.
    ///
    /// Los campos desconocidos se ignoran para permitir ampliaciones compatibles.
    ///
    /// @throws error si falta `t`, es desconocida o el cuerpo no encaja.
    pub fn decode(line: &[u8]) -> Result<Self, String> {
        #[derive(Deserialize)]
        struct Tag {
            t: String,
        }
        #[derive(Deserialize)]
        struct PingBody {
            ts: u64,
        }
        let err = |e: serde_json::Error| e.to_string();
        let tag: Tag = serde_json::from_slice(line).map_err(err)?;
        Ok(match tag.t.as_str() {
            "hello" => Self::Hello(serde_json::from_slice(line).map_err(err)?),
            "req" => Self::Req(serde_json::from_slice(line).map_err(err)?),
            "reply" => Self::Reply(serde_json::from_slice(line).map_err(err)?),
            "ping" => Self::Ping { ts: serde_json::from_slice::<PingBody>(line).map_err(err)?.ts },
            "transport_error" => Self::TransportError(serde_json::from_slice(line).map_err(err)?),
            other => return Err(format!("trama desconocida: {other}")),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn roundtrip(frame: &BridgeFrame) -> BridgeFrame {
        let bytes = frame.encode().unwrap();
        assert_eq!(bytes.last(), Some(&b'\n'));
        assert_eq!(bytes.iter().filter(|b| **b == b'\n').count(), 1);
        BridgeFrame::decode(&bytes).unwrap()
    }

    #[test]
    fn hello_ida_y_vuelta() {
        let hello = Hello {
            v: BRIDGE_VERSION,
            bridge: "0.1.0".into(),
            max_inflight: MAX_INFLIGHT,
            max_request: MAX_FRAME_BYTES,
            max_reply: MAX_REPLY_BYTES,
            max_reply_frame: MAX_REPLY_FRAME_BYTES,
            ping_secs: PING_INTERVAL_SECS,
            local: LOCAL_METHODS.iter().map(|s| s.to_string()).collect(),
            features: vec!["board_rev".into()],
            started: true,
        };
        let BridgeFrame::Hello(back) = roundtrip(&BridgeFrame::Hello(hello)) else { panic!("no es hello") };
        assert_eq!((back.v, back.max_inflight, back.started), (1, 16, true));
        assert!(back.max_reply_frame >= back.max_reply + 64, "el límite de línea debe dejar margen al envoltorio");
        assert_eq!(back.features, ["board_rev"]);
        assert_eq!(back.local, ["bridge_put_file", "bridge_wslpath"]);
    }

    #[test]
    fn req_conserva_params_literales() {
        let line = br#"{"t":"req","id":7,"method":"status","params":{ "a" : [1, 2.50] }}"#;
        let BridgeFrame::Req(req) = BridgeFrame::decode(line).unwrap() else { panic!("no es req") };
        assert_eq!((req.id, req.method.as_str()), (7, "status"));
        assert_eq!(req.params.unwrap().get(), r#"{ "a" : [1, 2.50] }"#);
    }

    #[test]
    fn req_sin_params_es_valido() {
        let BridgeFrame::Req(req) = BridgeFrame::decode(br#"{"t":"req","id":1,"method":"status"}"#).unwrap() else {
            panic!("no es req")
        };
        assert!(req.params.is_none());
    }

    #[test]
    fn reply_no_reserializa_el_cuerpo() {
        let body = r#"{"version":1,"result":{"n":1.0,  "x":"é"}}"#.as_bytes().to_vec();
        let reply = Reply::from_bytes(3, body.clone()).unwrap();
        let line = BridgeFrame::Reply(reply).encode().unwrap();
        let text = String::from_utf8(line.clone()).unwrap();
        assert!(text.contains(std::str::from_utf8(&body).unwrap()), "{text}");
        let BridgeFrame::Reply(back) = BridgeFrame::decode(&line).unwrap() else { panic!("no es reply") };
        assert_eq!((back.id, back.body.get().as_bytes()), (3, body.as_slice()));
    }

    #[test]
    fn reply_rechaza_cuerpo_que_no_es_json() {
        assert!(Reply::from_bytes(1, b"{no json".to_vec()).is_err());
        assert!(Reply::from_bytes(1, vec![0xff, 0xfe]).is_err());
    }

    #[test]
    fn ping_y_transport_error_ida_y_vuelta() {
        assert!(matches!(roundtrip(&BridgeFrame::Ping { ts: 42 }), BridgeFrame::Ping { ts: 42 }));
        let error = TransportError { id: Some(9), code: ErrorCode::MethodRejected, message: "stop".into() };
        let BridgeFrame::TransportError(back) = roundtrip(&BridgeFrame::TransportError(error.clone())) else {
            panic!("no es transport_error")
        };
        assert_eq!(back, error);
        let line = BridgeFrame::TransportError(TransportError { id: None, code: ErrorCode::TooLarge, message: String::new() })
            .encode()
            .unwrap();
        assert!(String::from_utf8(line).unwrap().contains(r#""code":"too_large""#));
    }

    #[test]
    fn codigo_futuro_se_decodifica_como_desconocido() {
        let line = br#"{"t":"transport_error","id":null,"code":"nuevo","message":"x"}"#;
        let BridgeFrame::TransportError(error) = BridgeFrame::decode(line).unwrap() else { panic!("no es error") };
        assert_eq!(error.code, ErrorCode::Unknown);
    }

    #[test]
    fn tramas_invalidas_se_rechazan() {
        for line in [&b"no json"[..], br#"{"id":1}"#, br#"{"t":"otra"}"#, br#"{"t":"req","method":"x"}"#, b""] {
            assert!(BridgeFrame::decode(line).is_err(), "{}", String::from_utf8_lossy(line));
        }
    }
}
