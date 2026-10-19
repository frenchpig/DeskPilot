//! Cálculos puros sobre una misión para dibujarla: carriles, etiquetas, ventana de tiempo y eventos.

use std::collections::BTreeMap;

use super::client::{LiveTool, Row};
use crate::missions::{Attention, EventKind, Mission, MissionEvent, Stage, State, Task, clip};

/// Identificador del coordinador como miembro de las tareas.
pub const COORDINATOR: &str = "coordinator";

/// Tono con el que se pinta algo; el render lo traduce a colores del tema.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tone {
    Good,
    Busy,
    Warn,
    Bad,
    Info,
    Muted,
}

/// Un carril: el coordinador o un miembro, con sus tareas de la ronda vigente.
#[derive(Debug, Clone)]
pub struct Lane<'a> {
    /// Nombre del miembro (o «coordinador»).
    pub title: String,
    /// `backend · modelo`.
    pub agent: String,
    pub tasks: Vec<&'a Task>,
}

impl Lane<'_> {
    /// Tareas por estado: (hechas, en marcha, esperando a la persona, pendientes, fallidas).
    pub fn counts(&self) -> (usize, usize, usize, usize, usize) {
        let n = |f: fn(&State) -> bool| self.tasks.iter().filter(|t| f(&t.status.state)).count();
        (
            n(|s| *s == State::Completed),
            n(|s| *s == State::Working),
            n(|s| matches!(s, State::AuthRequired | State::InputRequired)),
            n(|s| *s == State::Submitted),
            n(|s| matches!(s, State::Failed | State::Rejected | State::Canceled)),
        )
    }

    /// Costo de las tareas del carril.
    pub fn cost(&self) -> f64 {
        self.tasks.iter().filter_map(|t| t.cost_usd).fold(0.0, |a, b| a + b)
    }
}

/// Carriles de la misión: primero el coordinador y luego cada miembro en el orden del equipo.
pub fn lanes(m: &Mission) -> Vec<Lane<'_>> {
    let coordinator = Lane {
        title: "coordinador".into(),
        agent: format!("{} · {}", m.coordinator.backend, m.coordinator.model),
        tasks: m.current_tasks().filter(|t| t.member_id == COORDINATOR).collect(),
    };
    let members = m.team.members.iter().map(|member| Lane {
        title: member.label.clone(),
        agent: format!("{} · {}", member.agent.backend, member.agent.model),
        tasks: m.current_tasks().filter(|t| t.member_id == member.id).collect(),
    });
    std::iter::once(coordinator).chain(members).collect()
}

/// Nombre corto de una tarea: la etapa para las de coordinación y planes, el encargo para las de ejecución.
///
/// @param t tarea.
/// @param max caracteres como mucho.
pub fn task_label(t: &Task, max: usize) -> String {
    match t.stage {
        Stage::Routing => "reparto".into(),
        Stage::Planning => "plan".into(),
        Stage::Consolidating => "consolidar".into(),
        Stage::Reviewing => "revisión".into(),
        Stage::Approval | Stage::Executing | Stage::Done => clip(&t.instruction, max),
    }
}

/// Símbolo del estado de una tarea.
pub fn state_glyph(s: &State) -> &'static str {
    match s {
        State::Submitted => "○",
        State::Working => "▶",
        State::InputRequired => "?",
        State::AuthRequired => "⚠",
        State::Completed => "✔",
        State::Failed | State::Rejected => "✖",
        State::Canceled => "⊘",
    }
}

/// Tono del estado de una tarea.
pub fn state_tone(s: &State) -> Tone {
    match s {
        State::Submitted => Tone::Muted,
        State::Working => Tone::Busy,
        State::InputRequired | State::AuthRequired => Tone::Warn,
        State::Completed => Tone::Good,
        State::Failed | State::Rejected => Tone::Bad,
        State::Canceled => Tone::Muted,
    }
}

/// Nombre del estado en español.
pub fn state_label(s: &State) -> &'static str {
    match s {
        State::Submitted => "en cola",
        State::Working => "en marcha",
        State::InputRequired => "necesita respuesta",
        State::AuthRequired => "pide permiso",
        State::Completed => "terminada",
        State::Failed => "falló",
        State::Canceled => "cancelada",
        State::Rejected => "rechazada",
    }
}

/// Símbolo, texto y tono de lo que una misión espera de la persona.
pub fn attention_mark(a: Attention) -> (&'static str, &'static str, Tone) {
    match a {
        Attention::Permission => ("⚠", "pide permiso", Tone::Warn),
        Attention::Question => ("?", "necesita respuesta", Tone::Warn),
        Attention::Approval => ("◇", "espera aprobación", Tone::Warn),
        Attention::Failed => ("✖", "con fallos", Tone::Bad),
        Attention::Paused => ("⏸", "pausada", Tone::Muted),
        Attention::Running => ("▶", "en marcha", Tone::Busy),
        Attention::Done => ("✔", "lista", Tone::Good),
        Attention::Canceled => ("⊘", "cancelada", Tone::Muted),
    }
}

/// La misión necesita que la persona haga algo.
pub fn urgent(a: Attention) -> bool {
    matches!(a, Attention::Permission | Attention::Question | Attention::Approval | Attention::Failed)
}

/// Orden del resumen: lo que necesita a la persona primero y, dentro de cada grupo, lo más reciente.
pub fn summary_order(rows: &[Row]) -> Vec<usize> {
    let mut idx: Vec<usize> = (0..rows.len()).collect();
    idx.sort_by(|&a, &b| rows[a].attention.cmp(&rows[b].attention).then(rows[b].updated_at.cmp(&rows[a].updated_at)));
    idx
}

/// Tareas de las que depende `tid`.
pub fn dependencies<'a>(m: &'a Mission, tid: &str) -> Vec<&'a str> {
    m.tasks.iter().find(|t| t.id == tid).map(|t| t.dependencies.iter().map(String::as_str).collect()).unwrap_or_default()
}

/// Tareas que dependen de `tid`.
pub fn dependents<'a>(m: &'a Mission, tid: &str) -> Vec<&'a str> {
    m.tasks.iter().filter(|t| t.dependencies.iter().any(|d| d == tid)).map(|t| t.id.as_str()).collect()
}

/// Ventana de tiempo de la ronda vigente: desde la primera tarea iniciada hasta ahora (o el final si ya no hay nada en marcha).
///
/// @returns (inicio, fin) en epoch; fin > inicio.
pub fn window(m: &Mission, now: u64) -> (u64, u64) {
    let current: Vec<&Task> = m.current_tasks().collect();
    let start = current.iter().filter_map(|t| t.started_at).min().unwrap_or(m.created_at);
    let open = current.iter().any(|t| t.started_at.is_some() && t.finished_at.is_none());
    let last = current.iter().filter_map(|t| t.finished_at).max().unwrap_or(start);
    let end = if open || m.stage != Stage::Done { now.max(last) } else { last };
    (start, end.max(start + 1))
}

/// Columnas `[desde, hasta)` que ocupa una tarea en una barra de `width` celdas.
///
/// @returns `None` si la tarea no empezó.
pub fn segment(t: &Task, (start, end): (u64, u64), now: u64, width: usize) -> Option<(usize, usize)> {
    let from = t.started_at?;
    let to = t.finished_at.unwrap_or(now).max(from);
    let span = (end - start) as f64;
    let col = |at: u64| (((at.saturating_sub(start)) as f64 / span) * width as f64) as usize;
    let a = col(from).min(width.saturating_sub(1));
    Some((a, col(to).clamp(a + 1, width.max(a + 1))))
}

/// Una línea del registro de eventos.
#[derive(Debug, Clone, PartialEq)]
pub struct FeedItem {
    pub at: u64,
    /// Quién: carril de la tarea o vacío si es de la misión.
    pub who: String,
    pub text: String,
    pub tone: Tone,
}

/// Nombre del carril de una tarea.
fn who(m: &Mission, task_id: Option<&str>) -> String {
    let Some(task) = task_id.and_then(|id| m.tasks.iter().find(|t| t.id == id)) else { return String::new() };
    if task.member_id == COORDINATOR {
        return "coordinador".into();
    }
    m.team.members.iter().find(|x| x.id == task.member_id).map(|x| x.label.clone()).unwrap_or_else(|| task.member_id.clone())
}

/// Texto y tono de un evento.
fn describe(m: &Mission, e: &MissionEvent) -> (String, Tone) {
    let label = e.task_id.as_deref().and_then(|id| m.tasks.iter().find(|t| t.id == id)).map(|t| task_label(t, 28)).unwrap_or_default();
    match &e.kind {
        EventKind::Created => ("misión creada".into(), Tone::Info),
        EventKind::Stage { stage } => (format!("etapa → {}", stage.label()), Tone::Info),
        EventKind::TaskState { state } => (format!("{} {label}: {}", state_glyph(state), state_label(state)), state_tone(state)),
        EventKind::Message { text } => (format!("» {text}"), Tone::Muted),
        EventKind::Tool { label } => (format!("· {label}"), Tone::Muted),
        EventKind::Permission { tool, question: true } => (format!("? pregunta ({tool})"), Tone::Warn),
        EventKind::Permission { tool, question: false } => (format!("⚠ pide permiso: {tool}"), Tone::Warn),
        EventKind::Error { text } => (format!("✖ {text}"), Tone::Bad),
        EventKind::Note { text } => (text.clone(), Tone::Info),
    }
}

/// Registro de eventos, el más reciente primero.
///
/// @param m misión.
/// @param tools incluir cada herramienta usada (si no, solo hitos).
/// @param live herramientas en memoria de las tareas en marcha (solo con `tools`).
/// @param only_task limitar a una tarea.
pub fn feed(m: &Mission, tools: bool, live: &BTreeMap<String, Vec<LiveTool>>, only_task: Option<&str>) -> Vec<FeedItem> {
    let wanted = |task: Option<&str>| only_task.is_none_or(|id| task == Some(id));
    let mut items: Vec<FeedItem> = m
        .events
        .iter()
        .filter(|e| (tools || !matches!(e.kind, EventKind::Tool { .. })) && wanted(e.task_id.as_deref()))
        .map(|e| {
            let (text, tone) = describe(m, e);
            FeedItem { at: e.at, who: who(m, e.task_id.as_deref()), text, tone }
        })
        .collect();
    if tools {
        for (tid, list) in live.iter().filter(|(tid, _)| wanted(Some(tid))) {
            let name = who(m, Some(tid));
            items.extend(list.iter().map(|l| FeedItem { at: l.at, who: name.clone(), text: format!("· {}", l.label), tone: Tone::Muted }));
        }
    }
    items.sort_by_key(|item| std::cmp::Reverse(item.at));
    items
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mission_flow::tests::planned;

    #[test]
    fn carriles_del_coordinador_y_de_cada_miembro_con_la_ronda_vigente() {
        let m = planned();
        let lanes = lanes(&m);
        assert_eq!(lanes.iter().map(|l| l.title.as_str()).collect::<Vec<_>>(), ["coordinador", "a", "b"]);
        assert_eq!(lanes[0].agent, "codex · test");
        assert_eq!(lanes[0].tasks.iter().map(|t| task_label(t, 20)).collect::<Vec<_>>(), ["reparto", "consolidar"]);
        assert_eq!(lanes[1].tasks.iter().map(|t| task_label(t, 20)).collect::<Vec<_>>(), ["plan", "implementar API"]);
        let (done, ..) = lanes[1].counts();
        assert_eq!(done, 1);
    }

    #[test]
    fn dependencias_en_ambos_sentidos() {
        let m = planned();
        let api = m.tasks.iter().find(|t| t.instruction == "implementar API").expect("api");
        let client = m.tasks.iter().find(|t| t.instruction == "implementar cliente").expect("cliente");
        assert_eq!(dependents(&m, &api.id), vec![client.id.as_str()]);
        assert_eq!(dependencies(&m, &client.id), vec![api.id.as_str()]);
        assert!(dependencies(&m, "nada").is_empty());
    }

    #[test]
    fn segmentos_en_la_ventana_de_tiempo() {
        let mut m = planned();
        m.tasks[0].started_at = Some(100);
        m.tasks[0].finished_at = Some(150);
        m.tasks[1].started_at = Some(150);
        let w = window(&m, 200);
        assert_eq!(w, (100, 200));
        assert_eq!(segment(&m.tasks[0], w, 200, 20), Some((0, 10)));
        assert_eq!(segment(&m.tasks[1], w, 200, 20), Some((10, 20)), "en marcha llega hasta ahora");
        assert_eq!(segment(&m.tasks[2], w, 200, 20), None, "sin empezar");
        m.tasks[0].finished_at = Some(100);
        assert_eq!(segment(&m.tasks[0], w, 200, 20), Some((0, 1)), "siempre al menos una celda");
    }

    #[test]
    fn el_registro_filtra_herramientas_y_ordena_lo_mas_reciente_primero() {
        let mut m = planned();
        let tid = m.tasks[1].id.clone();
        m.log(Some(&tid), EventKind::TaskState { state: State::Working }, 10);
        m.log(Some(&tid), EventKind::Tool { label: "leyendo a.rs".into() }, 11);
        m.log(None, EventKind::Stage { stage: Stage::Approval }, 12);
        let live = BTreeMap::from([(tid.clone(), vec![LiveTool { at: 13, label: "ejecutando ls".into() }])]);
        let hitos = feed(&m, false, &live, None);
        assert_eq!(hitos.len(), 2);
        assert_eq!(hitos[0].text, "etapa → aprobación");
        assert_eq!((hitos[1].who.as_str(), hitos[1].tone), ("a", Tone::Busy));
        let todo = feed(&m, true, &live, None);
        assert_eq!(todo[0].text, "· ejecutando ls", "lo vivo es lo más reciente");
        assert_eq!(feed(&m, true, &live, Some(&tid)).len(), 3, "solo la tarea elegida");
    }

    #[test]
    fn el_resumen_pone_primero_lo_que_necesita_a_la_persona() {
        let row = |id: &str, attention: Attention, updated_at: u64| Row { id: id.into(), team: String::new(), objective: String::new(), stage: Stage::Executing, paused: false, canceled: false, version: 0, done: 0, total: 0, cost_usd: 0.0, updated_at, attention };
        let rows = [row("listo", Attention::Done, 9), row("viejo", Attention::Running, 1), row("permiso", Attention::Permission, 0), row("nuevo", Attention::Running, 5)];
        let order: Vec<&str> = summary_order(&rows).into_iter().map(|i| rows[i].id.as_str()).collect();
        assert_eq!(order, ["permiso", "nuevo", "viejo", "listo"]);
        assert!(urgent(Attention::Approval) && !urgent(Attention::Running));
    }
}
