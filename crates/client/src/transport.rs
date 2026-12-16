//! Abstracción síncrona del canal hacia el servicio.
//!
//! `UnixTransport` habla directo con el socket local. Otros transportes (p. ej. el
//! puente por stdio hacia WSL) implementan el mismo trait con la misma semántica de
//! errores, de modo que quien llama no depende del medio.

use std::path::PathBuf;

use serde_json::Value;

use crate::{Client, Error};

pub trait Transport: Send + Sync {
    /// Llamada JSON al servicio: devuelve `result` o el error clasificado de `Client::call`.
    fn call(&self, method: &str, params: Value) -> Result<Value, Error>;

    /// Intercambio crudo: una línea de petición ya codificada por una línea de respuesta cruda.
    fn exchange(&self, request: &[u8]) -> Result<Vec<u8>, Error>;
}

/// Transporte sobre el socket Unix del servicio; una conexión por petición.
#[derive(Debug, Clone)]
pub struct UnixTransport {
    client: Client,
}

impl UnixTransport {
    pub fn new(socket: PathBuf) -> Self {
        Self { client: Client::new(socket) }
    }

    /// Reutiliza un `Client` ya configurado (timeouts y límites propios).
    pub fn from_client(client: Client) -> Self {
        Self { client }
    }

    pub fn client(&self) -> &Client {
        &self.client
    }
}

impl Transport for UnixTransport {
    fn call(&self, method: &str, params: Value) -> Result<Value, Error> {
        self.client.call(method, params)
    }

    fn exchange(&self, request: &[u8]) -> Result<Vec<u8>, Error> {
        self.client.exchange(request)
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::{BufRead, BufReader, Write};
    use std::os::unix::net::UnixListener;

    fn fake_service(dir: &std::path::Path, reply: &'static [u8]) -> std::thread::JoinHandle<String> {
        let server = UnixListener::bind(dir.join("s.sock")).unwrap();
        std::thread::spawn(move || {
            let (mut stream, _) = server.accept().unwrap();
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line).unwrap();
            stream.write_all(reply).unwrap();
            line
        })
    }

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("atc-transport-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn call_y_exchange_comparten_el_contrato() {
        let dir = temp("call");
        let thread = fake_service(&dir, b"{\"version\":1,\"result\":{\"ok\":true}}\n");
        let transport: Box<dyn Transport> = Box::new(UnixTransport::new(dir.join("s.sock")));
        assert_eq!(transport.call("status", json!({})).unwrap(), json!({"ok":true}));
        assert_eq!(thread.join().unwrap(), "{\"version\":1,\"method\":\"status\",\"params\":{}}\n");
        let thread = fake_service_again(&dir);
        let raw = transport.exchange(b"{\"version\":1,\"method\":\"x\",\"params\":null}\n").unwrap();
        assert_eq!(raw, b"{\"version\":1,\"result\":1.0}\n");
        thread.join().unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn fake_service_again(dir: &std::path::Path) -> std::thread::JoinHandle<String> {
        std::fs::remove_file(dir.join("s.sock")).unwrap();
        fake_service(dir, b"{\"version\":1,\"result\":1.0}\n")
    }

    #[test]
    fn sin_servicio_es_unavailable_y_respuesta_enorme_se_rechaza() {
        let dir = temp("down");
        let transport = UnixTransport::new(dir.join("nada.sock"));
        assert!(matches!(transport.call("status", json!({})), Err(Error::Unavailable(_))));
        let thread = fake_service(&dir, b"{\"version\":1,\"result\":\"0123456789\"}\n");
        let limited = Client::new(dir.join("s.sock")).with_limits(std::time::Duration::from_secs(2), 16).unwrap();
        let transport = UnixTransport::from_client(limited);
        assert!(matches!(transport.exchange(b"{}\n"), Err(Error::InvalidResponse(_))));
        thread.join().unwrap();
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
