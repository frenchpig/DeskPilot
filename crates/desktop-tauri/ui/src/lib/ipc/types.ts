/**
 * Tipos provisionales del contrato IPC entre el núcleo Tauri y la UI.
 *
 * La Fase 3 genera los definitivos con `ts-rs` en `ipc/gen/`; cuando existan, estos tipos se
 * reducen a reexportarlos. La forma de `SnapshotDelta` es la que devuelve `sessions_snapshot`
 * del servicio (`src/shared_sessions.rs::snapshot_delta`); `SyncMsg` usa la misma etiqueta
 * adyacente que `protocol` (`#[serde(tag = "type", content = "data", rename_all = "snake_case")]`).
 */
import type { HistoryPage, Interaction, Panels, SessionSummary } from '../types.ts';
import type { KeysCfg } from '../keys/config.ts';

export type ConnectionState = 'connecting' | 'connected' | 'degraded' | 'reconnecting' | 'offline';

export interface ConnectionStatus {
  state: ConnectionState;
  transport: 'unix' | 'wsl' | 'mock';
  /** `FEATURES` anunciadas por el servicio (`sessions_watch_wait_v1`, `snapshot_delta_v1`, `library_v1`...). */
  features: string[];
  latency_ms: number | null;
  /** Reintento en curso (0 si no hay). */
  attempt: number;
  message: string | null;
}

/** Respuesta de `sessions_snapshot` con `after_rev` (y la que empuja el núcleo en `SyncMsg::Delta`). */
export interface SnapshotDelta {
  /** `false`: el cliente debe reemplazar su copia (resync). */
  delta: boolean;
  history_rev: number;
  /** Primer índice visible del transcript; cambia con `/clear`. */
  history_epoch: number;
  /** Identifica la ejecución del servicio; si cambia, la revisión anterior ya no vale. */
  history_instance: string;
  summary: SessionSummary;
  history: HistoryPage;
  interactions: Interaction[];
  model: string;
  permission_mode: string;
  collaboration_mode: string;
  streaming: string;
  thinking: string;
  panels_rev: string;
  /** Solo viaja si su huella difiere de la `panels_rev` que envió el cliente. */
  panels?: Panels;
}

export interface SnapshotRequest {
  session: string;
  after_rev?: number;
  history_instance?: string;
  panels_rev?: string;
}

export interface HistoryRequest {
  session: string;
  /** Devuelve entradas con `sequence < before`. */
  before: number;
  limit?: number;
}

export interface MissionSummary {
  id: string;
  title: string;
  state: 'planning' | 'executing' | 'paused' | 'done' | 'failed';
  updated_at: number;
}

export interface MissionBoard {
  revision: number;
  missions: MissionSummary[];
}

export type SyncMsg =
  | { type: 'status'; data: ConnectionStatus }
  | { type: 'sessions'; data: SessionSummary[] }
  | { type: 'delta'; data: { session: string; snapshot: SnapshotDelta } }
  | { type: 'panels'; data: { session: string; panels: Panels; panels_rev: string } }
  | { type: 'missions'; data: MissionBoard }
  | { type: 'resync'; data: { session: string | null; reason: string } };

export interface LibraryEntry {
  path: string;
  title: string;
  modified: number;
}

export interface UsageAgent {
  id: string;
  name: string;
  five_hour?: { utilization: number; resets_at: number };
  seven_day?: { utilization: number; resets_at: number };
  context?: { used: number; window: number };
}

export interface UsageSnapshot {
  /** Reloj del servicio (epoch en segundos) para calcular los reinicios de ventana. */
  now: number;
  agents: UsageAgent[];
}

export interface SettingsDoc {
  keys: KeysCfg;
}

/** Comando `session_command` (subconjunto de `protocol::Command` que usa la UI de esta fase). */
export type SessionCommand =
  | { type: 'create'; data: { agent: string; cwd: string; config: string | null; resume: string | null } }
  | { type: 'rename'; data: { session: string; label: string } }
  | { type: 'send'; data: { session: string; text: string; attachments: string[] } }
  | { type: 'interrupt'; data: { session: string } }
  | { type: 'restart'; data: { session: string } }
  | { type: 'finish'; data: { session: string } }
  | { type: 'resolve'; data: { session: string; interaction_id: string; expected_revision: number; reply: InteractionReply } }
  | { type: 'set_model'; data: { session: string; model: string } }
  | { type: 'set_permission_mode'; data: { session: string; mode: string } }
  | { type: 'compact'; data: { session: string } };

export type InteractionReply =
  | { type: 'allow'; data: { updates: unknown[] } }
  | { type: 'deny'; data: { reason: string } }
  | { type: 'answers'; data: { answers: Record<string, string[]> } };

/** Mapa de comandos Tauri: argumentos y resultado de cada `invoke`. */
export interface IpcCommands {
  set_visible_session: { args: { session: string | null }; result: null };
  sessions_snapshot: { args: SnapshotRequest; result: SnapshotDelta };
  sessions_history: { args: HistoryRequest; result: HistoryPage };
  session_command: { args: { request_id: string; command: SessionCommand }; result: { ok: boolean } };
  settings_get: { args: Record<string, never>; result: SettingsDoc };
  plans_list: { args: Record<string, never>; result: LibraryEntry[] };
  plans_read: { args: { path: string }; result: string };
  docs_list: { args: Record<string, never>; result: LibraryEntry[] };
  docs_read: { args: { path: string }; result: string };
  usage_get: { args: Record<string, never>; result: UsageSnapshot };
  mission_board: { args: Record<string, never>; result: MissionBoard };
}

export type IpcCommandName = keyof IpcCommands;

/** Error normalizado de cualquier `invoke` (el núcleo serializa `ProtocolError`). */
export interface IpcErrorShape {
  code: string;
  message: string;
}
