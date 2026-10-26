/**
 * Tipos espejo de `crates/protocol` y `crates/core` (serde por defecto: enums
 * con etiqueta externa). En producción los genera `ts-rs`; aquí se escriben a mano
 * para que las maquetas usen la forma real de `SessionSnapshot` y `ChatItem`.
 */

export type AgentKind = 'claude' | 'codex' | 'cursor';
export type SessionStatus = 'starting' | 'idle' | 'busy' | 'waiting' | 'interrupted' | 'ended';
export type ToolKind = 'Search' | 'Edit' | 'Shell' | 'Spawn' | 'Web' | 'Other';
export type ToolStatus = 'Running' | 'Done' | 'Failed';

export type ChatItem =
  | { User: string }
  | { Assistant: string }
  | { Tool: { id: string; name: string; label: string; kind: ToolKind; status: ToolStatus; detail: string } }
  | { Note: string }
  | { Error: string };

export interface ChatEntry { sequence: number; item: ChatItem }
export interface HistoryPage { entries: ChatEntry[]; next_before: number | null }

export interface AgentCapabilities {
  compact: boolean;
  permissions: boolean;
  questions: boolean;
  images: boolean;
  model_selection: boolean;
  collaboration_mode: boolean;
  accepts_while_busy: boolean;
}

export interface SessionSummary {
  id: string;
  label: string;
  project: string;
  cwd: string;
  agent: AgentKind;
  status: SessionStatus;
  revision: number;
  capabilities: AgentCapabilities;
}

export type InteractionKind = 'permission' | 'question' | 'plan';

export interface PermissionPayload {
  request_id: string;
  tool: string;
  input: Record<string, unknown>;
  suggestions: unknown[];
  description: string;
}

export interface QuestionOption { label: string; description: string }
export interface Question { header: string; question: string; multiSelect: boolean; options: QuestionOption[] }
export interface QuestionPayload { questions: Question[] }

export interface Interaction {
  id: string;
  revision: number;
  kind: InteractionKind;
  payload: PermissionPayload | QuestionPayload;
}

export type PlanStepStatus = 'done' | 'active' | 'pending';
export interface PlanPanel { title: string; steps: { text: string; status: PlanStepStatus }[] }
export interface DiffLine { kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string; old?: number; new?: number }
export interface DiffPanel { files: { path: string; add: number; del: number; lines: DiffLine[] }[] }
export interface UsageWindow { utilization: number; resets_at: number }
export interface UsagePanel {
  five_hour: UsageWindow;
  seven_day: UsageWindow;
  context: { used: number; window: number };
}
export interface Panels { plan: PlanPanel; diff: DiffPanel; usage: UsagePanel }

export interface SessionSnapshot {
  summary: SessionSummary;
  history: HistoryPage;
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
export function itemKind(item: ChatItem): 'User' | 'Assistant' | 'Tool' | 'Note' | 'Error' {
  return Object.keys(item)[0] as 'User' | 'Assistant' | 'Tool' | 'Note' | 'Error';
}
