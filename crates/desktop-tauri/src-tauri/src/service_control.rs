//! Reinicio del servicio a petición de la persona («Reiniciar servicio» en la conexión).
//!
//! Primero se intenta el cierre ordenado (`drain`): el servicio espera a los turnos en curso, guarda el
//! plan para reanudar las sesiones y sale; el enlace reconecta y relanza un servicio nuevo. Si el servicio
//! no responde, no sabe drenar o no cambia de instancia a tiempo, se pasa al camino de fuerza
//! (`Transport::force_restart`: SIGTERM, SIGKILL pasado el plazo y relanzado), que corta los turnos.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::time::Instant;
use ts_rs::TS;

use crate::error::CallError;
use crate::service_notice::FEATURE_DRAIN;
use crate::transport::Supervisor;

/// Plazo por defecto que se concede a los turnos en curso.
pub const DEFAULT_DRAIN_SECS: u64 = 60;
/// Tope del plazo que acepta el comando.
pub const MAX_DRAIN_SECS: u64 = 600;
/// Plazo de las consultas `status` y de la orden `drain`.
const PROBE_TIMEOUT: Duration = Duration::from_secs(5);
/// Margen tras el plazo de drenaje para que el servicio salga y el nuevo responda.
const RESTART_MARGIN: Duration = Duration::from_secs(30);
/// Cada cuánto se consulta si el servicio ya es otro.
const POLL: Duration = Duration::from_millis(500);
/// Espera tras SIGTERM en el camino de fuerza antes de pasar a SIGKILL.
const FORCE_TERM_GRACE: Duration = Duration::from_secs(10);

/// Cómo terminó el reinicio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum RestartMode {
    /// El servicio drenó y se reinició; las sesiones vivas se reanudan solas.
    Graceful,
    /// Hubo que terminar el proceso: los turnos en curso se cortaron.
    Forced,
}

/// Resultado de `service_restart`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct RestartOutcome {
    pub mode: RestartMode,
}

/// Plazo de drenaje válido a partir de lo que pide la UI (`None` usa el de por defecto).
///
/// @throws `InvalidRequest` si es 0 o supera `MAX_DRAIN_SECS`.
pub fn drain_secs(requested: Option<u64>) -> Result<u64, CallError> {
    let secs = requested.unwrap_or(DEFAULT_DRAIN_SECS);
    if secs == 0 || secs > MAX_DRAIN_SECS {
        return Err(CallError::invalid(format!("drain_s debe estar entre 1 y {MAX_DRAIN_SECS} segundos")));
    }
    Ok(secs)
}

/// Instancia y soporte de `drain_v1` del servicio vivo, o `None` si no responde.
async fn probe(link: &Supervisor) -> Option<(String, bool)> {
    let status = link.call("status", json!({}), PROBE_TIMEOUT).await.ok()?;
    let instance = status["instance"].as_str()?.to_owned();
    let drains = status["features"].as_array().is_some_and(|f| f.iter().any(|f| f == FEATURE_DRAIN));
    Some((instance, drains))
}

/// Espera a que el servicio responda con una instancia distinta de `old` hasta `deadline`.
async fn wait_replaced(link: &Supervisor, old: &str, deadline: Instant) -> bool {
    while Instant::now() < deadline {
        let status: Option<Value> = link.call("status", json!({}), PROBE_TIMEOUT).await.ok();
        if status.is_some_and(|s| s["instance"].as_str().is_some_and(|instance| instance != old)) {
            return true;
        }
        tokio::time::sleep(POLL).await;
    }
    false
}

/// Reinicia el servicio: cierre ordenado y, si no se logra, por la fuerza.
///
/// @param drain_secs plazo para que terminen los turnos en curso.
/// @returns cómo se reinició.
/// @throws `Unavailable` si tampoco el camino de fuerza funciona.
pub async fn restart_service(link: &Supervisor, drain_secs: u64) -> Result<RestartOutcome, CallError> {
    if let Some((instance, true)) = probe(link).await
        && link.call("drain", json!({"timeout_s": drain_secs}), PROBE_TIMEOUT).await.is_ok()
    {
        let deadline = Instant::now() + Duration::from_secs(drain_secs) + RESTART_MARGIN;
        if wait_replaced(link, &instance, deadline).await {
            return Ok(RestartOutcome { mode: RestartMode::Graceful });
        }
    }
    link.force_restart(FORCE_TERM_GRACE).await?;
    Ok(RestartOutcome { mode: RestartMode::Forced })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use crate::perf::Perf;
    use crate::transport::{BoxFuture, Connection, LinkInfo, SupervisorConfig, Transport};

    /// Guion del servicio simulado: qué responde `status` y `drain`.
    struct Script {
        /// Instancia que anuncia `status`, o `None` si no responde.
        instance: Mutex<Option<String>>,
        drains: bool,
        drain_ok: bool,
        /// Si el drenaje hace que la instancia cambie a esta.
        replaced_by: Option<String>,
        forced: AtomicUsize,
        drain_calls: AtomicUsize,
    }

    impl Script {
        fn new(instance: Option<&str>, drains: bool, drain_ok: bool, replaced_by: Option<&str>) -> Arc<Self> {
            Arc::new(Self {
                instance: Mutex::new(instance.map(str::to_owned)),
                drains,
                drain_ok,
                replaced_by: replaced_by.map(str::to_owned),
                forced: AtomicUsize::new(0),
                drain_calls: AtomicUsize::new(0),
            })
        }
    }

    struct Conn(Arc<Script>, LinkInfo, tokio::sync::watch::Sender<Option<String>>);

    impl Connection for Conn {
        fn info(&self) -> &LinkInfo {
            &self.1
        }

        fn call(&self, method: &str, _params: Value, _timeout: Duration) -> BoxFuture<'_, Result<Value, CallError>> {
            let method = method.to_owned();
            Box::pin(async move {
                let script = &self.0;
                match method.as_str() {
                    "status" => match script.instance.lock().unwrap().clone() {
                        Some(instance) => {
                            let features: Vec<&str> = if script.drains { vec![FEATURE_DRAIN] } else { vec![] };
                            Ok(json!({"instance": instance, "features": features}))
                        }
                        None => Err(CallError::unavailable("sin respuesta")),
                    },
                    "drain" => {
                        script.drain_calls.fetch_add(1, Ordering::SeqCst);
                        if !script.drain_ok {
                            return Err(CallError::unavailable("sin respuesta"));
                        }
                        if let Some(next) = &script.replaced_by {
                            *script.instance.lock().unwrap() = Some(next.clone());
                        }
                        Ok(json!({"busy": 0}))
                    }
                    other => Err(CallError::invalid(format!("inesperado: {other}"))),
                }
            })
        }

        fn closed(&self) -> BoxFuture<'_, String> {
            let mut rx = self.2.subscribe();
            Box::pin(async move {
                loop {
                    if let Some(reason) = rx.borrow_and_update().clone() {
                        return reason;
                    }
                    if rx.changed().await.is_err() {
                        return "descartada".into();
                    }
                }
            })
        }

        fn is_closed(&self) -> bool {
            self.2.borrow().is_some()
        }

        fn close(&self, reason: &str) {
            self.2.send_replace(Some(reason.into()));
        }
    }

    struct ScriptTransport(Arc<Script>);

    impl Transport for ScriptTransport {
        fn label(&self) -> String {
            "script".into()
        }

        fn connect(&self) -> BoxFuture<'_, Result<Arc<dyn Connection>, CallError>> {
            let script = self.0.clone();
            Box::pin(async move {
                let info = LinkInfo { max_inflight: 4, features: vec![], started: false, transport: "script".into(), local: vec![], max_request: 1 << 20 };
                Ok(Arc::new(Conn(script, info, tokio::sync::watch::channel(None).0)) as Arc<dyn Connection>)
            })
        }

        fn force_restart(&self, _term_grace: Duration) -> BoxFuture<'_, Result<(), CallError>> {
            self.0.forced.fetch_add(1, Ordering::SeqCst);
            Box::pin(async { Ok(()) })
        }
    }

    async fn link_for(script: &Arc<Script>) -> Supervisor {
        let link = Supervisor::start(Arc::new(ScriptTransport(script.clone())), SupervisorConfig::default(), Arc::new(Perf::default()), &tokio::runtime::Handle::current());
        link.wait_connected(Duration::from_secs(5)).await.expect("conecta");
        link
    }

    #[test]
    fn el_plazo_de_drenaje_se_valida() {
        assert_eq!(drain_secs(None).unwrap(), DEFAULT_DRAIN_SECS);
        assert_eq!(drain_secs(Some(5)).unwrap(), 5);
        assert!(drain_secs(Some(0)).is_err());
        assert!(drain_secs(Some(MAX_DRAIN_SECS + 1)).is_err());
    }

    #[tokio::test(start_paused = true)]
    async fn un_servicio_que_drena_y_cambia_de_instancia_se_reinicia_sin_fuerza() {
        let script = Script::new(Some("a"), true, true, Some("b"));
        let link = link_for(&script).await;
        let outcome = restart_service(&link, 5).await.unwrap();
        assert_eq!(outcome.mode, RestartMode::Graceful);
        assert_eq!(script.forced.load(Ordering::SeqCst), 0, "el cierre ordenado no mata nada");
        assert_eq!(script.drain_calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test(start_paused = true)]
    async fn un_servicio_que_no_responde_pasa_directo_a_la_fuerza() {
        let script = Script::new(None, true, true, None);
        let link = link_for(&script).await;
        let outcome = restart_service(&link, 5).await.unwrap();
        assert_eq!(outcome.mode, RestartMode::Forced);
        assert_eq!(script.forced.load(Ordering::SeqCst), 1);
        assert_eq!(script.drain_calls.load(Ordering::SeqCst), 0, "sin respuesta no se intenta drenar");
    }

    #[tokio::test(start_paused = true)]
    async fn un_servicio_sin_drain_v1_se_reinicia_por_la_fuerza() {
        let script = Script::new(Some("a"), false, true, Some("b"));
        let link = link_for(&script).await;
        assert_eq!(restart_service(&link, 5).await.unwrap().mode, RestartMode::Forced);
        assert_eq!(script.drain_calls.load(Ordering::SeqCst), 0);
    }

    #[tokio::test(start_paused = true)]
    async fn si_el_drenaje_falla_o_la_instancia_no_cambia_se_fuerza() {
        let rejected = Script::new(Some("a"), true, false, None);
        let link = link_for(&rejected).await;
        assert_eq!(restart_service(&link, 5).await.unwrap().mode, RestartMode::Forced);
        assert_eq!(rejected.forced.load(Ordering::SeqCst), 1);

        let stuck = Script::new(Some("a"), true, true, None);
        let link = link_for(&stuck).await;
        assert_eq!(restart_service(&link, 5).await.unwrap().mode, RestartMode::Forced, "tras el plazo, sigue siendo la misma instancia");
        assert_eq!(stuck.forced.load(Ordering::SeqCst), 1);
    }
}
