/**
 * Modelo de la vista de misiones: espejo tipado del JSON que devuelve el servicio (`src/missions.rs`).
 * Los comandos IPC lo dejan como JSON libre; aquí se valida lo mínimo para no romper la vista con datos ajenos.
 */

export type Stage = 'routing' | 'planning' | 'consolidating' | 'approval' | 'executing' | 'reviewing' | 'done';

/** Etapas en orden de avance. */
export const STAGES: readonly Stage[] = ['routing', 'planning', 'consolidating', 'approval', 'executing', 'reviewing', 'done'];

export const STAGE_LABEL: Record<Stage, string> = {
  routing: 'reparto',
  planning: 'planes',
  consolidating: 'consolidar',
  approval: 'aprobación',
  executing: 'ejecución',
  reviewing: 'revisión',
  done: 'lista',
};

/** Estados de tarea (A2A). */
export type TaskState = 'submitted' | 'working' | 'input-required' | 'auth-required' | 'completed' | 'failed' | 'canceled' | 'rejected';

/** Lo que una misión espera de la persona, de más a menos urgente. */
export type Attention = 'permission' | 'question' | 'reconcile' | 'approval' | 'failed' | 'paused' | 'running' | 'done' | 'canceled';

export const ATTENTION_ORDER: readonly Attention[] = ['permission', 'question', 'reconcile', 'approval', 'failed', 'paused', 'running', 'done', 'canceled'];

export const BACKENDS = ['claude', 'codex', 'cursor'] as const;
export type Backend = (typeof BACKENDS)[number];

/**
 * Backends que se pueden elegir: Cursor no existe en Windows nativo.
 *
 * @param cursorAvailable `false` si el servicio no puede lanzar Cursor.
 */
export function selectableBackends(cursorAvailable: boolean): readonly Backend[] {
  return cursorAvailable ? BACKENDS : BACKENDS.filter((b) => b !== 'cursor');
}

export interface Agent {
  backend: string;
  model: string;
}

export interface Member {
  id: string;
  label: string;
  path: string;
  agent: Agent;
}

export interface Team {
  id: string;
  name: string;
  members: Member[];
}

export type Part = { kind: 'text'; text: string } | { kind: 'data'; data: unknown };

export interface Message {
  role: string;
  parts: Part[];
}

export interface Artifact {
  id: string;
  name: string;
  parts: Part[];
}

/** Causa tipada de una detención. */
export type BlockReason =
  | { kind: 'empty_output'; stop_reason?: string | null; last_tool?: string | null }
  | { kind: 'turn_error'; text: string }
  | { kind: 'incomplete' }
  | { kind: 'exited'; text?: string | null }
  | { kind: 'restarted'; prior?: BlockReason | null }
  | { kind: 'permission'; tool: string }
  | { kind: 'question' }
  | { kind: 'review_invalid'; error: string }
  | { kind: 'start_failed'; text: string };

export type Outcome = 'completed' | 'skipped';

export interface Resolution {
  outcome: Outcome;
  summary: string;
  at: number;
}

export interface Task {
  id: string;
  member_id: string;
  status: { state: TaskState };
  stage: Stage;
  instruction: string;
  dependencies: string[];
  artifacts: Artifact[];
  messages: Message[];
  session_id: string;
  provider_session: string | null;
  error: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cost_usd: number | null;
  started_at: number | null;
  finished_at: number | null;
  duration_ms: number;
  turns: number;
  block?: BlockReason | null;
  blocked_at?: number | null;
  resolution?: Resolution | null;
  /** `task_blocker_v1`: la tarea detenida que bloquea a esta (dependencia, o carpeta compartida sin conciliar). */
  blocked_by?: TaskBlocker | null;
}

export interface TaskBlocker {
  kind: 'dependency' | 'folder';
  task_id: string;
  member_id?: string;
  label?: string;
  state?: string;
  /** Carpeta compartida; solo en `folder`. */
  folder?: string | null;
}

export type EventKind =
  | { kind: 'created' }
  | { kind: 'stage'; stage: Stage }
  | { kind: 'task_state'; state: TaskState }
  | { kind: 'message'; text: string }
  | { kind: 'tool'; label: string }
  | { kind: 'permission'; tool: string; question: boolean }
  | { kind: 'error'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'resolved'; outcome: Outcome; summary: string };

export type MissionEvent = { seq: number; at: number; task_id?: string | null } & EventKind;

export interface StageMark {
  stage: Stage;
  at: number;
}

export interface Mission {
  id: string;
  team: Team;
  coordinator: Agent;
  objective: string;
  stage: Stage;
  paused: boolean;
  canceled: boolean;
  version: number;
  fingerprint: string;
  plan: string;
  approval: { version: number; fingerprint: string; at: number } | null;
  tasks: Task[];
  messages: Message[];
  report: string | null;
  created_at: number;
  events: MissionEvent[];
  stage_log: StageMark[];
  revision: number;
  updated_at: number;
}

/** Fila del resumen (`Mission::overview`). */
export interface Row {
  id: string;
  team: string;
  objective: string;
  stage: Stage;
  paused: boolean;
  canceled: boolean;
  version: number;
  done: number;
  total: number;
  cost_usd: number;
  updated_at: number;
  attention: Attention;
}

/** Permiso o pregunta de un agente que espera respuesta. */
export interface Pending {
  task_id: string;
  request_id: string;
  input: Record<string, unknown>;
  question: boolean;
  tool: string;
}

/** Herramienta usada hace poco por una tarea en marcha. */
export interface LiveTool {
  at: number;
  label: string;
}

/** Pregunta de una tarjeta `question`. */
export interface PendingQuestion {
  id?: string;
  question: string;
  header?: string;
  options: string[];
  multiSelect: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Lee una misión completa del JSON del servicio.
 *
 * @param value valor desconocido (`MissionBoard.mission`).
 * @returns la misión, o `null` si no tiene la forma mínima (id, equipo, tareas).
 */
export function parseMission(value: unknown): Mission | null {
  if (!isObject(value) || typeof value.id !== 'string' || !isObject(value.team) || !Array.isArray(value.tasks)) return null;
  const m = value as unknown as Mission;
  return { ...m, events: Array.isArray(m.events) ? m.events : [], stage_log: Array.isArray(m.stage_log) ? m.stage_log : [], messages: Array.isArray(m.messages) ? m.messages : [] };
}

/**
 * Lee las filas del resumen descartando las que no tienen identificador.
 *
 * @param value `MissionBoard.overview`.
 */
export function parseRows(value: unknown): Row[] {
  if (!Array.isArray(value)) return [];
  return value.filter((r): r is Row => isObject(r) && typeof r.id === 'string' && ATTENTION_ORDER.includes(r.attention as Attention));
}

/**
 * Lee las tarjetas pendientes del tablero.
 *
 * @param value `MissionBoard.pending`.
 */
export function parsePending(value: unknown): Pending[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((p): p is Pending => isObject(p) && typeof p.task_id === 'string' && typeof p.request_id === 'string')
    .map((p) => ({ ...p, input: isObject(p.input) ? p.input : {}, tool: typeof p.tool === 'string' ? p.tool : '', question: p.question === true }));
}

/**
 * Lee los ids de las tareas en marcha.
 *
 * @param value `MissionBoard.active`.
 */
export function parseActive(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

/**
 * Lee las herramientas en vivo por tarea.
 *
 * @param value `MissionBoard.live`.
 */
export function parseLive(value: unknown): Record<string, LiveTool[]> {
  if (!isObject(value)) return {};
  const out: Record<string, LiveTool[]> = {};
  for (const [id, list] of Object.entries(value)) {
    if (Array.isArray(list)) out[id] = list.filter((t): t is LiveTool => isObject(t) && typeof t.label === 'string' && typeof t.at === 'number');
  }
  return out;
}

/**
 * Preguntas de una tarjeta `question`.
 *
 * @param p tarjeta pendiente.
 * @returns lista (vacía si la tarjeta no trae preguntas).
 */
export function questionsOf(p: Pending): PendingQuestion[] {
  const raw = p.input.questions;
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject).map((q) => ({
    id: typeof q.id === 'string' ? q.id : undefined,
    question: typeof q.question === 'string' ? q.question : '?',
    header: typeof q.header === 'string' ? q.header : undefined,
    multiSelect: q.multiSelect === true,
    options: Array.isArray(q.options) ? q.options.map((o) => (isObject(o) ? String(o.label ?? '') : String(o))).filter(Boolean) : [],
  }));
}

/**
 * Clave con la que el servicio espera la respuesta de una pregunta (`id`, o el texto si no tiene).
 *
 * @param q pregunta.
 */
export function questionKey(q: PendingQuestion): string {
  return q.id ?? q.question;
}

/**
 * Lee un equipo del JSON del servicio.
 *
 * @param value valor desconocido.
 * @returns el equipo o `null` si no es válido.
 */
export function parseTeam(value: unknown): Team | null {
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.name !== 'string' || !Array.isArray(value.members)) return null;
  const members = value.members.filter(isObject).map((m) => ({
    id: String(m.id ?? ''),
    label: String(m.label ?? ''),
    path: String(m.path ?? ''),
    agent: { backend: String((m.agent as Agent | undefined)?.backend ?? ''), model: String((m.agent as Agent | undefined)?.model ?? '') },
  }));
  return { id: value.id, name: value.name, members };
}

/**
 * Lee la lista de equipos de `team_list`.
 *
 * @param value respuesta del servicio.
 */
export function parseTeams(value: unknown): Team[] {
  return Array.isArray(value) ? value.map(parseTeam).filter((t): t is Team => t !== null) : [];
}
