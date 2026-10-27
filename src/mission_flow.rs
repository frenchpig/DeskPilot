//! Protocolo de planificación y revisión: el modelo propone, el servicio valida y ejecuta.
use crate::missions::*;
use serde::Deserialize;
use serde_json::json;

pub const COORDINATOR_SKILL: &str = include_str!("../skills/team-coordinator/SKILL.md");

/// Extrae una respuesta JSON completa; tolera una única cerca Markdown, no texto ambiguo.
pub fn parse_json<T: serde::de::DeserializeOwned>(text: &str) -> Result<T> {
    let text = text.trim();
    let text = if text.starts_with("```") {
        let (_, rest) = text.split_once('\n').ok_or("respuesta JSON incompleta")?;
        rest.trim_end()
            .strip_suffix("```")
            .ok_or("respuesta JSON incompleta")?
            .trim()
    } else {
        text
    };
    serde_json::from_str(text).map_err(|e| format!("respuesta estructurada inválida: {e}"))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Route {
    assignments: Vec<Assignment>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Assignment {
    member_id: String,
    instruction: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Plan {
    plan: String,
    tasks: Vec<PlannedTask>,
    revisions: Vec<Assignment>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PlannedTask {
    id: String,
    member_id: String,
    instruction: String,
    dependencies: Vec<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Review {
    complete: bool,
    report: String,
}

/// Crea una misión con un coordinador separado y una primera tarea de reparto de planificación.
pub fn create(team: Team, coordinator: Agent, objective: String) -> Result<Mission> {
    coordinator.validate()?;
    if objective.trim().is_empty() {
        return Err("objetivo vacío".into());
    }
    let instruction = routing_prompt(&team, &objective);
    Ok(Mission {
        id: id()?,
        team,
        coordinator,
        objective,
        stage: Stage::Routing,
        paused: false,
        canceled: false,
        version: 0,
        fingerprint: String::new(),
        plan: String::new(),
        approval: None,
        tasks: vec![Task::new(
            "coordinator",
            Stage::Routing,
            instruction,
            vec![],
        )?],
        messages: vec![],
        report: None,
        created_at: crate::store::now_secs(),
        events: vec![],
        next_seq: 0,
        stage_log: vec![],
        revision: 0,
        updated_at: 0,
    })
}

/// Construye el encargo inicial a partir del equipo validado y el objetivo; no concede permisos.
fn routing_prompt(team: &Team, objective: &str) -> String {
    format!(
        "{COORDINATOR_SKILL}\nEquipo: {}\nObjetivo: {objective}\nETAPA: repartir investigación, NO ejecución. Devuelve SOLO JSON {{\"assignments\":[{{\"member_id\":\"id existente\",\"instruction\":\"encargo específico con objetivo, interfaces y criterios\"}}]}}. Incluye únicamente miembros afectados; cada uno entrega plan sin editar. No lances agentes externos: el servicio entrega los encargos.",
        json!(team)
    )
}

/// La etapa actual terminó y la misión puede avanzar: no está en pausa, cancelada ni esperando
/// a la persona, y todas sus tareas de la etapa están satisfechas.
pub fn stage_complete(mission: &Mission) -> bool {
    if mission.paused || mission.canceled || matches!(mission.stage, Stage::Approval | Stage::Done) {
        return false;
    }
    let mut tasks = mission.tasks.iter().filter(|t| t.stage == mission.stage).peekable();
    tasks.peek().is_some() && tasks.all(Task::satisfied)
}

/// Avanza solo tras resultados completos de la etapa. Una salida inválida exige intervención.
///
/// @returns `true` si la misión cambió.
/// @throws si la respuesta del coordinador no se puede interpretar o el plan es inválido.
pub fn advance(mission: &mut Mission) -> Result<bool> {
    if !stage_complete(mission) {
        return Ok(false);
    }
    let tasks: Vec<_> = mission
        .tasks
        .iter()
        .filter(|t| t.stage == mission.stage)
        .collect();
    let output = tasks.last().ok_or("etapa sin resultado")?.output();
    match mission.stage {
        Stage::Routing => {
            let route: Route = parse_json(&output)?;
            assignments(mission, route.assignments)?;
            mission.stage = Stage::Planning;
        }
        Stage::Planning => {
            let latest: std::collections::BTreeMap<_, _> = mission
                .tasks
                .iter()
                .filter(|t| t.stage == Stage::Planning)
                .map(|t| (&t.member_id, t))
                .collect();
            let plans = latest.values()
                .map(|t| json!({"member_id":t.member_id,"artifact":t.artifacts.last(),"state":t.status}))
                .collect::<Vec<_>>();
            let instruction = format!(
                "{COORDINATOR_SKILL}\nObjetivo: {}\nEquipo: {}\nPlanes: {}\nAlinea contratos, orden, responsable de integrar cada proyecto y pruebas. Devuelve SOLO JSON {{\"plan\":\"plan conjunto para aprobación humana\",\"tasks\":[{{\"id\":\"identificador local único\",\"member_id\":\"id existente\",\"instruction\":\"implementación y pruebas acotadas\",\"dependencies\":[]}}],\"revisions\":[]}}. Si hay contradicciones usa tasks=[] y revisions=[{{\"member_id\":\"id\",\"instruction\":\"corrección concreta del plan\"}}]. No apruebes ni ejecutes. No omitas participantes afectados.",
                mission.objective,
                json!(mission.team),
                json!(plans)
            );
            mission.tasks.push(Task::new(
                "coordinator",
                Stage::Consolidating,
                instruction,
                vec![],
            )?);
            mission.stage = Stage::Consolidating;
        }
        Stage::Consolidating => consolidate(mission, &output)?,
        Stage::Executing => {
            let results = mission
                .tasks
                .iter()
                .filter(|t| t.stage == Stage::Executing)
                .map(|t| match &t.resolution {
                    Some(r) => json!({"member_id":t.member_id,"artifact":t.artifacts.last(),"resolved_manually":r}),
                    None => json!({"member_id":t.member_id,"artifact":t.artifacts.last()}),
                })
                .collect::<Vec<_>>();
            let instruction = format!(
                "{COORDINATOR_SKILL}\nPlan aprobado: {}\nResultados: {}\nVerifica evidencias de pruebas y contratos entre sistemas. Las tareas con resolved_manually las cerró una persona sin que el agente terminara (completed con su resumen, skipped sin resultado): señálalas en el informe y no las des por verificadas sin evidencia. No declares completo si faltan comprobaciones. Devuelve SOLO JSON {{\"complete\":true/false,\"report\":\"informe conjunto: cambios, pruebas, evidencias y bloqueos\"}}. No edites: si hace falta trabajo adicional marca complete=false.",
                mission.plan,
                json!(results)
            );
            mission.tasks.push(Task::new(
                "coordinator",
                Stage::Reviewing,
                instruction,
                vec![],
            )?);
            mission.stage = Stage::Reviewing;
        }
        Stage::Reviewing => {
            let review: Review = parse_json(&output)?;
            if review.report.trim().is_empty() {
                return Err("informe final vacío".into());
            }
            mission.report = Some(review.report);
            if review.complete {
                mission.stage = Stage::Done;
            } else {
                mission.paused = true;
            }
        }
        Stage::Approval | Stage::Done => return Ok(false),
    }
    Ok(true)
}

/// Añade planes locales; devuelve error ante miembros desconocidos o encargos ambiguos.
fn assignments(mission: &mut Mission, assignments: Vec<Assignment>) -> Result<()> {
    if assignments.is_empty() {
        return Err("reparto sin encargos".into());
    }
    let mut members = std::collections::BTreeSet::new();
    let mut tasks = Vec::new();
    for assignment in assignments {
        mission.member(&assignment.member_id)?;
        if assignment.instruction.trim().is_empty() || !members.insert(assignment.member_id.clone())
        {
            return Err("encargo vacío o miembro duplicado".into());
        }
        let instruction = format!(
            "Investiga SOLO tu proyecto. No edites ni ejecutes cambios. Entrega un plan concreto con archivos afectados, contratos con otros sistemas, dependencias, pruebas y dudas. Encargo: {}",
            assignment.instruction
        );
        tasks.push(Task::new(
            &assignment.member_id,
            Stage::Planning,
            instruction,
            vec![],
        )?);
    }
    mission.tasks.extend(tasks);
    Ok(())
}

/// Valida la propuesta del coordinador y publica una revisión aprobable o nuevos pedidos de planificación.
fn consolidate(mission: &mut Mission, output: &str) -> Result<()> {
    let plan: Plan = parse_json(output)?;
    if !plan.revisions.is_empty() {
        if !plan.tasks.is_empty() {
            return Err("no mezcles revisiones con tareas de ejecución".into());
        }
        assignments(mission, plan.revisions)?;
        mission.stage = Stage::Planning;
        return Ok(());
    }
    if plan.plan.trim().is_empty() || plan.tasks.is_empty() {
        return Err("plan sin contenido o tareas".into());
    }
    let mut tasks = Vec::new();
    let mut mapping = std::collections::BTreeMap::new();
    for proposed in &plan.tasks {
        mission.member(&proposed.member_id)?;
        if proposed.id.trim().is_empty()
            || proposed.instruction.trim().is_empty()
            || mapping.insert(proposed.id.clone(), id()?).is_some()
        {
            return Err("tarea inválida o id repetido".into());
        }
        if !mission.tasks.iter().any(|t| {
            t.stage == Stage::Planning
                && t.member_id == proposed.member_id
                && t.status.state == State::Completed
        }) {
            return Err("miembro sin plan previo".into());
        }
    }
    for proposed in plan.tasks {
        let deps = proposed
            .dependencies
            .iter()
            .map(|d| {
                mapping
                    .get(d)
                    .cloned()
                    .ok_or("dependencia desconocida".to_string())
            })
            .collect::<Result<Vec<_>>>()?;
        let mut task = Task::new(
            &proposed.member_id,
            Stage::Executing,
            proposed.instruction,
            deps,
        )?;
        task.id = mapping[&proposed.id].clone();
        tasks.push(task);
    }
    validate_dependencies(&tasks)?;
    mission.tasks.extend(tasks);
    mission.plan = plan.plan;
    mission.version += 1;
    mission.fingerprint = mission.plan_fingerprint()?;
    mission.approval = None;
    mission.stage = Stage::Approval;
    Ok(())
}

/// Acepta el informe de revisión y cierra la misión. No toca sesiones ni tareas completadas.
///
/// @throws si no hay informe que aceptar (la disponibilidad se valida antes con `mission_actions`).
pub fn accept_review(mission: &mut Mission) -> Result<()> {
    let report = mission
        .report
        .as_deref()
        .map(str::trim)
        .filter(|r| !r.is_empty())
        .ok_or("no hay informe que aceptar")?;
    let clipped = clip(report, 160);
    mission.stage = Stage::Done;
    mission.log(None, EventKind::AcceptedManually { report: clipped }, crate::store::now_secs());
    Ok(())
}

/// Encarga al coordinador una nueva revisión con la indicación de la persona.
///
/// No cancela tareas, no cambia `objective`, `plan`, `approval` ni `provider_session`.
/// Despausa para que el nuevo encargo salga.
///
/// @param text indicación no vacía.
/// @throws si el texto está vacío.
pub fn followup(mission: &mut Mission, text: &str) -> Result<()> {
    let text = text.trim();
    if text.is_empty() {
        return Err("indicación vacía".into());
    }
    let report = mission.report.as_deref().filter(|r| !r.trim().is_empty()).unwrap_or("(aún no hay)");
    let pending: Vec<&str> = mission
        .current_tasks()
        .filter(|t| !t.satisfied())
        .map(|t| t.instruction.as_str())
        .collect();
    let hold = if pending.is_empty() {
        String::new()
    } else {
        format!(
            "Hay tareas de la ronda vigente sin satisfacer ({}). No declares complete:true todavía.\n",
            pending.len()
        )
    };
    let instruction = format!(
        "{COORDINATOR_SKILL}\nObjetivo: {}\nPlan aprobado: {}\nInforme vigente: {report}\nIndicación de la persona: {text}\n{hold}Verifica evidencias de pruebas y contratos entre sistemas. Devuelve SOLO JSON {{\"complete\":true/false,\"report\":\"informe conjunto: cambios, pruebas, evidencias y bloqueos\"}}. No edites: si hace falta trabajo adicional marca complete=false.",
        mission.objective,
        mission.plan
    );
    mission.tasks.push(Task::new("coordinator", Stage::Reviewing, instruction, vec![])?);
    mission.paused = false;
    mission.log(
        None,
        EventKind::Note { text: format!("indicación al coordinador: {}", clip(text, 160)) },
        crate::store::now_secs(),
    );
    Ok(())
}

/// Replanifica conservando el historial de tareas; invalida aprobación y encargos pendientes.
pub fn revise(mission: &mut Mission, text: &str) -> Result<()> {
    if text.trim().is_empty() || mission.canceled {
        return Err("mensaje vacío o misión cancelada".into());
    }
    for task in &mut mission.tasks {
        if task.status.state != State::Completed {
            task.status.state = State::Canceled;
        }
    }
    mission.messages.push(Message {
        role: "user".into(),
        parts: vec![Part::Text { text: text.into() }],
    });
    mission.objective = format!("{}\n\nRevisión del usuario: {text}", mission.objective);
    let instruction = routing_prompt(&mission.team, &mission.objective);
    // Las etapas antiguas conservan su resultado pero no participan en la nueva ronda.
    for task in &mut mission.tasks {
        task.stage = Stage::Done;
    }
    mission.tasks.push(Task::new(
        "coordinator",
        Stage::Routing,
        instruction,
        vec![],
    )?);
    mission.stage = Stage::Routing;
    mission.approval = None;
    mission.paused = false;
    mission.report = None;
    Ok(())
}

/// Opciones de un reintento pedido por una persona o por MCP.
#[derive(Default)]
pub struct RetryOpts {
    /// Indicaciones adicionales para el agente.
    pub text: Option<String>,
    /// Empezar sin la sesión anterior del agente.
    pub fresh: bool,
    /// Sustituir proveedor o modelo del miembro (o del coordinador).
    pub agent: Option<Agent>,
}

/// Vuelve a encolar una tarea detenida. No reanuda una misión en pausa: eso es una acción aparte.
///
/// La disponibilidad (estado, etapa, proceso activo) se valida antes con `mission_actions`.
/// @param tid tarea a reintentar.
/// @param opts indicaciones, sesión nueva o agente sustituto.
/// @throws si la tarea no existe o el agente es inválido.
pub fn retry_task(mission: &mut Mission, tid: &str, opts: RetryOpts) -> Result<()> {
    let member = mission.tasks.iter().find(|t| t.id == tid).ok_or("tarea desconocida")?.member_id.clone();
    let fresh = opts.fresh || opts.agent.is_some();
    if let Some(agent) = opts.agent {
        agent.validate()?;
        if member == "coordinator" {
            mission.coordinator = agent;
        } else {
            mission.team.members.iter_mut().find(|m| m.id == member).ok_or("miembro desconocido")?.agent = agent;
        }
    }
    if fresh {
        // `start` retoma la sesión de tareas anteriores del miembro: hay que olvidarlas todas.
        for prior in mission.tasks.iter_mut().filter(|t| t.member_id == member) {
            prior.provider_session = None;
        }
    }
    let mut text = "Reintento explícito tras conciliar efectos del intento anterior. Revisa el estado actual de la carpeta antes de actuar.".to_string();
    if let Some(extra) = opts.text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        text.push_str(&format!("\nIndicaciones de la persona: {extra}"));
    }
    let note = match (fresh, opts.text.is_some()) {
        (true, _) => "reintento en sesión nueva",
        (false, true) => "reintento con indicaciones",
        (false, false) => "reintento",
    };
    let task = mission.tasks.iter_mut().find(|t| t.id == tid).ok_or("tarea desconocida")?;
    task.messages.push(Message { role: "user".into(), parts: vec![Part::Text { text }] });
    task.unblock(State::Submitted);
    mission.log(Some(tid), EventKind::Note { text: note.into() }, crate::store::now_secs());
    Ok(())
}

/// Cierra a mano una tarea detenida: hecha con un resumen o saltada. Queda registrado para la revisión.
///
/// @param outcome completada o saltada.
/// @param summary qué comprobó la persona; obligatorio.
/// @throws si falta el resumen o la tarea no existe.
pub fn resolve_task(mission: &mut Mission, tid: &str, outcome: Outcome, summary: &str) -> Result<()> {
    let summary = summary.trim();
    if summary.is_empty() {
        return Err("escribe un resumen de lo que comprobaste".into());
    }
    let at = crate::store::now_secs();
    let task = mission.tasks.iter_mut().find(|t| t.id == tid).ok_or("tarea desconocida")?;
    match outcome {
        Outcome::Completed => {
            task.artifacts.push(Artifact { id: id()?, name: "resumen-manual".into(), parts: vec![Part::Text { text: summary.into() }] });
            task.unblock(State::Completed);
        }
        Outcome::Skipped => task.unblock(State::Canceled),
    }
    task.resolution = Some(Resolution { outcome, summary: summary.into(), at });
    mission.log(Some(tid), EventKind::Resolved { outcome, summary: clip(summary, 160) }, at);
    Ok(())
}

/// Cancela la misión y sus encargos pendientes; los cambios hechos en las carpetas se conservan.
pub fn cancel(mission: &mut Mission) {
    mission.canceled = true;
    mission.approval = None;
    for t in mission.tasks.iter_mut().filter(|t| t.status.state != State::Completed) {
        t.status.state = State::Canceled;
    }
}

/// Coordinador cuya respuesta de la etapa actual no se pudo interpretar: se detiene para reintentarla.
///
/// Evita el bucle de pausar y reanudar sobre la misma salida inválida.
/// @returns `false` si la etapa no la decide el coordinador (la misión debe pausarse).
pub fn block_invalid_reply(mission: &mut Mission, error: &str) -> bool {
    if !matches!(mission.stage, Stage::Routing | Stage::Consolidating | Stage::Reviewing) {
        return false;
    }
    let stage = mission.stage.clone();
    let Some(task) = mission.tasks.iter_mut().rev().find(|t| t.stage == stage && t.member_id == "coordinator") else {
        return false;
    };
    task.block(BlockReason::ReviewInvalid { error: error.into() }, State::InputRequired);
    true
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    pub fn fixture() -> Mission {
        let team = Team {
            id: "team".into(),
            name: "Equipo".into(),
            members: ["a", "b"]
                .iter()
                .map(|id| Member {
                    id: id.to_string(),
                    label: id.to_string(),
                    path: "/tmp".into(),
                    agent: Agent {
                        backend: "claude".into(),
                        model: "test".into(),
                    },
                })
                .collect(),
        };
        create(
            team,
            Agent {
                backend: "codex".into(),
                model: "test".into(),
            },
            "integrar sistemas".into(),
        )
        .unwrap()
    }
    fn finish(task: &mut Task, output: &str) {
        task.status.state = State::Completed;
        task.artifacts.push(Artifact {
            id: id().unwrap(),
            name: "test".into(),
            parts: vec![Part::Text {
                text: output.into(),
            }],
        });
    }
    pub fn planned() -> Mission {
        let mut m = fixture();
        finish(
            &mut m.tasks[0],
            r#"{"assignments":[{"member_id":"a","instruction":"API"},{"member_id":"b","instruction":"cliente"}]}"#,
        );
        advance(&mut m).unwrap();
        for t in m.tasks.iter_mut().filter(|t| t.stage == Stage::Planning) {
            finish(t, "plan con pruebas");
        }
        advance(&mut m).unwrap();
        finish(
            m.tasks.last_mut().unwrap(),
            r#"{"plan":"API y cliente, probar compatibilidad","revisions":[],"tasks":[{"id":"api","member_id":"a","instruction":"implementar API","dependencies":[]},{"id":"client","member_id":"b","instruction":"implementar cliente","dependencies":["api"]}]}"#,
        );
        advance(&mut m).unwrap();
        m
    }

    /// Revisión pausada tras `complete:false`, con las tareas de ejecución completadas.
    pub fn reviewing_incomplete() -> Mission {
        let mut m = planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        for t in m.tasks.iter_mut().filter(|t| t.stage == Stage::Executing) {
            finish(t, "hecho y probado");
        }
        advance(&mut m).unwrap();
        finish(
            m.tasks.last_mut().unwrap(),
            r#"{"complete":false,"report":"falta comprobar contrato"}"#,
        );
        advance(&mut m).unwrap();
        m
    }

    #[test]
    fn approval_is_required_and_bound_to_content() {
        let mut m = planned();
        assert_eq!(m.stage, Stage::Approval);
        assert!(!m.approved());
        assert!(!crate::mission_runtime::ready(&m, m.tasks.last().unwrap()));
        assert!(m.approve(m.version + 1, &m.fingerprint.clone()).is_err());
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        assert!(m.approved());
        let first = m
            .tasks
            .iter()
            .find(|t| t.stage == Stage::Executing)
            .unwrap();
        assert!(crate::mission_runtime::ready(&m, first));
        assert!(!crate::mission_runtime::ready(&m, m.tasks.last().unwrap()));
        m.plan.push_str(" cambio no aprobado");
        assert!(!m.approved());
    }
    #[test]
    fn dependencies_require_success_and_review_cannot_hide_missing_evidence() {
        let mut m = planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let i = m
            .tasks
            .iter()
            .position(|t| t.stage == Stage::Executing)
            .unwrap();
        m.tasks[i].status.state = State::Failed;
        assert!(!crate::mission_runtime::ready(&m, m.tasks.last().unwrap()));
        finish(&mut m.tasks[i], "API probada");
        assert!(crate::mission_runtime::ready(&m, m.tasks.last().unwrap()));
        finish(m.tasks.last_mut().unwrap(), "cliente probado");
        advance(&mut m).unwrap();
        assert_eq!(m.stage, Stage::Reviewing);
        finish(
            m.tasks.last_mut().unwrap(),
            r#"{"complete":false,"report":"falta comprobar contrato"}"#,
        );
        advance(&mut m).unwrap();
        assert!(m.paused);
        assert_ne!(m.stage, Stage::Done);
    }
    #[test]
    fn revisions_invalidate_approval_and_keep_artifacts() {
        let mut m = planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let n = m.tasks.len();
        revise(&mut m, "añadir validación").unwrap();
        assert!(m.approval.is_none());
        assert_eq!(m.tasks.len(), n + 1);
        assert_eq!(m.stage, Stage::Routing);
        assert!(!m.tasks[0].artifacts.is_empty());
    }

    #[test]
    fn accept_review_cierra_sin_tocar_sesiones_ni_completadas() {
        let mut m = reviewing_incomplete();
        let exec = m.tasks.iter_mut().find(|t| t.stage == Stage::Executing).unwrap();
        exec.provider_session = Some("sess-a".into());
        let before: Vec<_> = m.tasks.iter().map(|t| (t.id.clone(), t.stage.clone(), t.status.state.clone(), t.provider_session.clone())).collect();
        accept_review(&mut m).unwrap();
        assert_eq!(m.stage, Stage::Done);
        assert!(m.paused, "accept no despausa; solo cierra");
        assert!(m.events.iter().any(|e| matches!(e.kind, EventKind::AcceptedManually { .. })));
        let after: Vec<_> = m.tasks.iter().map(|t| (t.id.clone(), t.stage.clone(), t.status.state.clone(), t.provider_session.clone())).collect();
        assert_eq!(before, after);
    }

    #[test]
    fn followup_no_replanifica_y_el_siguiente_informe_pausa_o_cierra() {
        let mut m = reviewing_incomplete();
        let exec = m.tasks.iter_mut().find(|t| t.stage == Stage::Executing).unwrap();
        exec.provider_session = Some("sess-a".into());
        let objective = m.objective.clone();
        let plan = m.plan.clone();
        let approval = m.approval.as_ref().map(|a| (a.version, a.fingerprint.clone()));
        let sessions: Vec<_> = m.tasks.iter().map(|t| (t.id.clone(), t.provider_session.clone(), t.stage.clone(), t.status.state.clone())).collect();
        let n = m.tasks.len();
        followup(&mut m, "completa el contrato y vuelve a informar").unwrap();
        assert_eq!(m.stage, Stage::Reviewing);
        assert!(!m.paused);
        assert_eq!(m.objective, objective);
        assert_eq!(m.plan, plan);
        assert_eq!(m.approval.as_ref().map(|a| (a.version, a.fingerprint.clone())), approval);
        assert_eq!(m.tasks.len(), n + 1);
        assert_eq!(m.tasks.last().unwrap().member_id, "coordinator");
        assert_eq!(m.tasks.last().unwrap().stage, Stage::Reviewing);
        assert!(!m.tasks.last().unwrap().instruction.contains("Revisión del usuario"));
        assert!(m.tasks.last().unwrap().instruction.contains("completa el contrato"));
        for (id, session, stage, state) in &sessions {
            let t = m.tasks.iter().find(|t| t.id == *id).unwrap();
            assert_eq!(&t.provider_session, session);
            assert_eq!(&t.stage, stage);
            assert_eq!(&t.status.state, state);
            assert_ne!(t.status.state, State::Canceled);
        }
        finish(m.tasks.last_mut().unwrap(), r#"{"complete":false,"report":"sigue faltando el contrato"}"#);
        advance(&mut m).unwrap();
        assert!(m.paused);
        assert_eq!(m.stage, Stage::Reviewing);
        followup(&mut m, "con esto basta").unwrap();
        assert!(!m.tasks.last().unwrap().instruction.contains("No declares complete:true"));
        finish(m.tasks.last_mut().unwrap(), r#"{"complete":true,"report":"contrato comprobado"}"#);
        advance(&mut m).unwrap();
        assert_eq!(m.stage, Stage::Done);
    }

    #[test]
    fn followup_con_pendientes_pide_no_cerrar_y_revise_sigue_a_routing() {
        let mut m = reviewing_incomplete();
        m.tasks.last_mut().unwrap().status.state = State::Submitted;
        followup(&mut m, "espera a que termine lo pendiente").unwrap();
        assert!(m.tasks.last().unwrap().instruction.contains("No declares complete:true todavía"));
        let n = m.tasks.len();
        revise(&mut m, "rehacer el plan").unwrap();
        assert_eq!(m.stage, Stage::Routing);
        assert_eq!(m.tasks.len(), n + 1);
        assert!(m.approval.is_none());
    }
    #[test]
    fn unknown_member_and_cycles_do_not_produce_an_approvable_plan() {
        let mut m = fixture();
        finish(
            &mut m.tasks[0],
            r#"{"assignments":[{"member_id":"intruso","instruction":"editar"}]}"#,
        );
        assert!(advance(&mut m).is_err());
        assert_eq!(m.stage, Stage::Routing);
        assert!(parse_json::<Plan>("texto adicional {}").is_err());
    }
}
