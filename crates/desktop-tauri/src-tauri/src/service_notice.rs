//! Estado del reinicio gracioso del servicio (`drain_v1`) tal como lo ve la UI.
//!
//! El servicio anuncia en `status` los campos `draining` y `drain_busy`; al terminar el drenaje se cierra y
//! el supervisor reconecta solo. `ServiceWatch` resume esa secuencia en cuatro fases (`ServicePhase`) a partir
//! de observaciones puntuales, sin relojes propios: el llamador pasa `now`.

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
    /// El servicio volvió con otra instancia; las sesiones vivas se reanudan solas.
    Updated,
}

/// Mensaje hacia la UI con la fase vigente.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize, TS)]
pub struct ServiceNotice {
    pub phase: ServicePhase,
    /// Turnos que faltan por terminar (solo en `Draining`).
    pub busy: Option<u32>,
}

/// Lo que el vigía observó del servicio en un sondeo.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Observation {
    /// Respuesta de `status` de un servicio con `drain_v1`.
    Status { instance: String, draining: bool, busy: u32 },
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
            Observation::Status { instance, draining, busy } => self.on_status(instance, draining, busy, now),
            Observation::Down => {
                if self.notice.phase == ServicePhase::Draining {
                    self.notice = ServiceNotice { phase: ServicePhase::Restarting, busy: None };
                }
            }
            Observation::NoDrain => {
                self.instance = None;
                if matches!(self.notice.phase, ServicePhase::Draining | ServicePhase::Restarting) {
                    self.set_updated(now);
                }
            }
        }
        if self.notice.phase == ServicePhase::Updated && self.updated_at.is_some_and(|at| now.duration_since(at) >= ttl) {
            self.notice = ServiceNotice::default();
            self.updated_at = None;
        }
        (self.notice != before).then_some(self.notice)
    }

    fn on_status(&mut self, instance: String, draining: bool, busy: u32, now: Instant) {
        let changed = self.instance.as_ref().is_some_and(|known| *known != instance);
        self.instance = Some(instance);
        if draining {
            self.notice = ServiceNotice { phase: ServicePhase::Draining, busy: Some(busy) };
        } else if changed {
            self.set_updated(now);
        } else if matches!(self.notice.phase, ServicePhase::Draining | ServicePhase::Restarting) {
            self.notice = ServiceNotice::default();
        }
    }

    fn set_updated(&mut self, now: Instant) {
        self.notice = ServiceNotice { phase: ServicePhase::Updated, busy: None };
        self.updated_at = Some(now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TTL: Duration = Duration::from_secs(8);

    fn status(instance: &str, draining: bool, busy: u32) -> Observation {
        Observation::Status { instance: instance.into(), draining, busy }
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
        assert_eq!(watch.observe(status("a", true, 3), now, TTL), Some(ServiceNotice { phase: ServicePhase::Draining, busy: Some(3) }));
        assert_eq!(watch.observe(status("a", true, 3), now, TTL), None, "sin cambios no repite");
        assert_eq!(watch.observe(status("a", true, 1), now, TTL).and_then(|n| n.busy), Some(1));
        assert_eq!(phase(watch.observe(Observation::Down, now, TTL)), Some(ServicePhase::Restarting));
        assert_eq!(watch.observe(Observation::Down, now, TTL), None);
        assert_eq!(phase(watch.observe(status("b", false, 0), now, TTL)), Some(ServicePhase::Updated));
        assert_eq!(watch.observe(status("b", false, 0), now + Duration::from_secs(7), TTL), None);
        assert_eq!(phase(watch.observe(status("b", false, 0), now + TTL, TTL)), Some(ServicePhase::Normal));
    }

    #[test]
    fn un_cambio_de_instancia_sin_drenaje_tambien_avisa() {
        let (mut watch, now) = (ServiceWatch::default(), Instant::now());
        watch.observe(status("a", false, 0), now, TTL);
        assert_eq!(phase(watch.observe(status("b", false, 0), now, TTL)), Some(ServicePhase::Updated));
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
}
