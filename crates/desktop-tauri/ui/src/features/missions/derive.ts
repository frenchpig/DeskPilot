/**
 * Cálculos puros sobre una misión para dibujarla (port de `src/missions_view/derive.rs`):
 * carriles, etiquetas, ventana de tiempo y registro de eventos. Sin DOM ni stores.
 */
import {
  ATTENTION_ORDER, STAGE_LABEL, type Attention, type BlockReason, type LiveTool, type Mission, type MissionEvent, type Row, type Stage, type Task, type TaskState,
} from './model.ts';

/** Identificador del coordinador como miembro de las tareas. */
export const COORDINATOR = 'coordinator';

/** Tono con el que se pinta algo; la vista lo traduce a los tokens de la piel. */
export type Tone = 'good' | 'busy' | 'warn' | 'bad' | 'info' | 'muted';

/** Clase de un estado: agrupa para contar, ordenar y decidir qué se puede hacer. */
export type StateClass = 'queued' | 'active' | 'needs-human' | 'failed' | 'done' | 'off';

/**
 * Clase de un estado de tarea.
 *
 * @param s estado A2A.
 */
export function stateClass(s: TaskState): StateClass {
  switch (s) {
    case 'submitted': return 'queued';
    case 'working': return 'active';
    case 'input-required':
    case 'auth-required': return 'needs-human';
    case 'failed':
    case 'rejected': return 'failed';
    case 'completed': return 'done';
    case 'canceled': return 'off';
  }
}

/** Causas que esperan una tarjeta (permiso o pregunta), no una conciliación. */
export function awaitsCard(b: BlockReason | null | undefined): boolean {
  return b?.kind === 'permission' || b?.kind === 'question';
}

/** Tarea detenida esperando conciliación (no una tarjeta). */
export function needsReconcile(t: Task): boolean {
  return t.status.state === 'input-required' && !awaitsCard(t.block);
}

/** Satisface a sus dependientes: terminó bien o una persona la saltó. */
export function satisfied(t: Task): boolean {
  return t.status.state === 'completed' || t.resolution?.outcome === 'skipped';
}

/** Tareas de la ronda vigente (las de rondas reemplazadas quedan en `done`). */
export function currentTasks(m: Mission): Task[] {
  return m.tasks.filter((t) => t.stage !== 'done');
}

/** Tareas completadas y totales de la ronda vigente. */
export function progress(m: Mission): [done: number, total: number] {
  const current = currentTasks(m);
  return [current.filter(satisfied).length, current.length];
}

/** Costo acumulado de todas las tareas, incluidas las de rondas anteriores. */
export function missionCost(m: Mission): number {
  return m.tasks.reduce((sum, t) => sum + (t.cost_usd ?? 0), 0);
}

/** Qué necesita de la persona ahora mismo. */
export function attentionOf(m: Mission): Attention {
  if (m.canceled) return 'canceled';
  const waiting = currentTasks(m).filter((t) => stateClass(t.status.state) === 'needs-human');
  if (waiting.some((t) => t.status.state === 'auth-required')) return 'permission';
  if (waiting.some((t) => !needsReconcile(t))) return 'question';
  if (waiting.length > 0) return 'reconcile';
  if (m.stage === 'approval' && !m.paused) return 'approval';
  if (currentTasks(m).some((t) => stateClass(t.status.state) === 'failed')) return 'failed';
  if (m.stage === 'done') return 'done';
  return m.paused ? 'paused' : 'running';
}

/** Un carril: el coordinador o un miembro, con sus tareas de la ronda vigente. */
export interface Lane {
  id: string;
  title: string;
  /** `backend · modelo`. */
  agent: string;
  tasks: Task[];
}

/** Tareas de un carril por situación. */
export interface Counts {
  done: number;
  busy: number;
  asking: number;
  stuck: number;
  queued: number;
  blocked: number;
  failed: number;
  off: number;
}

/**
 * Carriles de la misión: primero el coordinador y luego cada miembro en el orden del equipo.
 *
 * @param m misión.
 */
export function lanesOf(m: Mission): Lane[] {
  const current = currentTasks(m);
  const coordinator: Lane = {
    id: COORDINATOR,
    title: 'coordinador',
    agent: `${m.coordinator.backend} · ${m.coordinator.model}`,
    tasks: current.filter((t) => t.member_id === COORDINATOR),
  };
  const members = m.team.members.map((member): Lane => ({
    id: member.id,
    title: member.label,
    agent: `${member.agent.backend} · ${member.agent.model}`,
    tasks: current.filter((t) => t.member_id === member.id),
  }));
  return [coordinator, ...members];
}

/**
 * Cuenta las tareas del carril por situación; `blocked` necesita la misión para mirar dependencias.
 *
 * @param lane carril.
 * @param m misión.
 */
export function countsOf(lane: Lane, m: Mission): Counts {
  const c: Counts = { done: 0, busy: 0, asking: 0, stuck: 0, queued: 0, blocked: 0, failed: 0, off: 0 };
  for (const t of lane.tasks) {
    const cls = stateClass(t.status.state);
    if (satisfied(t)) c.done++;
    else if (cls === 'active') c.busy++;
    else if (cls === 'needs-human') needsReconcile(t) ? c.stuck++ : c.asking++;
    else if (cls === 'queued') blockedBy(m, t) ? c.blocked++ : c.queued++;
    else if (cls === 'failed') c.failed++;
    else c.off++;
  }
  return c;
}

/** Costo de las tareas del carril. */
export function laneCost(lane: Lane): number {
  return lane.tasks.reduce((sum, t) => sum + (t.cost_usd ?? 0), 0);
}

/**
 * Recorta un texto a `max` caracteres colapsando espacios (como `missions::clip`).
 *
 * @param text texto de origen.
 * @param max longitud máxima.
 */
export function clip(text: string, max: number): string {
  const flat = text.split(/\s+/).filter(Boolean).join(' ');
  const chars = [...flat];
  return chars.length <= max ? flat : `${chars.slice(0, Math.max(0, max - 1)).join('')}…`;
}

/**
 * Nombre corto de una tarea: la etapa para las de coordinación y planes, el encargo para las de ejecución.
 *
 * @param t tarea.
 * @param max caracteres como mucho.
 */
export function taskLabel(t: Task, max: number): string {
  switch (t.stage) {
    case 'routing': return 'reparto';
    case 'planning': return 'plan';
    case 'consolidating': return 'consolidar';
    case 'reviewing': return 'revisión';
    default: return clip(t.instruction, max);
  }
}

const GLYPH: Record<TaskState, string> = {
  submitted: '○', working: '▶', 'input-required': '?', 'auth-required': '⚠', completed: '✔', failed: '✖', rejected: '✖', canceled: '⊘',
};

/** Símbolo del estado de una tarea. */
export function stateGlyph(s: TaskState): string {
  return GLYPH[s];
}

const TONE: Record<TaskState, Tone> = {
  submitted: 'muted', working: 'busy', 'input-required': 'warn', 'auth-required': 'warn', completed: 'good', failed: 'bad', rejected: 'bad', canceled: 'muted',
};

/** Tono del estado de una tarea. */
export function stateTone(s: TaskState): Tone {
  return TONE[s];
}

const LABEL: Record<TaskState, string> = {
  submitted: 'en cola', working: 'en marcha', 'input-required': 'espera a la persona', 'auth-required': 'pide permiso',
  completed: 'terminada', failed: 'falló', canceled: 'cancelada', rejected: 'rechazada',
};

/** Nombre del estado en español. */
export function stateLabel(s: TaskState): string {
  return LABEL[s];
}

/** Relación de una tarea con la elegida, para resaltar dependencias. */
export type Relation = 'selected' | 'dependency' | 'dependent' | 'none';

/** Tarea que bloquea a otra en cola sin que vaya a resolverse sola. */
export interface Blocker {
  /** `dependency`: una dependencia detenida; `folder`: la carpeta compartida con una tarea sin conciliar. */
  kind: 'dependency' | 'folder';
  /** La tarea detenida, si está en la misión que se muestra. */
  task: Task | null;
  /** Nombre del miembro o de la tarea detenida. */
  label: string;
  /** Estado de la tarea detenida. */
  state: string;
  /** Carpeta compartida (solo `folder`). */
  folder: string | null;
}

/**
 * Tarea que bloquea a `t`. Con `task_blocker_v1` el servicio informa `blocked_by` (dependencia detenida o carpeta
 * compartida sin conciliar). Sin él se deduce solo la dependencia detenida, fallida o cancelada: esperar a las que
 * siguen en marcha o en cola es lo normal.
 *
 * @param m misión.
 * @param t tarea a comprobar.
 */
export function blockedBy(m: Mission, t: Task): Blocker | null {
  const given = t.blocked_by;
  if (given && (given.kind === 'dependency' || given.kind === 'folder')) {
    return {
      kind: given.kind, task: m.tasks.find((x) => x.id === given.task_id) ?? null, label: given.label ?? '', state: given.state ?? '',
      folder: given.kind === 'folder' ? (given.folder ?? null) : null,
    };
  }
  if (t.status.state !== 'submitted' || t.stage !== m.stage) return null;
  const stuck = (d: Task): boolean => !satisfied(d) && ['needs-human', 'failed', 'off'].includes(stateClass(d.status.state));
  const dep = t.dependencies.map((id) => m.tasks.find((x) => x.id === id)).find((d): d is Task => d !== undefined && stuck(d));
  return dep ? { kind: 'dependency', task: dep, label: taskLabel(dep, 30), state: dep.status.state, folder: null } : null;
}

/**
 * Frase del bloqueo para el detalle y las bandas.
 *
 * @param m misión.
 * @param b bloqueo.
 */
export function describeBlocker(m: Mission, b: Blocker): string {
  const state = (LABEL as Record<string, string>)[b.state] ?? b.state;
  const what = b.task ? `«${taskLabel(b.task, 30)}» (${taskStateLabel(m, b.task)})` : `«${b.label}»${state ? ` (${state})` : ''}`;
  return b.kind === 'folder' ? `comparte la carpeta${b.folder ? ` ${b.folder}` : ''} con ${what}, que está sin conciliar` : `depende de ${what}`;
}

/** Tareas de la ronda vigente bloqueadas por otra (dependencia o carpeta), con su bloqueo. */
export function blockedTasks(m: Mission): { task: Task; blocker: Blocker }[] {
  return currentTasks(m).flatMap((task) => {
    const blocker = blockedBy(m, task);
    return blocker ? [{ task, blocker }] : [];
  });
}

/**
 * Nombre de la situación de una tarea, más preciso que su estado: distingue pregunta,
 * detención por conciliar, bloqueo por dependencias y cierres manuales.
 */
export function taskStateLabel(m: Mission, t: Task): string {
  const outcome = t.resolution?.outcome;
  if (outcome === 'skipped') return 'saltada a mano';
  if (t.status.state === 'completed' && outcome === 'completed') return 'hecha a mano';
  if (t.status.state === 'input-required') return needsReconcile(t) ? 'detenida · revisa y decide' : 'pregunta pendiente';
  if (t.status.state === 'submitted' && blockedBy(m, t)) return 'bloqueada';
  return stateLabel(t.status.state);
}

/** Símbolo de una tarea: el de su estado, o ◌ si está bloqueada detrás de otra detenida. */
export function taskGlyph(m: Mission, t: Task): string {
  return t.status.state === 'submitted' && blockedBy(m, t) ? '◌' : stateGlyph(t.status.state);
}

/**
 * Causa legible en una línea de una detención, sin contenido de herramientas.
 *
 * @param b causa tipada.
 */
export function describeBlock(b: BlockReason): string {
  switch (b.kind) {
    case 'empty_output': {
      let text = 'el turno terminó sin texto final';
      if (b.stop_reason) text += ` (motivo: ${b.stop_reason})`;
      if (b.last_tool) text += `; última herramienta: ${clip(b.last_tool, 80)}`;
      return text;
    }
    case 'turn_error': return `error del proveedor: ${clip(b.text, 200)}`;
    case 'incomplete': return 'el agente no confirmó que terminó (falta complete:true con resumen)';
    case 'exited': return b.text ? `el proceso terminó sin resultado: ${clip(b.text, 200)}` : 'el proceso terminó sin resultado';
    case 'restarted': return b.prior ? `servicio reiniciado; antes: ${describeBlock(b.prior)}` : 'servicio reiniciado con la tarea en curso';
    case 'permission': return `espera permiso para ${b.tool}`;
    case 'question': return 'el agente hizo una pregunta';
    case 'review_invalid': return `respuesta del coordinador inválida: ${clip(b.error, 200)}`;
    case 'start_failed': return `no arrancó: ${clip(b.text, 200)}`;
  }
}

/** Por qué está detenida una tarea, en una línea; honesto si no quedó registrado. */
export function taskCause(t: Task): string {
  if (t.block) return describeBlock(t.block);
  if (t.error) return clip(t.error, 200);
  return 'sin causa registrada (se detuvo con una versión anterior del servicio)';
}

/** Siguiente paso recomendado para una tarea detenida. */
export function taskHint(t: Task): string {
  switch (t.block?.kind) {
    case 'permission':
    case 'question': return 'responde la tarjeta pendiente';
    case 'start_failed': return 'corrige la configuración del agente y reintenta';
    case 'review_invalid': return 'reintenta para que el coordinador responda de nuevo';
    default: return 'revisa los cambios en la carpeta y reintenta, o márcala como hecha';
  }
}

/** Tareas de la ronda vigente detenidas para conciliar o fallidas, en orden. */
export function stuckTasks(m: Mission): Task[] {
  return currentTasks(m).filter((t) => t.stage === m.stage && (needsReconcile(t) || (stateClass(t.status.state) === 'failed' && !t.resolution)));
}

/** Tareas que esperan, directa o indirectamente, a `taskId`. */
export function waitingOn(m: Mission, taskId: string): number {
  const seen = [taskId];
  for (let i = 0; i < seen.length; i++) {
    for (const t of currentTasks(m)) {
      if (t.dependencies.includes(seen[i]) && !seen.includes(t.id)) seen.push(t.id);
    }
  }
  return seen.length - 1;
}

/** Símbolo, texto y tono de lo que una misión espera de la persona. */
export function attentionMark(a: Attention): { glyph: string; label: string; tone: Tone } {
  switch (a) {
    case 'permission': return { glyph: '⚠', label: 'pide permiso', tone: 'warn' };
    case 'question': return { glyph: '?', label: 'tiene una pregunta', tone: 'warn' };
    case 'reconcile': return { glyph: '?', label: 'tarea detenida', tone: 'warn' };
    case 'approval': return { glyph: '◇', label: 'espera aprobación', tone: 'warn' };
    case 'failed': return { glyph: '✖', label: 'con fallos', tone: 'bad' };
    case 'paused': return { glyph: '⏸', label: 'pausada', tone: 'muted' };
    case 'running': return { glyph: '▶', label: 'en marcha', tone: 'busy' };
    case 'done': return { glyph: '✔', label: 'lista', tone: 'good' };
    case 'canceled': return { glyph: '⊘', label: 'cancelada', tone: 'muted' };
  }
}

/** La misión necesita que la persona haga algo. */
export function urgent(a: Attention): boolean {
  return ['permission', 'question', 'reconcile', 'approval', 'failed'].includes(a);
}

/**
 * Orden del resumen: lo que necesita a la persona primero y, dentro de cada grupo, lo más reciente.
 *
 * @param rows filas del tablero.
 * @returns copia ordenada.
 */
export function summaryOrder(rows: readonly Row[]): Row[] {
  return [...rows].sort((a, b) => ATTENTION_ORDER.indexOf(a.attention) - ATTENTION_ORDER.indexOf(b.attention) || b.updated_at - a.updated_at);
}

/** Tareas de las que depende `taskId`. */
export function dependenciesOf(m: Mission, taskId: string): string[] {
  return m.tasks.find((t) => t.id === taskId)?.dependencies ?? [];
}

/** Tareas que dependen de `taskId`. */
export function dependentsOf(m: Mission, taskId: string): string[] {
  return m.tasks.filter((t) => t.dependencies.includes(taskId)).map((t) => t.id);
}

/**
 * Ventana de tiempo de la ronda vigente: desde la primera tarea iniciada hasta ahora
 * (o el final si ya no hay nada en marcha).
 *
 * @param m misión.
 * @param now epoch en segundos.
 * @returns `[inicio, fin]` con fin > inicio.
 */
export function windowOf(m: Mission, now: number): [number, number] {
  const current = currentTasks(m);
  const starts = current.map((t) => t.started_at).filter((v): v is number => v !== null);
  const start = starts.length > 0 ? Math.min(...starts) : m.created_at;
  const open = current.some((t) => t.started_at !== null && t.finished_at === null);
  const finishes = current.map((t) => t.finished_at).filter((v): v is number => v !== null);
  const last = finishes.length > 0 ? Math.max(...finishes) : start;
  const end = open || m.stage !== 'done' ? Math.max(now, last) : last;
  return [start, Math.max(end, start + 1)];
}

/**
 * Tramo `[desde, hasta)` en porcentaje de la barra que ocupa una tarea.
 *
 * @param t tarea.
 * @param window ventana de la misión.
 * @param now epoch en segundos.
 * @returns `null` si la tarea no empezó; si no, `left` y `width` en 0..100 (al menos 1,5 % de ancho).
 */
export function segment(t: Task, [start, end]: [number, number], now: number): { left: number; width: number } | null {
  if (t.started_at === null) return null;
  const to = Math.max(t.finished_at ?? now, t.started_at);
  const span = end - start;
  const left = Math.min(98.5, (Math.max(0, t.started_at - start) / span) * 100);
  const right = Math.min(100, (Math.max(0, to - start) / span) * 100);
  return { left, width: Math.max(1.5, right - left) };
}

/** Máximo de líneas que muestra el registro de eventos (las más recientes). */
export const FEED_LIMIT = 200;

/** Una línea del registro de eventos. */
export interface FeedItem {
  /** Identidad estable de la línea entre actualizaciones (evento por `seq`, herramienta viva por contenido). */
  key: string;
  at: number;
  /** Quién: carril de la tarea o vacío si es de la misión. */
  who: string;
  /** Clave del icono (ver `StateIcon`). */
  glyph: string;
  text: string;
  tone: Tone;
}

/** Nombre del carril de una tarea. */
export function laneName(m: Mission, taskId: string | null | undefined): string {
  const task = taskId ? m.tasks.find((t) => t.id === taskId) : undefined;
  if (!task) return '';
  if (task.member_id === COORDINATOR) return 'coordinador';
  return m.team.members.find((x) => x.id === task.member_id)?.label ?? task.member_id;
}

function describeEvent(m: Mission, e: MissionEvent): { glyph: string; text: string; tone: Tone } {
  const task = e.task_id ? m.tasks.find((t) => t.id === e.task_id) : undefined;
  const label = task ? taskLabel(task, 28) : '';
  switch (e.kind) {
    case 'created': return { glyph: '→', text: 'misión creada', tone: 'info' };
    case 'stage': return { glyph: '→', text: `etapa: ${STAGE_LABEL[e.stage]}`, tone: 'info' };
    case 'task_state': return { glyph: stateGlyph(e.state), text: `${label}: ${stateLabel(e.state)}`, tone: stateTone(e.state) };
    case 'message': return { glyph: '»', text: e.text, tone: 'muted' };
    case 'tool': return { glyph: '·', text: e.label, tone: 'muted' };
    case 'permission': return { glyph: e.question ? '?' : '⚠', text: e.question ? `pregunta (${e.tool})` : `pide permiso: ${e.tool}`, tone: 'warn' };
    case 'error': return { glyph: '✖', text: e.text, tone: 'bad' };
    case 'note': return { glyph: '→', text: e.text, tone: 'info' };
    case 'resolved': return { glyph: '✋', text: `${label}: ${e.outcome === 'completed' ? 'hecha a mano' : 'saltada'} · ${e.summary}`, tone: 'warn' };
  }
}

/**
 * Registro de eventos, el más reciente primero.
 *
 * @param m misión.
 * @param tools incluir cada herramienta usada (si no, solo hitos).
 * @param live herramientas en memoria de las tareas en marcha (solo con `tools`).
 * @param onlyTask limitar a una tarea.
 * @param limit tope de líneas devueltas (las más recientes).
 */
export function feedOf(
  m: Mission,
  tools: boolean,
  live: Record<string, LiveTool[]>,
  onlyTask: string | null = null,
  limit: number = FEED_LIMIT,
): FeedItem[] {
  const wanted = (id: string | null | undefined): boolean => onlyTask === null || id === onlyTask;
  const items: FeedItem[] = m.events
    .filter((e) => (tools || e.kind !== 'tool') && wanted(e.task_id))
    .map((e) => ({ key: `e${e.seq}`, at: e.at, who: laneName(m, e.task_id), ...describeEvent(m, e) }));
  if (tools) {
    const seen = new Map<string, number>();
    for (const [id, list] of Object.entries(live)) {
      if (!wanted(id)) continue;
      const who = laneName(m, id);
      for (const l of list) {
        const base = `l${id}|${l.at}|${l.label}`;
        const n = seen.get(base) ?? 0;
        seen.set(base, n + 1);
        items.push({ key: `${base}#${n}`, at: l.at, who, glyph: '·', text: l.label, tone: 'muted' });
      }
    }
  }
  return items.sort((a, b) => b.at - a.at).slice(0, Math.max(0, limit));
}

/**
 * Si la franja de estado ofrece «Reanudar» (misión pausada, no cancelada ni terminada),
 * para no repetir el botón en la cabecera.
 *
 * @param m misión.
 */
export function bandOffersResume(m: Mission): boolean {
  return m.paused && !m.canceled && m.stage !== 'done';
}

/**
 * Tiempo relativo corto: `ahora`, `5m`, `3h`, `2d`.
 *
 * @param now epoch en segundos.
 * @param then epoch en segundos.
 */
export function ago(now: number, then: number): string {
  const secs = Math.max(0, now - then);
  if (secs < 60) return 'ahora';
  if (secs < 3600) return `${Math.floor(secs / 60)}m`;
  if (secs < 86_400) return `${Math.floor(secs / 3600)}h`;
  return `${Math.floor(secs / 86_400)}d`;
}

/** Tiempo relativo para frases: `ahora` o `hace 5m`. */
export function since(now: number, then: number): string {
  const a = ago(now, then);
  return a === 'ahora' ? a : `hace ${a}`;
}

/**
 * Duración larga legible (`1 h 05 min`, `3 min 20 s`, `45 s`).
 *
 * @param ms milisegundos.
 */
export function longElapsed(ms: number): string {
  const s = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${String(s % 60).padStart(2, '0')} s`;
  return `${s} s`;
}

/** Etapa actual de la misión con su antigüedad, para la barra de etapas. */
export function stageSince(m: Mission, stage: Stage): number | null {
  const mark = [...m.stage_log].reverse().find((s) => s.stage === stage);
  return mark ? mark.at : null;
}

/**
 * Plan conjunto, tareas de ejecución e informe, en Markdown.
 *
 * @param m misión.
 */
export function planMarkdown(m: Mission): string {
  let text = m.plan.trim() === '' ? '_El coordinador aún no propuso un plan._' : m.plan;
  const tasks = currentTasks(m).filter((t) => t.stage === 'executing').map((t) => `- **${laneName(m, t.id)}**: ${t.instruction}`);
  if (tasks.length > 0) text += `\n\n## Tareas\n\n${tasks.join('\n')}`;
  if (m.report) text += `\n\n## Informe\n\n${m.report}`;
  return text;
}

/** Texto final entregado por una tarea (último artefacto). */
export function taskOutput(t: Task): string {
  const last = t.artifacts[t.artifacts.length - 1];
  if (!last) return '';
  return last.parts.filter((p): p is { kind: 'text'; text: string } => p.kind === 'text').map((p) => p.text).join('\n');
}

/** Mensajes de texto del agente en una tarea, del más antiguo al más reciente. */
export function agentMessages(t: Task): string[] {
  return t.messages.filter((m) => m.role === 'agent').flatMap((m) => m.parts).filter((p): p is { kind: 'text'; text: string } => p.kind === 'text').map((p) => p.text);
}
