//! Ejecutor de tareas sobre los tres adaptadores existentes, independiente de ratatui.
use crate::backend::{self, Backend, BackendKind};
use crate::config::Config;
use crate::event::Event;
use agent_team_core::insights::relay_decision;
use crate::host::{HostConfig, HostMsg};
use crate::missions::*;
use crate::model::PermissionReply;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};
use std::sync::mpsc::Receiver;

/// Herramientas recientes que se conservan en memoria por tarea en marcha.
const ACTIVITY_KEPT: usize = 40;
/// Últimas líneas de stderr del proceso que se guardan para explicar un fallo.
const STDERR_KEPT: usize = 5;
/// Caracteres de stderr o de un error que se copian a la causa o a un evento.
const ERROR_CHARS: usize = 200;

/// Permiso o pregunta de un agente que espera respuesta humana.
#[derive(Clone)]
struct Pending {
    id: String,
    input: Value,
    ask: bool,
    tool: String,
}

struct Running {
    kind: BackendKind,
    mission: String,
    task: String,
    path: String,
    writing: bool,
    host: Backend,
    rx: Receiver<HostMsg>,
    output: String,
    delta: String,
    pending: Vec<Pending>,
    /// Herramientas usadas en el turno: (epoch, etiqueta). Se vuelcan a la misión al terminar.
    activity: Vec<(u64, String)>,
    /// Últimas líneas de stderr, solo en memoria; explican un cierre sin resultado.
    stderr: Vec<String>,
    /// Motivo de error que el proveedor envió antes del resultado del turno.
    turn_error: Option<String>,
    /// Última herramienta usada, que sobrevive al volcado de `activity`.
    last_tool: Option<String>,
    /// Política de relevo de sesión del agente de la tarea.
    relay: RelayPolicy,
}

/// Umbral de relevo del agente y relevos que el miembro ya encadenó en la misión.
#[derive(Clone, Copy, Default)]
struct RelayPolicy {
    /// Tokens de contexto desde los que se releva; 0 = nunca.
    at_tokens: u64,
    max_chain: u32,
    chain: u32,
}

pub struct Runtime {
    running: BTreeMap<String, Running>,
    cfg: Config,
    /// Sube con cada actividad en memoria (herramientas) que no pasa por la base.
    pub activity_seq: u64,
    /// Reinicio gracioso en curso: no se despachan tareas nuevas, las que corren terminan.
    draining: bool,
}

impl Runtime {
    pub fn new(cfg: Config) -> Self {
        Self {
            running: BTreeMap::new(),
            cfg,
            activity_seq: 0,
            draining: false,
        }
    }

    /// Detiene el despacho de tareas nuevas; las ya lanzadas siguen hasta terminar.
    pub fn begin_drain(&mut self) {
        self.draining = true;
    }

    /// Tareas con proceso en marcha en todas las misiones.
    pub fn running_count(&self) -> usize {
        self.running.len()
    }

    /// Herramientas recientes de cada tarea en marcha de una misión: `{task_id: [{at, label}]}`.
    pub fn live(&self, mid: &str) -> Value {
        let map: serde_json::Map<String, Value> = self
            .running
            .values()
            .filter(|r| r.mission == mid)
            .map(|r| {
                let items = r.activity.iter().map(|(at, label)| json!({"at": at, "label": label}));
                (r.task.clone(), Value::Array(items.collect()))
            })
            .collect();
        Value::Object(map)
    }

    /// Tareas de una misión con proceso en marcha.
    pub fn active_tasks(&self, mid: &str) -> Vec<String> {
        self.running.values().filter(|r| r.mission == mid).map(|r| r.task.clone()).collect()
    }

    /// Consume eventos sin bloquear y despacha tareas listas; errores de persistencia detienen el servicio.
    pub fn tick(&mut self, store: &mut Store) -> Result<()> {
        let keys: Vec<_> = self.running.keys().cloned().collect();
        for key in keys {
            self.poll(&key, store)?;
        }
        // Solo se copian las misiones que pueden cambiar de etapa: en reposo el tick no serializa nada.
        let mids: Vec<_> = store
            .data
            .missions
            .values()
            .filter(|m| crate::mission_flow::stage_complete(m) || self.rounds_exceeded(m))
            .map(|m| m.id.clone())
            .collect();
        for mid in mids {
            let mut next = store.data.missions[&mid].clone();
            let advance = if self.rounds_exceeded(&next) {
                Err("se alcanzó el límite de rondas de planificación; revisa el objetivo".into())
            } else {
                crate::mission_flow::advance(&mut next)
            };
            let changed = match advance {
                Ok(changed) => changed,
                Err(e) => {
                    if !crate::mission_flow::block_invalid_reply(&mut next, &e) {
                        next.paused = true;
                        next.report = Some(format!("requiere corrección del coordinador: {e}"));
                    }
                    true
                }
            };
            if changed {
                store.transaction(|db| {
                    db.missions.insert(mid.clone(), next);
                    Ok(())
                })?;
            }
        }
        self.schedule(store)
    }

    /// Planificación que ya consumió sus rondas de consolidación y debe detenerse.
    fn rounds_exceeded(&self, m: &Mission) -> bool {
        m.stage == Stage::Planning
            && !m.paused
            && !m.canceled
            && m.tasks.iter().filter(|t| t.stage == Stage::Consolidating).count()
                >= self.cfg.teams.max_plan_rounds.max(1)
    }

    /// Despacha tareas listas sin superar concurrencia ni compartir una carpeta en escritura.
    /// Los errores de arranque quedan en la tarea; los de persistencia se propagan al servicio.
    fn schedule(&mut self, store: &mut Store) -> Result<()> {
        if self.draining {
            return Ok(());
        }
        let candidates: Vec<_> = store
            .data
            .missions
            .values()
            .filter(|m| !m.paused && !m.canceled)
            .flat_map(|m| {
                m.tasks
                    .iter()
                    .filter(|t| ready(m, t))
                    .map(|t| (m.id.clone(), t.id.clone()))
            })
            .collect();
        for (mid, tid) in candidates {
            if self.running.len() >= self.cfg.teams.max_concurrent_tasks.max(1) {
                break;
            }
            let mission = &store.data.missions[&mid];
            let task = mission
                .tasks
                .iter()
                .find(|t| t.id == tid)
                .ok_or("tarea desaparecida")?;
            let path = task_path(mission, task)?;
            let writing = task.stage == Stage::Executing;
            if writing && uncertain_overlap(store.data.missions.values(), &tid, &path, |t| self.task_active(t)).is_some() {
                continue;
            }
            if self.running.values().any(|r| {
                (writing && r.writing && paths_overlap(&path, &r.path))
                    || (r.mission == mid
                        && mission
                            .tasks
                            .iter()
                            .find(|t| t.id == r.task)
                            .is_some_and(|t| t.member_id == task.member_id))
            }) {
                continue;
            }
            // La transición se confirma antes del efecto externo: un corte deja una tarea para conciliar.
            store.transaction(|db| {
                let mission = db.missions.get_mut(&mid).ok_or("misión desconocida")?;
                let member = mission
                    .tasks
                    .iter()
                    .find(|t| t.id == tid)
                    .ok_or("tarea desconocida")?
                    .member_id
                    .clone();
                let session = mission
                    .tasks
                    .iter()
                    .find(|t| t.member_id == member)
                    .map(|t| t.session_id.clone())
                    .ok_or("sesión desconocida")?;
                let task = get_task(db, &mid, &tid)?;
                task.session_id = session;
                task.status.state = State::Working;
                Ok(())
            })?;
            match self.start(&store.data.missions[&mid], &tid) {
                Ok(run) => {
                    self.running.insert(tid, run);
                }
                Err(error) => {
                    store.transaction(|db| {
                        get_task(db, &mid, &tid)?.block(BlockReason::StartFailed { text: error.clone() }, State::Failed);
                        log(db, &mid, &tid, EventKind::Error { text: clip(&error, ERROR_CHARS) });
                        Ok(())
                    })?;
                }
            }
        }
        Ok(())
    }

    /// Construye el contexto mínimo y arranca o retoma el proveedor de la tarea indicada.
    /// Falla ante aprobación ausente, configuración incompatible o error del proceso.
    fn start(&self, mission: &Mission, tid: &str) -> Result<Running> {
        let task = mission
            .tasks
            .iter()
            .find(|t| t.id == tid)
            .ok_or("tarea desconocida")?;
        let coordinator = task.member_id == "coordinator";
        let agent = if coordinator {
            &mission.coordinator
        } else {
            &mission.member(&task.member_id)?.agent
        };
        let kind = BackendKind::from_name(&agent.backend).ok_or("proveedor inválido")?;
        let path = task_path(mission, task)?;
        let settings = self.cfg.agent(kind);
        let relay = RelayPolicy {
            at_tokens: settings.relay_at(),
            max_chain: settings.relay_chain_max(),
            chain: mission.tasks.iter().filter(|t| t.member_id == task.member_id && t.relayed).count().try_into().unwrap_or(u32::MAX),
        };
        let mut cfg = HostConfig::from_agent(settings, Some(path.clone()), resume_session(mission, task));
        cfg.model = agent.model.clone();
        cfg.managed_mission = Some(mission.id.clone());
        let writing = task.stage == Stage::Executing;
        if !writing {
            let (mode, sandbox) = kind.readonly_mode();
            cfg.permission_mode = mode.into();
            cfg.sandbox = sandbox.into();
            cfg.collaboration_mode = "plan".into();
            // Argumentos extra podrían desactivar el modo de planificación o el sandbox.
            cfg.extra_args.clear();
        } else {
            if !mission.approved() {
                return Err("falta aprobación vigente".into());
            }
            match kind {
                BackendKind::Claude if cfg.permission_mode == "plan" => {
                    cfg.permission_mode = "default".into()
                }
                BackendKind::Cursor if matches!(cfg.permission_mode.as_str(), "ask" | "plan") => {
                    cfg.permission_mode = "default".into()
                }
                BackendKind::Codex => {
                    cfg.collaboration_mode = "default".into();
                    if cfg.sandbox == "read-only" {
                        return Err("Codex está configurado en sandbox read-only; habilita workspace-write para implementar".into());
                    }
                }
                _ => {}
            }
        }
        if kind == BackendKind::Claude {
            cfg.plugin_dirs = self.cfg.claude.plugin_dirs.clone();
        }
        let dependencies = task
            .dependencies
            .iter()
            .filter_map(|id| mission.tasks.iter().find(|t| &t.id == id))
            .map(|t| json!({"task_id":t.id,"artifact":t.artifacts.last()}))
            .collect::<Vec<_>>();
        let replies: Vec<_> = task.messages.iter().filter(|m| m.role == "user").collect();
        let prompt = format!(
            "Misión {} · tarea {} · miembro {}\nRespeta las reglas locales. No crees otros agentes ni edites fuera del proyecto asignado. No invoques comandos de aprobación ni las herramientas de envío a otras pestañas. El servicio coordina la misión.\n{}\nDependencias completadas: {}\nRespuestas y seguimiento del usuario (continúa desde el estado actual, no repitas acciones terminadas): {}\n{}",
            mission.id,
            task.id,
            task.member_id,
            task.instruction,
            json!(dependencies),
            json!(replies),
            if writing {
                "Implementa y ejecuta pruebas pertinentes. Si cambia alcance o contrato, detente y explica el bloqueo. Termina con SOLO JSON {\"complete\":true/false,\"summary\":\"cambios, pruebas con resultados, contratos comprobados, artefactos por ruta y bloqueos\"}. No hagas commit, push ni despliegue sin autorización explícita en el encargo."
            } else {
                "Solo investigación y planificación; no modifiques archivos."
            }
        );
        let (mut host, rx) = backend::spawn(kind, &cfg).map_err(|e| e.to_string())?;
        host.send_user(&prompt, &[]).map_err(|e| e.to_string())?;
        Ok(Running {
            kind,
            mission: mission.id.clone(),
            task: tid.into(),
            path,
            writing,
            host,
            rx,
            output: String::new(),
            delta: String::new(),
            pending: vec![],
            activity: vec![],
            stderr: vec![],
            turn_error: None,
            last_tool: None,
            relay,
        })
    }

    /// Drena eventos de una tarea y recoge su proceso tras el resultado; propaga errores de estado.
    fn poll(&mut self, key: &str, store: &mut Store) -> Result<()> {
        let Some(run) = self.running.get_mut(key) else {
            return Ok(());
        };
        let messages: Vec<_> = run.rx.try_iter().collect();
        if messages.is_empty() {
            return Ok(());
        }
        let seq = &mut self.activity_seq;
        let mut finished = false;
        let outcome = store.transaction(|db| Ok(apply_messages(run, messages, seq, db, &mut finished)))?;
        if finished {
            self.running.remove(key);
        }
        outcome
    }

    pub fn pending(&self, mid: &str) -> Vec<Value> {
        self.running
            .values()
            .filter(|r| r.mission == mid)
            .flat_map(|r| {
                r.pending.iter().map(|p| {
                    json!({"task_id":r.task,"request_id":p.id,"input":p.input,"question":p.ask,"tool":p.tool})
                })
            })
            .collect()
    }

    /// Respuesta humana a una pregunta o permiso vigente; no disponible por MCP.
    ///
    /// @param decision permitir o no, y el motivo de la denegación si la persona lo escribió.
    pub fn answer(
        &mut self,
        store: &mut Store,
        mid: &str,
        tid: &str,
        request_id: &str,
        (allow, reason): (bool, Option<&str>),
        answer: Value,
    ) -> Result<()> {
        let run = self
            .running
            .get_mut(tid)
            .filter(|r| r.mission == mid)
            .ok_or("tarea no activa")?;
        let Pending { id, input, ask, .. } = run
            .pending
            .iter()
            .find(|p| p.id == request_id)
            .ok_or("permiso vencido")?
            .clone();
        if ask {
            for question in input["questions"].as_array().into_iter().flatten() {
                let key = question["id"]
                    .as_str()
                    .or_else(|| question["question"].as_str())
                    .ok_or("pregunta sin identificador")?;
                if !answer["answers"][key]
                    .as_str()
                    .is_some_and(|s| !s.trim().is_empty())
                {
                    return Err("responde todas las preguntas antes de enviar".into());
                }
            }
            if run.kind == BackendKind::Cursor {
                store.transaction(|db| {
                    let task = get_task(db, mid, tid)?;
                    task.messages.push(Message {
                        role: "user".into(),
                        parts: vec![Part::Data { data: answer }],
                    });
                    task.unblock(State::Submitted);
                    Ok(())
                })?;
                self.running.remove(tid);
                return Ok(());
            }
            let mut updated = input.clone();
            updated["answers"] = answer["answers"].clone();
            run.host
                .respond(&id, json!({"behavior":"allow","updatedInput":updated}))
                .map_err(|e| e.to_string())?;
        } else {
            let reply = if allow {
                PermissionReply::Allow(vec![])
            } else {
                PermissionReply::Deny(reason.unwrap_or("denegado por el usuario").into())
            };
            run.host
                .answer_permission(&id, &reply, &input)
                .map_err(|e| e.to_string())?;
        }
        run.pending.retain(|p| p.id != request_id);
        let text = format!("{} por la persona", if allow || ask { "respondido" } else { "denegado" });
        store.transaction(|db| {
            log(db, mid, tid, EventKind::Note { text });
            settle_pending(get_task(db, mid, tid)?, &run.pending);
            Ok(())
        })
    }

    /// Interrumpe y recoge procesos de una misión; no revierte cambios del proyecto.
    pub fn interrupt(&mut self, mid: &str) {
        let keys: Vec<_> = self
            .running
            .iter()
            .filter(|(_, r)| r.mission == mid)
            .map(|(k, _)| k.clone())
            .collect();
        for key in keys {
            if let Some(mut run) = self.running.remove(&key) {
                let _ = run.host.interrupt();
            }
        }
    }
    pub fn active(&self, mid: &str) -> bool {
        self.running.values().any(|r| r.mission == mid)
    }
    pub fn task_active(&self, tid: &str) -> bool {
        self.running.contains_key(tid)
    }
}

pub fn get_task<'a>(db: &'a mut Database, mid: &str, tid: &str) -> Result<&'a mut Task> {
    db.missions
        .get_mut(mid)
        .ok_or("misión desconocida")?
        .tasks
        .iter_mut()
        .find(|t| t.id == tid)
        .ok_or("tarea desconocida".into())
}

fn task_path(mission: &Mission, task: &Task) -> Result<String> {
    if task.member_id == "coordinator" {
        // El coordinador investiga en el primer proyecto sin permisos de escritura.
        mission
            .team
            .members
            .first()
            .map(|m| m.path.clone())
            .ok_or("equipo vacío".into())
    } else {
        Ok(mission.member(&task.member_id)?.path.clone())
    }
}

fn paths_overlap(a: &str, b: &str) -> bool {
    std::path::Path::new(a).starts_with(b) || std::path::Path::new(b).starts_with(a)
}

/// Tras responder o retirar una tarjeta: vuelve a trabajar si no quedan otras pendientes.
fn settle_pending(task: &mut Task, pending: &[Pending]) {
    match pending.last() {
        None => task.unblock(State::Working),
        Some(p) if p.ask => task.block(BlockReason::Question, State::InputRequired),
        Some(p) => task.block(BlockReason::Permission { tool: p.tool.clone() }, State::AuthRequired),
    }
}

/// Primera tarea de escritura sin conciliar cuya carpeta se solapa con `path`, si existe.
///
/// Bloquea nuevas escrituras ahí hasta conciliarla. Las tareas con proceso vivo o con una tarjeta
/// pendiente no cuentan: su trabajo sigue bajo control y no es incierto.
/// @param missions misiones a revisar (el servicio, todas; la TUI, la abierta).
/// @param skip tarea que se quiere despachar.
/// @param active si una tarea tiene proceso en marcha.
/// @returns (misión, tarea) que bloquea.
pub fn uncertain_overlap<'a>(
    missions: impl Iterator<Item = &'a Mission>,
    skip: &str,
    path: &str,
    active: impl Fn(&str) -> bool,
) -> Option<(&'a Mission, &'a Task)> {
    missions
        .flat_map(|m| m.tasks.iter().map(move |t| (m, t)))
        .find(|(m, t)| {
            t.id != skip
                && t.stage == Stage::Executing
                && t.needs_reconcile()
                && !active(&t.id)
                && task_path(m, t).is_ok_and(|p| paths_overlap(path, &p))
        })
}

/// Carpeta de trabajo de una tarea, para mostrar bloqueos por escritura incierta.
pub fn folder(mission: &Mission, task: &Task) -> Option<String> {
    task_path(mission, task).ok()
}

/// Determina si una tarea está en su etapa, aprobada cuando corresponde y libre de dependencias pendientes.
pub fn ready(mission: &Mission, task: &Task) -> bool {
    if task.status.state != State::Submitted || task.stage != mission.stage {
        return false;
    }
    if task.stage == Stage::Executing && !mission.approved() {
        return false;
    }
    let done: BTreeSet<_> = mission
        .tasks
        .iter()
        .filter(|t| t.satisfied())
        .map(|t| &t.id)
        .collect();
    task.dependencies.iter().all(|id| done.contains(id))
}

/// Aplica todos los mensajes de un sondeo sobre la misma copia de la base.
///
/// El llamador los confirma en una única transacción: N eventos son una sola escritura. Si un
/// evento falla se detiene la aplicación, el prefijo ya aplicado con éxito queda en `db` para
/// que el llamador lo confirme (p. ej. una sesión del proveedor) y el error se devuelve después.
///
/// @param run tarea en ejecución a la que pertenecen los mensajes.
/// @param messages mensajes drenados del proveedor, en orden.
/// @param activity_seq contador de actividad visible que se avanza por cada herramienta.
/// @param db copia de la base sobre la que se escribe.
/// @param finished se marca `true` si la tarea terminó (resultado o salida del proceso).
/// @throws si falta la misión o la tarea, o si no se puede responder un permiso.
fn apply_messages(
    run: &mut Running,
    messages: Vec<HostMsg>,
    activity_seq: &mut u64,
    db: &mut Database,
    finished: &mut bool,
) -> Result<()> {
    for message in messages {
        if *finished {
            break;
        }
        match message {
            HostMsg::Events(events) => {
                for event in events {
                    if *finished {
                        break;
                    }
                    if let Event::ToolUse { parent: None, tool } = &event {
                        note_tool(run, tool);
                        *activity_seq += 1;
                        continue;
                    }
                    *finished = consume(run, event, db)?;
                }
            }
            HostMsg::Stderr(text) => note_stderr(run, &text),
            HostMsg::Exited { .. } => {
                let why = match run.turn_error.take() {
                    Some(text) => BlockReason::TurnError { text },
                    None => BlockReason::Exited { text: stderr_tail(run) },
                };
                flush_activity(db, run);
                let (mission, task) = (run.mission.clone(), run.task.clone());
                log(db, &mission, &task, EventKind::Error { text: why.describe() });
                get_task(db, &mission, &task)?.block(why, Task::stopped_state(run.writing));
                *finished = true;
            }
        }
    }
    Ok(())
}

/// Normaliza un evento y lo aplica a `db`; la persistencia la confirma quien llama.
fn consume(run: &mut Running, event: Event, db: &mut Database) -> Result<bool> {
    match event {
        Event::Init { session_id, .. } => {
            get_task(db, &run.mission, &run.task)?.provider_session = Some(session_id);
            Ok(false)
        }
        Event::AssistantText { parent: None, text } => {
            // Un bloque vacío no debe borrar el texto anterior del turno.
            if text.trim().is_empty() {
                return Ok(false);
            }
            run.output = text.clone();
            get_task(db, &run.mission, &run.task)?
                .messages
                .push(Message {
                    role: "agent".into(),
                    parts: vec![Part::Text { text }],
                });
            Ok(false)
        }
        Event::TextDelta { parent: None, text } => {
            run.delta.push_str(&text);
            Ok(false)
        }
        Event::Permission {
            request_id,
            input,
            tool,
            ..
        } => {
            if !run.writing {
                run.host
                    .answer_permission(
                        &request_id,
                        &PermissionReply::Deny(
                            "planificación: escritura y permisos adicionales deshabilitados".into(),
                        ),
                        &input,
                    )
                    .map_err(|e| e.to_string())?;
                return Ok(false);
            }
            run.pending.push(Pending { id: request_id, input, ask: false, tool: tool.clone() });
            log(db, &run.mission, &run.task, EventKind::Permission { tool: tool.clone(), question: false });
            get_task(db, &run.mission, &run.task)?.block(BlockReason::Permission { tool }, State::AuthRequired);
            Ok(false)
        }
        Event::Ask { request_id, input } => {
            run.pending.push(Pending { id: request_id, input, ask: true, tool: "AskUserQuestion".into() });
            log(db, &run.mission, &run.task, EventKind::Permission { tool: "AskUserQuestion".into(), question: true });
            get_task(db, &run.mission, &run.task)?.block(BlockReason::Question, State::InputRequired);
            Ok(false)
        }
        Event::ControlCancel { request_id } => {
            run.pending.retain(|p| p.id != request_id);
            settle_pending(get_task(db, &run.mission, &run.task)?, &run.pending);
            Ok(false)
        }
        Event::TurnError(error) => {
            let text = clip(&error, ERROR_CHARS);
            run.turn_error = Some(error);
            log(db, &run.mission, &run.task, EventKind::Error { text });
            Ok(false)
        }
        Event::TurnResult {
            is_error,
            stop_reason,
            usage,
            cost_usd,
            duration_ms,
            ..
        } => {
            if run.kind == BackendKind::Cursor && run.pending.iter().any(|p| p.ask) {
                return Ok(false);
            }
            let output = if run.output.trim().is_empty() {
                run.delta.clone()
            } else {
                run.output.clone()
            };
            let stopped = (is_error || output.trim().is_empty()).then(|| turn_block(run, is_error, &stop_reason, &output));
            let why = stopped.or_else(|| (run.writing && !reports_complete(&output)).then_some(BlockReason::Incomplete));
            // El id se obtiene antes de tocar `db`: si falla, el evento no deja efectos a medias.
            let artifact_id = if output.trim().is_empty() { None } else { Some(id()?) };
            flush_activity(db, run);
            if let Some(why) = &why {
                log(db, &run.mission, &run.task, EventKind::Error { text: why.describe() });
            }
            let succeeded = why.is_none();
            let task = get_task(db, &run.mission, &run.task)?;
            match why {
                Some(why @ BlockReason::Incomplete) => task.block(why, State::InputRequired),
                Some(why) => task.block(why, Task::stopped_state(run.writing)),
                None => task.unblock(State::Completed),
            }
            if let Some(id) = artifact_id {
                task.artifacts.push(Artifact { id, name: "resultado".into(), parts: vec![Part::Text { text: output }] });
            }
            let context = usage.input + usage.cache_read + usage.cache_create;
            task.add_turn(context, usage.output, cost_usd, duration_ms);
            let RelayPolicy { at_tokens, max_chain, chain } = run.relay;
            let relayed = succeeded && relay_decision(context, at_tokens, chain, max_chain, false).0;
            task.relayed = relayed;
            if relayed {
                let text = format!("Contexto en {context} tokens: la siguiente tarea del miembro empieza una sesión nueva.");
                log(db, &run.mission, &run.task, EventKind::Note { text });
            }
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Sesión del proveedor que retoma una tarea: la suya o la última de su miembro.
///
/// Si la última tarea del miembro fue relevada (su contexto superó el umbral), no se retoma esa sesión y la
/// tarea empieza una nueva; lo que necesita lo trae el prompt (instrucción y artefactos de dependencias).
///
/// @param mission misión que contiene la tarea.
/// @param task tarea que va a arrancar.
/// @returns el id de sesión a retomar, o `None` para empezar una nueva.
fn resume_session(mission: &Mission, task: &Task) -> Option<String> {
    let previous = mission.tasks.iter().rev().find(|t| t.id != task.id && t.member_id == task.member_id && t.provider_session.is_some());
    task.provider_session.clone().or_else(|| previous.filter(|t| !t.relayed).and_then(|t| t.provider_session.clone()))
}

/// La implementación declaró `complete:true` con un resumen no vacío.
fn reports_complete(output: &str) -> bool {
    crate::mission_flow::parse_json::<Value>(output).is_ok_and(|r| {
        r["complete"] == true && r["summary"].as_str().is_some_and(|s| !s.trim().is_empty())
    })
}

/// Causa de un turno que terminó con error o sin texto, con lo mejor que se sabe de él.
///
/// Prefiere el motivo del proveedor; si no lo hay, una interrupción con su `stop_reason`,
/// el stderr reciente o, en último término, la última herramienta usada.
fn turn_block(run: &mut Running, is_error: bool, stop_reason: &str, output: &str) -> BlockReason {
    if let Some(text) = run.turn_error.take() {
        return BlockReason::TurnError { text };
    }
    let reason = Some(stop_reason.trim().to_string()).filter(|r| !r.is_empty());
    if is_error && !output.trim().is_empty() {
        let suffix = reason.map(|r| format!(" ({r})")).unwrap_or_default();
        return BlockReason::TurnError { text: format!("turno interrumpido{suffix}") };
    }
    if let (true, Some(text)) = (is_error, stderr_tail(run)) {
        return BlockReason::TurnError { text };
    }
    BlockReason::EmptyOutput { stop_reason: reason, last_tool: run.last_tool.clone() }
}

/// Guarda una línea de stderr en memoria sin persistirla ni pisar la causa de la tarea.
fn note_stderr(run: &mut Running, text: &str) {
    let line = clip(text, ERROR_CHARS);
    if line.is_empty() {
        return;
    }
    run.stderr.push(line);
    if run.stderr.len() > STDERR_KEPT {
        run.stderr.remove(0);
    }
}

/// Últimas líneas de stderr unidas, si hubo alguna.
fn stderr_tail(run: &Running) -> Option<String> {
    (!run.stderr.is_empty()).then(|| clip(&run.stderr.join(" · "), ERROR_CHARS))
}

/// Guarda en memoria la herramienta que acaba de usar el agente principal de la tarea.
fn note_tool(run: &mut Running, tool: &crate::event::ToolUse) {
    let label = crate::model::describe(tool).1;
    run.last_tool = Some(label.clone());
    run.activity.push((crate::store::now_secs(), label));
    if run.activity.len() > ACTIVITY_KEPT {
        run.activity.remove(0);
    }
}

/// Vuelca a la misión las herramientas del turno como eventos, con su hora original.
fn flush_activity(db: &mut Database, run: &mut Running) {
    let Some(mission) = db.missions.get_mut(&run.mission) else { return };
    for (at, label) in run.activity.drain(..) {
        mission.log(Some(&run.task), EventKind::Tool { label }, at);
    }
}

/// Anota un evento de una tarea en su misión, con la hora actual.
fn log(db: &mut Database, mid: &str, tid: &str, kind: EventKind) {
    if let Some(mission) = db.missions.get_mut(mid) {
        mission.log(Some(tid), kind, crate::store::now_secs());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::mpsc::{Sender, channel};

    /// Tarea en marcha con un proveedor inerte (`true`) y un canal propio para inyectar mensajes.
    fn running(mid: &str, tid: &str) -> (Runtime, Sender<HostMsg>) {
        let cfg = Config::parse("[claude]\nbin=\"true\"\n").unwrap();
        let (host, _unused) = backend::spawn(
            BackendKind::Claude,
            &HostConfig::from_agent(cfg.agent(BackendKind::Claude), None, None),
        )
        .unwrap();
        let (tx, rx) = channel();
        let mut runtime = Runtime::new(cfg);
        runtime.running.insert(
            tid.into(),
            Running {
                kind: BackendKind::Claude,
                mission: mid.into(),
                task: tid.into(),
                path: "/tmp".into(),
                writing: false,
                host,
                rx,
                output: String::new(),
                delta: String::new(),
                pending: vec![],
                activity: vec![],
                stderr: vec![],
                turn_error: None,
                last_tool: None,
                relay: RelayPolicy::default(),
            },
        );
        (runtime, tx)
    }

    fn open_store() -> (Store, std::path::PathBuf, String, String) {
        let dir = std::env::temp_dir().join(id().unwrap());
        let mut store = Store::open(&dir).unwrap();
        let mission = crate::mission_flow::tests::fixture();
        let (mid, tid) = (mission.id.clone(), mission.tasks[0].id.clone());
        store.transaction(|db| { db.missions.insert(mid.clone(), mission); Ok(()) }).unwrap();
        (store, dir, mid, tid)
    }

    #[test]
    fn n_events_of_one_poll_are_one_write() {
        let (mut store, dir, mid, tid) = open_store();
        let (mut runtime, tx) = running(&mid, &tid);
        let before = store.writes();
        let mut events = vec![Event::Init { session_id: "s1".into(), model: "m".into(), permission_mode: "plan".into() }];
        events.extend((0..5).map(|i| Event::AssistantText { parent: None, text: format!("parte {i}") }));
        events.push(Event::TurnError("caída".into()));
        tx.send(HostMsg::Events(events)).unwrap();
        runtime.poll(&tid, &mut store).unwrap();
        assert_eq!(store.writes(), before + 1, "un sondeo, una escritura");
        let task = &store.data.missions[&mid].tasks[0];
        assert_eq!(task.messages.len(), 5);
        assert_eq!(task.provider_session.as_deref(), Some("s1"));
        runtime.poll(&tid, &mut store).unwrap();
        assert_eq!(store.writes(), before + 1, "sin mensajes no se escribe");
        fs::remove_dir_all(dir).unwrap();
    }

    /// Termina la tarea con un turno exitoso que ocupó `input` tokens de contexto.
    fn finish_with_context(runtime: &mut Runtime, store: &mut Store, tid: &str, input: u64) {
        let usage = agent_team_core::event::Usage { input, cache_read: 0, cache_create: 0, output: 1 };
        runtime.running.get_mut(tid).unwrap().relay = RelayPolicy { at_tokens: 100, max_chain: 1, chain: 0 };
        let (tx, rx) = std::sync::mpsc::channel();
        runtime.running.get_mut(tid).unwrap().rx = rx;
        tx.send(HostMsg::Events(vec![
            Event::Init { session_id: "s1".into(), model: "m".into(), permission_mode: "plan".into() },
            Event::AssistantText { parent: None, text: "listo".into() },
            Event::TurnResult { cost_usd: 0.0, is_error: false, stop_reason: String::new(), duration_ms: 1, context_window: 0, usage },
        ])).unwrap();
        runtime.poll(tid, store).unwrap();
    }

    #[test]
    fn a_task_over_the_relay_threshold_makes_the_next_one_start_a_new_session() {
        let (mut store, dir, mid, tid) = open_store();
        let (mut runtime, _tx) = running(&mid, &tid);
        finish_with_context(&mut runtime, &mut store, &tid, 500);
        let mission = &store.data.missions[&mid];
        assert!(mission.tasks[0].relayed);
        assert_eq!(mission.tasks[0].provider_session.as_deref(), Some("s1"));
        assert!(mission.events.iter().any(|e| matches!(&e.kind, EventKind::Note { text } if text.contains("sesión nueva"))));
        let mut next = mission.tasks[0].clone();
        (next.id, next.provider_session, next.relayed) = ("siguiente".into(), None, false);
        let mut kept = mission.clone();
        assert_eq!(resume_session(&kept, &next), None, "la tarea relevada no se retoma");
        kept.tasks[0].relayed = false;
        assert_eq!(resume_session(&kept, &next).as_deref(), Some("s1"), "sin relevo se retoma la sesión del miembro");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_task_under_the_threshold_keeps_its_session_for_the_next_one() {
        let (mut store, dir, mid, tid) = open_store();
        let (mut runtime, _tx) = running(&mid, &tid);
        finish_with_context(&mut runtime, &mut store, &tid, 50);
        assert!(!store.data.missions[&mid].tasks[0].relayed);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_poll_batch_commits_the_applied_prefix_and_reports_the_error() {
        let (mut store, dir, mid, tid) = open_store();
        let (mut runtime, tx) = running(&mid, &tid);
        let cfg = Config::parse("[cursor]\nmodel = \"composer-2.5\"\n").unwrap();
        let (cursor, _unused) = backend::spawn(
            BackendKind::Cursor,
            &HostConfig::from_agent(cfg.agent(BackendKind::Cursor), None, None),
        )
        .unwrap();
        runtime.running.get_mut(&tid).unwrap().host = cursor;
        let before = store.writes();
        tx.send(HostMsg::Events(vec![
            Event::Init { session_id: "s1".into(), model: "m".into(), permission_mode: "plan".into() },
            Event::AssistantText { parent: None, text: "antes".into() },
            Event::Permission { request_id: "r".into(), input: json!({}), tool: "Bash".into(), suggestions: vec![], description: String::new() },
            Event::AssistantText { parent: None, text: "despues".into() },
        ]))
        .unwrap();
        assert!(runtime.poll(&tid, &mut store).is_err());
        assert_eq!(store.writes(), before + 1, "el prefijo se confirma en una escritura");
        let task = &store.data.missions[&mid].tasks[0];
        assert_eq!(task.provider_session.as_deref(), Some("s1"));
        assert_eq!(task.messages.len(), 1, "el evento fallido y los siguientes no se aplican");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_poll_batch_without_applied_events_writes_nothing() {
        let (mut store, dir, mid, _) = open_store();
        let (mut runtime, tx) = running(&mid, "fantasma");
        let before = (store.writes(), store.data.clone());
        tx.send(HostMsg::Events(vec![
            Event::Init { session_id: "s".into(), model: "m".into(), permission_mode: "plan".into() },
            Event::TurnError("x".into()),
        ]))
        .unwrap();
        assert!(runtime.poll("fantasma", &mut store).is_err());
        assert_eq!((store.writes(), store.data.clone()), before);
        fs::remove_dir_all(dir).unwrap();
    }
}
