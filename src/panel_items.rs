//! Proyecciones JSON estructuradas de los paneles de sesión: worktrees, flujos y equipo.
//! Los clientes nuevas las leen en `items` / `panels.team`; el texto plano anterior no cambia.

use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

use crate::missions::{Class, Mission, Stage, State};
use crate::worktrees::{self, Worktree};

/// Eventos de misión que viajan en el log del equipo.
pub const TEAM_LOG_ITEMS: usize = 20;
/// Caracteres de la fase visible de un miembro.
const PHASE_CHARS: usize = 80;

/// Un worktree como objeto: los mismos datos que el texto plano, sin formatear.
///
/// @param w worktree leído por `worktrees::snapshot`.
/// @returns objeto con rama, ruta, cambios, distancia a la base y último commit.
pub fn worktree_item(w: &Worktree) -> Value {
    json!({
        "label": w.label(), "path": w.path, "branch": w.branch, "head": w.head,
        "main": w.main, "bare": w.bare, "locked": w.locked, "prunable": w.prunable,
        "staged": w.staged, "modified": w.modified, "untracked": w.untracked, "conflicts": w.conflicts,
        "dirty": w.dirty(), "dirty_label": worktrees::dirty_label(w),
        "ahead": w.ahead, "behind": w.behind, "distance_label": worktrees::distance_label(w),
        "subject": w.subject, "commit_ts": w.commit_ts,
    })
}

/// Una ejecución de workflow como objeto con sus agentes.
///
/// @param run ejecución leída por el `WorkflowWatcher`.
/// @returns objeto con estado, métricas, fases y agentes.
pub fn flow_item(run: &crate::workflows::WorkflowRun) -> Value {
    json!({
        "run_id": run.run_id, "name": run.name, "status": run.status,
        "started_ms": run.started_ms, "duration_ms": run.duration_ms,
        "phases": run.phases, "total_tokens": run.total_tokens, "total_tool_calls": run.total_tool_calls,
        "error": run.error,
        "agents": run.agents.iter().map(|a| json!({
            "index": a.index, "label": a.label, "phase_title": a.phase_title, "model": a.model,
            "state": a.state, "last_tool": a.last_tool, "last_summary": a.last_summary, "started_ms": a.started_ms,
        })).collect::<Vec<_>>(),
    })
}

/// Un miembro del equipo tal como lo ve el panel; `session` se completa al publicarlo.
#[derive(Debug, Clone, PartialEq)]
pub struct MemberView {
    pub id: String,
    pub label: String,
    pub path: String,
    pub backend: String,
    pub model: String,
    pub busy: bool,
    pub task_state: Option<State>,
    pub phase: Option<String>,
}

/// Un hito del log de equipo con su hora absoluta (epoch en segundos).
#[derive(Debug, Clone, PartialEq)]
pub struct LogView {
    pub at: u64,
    pub kind: &'static str,
    pub text: String,
    pub task_id: Option<String>,
}

/// Equipo y misión vigente en un conjunto de carpetas. Sin relojes: es comparable para saber si cambió.
#[derive(Debug, Clone, PartialEq)]
pub struct TeamView {
    pub team_id: String,
    pub team_name: String,
    pub mission_id: String,
    pub stage: Stage,
    pub created_at: u64,
    pub members: Vec<MemberView>,
    pub log: Vec<LogView>,
}

impl TeamView {
    /// Resume una misión abierta (no cancelada ni terminada); `None` si ya no aplica.
    ///
    /// @param m misión del almacén.
    /// @returns la vista del equipo, o `None` para misiones canceladas o en etapa `Done`.
    pub fn of_mission(m: &Mission) -> Option<Self> {
        if m.canceled || m.stage == Stage::Done {
            return None;
        }
        let members = m.team.members.iter().map(|member| {
            let tasks: Vec<_> = m.current_tasks().filter(|t| t.member_id == member.id).collect();
            let working = tasks.iter().find(|t| t.status.state.class() == Class::Active);
            let latest = working.or(tasks.last());
            MemberView {
                id: member.id.clone(), label: member.label.clone(), path: member.path.clone(),
                backend: member.agent.backend.clone(), model: member.agent.model.clone(),
                busy: working.is_some(),
                task_state: latest.map(|t| t.status.state.clone()),
                phase: working.map(|t| t.instruction.chars().take(PHASE_CHARS).collect()),
            }
        }).collect();
        let skip = m.events.len().saturating_sub(TEAM_LOG_ITEMS);
        let log = m.events[skip..].iter().rev().map(|e| {
            let (kind, text) = event_line(&e.kind);
            LogView { at: e.at, kind, text, task_id: e.task_id.clone() }
        }).collect();
        Some(Self {
            team_id: m.team.id.clone(), team_name: m.team.name.clone(), mission_id: m.id.clone(),
            stage: m.stage.clone(), created_at: m.created_at, members, log,
        })
    }

    /// Si la carpeta pertenece a algún miembro del equipo.
    pub fn includes(&self, cwd: &str) -> bool {
        self.members.iter().any(|m| m.path == cwd)
    }

    /// JSON del panel `team`: el log va del más nuevo al más viejo, con edades respecto de `now`.
    ///
    /// @param now epoch actual en segundos.
    /// @param session_of devuelve el id de la sesión del servicio que trabaja en una carpeta.
    pub fn to_json(&self, now: u64, session_of: impl Fn(&str) -> Option<String>) -> Value {
        json!({
            "team_id": self.team_id, "team_name": self.team_name, "mission_id": self.mission_id,
            "stage": self.stage,
            "members": self.members.iter().map(|m| json!({
                "id": m.id, "label": m.label, "path": m.path, "backend": m.backend, "model": m.model,
                "busy": m.busy, "task_state": m.task_state, "phase": m.phase, "session": session_of(&m.path),
            })).collect::<Vec<_>>(),
            "log": self.log.iter().map(|l| json!({
                "kind": l.kind, "text": l.text, "task_id": l.task_id,
                "age_ms": now.saturating_sub(l.at).saturating_mul(1000),
            })).collect::<Vec<_>>(),
        })
    }
}

/// Elige la vista más reciente que incluye la carpeta.
///
/// @param views vistas de todas las misiones abiertas.
/// @param cwd carpeta de la sesión.
pub fn team_for<'a>(views: &'a [TeamView], cwd: &str) -> Option<&'a TeamView> {
    views.iter().filter(|v| v.includes(cwd)).max_by_key(|v| v.created_at)
}

/// Segundos desde epoch del reloj del sistema.
pub fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// Tipo y texto corto de un evento de misión para el log.
fn event_line(kind: &crate::missions::EventKind) -> (&'static str, String) {
    use crate::missions::EventKind as E;
    match kind {
        E::Created => ("created", "misión creada".into()),
        E::Stage { stage } => ("stage", format!("etapa: {}", stage.label())),
        E::TaskState { state } => ("task_state", format!("tarea: {}", serde_json::to_value(state).ok().and_then(|v| v.as_str().map(str::to_owned)).unwrap_or_default())),
        E::Message { text } => ("message", text.clone()),
        E::Tool { label } => ("tool", label.clone()),
        E::Permission { tool, question } => ("permission", if *question { format!("pregunta: {tool}") } else { format!("permiso: {tool}") }),
        E::Error { text } => ("error", text.clone()),
        E::Note { text } => ("note", text.clone()),
        E::Resolved { summary, .. } => ("resolved", summary.clone()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mission(stage: Stage, canceled: bool) -> Mission {
        let mut m = crate::mission_flow::tests::fixture();
        m.stage = stage;
        m.canceled = canceled;
        m
    }

    #[test]
    fn solo_misiones_abiertas_tienen_vista() {
        assert!(TeamView::of_mission(&mission(Stage::Executing, false)).is_some());
        assert!(TeamView::of_mission(&mission(Stage::Done, false)).is_none());
        assert!(TeamView::of_mission(&mission(Stage::Executing, true)).is_none());
    }

    #[test]
    fn la_vista_incluye_miembros_y_log_con_edad() {
        let mut m = mission(Stage::Executing, false);
        m.log(None, crate::missions::EventKind::Note { text: "hola".into() }, 100);
        m.log(None, crate::missions::EventKind::Tool { label: "Read".into() }, 105);
        m.tasks[0].member_id = "a".into();
        m.tasks[0].status.state = State::Working;
        m.tasks[0].stage = Stage::Executing;
        let view = TeamView::of_mission(&m).unwrap();
        assert!(view.includes("/tmp") && !view.includes("/otra"));
        let json = view.to_json(110, |path| (path == "/tmp").then(|| "s1".to_string()));
        assert_eq!(json["team_id"], "team");
        assert_eq!(json["members"][0]["session"], "s1");
        assert_eq!(json["members"][0]["busy"], true);
        assert_eq!(json["log"][0]["text"], "Read");
        assert_eq!(json["log"][0]["age_ms"], 5000);
        assert_eq!(json["log"][1]["age_ms"], 10000);
    }

    #[test]
    fn la_vista_mas_reciente_gana() {
        let (mut old, mut new) = (TeamView::of_mission(&mission(Stage::Executing, false)).unwrap(), TeamView::of_mission(&mission(Stage::Executing, false)).unwrap());
        (old.created_at, old.mission_id) = (1, "viejo".into());
        (new.created_at, new.mission_id) = (2, "nuevo".into());
        let views = [old, new];
        assert_eq!(team_for(&views, "/tmp").unwrap().mission_id, "nuevo");
        assert!(team_for(&views, "/otra").is_none());
    }
}
