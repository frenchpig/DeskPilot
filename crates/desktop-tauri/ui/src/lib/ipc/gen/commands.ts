// Generado por `cargo test -p agent-team-desktop --test export_ts` con UPDATE_TS=1. No editar a mano.
import type { Attachment } from './Attachment';
import type { Block } from './Block';
import type { Command } from './Command';
import type { HistoryPage } from './HistoryPage';
import type { LinkState } from './LinkState';
import type { LocalConfig } from './LocalConfig';
import type { PerfDump } from './PerfDump';
import type { PreviousSession } from './PreviousSession';
import type { SessionSnapshot } from './SessionSnapshot';
import type { SessionSummary } from './SessionSummary';
import type { SyncMsg } from './SyncMsg';
import type { WindowEffect } from './WindowEffect';
import type { WslConfig } from './WslConfig';

/** `invoke` de `@tauri-apps/api/core` (se inyecta para no acoplar este módulo al paquete). */
export type Invoke = <T = unknown>(cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => Promise<T>;
/** Crea un `Channel` de Tauri que entrega los mensajes de sincronización. */
export type NewChannel = (onMessage: (msg: SyncMsg) => void) => unknown;

export function createCommands(invoke: Invoke, newChannel: NewChannel) {
  return {
    sessions_list: () => invoke<SessionSummary[]>('sessions_list'),
    sessions_previous: (args: { cwd: string }) => invoke<PreviousSession[]>('sessions_previous', args),
    session_snapshot: (args: { session: string }) => invoke<SessionSnapshot>('session_snapshot', args),
    session_state: (args: { session: string }) => invoke<unknown>('session_state', args),
    session_history: (args: { session: string; before?: number | null; limit?: number | null }) => invoke<HistoryPage>('session_history', args),
    session_search: (args: { session: string; query: string }) => invoke<HistoryPage>('session_search', args),
    session_command: (args: { command: Command; request_id?: string | null }) => invoke<unknown>('session_command', args),
    session_panel: (args: { session: string; panel: 'worktrees' | 'flows' | 'file_index' | 'documentation' }) => invoke<unknown>('session_panel', args),
    attachment_add_path: (args: { path: string }) => invoke<Attachment>('attachment_add_path', args),
    attachment_add_bytes: (name: string, bytes: Uint8Array) => invoke<Attachment>('attachment_add_bytes', bytes, { headers: { 'x-name': encodeURIComponent(name) } }),
    attachment_remove: (args: { id: string }) => invoke<void>('attachment_remove', args),
    team_list: () => invoke<unknown>('team_list'),
    team_put: (args: { team: unknown }) => invoke<unknown>('team_put', args),
    mission_start: (args: { team_id: string; coordinator: unknown; objective: string; request_id?: string | null }) => invoke<unknown>('mission_start', args),
    mission_list: () => invoke<unknown>('mission_list'),
    mission_get: (args: { mission_id: string }) => invoke<unknown>('mission_get', args),
    mission_board: (args: { mission_id?: string | null }) => invoke<unknown>('mission_board', args),
    mission_artifact: (args: { mission_id: string; artifact_id: string }) => invoke<unknown>('mission_artifact', args),
    mission_message: (args: { mission_id: string; text: string }) => invoke<unknown>('mission_message', args),
    mission_pause: (args: { mission_id: string }) => invoke<unknown>('mission_pause', args),
    mission_resume: (args: { mission_id: string }) => invoke<unknown>('mission_resume', args),
    mission_cancel: (args: { mission_id: string }) => invoke<unknown>('mission_cancel', args),
    mission_approve: (args: { mission_id: string; version: number; fingerprint: string }) => invoke<unknown>('mission_approve', args),
    mission_retry: (args: { mission_id: string; task_id: string; reconciled: boolean; text?: string | null; fresh?: boolean | null; agent?: unknown }) => invoke<unknown>('mission_retry', args),
    mission_resolve: (args: { mission_id: string; task_id: string; outcome: 'completed' | 'skipped'; summary: string; confirm: string }) => invoke<unknown>('mission_resolve', args),
    mission_answer: (args: { mission_id: string; task_id: string; request_id: string; allow: boolean; reason?: string | null; answer: unknown }) => invoke<unknown>('mission_answer', args),
    plans_list: (args: { cwd: string }) => invoke<unknown>('plans_list', args),
    plans_read: (args: { path: string; cwd?: string | null }) => invoke<unknown>('plans_read', args),
    docs_list: (args: { cwd: string }) => invoke<unknown>('docs_list', args),
    docs_read: (args: { cwd: string; rel: string }) => invoke<unknown>('docs_read', args),
    usage_get: () => invoke<unknown>('usage_get'),
    fs_dirs: (args: { path?: string | null }) => invoke<unknown>('fs_dirs', args),
    github_repos: (args: { repository: string }) => invoke<unknown>('github_repos', args),
    github_clone: (args: { repository: string; destination: string }) => invoke<unknown>('github_clone', args),
    github_clone_status: (args: { job: string }) => invoke<unknown>('github_clone_status', args),
    startup_check: (args: { apply: boolean }) => invoke<unknown>('startup_check', args),
    projects_get: () => invoke<unknown>('projects_get'),
    projects_add: (args: { revision: string; path: string; name?: string | null }) => invoke<unknown>('projects_add', args),
    projects_rename: (args: { revision: string; path: string; name: string }) => invoke<unknown>('projects_rename', args),
    projects_remove: (args: { revision: string; path: string }) => invoke<unknown>('projects_remove', args),
    markdown_render: (args: { text: string; session?: string | null; sequence?: number | null; rev?: number | null }) => invoke<Block[]>('markdown_render', args),
    settings_get: (args: { path?: string | null }) => invoke<unknown>('settings_get', args),
    settings_preview: (args: { path?: string | null; section: string; key: string; text?: string | null; reset: boolean }) => invoke<unknown>('settings_preview', args),
    settings_save: (args: { path?: string | null; section: string; key: string; text?: string | null; reset: boolean; revision: string; confirm_risk: boolean }) => invoke<unknown>('settings_save', args),
    local_config_get: () => invoke<LocalConfig>('local_config_get'),
    local_config_set: (args: { config: LocalConfig }) => invoke<void>('local_config_set', args),
    wsl_detect: (args: { distro?: string | null }) => invoke<WslConfig>('wsl_detect', args),
    link_reconnect: () => invoke<void>('link_reconnect'),
    link_status: () => invoke<LinkState>('link_status'),
    perf_dump: () => invoke<PerfDump>('perf_dump'),
    bridge_wslpath: (args: { path: string; to?: 'linux' | 'windows' | null }) => invoke<unknown>('bridge_wslpath', args),
    sync_select_session: (args: { session: string | null }) => invoke<void>('sync_select_session', args),
    sync_select_mission: (args: { mission: string | null }) => invoke<void>('sync_select_mission', args),
    sync_set_paused: (args: { paused: boolean }) => invoke<void>('sync_set_paused', args),
    sync_kick: () => invoke<void>('sync_kick'),
    sync_stop: () => invoke<void>('sync_stop'),
    sync_start: (onMessage: (msg: SyncMsg) => void) => invoke<void>('sync_start', { on_event: newChannel(onMessage) }),
    app_version: () => invoke<string>('app_version'),
    window_effect_set: (args: { effect: WindowEffect }) => invoke<boolean>('window_effect_set', args),
  };
}

export type Commands = ReturnType<typeof createCommands>;
