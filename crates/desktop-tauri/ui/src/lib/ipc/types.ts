/**
 * Contrato IPC con el núcleo Tauri. Los tipos vienen de `gen/` (ts-rs, Fase 3): no se editan a mano.
 * Aquí solo se reexportan con los nombres que usa la UI y se deriva el mapa de comandos de `createCommands`.
 */
import type { Commands } from './gen/index.ts';

export type {
  Command as SessionCommand, ConnectionStatus, ConnState as ConnectionState, DeltaMsg, HistoryPage, InteractionReply, LibraryEntry,
  LocalConfig, MarkdownDoc, MissionBoard, MissionSummary, PanelsMsg, PerfDump, PermissionScope, PermissionsDoc, PreviousSession, ResyncMsg, RestartOutcome, ServiceHealth, ServiceNotice, ServicePhase, SettingsDoc,
  SnapshotDelta, SyncMsg, UpdateInfo, UsageAgent, UsageContext, UsageSnapshot, UsageWindow, WindowEffect, WslConfig,
} from './gen/index.ts';

/** Comandos de `invoke` que se llaman con `IpcClient.call`. `sync_start` y los adjuntos binarios tienen su propia vía. */
export type CallableName = Exclude<keyof Commands, 'sync_start' | 'attachment_add_bytes'>;

/** Argumentos de un comando (vacío para los que no reciben ninguno). */
export type CallArgs<K extends CallableName> = Parameters<Commands[K]>;

/** Resultado de un comando. */
export type CallResult<K extends CallableName> = Awaited<ReturnType<Commands[K]>>;

/** Error normalizado de cualquier `invoke` (el núcleo serializa `CallError`). */
export interface IpcErrorShape {
  code: string;
  message: string;
}
