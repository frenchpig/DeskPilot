//! Cálculos puros sobre una misión para dibujarla: carriles, etiquetas, ventana de tiempo y eventos.

use std::collections::BTreeMap;

use super::client::{LiveTool, Row};
use crate::missions::{Attention, Class, EventKind, Mission, MissionEvent, Outcome, Stage, State, Task, clip};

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

/// Tareas de un carril por situación, cada una con su propio símbolo.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Counts {
    /// ✔ terminadas (o saltadas a mano).
    pub done: usize,
    /// ▶ en marcha.
    pub busy: usize,
    /// ⚠ con permiso o pregunta pendiente.
    pub asking: usize,
    /// ? detenidas para conciliar.
    pub stuck: usize,
    /// ○ en cola.
    pub queued: usize,
    /// ◌ en cola detrás de una tarea detenida o fallida.
    pub blocked: usize,
    /// ✖ fallidas.
    pub failed: usize,
    /// ⊘ canceladas.
    pub off: usize,
}

impl Lane<'_> {
    /// Tareas del carril por situación; `blocked` necesita la misión para mirar dependencias.
    pub fn counts(&self, m: &Mission) -> Counts {
        let mut c = Counts::default();
        for t in &self.tasks {
            let slot = match t.status.state.class() {
                _ if t.satisfied() => &mut c.done,
                Class::Active => &mut c.busy,
                Class::NeedsHuman if t.needs_reconcile() => &mut c.stuck,
                Class::NeedsHuman => &mut c.asking,
                Class::Queued if blocked_by(m, t).is_some() => &mut c.blocked,
                Class::Queued => &mut c.queued,
                Class::Failed => &mut c.failed,
                Class::Done | Class::Off => &mut c.off,
            };
            *slot += 1;
        }
        c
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
        State::InputRequired => "espera a la persona",
        State::AuthRequired => "pide permiso",
        State::Completed => "terminada",
        State::Failed => "falló",
        State::Canceled => "cancelada",
        State::Rejected => "rechazada",
    }
}

/// Nombre de la situación de una tarea, más preciso que su estado: distingue pregunta,
/// detención por conciliar, bloqueo por dependencias y cierres manuales.
pub fn task_state_label(m: &Mission, t: &Task) -> &'static str {
    match (&t.status.state, t.resolution.as_ref().map(|r| r.outcome)) {
        (_, Some(Outcome::Skipped)) => "saltada a mano",
        (State::Completed, Some(Outcome::Completed)) => "hecha a mano",
        (State::InputRequired, _) if t.needs_reconcile() => "detenida · revisa y decide",
        (State::InputRequired, _) => "pregunta pendiente",
        (State::Submitted, _) if blocked_by(m, t).is_some() => "bloqueada",
        (s, _) => state_label(s),
    }
}

/// Símbolo de una tarea: el de su estado, o ◌ si está bloqueada detrás de otra detenida.
pub fn task_glyph(m: &Mission, t: &Task) -> &'static str {
    if t.status.state == State::Submitted && blocked_by(m, t).is_some() { "◌" } else { state_glyph(&t.status.state) }
}

/// Qué impide arrancar a una tarea en cola, si es algo que necesita a la persona.
#[derive(Debug, Clone, Copy)]
pub enum Blocker<'a> {
    /// Una dependencia detenida, fallida o cancelada.
    Dependency(&'a Task),
    /// Una tarea de escritura sin conciliar en la misma carpeta.
    Folder(&'a Task),
}

impl<'a> Blocker<'a> {
    /// La tarea que bloquea.
    pub fn task(&self) -> &'a Task {
        match self {
            Blocker::Dependency(t) | Blocker::Folder(t) => t,
        }
    }
}

/// Tarea que bloquea a `t` sin que vaya a resolverse sola. No cuenta las dependencias que
/// siguen en marcha o en cola: esperar a esas es lo normal.
pub fn blocked_by<'a>(m: &'a Mission, t: &Task) -> Option<Blocker<'a>> {
    if t.status.state != State::Submitted || t.stage != m.stage {
        return None;
    }
    let stuck = |d: &&Task| !d.satisfied() && matches!(d.status.state.class(), Class::NeedsHuman | Class::Failed | Class::Off);
    let dependency = t.dependencies.iter().filter_map(|id| m.tasks.iter().find(|x| &x.id == id)).find(stuck);
    if let Some(d) = dependency {
        return Some(Blocker::Dependency(d));
    }
    if t.stage != Stage::Executing {
        return None;
    }
    let path = crate::mission_runtime::folder(m, t)?;
    crate::mission_runtime::uncertain_overlap(std::iter::once(m), &t.id, &path, |_| false).map(|(_, x)| Blocker::Folder(x))
}

/// Por qué está detenida una tarea, en una línea; honesto si no quedó registrado.
pub fn task_cause(t: &Task) -> String {
    match (&t.block, &t.error) {
        (Some(b), _) => b.describe(),
        (None, Some(e)) => clip(e, 200),
        (None, None) => "sin causa registrada (se detuvo con una versión anterior del servicio)".into(),
    }
}

/// Siguiente paso recomendado para una tarea detenida.
pub fn task_hint(t: &Task) -> &'static str {
    t.block.as_ref().map(|b| b.hint()).unwrap_or("revisa los cambios en la carpeta y reintenta, o márcala como hecha")
}

/// Tareas de la ronda vigente detenidas para conciliar o fallidas, en orden.
pub fn stuck_tasks(m: &Mission) -> Vec<&Task> {
    m.current_tasks().filter(|t| t.stage == m.stage && (t.needs_reconcile() || (t.status.state.class() == Class::Failed && t.resolution.is_none()))).collect()
}

/// Tareas que esperan, directa o indirectamente, a `tid`.
pub fn waiting_on(m: &Mission, tid: &str) -> usize {
    let mut seen: Vec<&str> = vec![tid];
    let mut i = 0;
    while i < seen.len() {
        let id = seen[i];
        for t in m.current_tasks().filter(|t| t.dependencies.iter().any(|d| d == id)) {
            if !seen.contains(&t.id.as_str()) {
                seen.push(&t.id);
            }
        }
        i += 1;
    }
    seen.len() - 1
}

/// Símbolo, texto y tono de lo que una misión espera de la persona.
pub fn attention_mark(a: Attention) -> (&'static str, &'static str, Tone) {
    match a {
        Attention::Permission => ("⚠", "pide permiso", Tone::Warn),
        Attention::Question => ("?", "tiene una pregunta", Tone::Warn),
        Attention::Reconcile => ("?", "tarea detenida", Tone::Warn),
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
    matches!(a, Attention::Permission | Attention::Question | Attention::Reconcile | Attention::Approval | Attention::Failed)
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

/// Tareas de la misión por id, para no buscarlas una a una en cada evento.
type TaskIndex<'a> = BTreeMap<&'a str, &'a Task>;

/// Nombre del carril de una tarea.
fn who(m: &Mission, index: &TaskIndex, task_id: Option<&str>) -> String {
    let Some(task) = task_id.and_then(|id| index.get(id)) else { return String::new() };
    if task.member_id == COORDINATOR {
        return "coordinador".into();
    }
    m.team.members.iter().find(|x| x.id == task.member_id).map(|x| x.label.clone()).unwrap_or_else(|| task.member_id.clone())
}

/// Texto y tono de un evento.
fn describe(index: &TaskIndex, e: &MissionEvent) -> (String, Tone) {
    let label = e.task_id.as_deref().and_then(|id| index.get(id)).map(|t| task_label(t, 28)).unwrap_or_default();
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
        EventKind::Resolved { outcome: Outcome::Completed, summary } => (format!("✋ {label}: hecha a mano · {summary}"), Tone::Warn),
        EventKind::Resolved { outcome: Outcome::Skipped, summary } => (format!("✋ {label}: saltada · {summary}"), Tone::Warn),
        EventKind::AcceptedManually { report } => (format!("✋ informe aceptado · {report}"), Tone::Good),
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
    let index: TaskIndex = m.tasks.iter().map(|t| (t.id.as_str(), t)).collect();
    let mut items: Vec<FeedItem> = m
        .events
        .iter()
        .filter(|e| (tools || !matches!(e.kind, EventKind::Tool { .. })) && wanted(e.task_id.as_deref()))
        .map(|e| {
            let (text, tone) = describe(&index, e);
            FeedItem { at: e.at, who: who(m, &index, e.task_id.as_deref()), text, tone }
        })
        .collect();
    if tools {
        for (tid, list) in live.iter().filter(|(tid, _)| wanted(Some(tid))) {
            let name = who(m, &index, Some(tid));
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
        assert_eq!(lanes[1].counts(&m).done, 1);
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
    fn tarea_detenida_se_nombra_por_su_causa_y_bloquea_a_sus_dependientes() {
        use crate::missions::BlockReason;
        let mut m = planned();
        m.approve(m.version, &m.fingerprint.clone()).unwrap();
        let api = m.tasks.iter().position(|t| t.instruction == "implementar API").unwrap();
        let client = m.tasks.iter().position(|t| t.instruction == "implementar cliente").unwrap();
        assert!(blocked_by(&m, &m.tasks[client]).is_none(), "esperar a una tarea en cola es normal");
        m.tasks[api].block(BlockReason::EmptyOutput { stop_reason: None, last_tool: None }, State::InputRequired);
        assert_eq!(task_state_label(&m, &m.tasks[api]), "detenida · revisa y decide");
        assert!(task_cause(&m.tasks[api]).contains("sin texto final"));
        let blocker = blocked_by(&m, &m.tasks[client]).expect("bloqueada");
        assert_eq!(blocker.task().id, m.tasks[api].id);
        assert_eq!((task_state_label(&m, &m.tasks[client]), task_glyph(&m, &m.tasks[client])), ("bloqueada", "◌"));
        assert_eq!(waiting_on(&m, &m.tasks[api].id), 1);
        assert_eq!(stuck_tasks(&m).len(), 1);
        let lanes = lanes(&m);
        let (a, b) = (lanes[1].counts(&m), lanes[2].counts(&m));
        assert_eq!((a.stuck, a.asking, b.blocked, b.queued), (1, 0, 1, 0), "? y ◌ separados de ⚠ y ○");
        m.tasks[api].block(BlockReason::Question, State::InputRequired);
        assert_eq!(task_state_label(&m, &m.tasks[api]), "pregunta pendiente");
        let mut legacy = m.tasks[api].clone();
        (legacy.block, legacy.error) = (None, None);
        assert!(task_cause(&legacy).contains("versión anterior"), "honesto sin causa registrada");
    }

    #[test]
    fn el_resumen_pone_primero_lo_que_necesita_a_la_persona() {
        let row = |id: &str, attention: Attention, updated_at: u64| Row { id: id.into(), team: String::new(), objective: String::new(), stage: Stage::Executing, paused: false, canceled: false, version: 0, done: 0, total: 0, cost_usd: 0.0, updated_at, attention };
        let rows = [row("listo", Attention::Done, 9), row("viejo", Attention::Running, 1), row("permiso", Attention::Permission, 0), row("nuevo", Attention::Running, 5)];
        let order: Vec<&str> = summary_order(&rows).into_iter().map(|i| rows[i].id.as_str()).collect();
        assert_eq!(order, ["permiso", "nuevo", "viejo", "listo"]);
        assert!(urgent(Attention::Approval) && urgent(Attention::Reconcile) && !urgent(Attention::Running));
        assert_ne!(attention_mark(Attention::Reconcile).1, attention_mark(Attention::Question).1, "detenida no es pregunta");
    }
}
