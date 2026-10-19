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

/// Avanza solo tras resultados completos de la etapa. Una salida inválida exige intervención.
pub fn advance(mission: &mut Mission) -> Result<()> {
    if mission.paused || mission.canceled || matches!(mission.stage, Stage::Approval | Stage::Done)
    {
        return Ok(());
    }
    let tasks: Vec<_> = mission
        .tasks
        .iter()
        .filter(|t| t.stage == mission.stage)
        .collect();
    if tasks.is_empty() || tasks.iter().any(|t| t.status.state != State::Completed) {
        return Ok(());
    }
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
                .map(|t| json!({"member_id":t.member_id,"artifact":t.artifacts.last()}))
                .collect::<Vec<_>>();
            let instruction = format!(
                "{COORDINATOR_SKILL}\nPlan aprobado: {}\nResultados: {}\nVerifica evidencias de pruebas y contratos entre sistemas. No declares completo si faltan comprobaciones. Devuelve SOLO JSON {{\"complete\":true/false,\"report\":\"informe conjunto: cambios, pruebas, evidencias y bloqueos\"}}. No edites: si hace falta trabajo adicional marca complete=false.",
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
        _ => {}
    }
    Ok(())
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
