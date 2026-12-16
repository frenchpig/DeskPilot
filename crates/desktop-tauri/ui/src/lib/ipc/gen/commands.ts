// Generado por `cargo test -p agent-team-desktop --test export_ts` con UPDATE_TS=1. No editar a mano.
import type { Attachment } from './Attachment';
import type { CloneJob } from './CloneJob';
import type { Command } from './Command';
import type { ConnectionStatus } from './ConnectionStatus';
import type { DirListing } from './DirListing';
import type { GithubRepos } from './GithubRepos';
import type { HistoryPage } from './HistoryPage';
import type { LibraryEntry } from './LibraryEntry';
import type { LocalConfig } from './LocalConfig';
import type { MarkdownDoc } from './MarkdownDoc';
import type { MissionBoard } from './MissionBoard';
import type { ModelsList } from './ModelsList';
import type { PanelReply } from './PanelReply';
import type { PerfDump } from './PerfDump';
import type { PermissionScope } from './PermissionScope';
import type { PermissionsDoc } from './PermissionsDoc';
import type { PreviousSession } from './PreviousSession';
import type { ProjectCatalog } from './ProjectCatalog';
import type { RestartOutcome } from './RestartOutcome';
import type { SessionSummary } from './SessionSummary';
import type { SettingsDoc } from './SettingsDoc';
import type { SnapshotDelta } from './SnapshotDelta';
import type { ShellResult } from './ShellResult';
import type { SyncMsg } from './SyncMsg';
import type { ToolDetail } from './ToolDetail';
import type { UpdateInfo } from './UpdateInfo';
import type { UsageSnapshot } from './UsageSnapshot';
import type { WindowEffect } from './WindowEffect';
import type { WorktreesCleanup } from './WorktreesCleanup';
import type { WslConfig } from './WslConfig';
import type { WslPathResult } from './WslPathResult';

/** `invoke` de `@tauri-apps/api/core` (se inyecta para no acoplar este módulo al paquete). */
export type Invoke = <T = unknown>(cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => Promise<T>;
/** Crea un `Channel` de Tauri que entrega los mensajes de sincronización. */
export type NewChannel = (onMessage: (msg: SyncMsg) => void) => unknown;

export function createCommands(invoke: Invoke, newChannel: NewChannel) {
  return {
    sessions_list: () => invoke<SessionSummary[]>('sessions_list'),
    sessions_previous: (args: { cwd: string }) => invoke<PreviousSession[]>('sessions_previous', args),
    sessions_snapshot: (args: { session: string; after_rev?: number | null; history_instance?: string | null; panels_rev?: string | null }) => invoke<SnapshotDelta>('sessions_snapshot', args),
    session_state: (args: { session: string }) => invoke<unknown>('session_state', args),
    sessions_history: (args: { session: string; before?: number | null; limit?: number | null }) => invoke<HistoryPage>('sessions_history', args),
    session_search: (args: { session: string; query: string }) => invoke<HistoryPage>('session_search', args),
    session_tool_detail: (args: { session: string; tool_id: string }) => invoke<ToolDetail>('session_tool_detail', args),
    session_command: (args: { command: Command; request_id?: string | null }) => invoke<unknown>('session_command', args),
    session_panel: (args: { session: string; panel: 'worktrees' | 'flows' | 'file_index' | 'documentation' }) => invoke<PanelReply>('session_panel', args),
    worktrees_cleanup: (args: { session: string; mode: 'dry_run' | 'apply'; paths?: string[] | null; token?: string | null }) => invoke<WorktreesCleanup>('worktrees_cleanup', args),
    models_list: (args: { agent: 'claude' | 'codex' | 'cursor'; config?: string | null }) => invoke<ModelsList>('models_list', args),
    attachment_add_path: (args: { path: string }) => invoke<Attachment>('attachment_add_path', args),
    attachment_add_bytes: (name: string, bytes: Uint8Array) => invoke<Attachment>('attachment_add_bytes', bytes, { headers: { 'x-name': encodeURIComponent(name) } }),
    attachment_remove: (args: { id: string }) => invoke<void>('attachment_remove', args),
    export_save: (args: { suggested_name: string; content: string }) => invoke<string | null>('export_save', args),
    team_list: () => invoke<unknown>('team_list'),
    team_put: (args: { team: unknown }) => invoke<unknown>('team_put', args),
    mission_start: (args: { team_id: string; coordinator: unknown; objective: string; request_id?: string | null }) => invoke<unknown>('mission_start', args),
    mission_list: () => invoke<unknown>('mission_list'),
    mission_get: (args: { mission_id: string }) => invoke<unknown>('mission_get', args),
    mission_board: (args: { mission_id?: string | null }) => invoke<MissionBoard>('mission_board', args),
    mission_artifact: (args: { mission_id: string; artifact_id: string }) => invoke<unknown>('mission_artifact', args),
    mission_message: (args: { mission_id: string; text: string }) => invoke<unknown>('mission_message', args),
    mission_accept: (args: { mission_id: string }) => invoke<unknown>('mission_accept', args),
    mission_followup: (args: { mission_id: string; text: string }) => invoke<unknown>('mission_followup', args),
    mission_pause: (args: { mission_id: string }) => invoke<unknown>('mission_pause', args),
    mission_resume: (args: { mission_id: string }) => invoke<unknown>('mission_resume', args),
    mission_cancel: (args: { mission_id: string }) => invoke<unknown>('mission_cancel', args),
    mission_approve: (args: { mission_id: string; version: number; fingerprint: string }) => invoke<unknown>('mission_approve', args),
    mission_retry: (args: { mission_id: string; task_id: string; reconciled: boolean; text?: string | null; fresh?: boolean | null; agent?: unknown }) => invoke<unknown>('mission_retry', args),
    mission_resolve: (args: { mission_id: string; task_id: string; outcome: 'completed' | 'skipped'; summary: string; confirm: string }) => invoke<unknown>('mission_resolve', args),
    mission_answer: (args: { mission_id: string; task_id: string; request_id: string; allow: boolean; reason?: string | null; answer: unknown }) => invoke<unknown>('mission_answer', args),
    plans_list: (args: { cwd?: string | null }) => invoke<LibraryEntry[]>('plans_list', args),
    plans_read: (args: { path: string; cwd?: string | null }) => invoke<string>('plans_read', args),
    docs_list: (args: { cwd?: string | null }) => invoke<LibraryEntry[]>('docs_list', args),
    docs_read: (args: { path: string; cwd?: string | null }) => invoke<string>('docs_read', args),
    graph_open: (args: { cwd?: string | null }) => invoke<string>('graph_open', args),
    usage_get: () => invoke<UsageSnapshot>('usage_get'),
    fs_dirs: (args: { path?: string | null }) => invoke<DirListing>('fs_dirs', args),
    github_repos: (args: { repository: string }) => invoke<GithubRepos>('github_repos', args),
    github_clone: (args: { repository: string; destination: string }) => invoke<CloneJob>('github_clone', args),
    github_clone_status: (args: { job: string }) => invoke<CloneJob>('github_clone_status', args),
    startup_check: (args: { apply: boolean }) => invoke<unknown>('startup_check', args),
    projects_get: () => invoke<ProjectCatalog>('projects_get'),
    projects_add: (args: { revision: string; path: string; name?: string | null }) => invoke<ProjectCatalog>('projects_add', args),
    projects_rename: (args: { revision: string; path: string; name: string }) => invoke<ProjectCatalog>('projects_rename', args),
    projects_remove: (args: { revision: string; path: string }) => invoke<ProjectCatalog>('projects_remove', args),
    markdown_render: (args: { text: string; session?: string | null; sequence?: number | null; rev?: number | null }) => invoke<MarkdownDoc>('markdown_render', args),
    settings_get: (args: { path?: string | null }) => invoke<SettingsDoc>('settings_get', args),
    settings_preview: (args: { path?: string | null; section: string; key: string; text?: string | null; reset: boolean }) => invoke<unknown>('settings_preview', args),
    settings_save: (args: { path?: string | null; section: string; key: string; text?: string | null; reset: boolean; revision: string; confirm_risk: boolean }) => invoke<unknown>('settings_save', args),
    permissions_get: (args: { cwd?: string | null }) => invoke<PermissionsDoc>('permissions_get', args),
    permissions_update: (args: { cwd?: string | null; scope: string; list: string; revision: string; add?: string | null; remove?: string | null }) => invoke<PermissionScope>('permissions_update', args),
    local_config_get: () => invoke<LocalConfig>('local_config_get'),
    local_config_set: (args: { config: LocalConfig }) => invoke<void>('local_config_set', args),
    wsl_detect: (args: { distro?: string | null }) => invoke<WslConfig>('wsl_detect', args),
    link_reconnect: () => invoke<void>('link_reconnect'),
    link_status: () => invoke<ConnectionStatus>('link_status'),
    perf_dump: () => invoke<PerfDump>('perf_dump'),
    service_restart: (args: { drain_s?: number | null }) => invoke<RestartOutcome>('service_restart', args),
    bridge_wslpath: (args: { path: string; to?: 'linux' | 'windows' | null }) => invoke<WslPathResult>('bridge_wslpath', args),
    set_visible_session: (args: { session: string | null; after_rev?: number | null; history_instance?: string | null; panels_rev?: string | null }) => invoke<void>('set_visible_session', args),
    sync_select_mission: (args: { mission: string | null }) => invoke<void>('sync_select_mission', args),
    sync_set_paused: (args: { paused: boolean }) => invoke<void>('sync_set_paused', args),
    sync_kick: () => invoke<void>('sync_kick'),
    sync_reset_follow: () => invoke<void>('sync_reset_follow'),
    sync_stop: () => invoke<void>('sync_stop'),
    sync_start: (onMessage: (msg: SyncMsg) => void) => invoke<void>('sync_start', { channel: newChannel(onMessage) }),
    app_version: () => invoke<string>('app_version'),
    diag_dialogs_enabled: () => invoke<boolean>('diag_dialogs_enabled'),
    diag_dialogs_log: (args: { lines: string[] }) => invoke<void>('diag_dialogs_log', args),
    update_check: () => invoke<UpdateInfo | null>('update_check'),
    update_install: () => invoke<void>('update_install'),
    window_effect_set: (args: { effect: WindowEffect }) => invoke<boolean>('window_effect_set', args),
    dictation_open: () => invoke<void>('dictation_open'),
    dictation_status: () => invoke<'unsupported' | 'missing' | 'ready'>('dictation_status'),
    dictation_install: () => invoke<void>('dictation_install'),
    dictation_transcribe: (args: { wav_b64: string }) => invoke<string>('dictation_transcribe', args),
    shell_run: (args: { cwd: string; command: string; job?: string | null }) => invoke<ShellResult>('shell_run', args),
    shell_cancel: (args: { job: string }) => invoke<boolean>('shell_cancel', args),
    prompt_generate: (args: { kind: 'code' | 'text' | 'image' | 'analysis'; idea: string }) => invoke<string>('prompt_generate', args),
  };
}

export type Commands = ReturnType<typeof createCommands>;
