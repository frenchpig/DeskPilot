//! Estado del reinicio gracioso del servicio (`drain_v1`) tal como lo ve la UI.
//!
//! El servicio anuncia en `status` los campos `draining` y `drain_busy`; al terminar el drenaje se cierra y
//! el supervisor reconecta solo. Al arrancar anuncia además `start_cause` (cómo terminó la instancia anterior)
//! e `interrupted_on_start` (sesiones que quedaron cortadas). `ServiceWatch` resume esa secuencia en fases
//! (`ServicePhase`) a partir de observaciones puntuales, sin relojes propios: el llamador pasa `now`.

use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::time::Instant;
use ts_rs::TS;

/// Característica del servicio que habilita el drenaje; sin ella no hay nada que mostrar.
pub const FEATURE_DRAIN: &str = "drain_v1";

/// Fase del reinicio del servicio.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
pub enum ServicePhase {
    /// Sin reinicio en curso.
    #[default]
    Normal,
    /// El servicio espera a que terminen los turnos activos antes de reiniciarse.
    Draining,
    /// El enlace cayó tras el drenaje: el servicio se está relanzando y el cliente reconecta.
    Restarting,
    /// El servicio volvió tras un reinicio ordenado; las sesiones vivas se reanudan solas.
    Updated,
    /// El servicio volvió tras una caída: nada se reanuda solo y las sesiones que estaban vivas quedaron interrumpidas.
    Recovered,
}

/// Salud del servicio según `status.health`; todo en `false` es un servicio sano (o uno antiguo que no la informa).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
pub struct ServiceHealth {
    /// Arrancó en modo seguro: sin restaurar paneles ni reanudar sesiones.
    pub safe_mode: bool,
    /// Modo degradado: el vigilante recorta trabajo (persistencia más lenta, resyncs rechazados).
    pub degraded: bool,
    /// Un tick o el guardado de las sesiones lleva fallando varias veces seguidas.
    pub persistent_failure: bool,
}

impl ServiceHealth {
    /// Lee el bloque `health` de `status`; sin él (servicio antiguo) todo queda en `false`.
    pub fn from_status(status: &serde_json::Value) -> Self {
        let health = &status["health"];
        Self {
            safe_mode: health["safe_mode"] == true,
            degraded: health["degraded"] == true,
            persistent_failure: health["persistent_failure"] == true,
        }
    }

    /// `true` si hay algo que avisar.
    pub fn is_unhealthy(&self) -> bool {
        self.safe_mode || self.degraded || self.persistent_failure
    }
}

/// Mensaje hacia la UI con la fase vigente.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
pub struct ServiceNotice {
    pub phase: ServicePhase,
    /// Turnos que faltan por terminar (solo en `Draining`).
    pub busy: Option<u32>,
    /// Sesiones que quedaron interrumpidas por la caída, si el servicio lo informa (solo en `Recovered`).
    pub interrupted: Option<u32>,
}

impl ServiceNotice {
    fn in_phase(phase: ServicePhase) -> Self {
        Self { phase, busy: None, interrupted: None }
    }
}

/// Cómo terminó la instancia anterior del servicio (`start_cause` de `status`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartCause {
    /// Reinicio ordenado: el servicio guardó el plan para reanudar las sesiones.
    GracefulRestart,
    /// La instancia anterior murió sin avisar: no se reanuda nada.
    AfterCrash,
    /// Arranque limpio, sin instancia anterior de la que recuperar nada.
    Fresh,
}

impl StartCause {
    /// Interpreta el valor de `status`; los desconocidos se tratan como ausentes (servicio más nuevo o antiguo).
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "graceful_restart" => Some(Self::GracefulRestart),
            "after_crash" => Some(Self::AfterCrash),
            "fresh" => Some(Self::Fresh),
            _ => None,
        }
    }
}

/// Lo que el vigía observó del servicio en un sondeo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Observation {
    /// Respuesta de `status` de un servicio con `drain_v1`. `start_cause` e `interrupted` faltan con un servicio antiguo.
    Status { instance: String, draining: bool, busy: u32, start_cause: Option<StartCause>, interrupted: Option<u32> },
    /// El enlace está caído o el servicio no respondió.
    Down,
    /// Conectado a un servicio sin `drain_v1`: no puede drenar ni se puede seguir su instancia.
    NoDrain,
}

/// Máquina de fases del reinicio.
#[derive(Debug, Default)]
pub struct ServiceWatch {
    instance: Option<String>,
    notice: ServiceNotice,
    updated_at: Option<Instant>,
}

impl ServiceWatch {
    /// Incorpora una observación.
    ///
    /// @param ttl cuánto se mantiene `Updated` antes de volver a `Normal`.
    /// @returns el nuevo aviso si cambió respecto al anterior.
    pub fn observe(&mut self, observation: Observation, now: Instant, ttl: Duration) -> Option<ServiceNotice> {
        let before = self.notice;
        match observation {
            Observation::Status { instance, draining, busy, start_cause, interrupted } => {
                self.on_status(instance, draining, busy, (start_cause, interrupted), now);
            }
            Observation::Down => {
                if self.notice.phase == ServicePhase::Draining {
                    self.notice = ServiceNotice::in_phase(ServicePhase::Restarting);
                }
            }
            Observation::NoDrain => {
                self.instance = None;
                if matches!(self.notice.phase, ServicePhase::Draining | ServicePhase::Restarting) {
                    self.set_updated(now);
                }
            }
        }
        let expiring = matches!(self.notice.phase, ServicePhase::Updated | ServicePhase::Recovered);
        if expiring && self.updated_at.is_some_and(|at| now.duration_since(at) >= ttl) {
            self.notice = ServiceNotice::default();
            self.updated_at = None;
        }
        (self.notice != before).then_some(self.notice)
    }

    /// Una respuesta de `status`. Con otra instancia, solo `graceful_restart` (o un servicio antiguo que acabamos de ver
    /// drenar) promete reanudar sesiones; tras `after_crash` se avisa de las que quedaron interrumpidas.
    fn on_status(&mut self, instance: String, draining: bool, busy: u32, start: (Option<StartCause>, Option<u32>), now: Instant) {
        let changed = self.instance.as_ref().is_some_and(|known| *known != instance);
        let was_restarting = matches!(self.notice.phase, ServicePhase::Draining | ServicePhase::Restarting);
        self.instance = Some(instance);
        if draining {
            self.notice = ServiceNotice { phase: ServicePhase::Draining, busy: Some(busy), interrupted: None };
        } else if changed {
            self.on_new_instance(start, was_restarting, now);
        } else if was_restarting {
            self.notice = ServiceNotice::default();
        }
    }

    fn on_new_instance(&mut self, (cause, interrupted): (Option<StartCause>, Option<u32>), was_restarting: bool, now: Instant) {
        match cause {
            Some(StartCause::GracefulRestart) => self.set_updated(now),
            Some(StartCause::AfterCrash) => {
                self.notice = ServiceNotice { phase: ServicePhase::Recovered, busy: None, interrupted };
                self.updated_at = Some(now);
            }
            Some(StartCause::Fresh) => self.notice = ServiceNotice::default(),
            None if was_restarting => self.set_updated(now),
            None => self.notice = ServiceNotice::default(),
        }
    }

    fn set_updated(&mut self, now: Instant) {
        self.notice = ServiceNotice::in_phase(ServicePhase::Updated);
        self.updated_at = Some(now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TTL: Duration = Duration::from_secs(8);

    fn status(instance: &str, draining: bool, busy: u32) -> Observation {
        Observation::Status { instance: instance.into(), draining, busy, start_cause: None, interrupted: None }
    }

    fn started(instance: &str, cause: StartCause, interrupted: Option<u32>) -> Observation {
        Observation::Status { instance: instance.into(), draining: false, busy: 0, start_cause: Some(cause), interrupted }
    }

    fn phase(notice: Option<ServiceNotice>) -> Option<ServicePhase> {
        notice.map(|n| n.phase)
    }

    #[test]
    fn un_servicio_en_reposo_no_emite_nada() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        assert_eq!(watch.observe(status("a", false, 0), now, TTL), None);
        assert_eq!(watch.observe(status("a", false, 0), now, TTL), None);
        assert_eq!(watch.observe(Observation::Down, now, TTL), None, "una caída sin drenaje no es un reinicio gracioso");
    }

    #[test]
    fn el_drenaje_sigue_los_turnos_pendientes_y_el_reinicio_termina_en_actualizado() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", false, 0), now, TTL);
        assert_eq!(watch.observe(status("a", true, 3), now, TTL), Some(ServiceNotice { phase: ServicePhase::Draining, busy: Some(3), interrupted: None }));
        assert_eq!(watch.observe(status("a", true, 3), now, TTL), None, "sin cambios no repite");
        assert_eq!(watch.observe(status("a", true, 1), now, TTL).and_then(|n| n.busy), Some(1));
        assert_eq!(phase(watch.observe(Observation::Down, now, TTL)), Some(ServicePhase::Restarting));
        assert_eq!(watch.observe(Observation::Down, now, TTL), None);
        assert_eq!(phase(watch.observe(status("b", false, 0), now, TTL)), Some(ServicePhase::Updated));
        assert_eq!(watch.observe(status("b", false, 0), now + Duration::from_secs(7), TTL), None);
        assert_eq!(phase(watch.observe(status("b", false, 0), now + TTL, TTL)), Some(ServicePhase::Normal));
    }

    #[test]
    fn un_reinicio_gracioso_anunciado_por_el_servicio_avisa_de_la_reanudacion_sin_haber_visto_el_drenaje() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", false, 0), now, TTL);
        assert_eq!(phase(watch.observe(started("b", StartCause::GracefulRestart, Some(0)), now, TTL)), Some(ServicePhase::Updated));
    }

    #[test]
    fn tras_una_caida_no_se_promete_reanudar_y_se_cuentan_las_sesiones_interrumpidas() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", false, 0), now, TTL);
        let notice = watch.observe(started("b", StartCause::AfterCrash, Some(3)), now, TTL).expect("avisa de la caída");
        assert_eq!(notice, ServiceNotice { phase: ServicePhase::Recovered, busy: None, interrupted: Some(3) });
        assert_eq!(watch.observe(started("b", StartCause::AfterCrash, Some(3)), now + Duration::from_secs(7), TTL), None);
        assert_eq!(phase(watch.observe(started("b", StartCause::AfterCrash, Some(3)), now + TTL, TTL)), Some(ServicePhase::Normal));
    }

    #[test]
    fn una_caida_durante_el_drenaje_sigue_siendo_una_caida() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", true, 1), now, TTL);
        watch.observe(Observation::Down, now, TTL);
        assert_eq!(phase(watch.observe(started("b", StartCause::AfterCrash, None), now, TTL)), Some(ServicePhase::Recovered));
    }

    #[test]
    fn un_cambio_de_instancia_de_un_servicio_antiguo_sin_drenaje_visto_no_avisa() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", false, 0), now, TTL);
        assert_eq!(watch.observe(status("b", false, 0), now, TTL), None, "sin start_cause ni drenaje no se puede afirmar que se reanude");
    }

    #[test]
    fn un_arranque_limpio_no_avisa() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", false, 0), now, TTL);
        assert_eq!(watch.observe(started("b", StartCause::Fresh, Some(0)), now, TTL), None);
    }

    #[test]
    fn start_cause_desconocido_se_trata_como_ausente() {
        assert_eq!(StartCause::parse("after_crash"), Some(StartCause::AfterCrash));
        assert_eq!(StartCause::parse("otra_cosa"), None);
    }

    #[test]
    fn el_drenaje_visto_tras_recargar_la_ui_y_cancelado_vuelve_a_normal() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        assert_eq!(phase(watch.observe(status("a", true, 2), now, TTL)), Some(ServicePhase::Draining));
        assert_eq!(phase(watch.observe(status("a", false, 0), now, TTL)), Some(ServicePhase::Normal));
    }

    #[test]
    fn la_misma_instancia_tras_una_caida_durante_el_drenaje_no_cuenta_como_actualizacion() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", true, 1), now, TTL);
        watch.observe(Observation::Down, now, TTL);
        assert_eq!(phase(watch.observe(status("a", false, 0), now, TTL)), Some(ServicePhase::Normal));
    }

    #[test]
    fn un_servicio_sin_drain_no_muestra_nada_salvo_cerrar_un_reinicio_en_curso() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        assert_eq!(watch.observe(Observation::NoDrain, now, TTL), None);
        watch.observe(status("a", true, 1), now, TTL);
        watch.observe(Observation::Down, now, TTL);
        assert_eq!(phase(watch.observe(Observation::NoDrain, now, TTL)), Some(ServicePhase::Updated));
    }

    #[test]
    fn la_salud_se_lee_de_status_y_un_servicio_antiguo_cuenta_como_sano() {
        let status = serde_json::json!({"health": {"safe_mode": true, "degraded": false, "persistent_failure": true}});
        let health = ServiceHealth::from_status(&status);
        assert_eq!(health, ServiceHealth { safe_mode: true, degraded: false, persistent_failure: true });
        assert!(health.is_unhealthy());
        let old = ServiceHealth::from_status(&serde_json::json!({"pid": 1}));
        assert_eq!(old, ServiceHealth::default());
        assert!(!old.is_unhealthy());
    }
}
