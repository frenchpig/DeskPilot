//! Qué acciones admite una misión o una tarea en su estado actual y por qué.
//!
//! Es la única fuente de estas reglas: el servicio las usa para validar y la TUI para mostrar
//! botones, atajos y explicaciones. No hace I/O; lo que solo sabe el servicio (procesos en
//! marcha) llega como parámetro.
use crate::missions::{Class, Mission, Stage, Task};

/// Acción que una persona (o un agente por MCP, si se permite) puede pedir.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Approve,
    Pause,
    Resume,
    Cancel,
    /// Replanificar la misión con un mensaje (`mission_message`).
    Message,
    /// Aceptar el informe de revisión y cerrar la misión (`mission_accept`).
    AcceptReview,
    /// Indicar al coordinador en revisión, sin replanificar (`mission_followup`).
    Followup,
    /// Reintentar la tarea en la misma sesión del agente.
    Retry,
    /// Reintentar con indicaciones escritas por la persona.
    RetryWith,
    /// Reintentar en una sesión nueva del agente (sin su contexto anterior).
    RetryFresh,
    /// Reintentar con otro proveedor o modelo.
    SwitchAgent,
    /// Dar la tarea por hecha con un resumen.
    Resolve,
    /// Saltar la tarea; sus dependientes continúan.
    Skip,
    /// Abrir la sesión del agente en una pestaña.
    Open,
}

/// Si una acción está disponible y, si no, por qué.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Availability {
    pub allowed: bool,
    pub why: &'static str,
}

impl Availability {
    const OK: Availability = Availability { allowed: true, why: "" };

    fn no(why: &'static str) -> Self {
        Availability { allowed: false, why }
    }

    /// Error con el motivo si no está disponible.
    pub fn check(self) -> crate::missions::Result<()> {
        if self.allowed { Ok(()) } else { Err(self.why.into()) }
    }
}

/// Acciones de tarea en el orden en que se ofrecen.
pub const TASK_ACTIONS: [Action; 7] = [
    Action::Retry,
    Action::RetryWith,
    Action::RetryFresh,
    Action::SwitchAgent,
    Action::Resolve,
    Action::Skip,
    Action::Open,
];

impl Action {
    /// Método RPC del servicio que la ejecuta, si tiene uno.
    pub fn method(self) -> Option<&'static str> {
        Some(match self {
            Action::Approve => "mission_approve",
            Action::Pause => "mission_pause",
            Action::Resume => "mission_resume",
            Action::Cancel => "mission_cancel",
            Action::Message => "mission_message",
            Action::AcceptReview => "mission_accept",
            Action::Followup => "mission_followup",
            Action::Retry | Action::RetryWith | Action::RetryFresh | Action::SwitchAgent => "mission_retry",
            Action::Resolve | Action::Skip => "mission_resolve",
            Action::Open => return None,
        })
    }

    /// Nombre corto para botones y menús.
    pub fn label(self) -> &'static str {
        match self {
            Action::Approve => "aprobar",
            Action::Pause => "pausar",
            Action::Resume => "reanudar",
            Action::Cancel => "cancelar misión",
            Action::Message => "replanificar",
            Action::AcceptReview => "aceptar y cerrar",
            Action::Followup => "indicar al coordinador",
            Action::Retry => "reintentar",
            Action::RetryWith => "reintentar con indicaciones",
            Action::RetryFresh => "reintentar en sesión nueva",
            Action::SwitchAgent => "cambiar agente y reintentar",
            Action::Resolve => "marcar como hecha",
            Action::Skip => "saltar tarea",
            Action::Open => "abrir sesión",
        }
    }

    /// Qué pasa al elegirla, en una línea.
    pub fn effect(self) -> &'static str {
        match self {
            Action::Approve => "empieza la ejecución del plan presentado",
            Action::Pause => "no se despachan nuevos encargos; los turnos en marcha terminan",
            Action::Resume => "vuelve a despachar encargos listos",
            Action::Cancel => "interrumpe a los agentes; los cambios hechos se conservan",
            Action::Message => "cancela lo pendiente y el coordinador replanifica con tu mensaje",
            Action::AcceptReview => "das el informe por bueno y la misión queda lista",
            Action::Followup => "el coordinador recibe tu indicación y sigue en revisión; no cancela pendientes",
            Action::Retry => "nuevo turno en la misma sesión; conserva cambios y contexto",
            Action::RetryWith => "nuevo turno con lo que escribas como indicación",
            Action::RetryFresh => "nuevo turno sin el contexto anterior del agente",
            Action::SwitchAgent => "nuevo turno con otro proveedor o modelo",
            Action::Resolve => "la das por terminada con tu resumen; sus dependientes arrancan",
            Action::Skip => "se omite; sus dependientes arrancan sin su resultado",
            Action::Open => "ves la conversación del agente en una pestaña",
        }
    }

    /// Etiqueta de la línea de entrada mientras se escribe el texto de la acción.
    pub fn input_label(self) -> Option<&'static str> {
        match self {
            Action::Followup => Some("indicación al coordinador (no replanifica)"),
            Action::Message => Some("replanificar (cancela pendientes)"),
            _ => None,
        }
    }
}

/// Revisión pausada con informe: la persona puede aceptar o indicar.
pub fn review_paused(m: &Mission) -> bool {
    m.stage == Stage::Reviewing
        && m.paused
        && m.report.as_ref().is_some_and(|r| !r.trim().is_empty())
        && !m.canceled
}

/// Tareas que `revise()` cancelaría (todas las que no están completadas).
pub fn replan_pending_count(m: &Mission) -> usize {
    m.tasks.iter().filter(|t| t.status.state != crate::missions::State::Completed).count()
}

/// Disponibilidad de una acción de misión.
///
/// @param m la misión.
/// @param busy si algún turno de la misión sigue en marcha.
/// @returns si se permite y el motivo si no.
pub fn mission_action(m: &Mission, action: Action, busy: bool) -> Availability {
    if m.canceled {
        return Availability::no("la misión está cancelada");
    }
    match action {
        Action::Approve if m.stage != Stage::Approval => Availability::no("la misión no espera aprobación"),
        Action::Approve if m.paused => Availability::no("reanuda la misión antes de aprobar"),
        Action::Pause if m.paused => Availability::no("ya está en pausa"),
        Action::Pause | Action::Cancel if m.stage == Stage::Done => Availability::no("la misión ya terminó"),
        Action::Resume if !m.paused => Availability::no("no está en pausa"),
        Action::Message if busy => Availability::no("pausa la misión y espera que terminen sus turnos"),
        Action::AcceptReview if m.stage != Stage::Reviewing => Availability::no("la misión no está en revisión"),
        Action::AcceptReview if !m.paused => Availability::no("la revisión no está en pausa"),
        Action::AcceptReview if !m.report.as_ref().is_some_and(|r| !r.trim().is_empty()) => {
            Availability::no("no hay informe que aceptar")
        }
        Action::AcceptReview if busy => Availability::no("espera que terminen sus turnos"),
        Action::Followup if m.stage != Stage::Reviewing => Availability::no("la misión no está en revisión"),
        Action::Approve
        | Action::Pause
        | Action::Resume
        | Action::Cancel
        | Action::Message
        | Action::AcceptReview
        | Action::Followup => Availability::OK,
        _ => Availability::no("no es una acción de misión"),
    }
}

/// Disponibilidad de una acción sobre una tarea.
///
/// @param m la misión de la tarea.
/// @param t la tarea.
/// @param active si su proceso sigue en marcha.
/// @returns si se permite y el motivo si no.
pub fn task_action(m: &Mission, t: &Task, action: Action, active: bool) -> Availability {
    if action == Action::Open {
        return match (active, &t.provider_session) {
            (true, _) => Availability::no("la tarea está en marcha; espera a que termine"),
            (false, None) => Availability::no("aún no hay sesión del agente"),
            (false, Some(_)) => Availability::OK,
        };
    }
    if !TASK_ACTIONS.contains(&action) {
        return Availability::no("no es una acción de tarea");
    }
    if m.canceled {
        return Availability::no("la misión está cancelada");
    }
    if active {
        return Availability::no("la tarea sigue en marcha");
    }
    if !matches!(t.status.state.class(), Class::NeedsHuman | Class::Failed) {
        return Availability::no("solo se reintentan o cierran tareas detenidas o fallidas");
    }
    if t.block.as_ref().is_some_and(|b| b.awaits_card()) {
        return Availability::no("responde primero la tarjeta pendiente");
    }
    if t.stage != m.stage {
        return Availability::no("la tarea es de una etapa anterior");
    }
    let manual = matches!(action, Action::Resolve | Action::Skip);
    if manual && (t.member_id == "coordinator" || t.stage != Stage::Executing) {
        return Availability::no("solo se cierran a mano tareas de ejecución de un miembro");
    }
    Availability::OK
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::missions::{BlockReason, State};

    fn executing() -> Mission {
        let mut m = crate::mission_flow::tests::planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        m
    }

    fn member_task(m: &mut Mission) -> &mut Task {
        m.tasks.iter_mut().find(|t| t.stage == Stage::Executing).unwrap()
    }

    #[test]
    fn matriz_de_acciones_de_tarea() {
        let mut m = executing();
        let t = member_task(&mut m).clone();
        assert!(!task_action(&m, &t, Action::Retry, false).allowed, "en cola no se reintenta");
        member_task(&mut m).block(BlockReason::EmptyOutput { stop_reason: None, last_tool: None }, State::InputRequired);
        let t = member_task(&mut m).clone();
        for action in TASK_ACTIONS {
            assert_eq!(task_action(&m, &t, action, false).allowed, action != Action::Open, "{action:?}");
        }
        assert!(!task_action(&m, &t, Action::Retry, true).allowed, "en marcha no");
        member_task(&mut m).block(BlockReason::Question, State::InputRequired);
        let t = member_task(&mut m).clone();
        assert_eq!(task_action(&m, &t, Action::Retry, false).why, "responde primero la tarjeta pendiente");
        m.canceled = true;
        assert!(!task_action(&m, &t, Action::Resolve, false).allowed);
    }

    #[test]
    fn coordinador_y_etapas_antiguas_no_se_cierran_a_mano() {
        let mut m = executing();
        let coordinator = m.tasks.iter_mut().find(|t| t.member_id == "coordinator").unwrap();
        coordinator.block(BlockReason::Incomplete, State::Failed);
        let t = coordinator.clone();
        let a = task_action(&m, &t, Action::Resolve, false);
        assert!(!a.allowed);
        assert_eq!(task_action(&m, &t, Action::Retry, false).why, "la tarea es de una etapa anterior");
        m.stage = t.stage.clone();
        assert!(task_action(&m, &t, Action::Retry, false).allowed);
        assert!(!task_action(&m, &t, Action::Skip, false).allowed);
    }

    #[test]
    fn acciones_de_mision_explican_el_motivo() {
        let mut m = crate::mission_flow::tests::planned();
        assert!(mission_action(&m, Action::Approve, false).allowed);
        m.paused = true;
        assert_eq!(mission_action(&m, Action::Approve, false).why, "reanuda la misión antes de aprobar");
        assert!(mission_action(&m, Action::Resume, false).allowed);
        assert!(!mission_action(&m, Action::Pause, false).allowed);
        assert!(!mission_action(&m, Action::Message, true).allowed);
        m.canceled = true;
        assert!(!mission_action(&m, Action::Resume, false).allowed);
        assert_eq!(Action::Skip.method(), Some("mission_resolve"));
        assert_eq!(Action::Open.method(), None);
        assert_eq!(Action::AcceptReview.method(), Some("mission_accept"));
        assert_eq!(Action::Followup.method(), Some("mission_followup"));
        assert_eq!(Action::Followup.input_label(), Some("indicación al coordinador (no replanifica)"));
        assert_eq!(Action::Message.input_label(), Some("replanificar (cancela pendientes)"));
    }

    #[test]
    fn accept_review_exige_revision_pausada_con_informe_y_sin_turnos() {
        let mut m = crate::mission_flow::tests::reviewing_incomplete();
        assert!(review_paused(&m));
        assert!(mission_action(&m, Action::AcceptReview, false).allowed);
        assert_eq!(mission_action(&m, Action::AcceptReview, true).why, "espera que terminen sus turnos");
        assert!(mission_action(&m, Action::Followup, true).allowed, "followup admite turnos de miembros");
        m.report = None;
        assert_eq!(mission_action(&m, Action::AcceptReview, false).why, "no hay informe que aceptar");
        assert!(mission_action(&m, Action::Followup, false).allowed);
        m.report = Some("falta comprobar contrato".into());
        m.paused = false;
        assert_eq!(mission_action(&m, Action::AcceptReview, false).why, "la revisión no está en pausa");
        m.stage = Stage::Executing;
        assert_eq!(mission_action(&m, Action::AcceptReview, false).why, "la misión no está en revisión");
        assert_eq!(mission_action(&m, Action::Followup, false).why, "la misión no está en revisión");
    }
}
