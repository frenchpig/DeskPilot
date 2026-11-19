/**
 * Tipos de dominio de la UI. Los del protocolo salen de `ipc/gen/` (ts-rs, generados por la Fase 3);
 * aquí se reexportan y se añaden los modelos de vista que no existen en Rust (paneles, formularios).
 */
import type { ChatEntry, ChatItem, Interaction, JsonValue, SessionSummary } from './ipc/gen/index.ts';

export type {
  AgentCapabilities, AgentKind, ChatEntry, ChatItem, EndReason, HistoryPage, Interaction, InteractionKind, JsonValue, SessionStatus,
  SessionSummary, ToolDetail, ToolKind, ToolStatus,
} from './ipc/gen/index.ts';

/** Carga de un `Interaction` de tipo `permission` (`protocol` la deja como JSON libre). */
export interface PermissionPayload {
  request_id: string;
  tool: string;
  input: Record<string, unknown>;
  suggestions: unknown[];
  description: string;
}

export interface QuestionOption { label: string; description: string }
export interface Question { header: string; question: string; multiSelect: boolean; options: QuestionOption[] }
/** Carga de un `Interaction` de tipo `question`. */
export interface QuestionPayload { questions: Question[] }

/**
 * Lee la carga de un permiso.
 *
 * @param i interacción de tipo `permission`.
 */
export function permissionPayload(i: Interaction): PermissionPayload {
  return i.payload as unknown as PermissionPayload;
}

/**
 * Lee la carga de una pregunta.
 *
 * @param i interacción de tipo `question`.
 */
export function questionPayload(i: Interaction): QuestionPayload {
  return i.payload as unknown as QuestionPayload;
}

/** Convierte un valor tipado en `JsonValue` (los espejos de Rust usan JSON libre en `payload` y `panels`). */
export const asJson = (value: unknown): JsonValue => value as JsonValue;

export type PlanStepStatus = 'done' | 'active' | 'pending';
export interface PlanPanel { title: string; steps: { text: string; status: PlanStepStatus }[] }
export interface DiffLine { kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string; old?: number; new?: number }
export interface DiffPanel { files: { path: string; add: number; del: number; lines: DiffLine[] }[] }
export interface UsageWindow { utilization: number; resets_at: number }
/** Uso de la sesión: el contexto viene en los paneles; las ventanas de 5 h y semanal, de `usage_get`. */
export interface UsagePanel {
  five_hour?: UsageWindow;
  seven_day?: UsageWindow;
  context: { used: number; window: number };
}
/** Modelo de vista de los paneles laterales (ver `ipc/panels.ts` para su origen). */
export interface Panels { plan: PlanPanel; diff: DiffPanel; usage: UsagePanel }

/** Snapshot con los paneles ya en forma de vista (lo que construyen las fixtures de las maquetas). */
export interface MockSnapshot {
  summary: SessionSummary;
  history: { entries: ChatEntry[]; next_before: number | null };
  interactions: Interaction[];
  model: string;
  permission_mode: string;
  collaboration_mode: string;
  streaming: string;
  thinking: string;
  panels: Panels;
}

export interface ProjectNode { name: string; path: string; sessions: SessionSummary[] }

/**
 * Variante de un `ChatItem` como etiqueta discriminante.
 *
 * @param item elemento del chat.
 * @returns nombre de la variante.
 */
export function itemKind(item: ChatItem): 'User' | 'Assistant' | 'Tool' | 'Thinking' | 'Note' | 'Error' {
  return Object.keys(item)[0] as 'User' | 'Assistant' | 'Tool' | 'Thinking' | 'Note' | 'Error';
}
