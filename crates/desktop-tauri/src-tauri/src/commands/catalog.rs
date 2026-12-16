//! Firmas TypeScript de los comandos. Se escriben aquí, junto al código, y de ellas sale
//! `ui/src/lib/ipc/gen/commands.ts` (ver `tests/export_ts.rs`). Un test cruza esta lista con
//! `generate_handler!` en `app.rs` para que ninguno se quede sin registrar o sin firma.

/// Forma de invocación del comando.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    /// `invoke(nombre, args)` con argumentos JSON.
    Plain,
    /// Cuerpo binario crudo; el nombre del archivo viaja en la cabecera `x-name`.
    RawBytes,
    /// Recibe un `Channel` de Tauri con los `SyncMsg`.
    Channel,
}

#[derive(Debug, Clone, Copy)]
pub struct Sig {
    pub name: &'static str,
    /// Tipo TypeScript de los argumentos; vacío si no recibe.
    pub args: &'static str,
    pub ret: &'static str,
    pub kind: Kind,
}

const fn plain(name: &'static str, args: &'static str, ret: &'static str) -> Sig {
    Sig { name, args, ret, kind: Kind::Plain }
}

/// Todos los comandos registrados en `app.rs`.
pub const COMMANDS: &[Sig] = &[
    // sessions
    plain("sessions_list", "", "SessionSummary[]"),
    plain("sessions_previous", "{ cwd: string }", "PreviousSession[]"),
    plain("sessions_snapshot", "{ session: string; after_rev?: number | null; history_instance?: string | null; panels_rev?: string | null }", "SnapshotDelta"),
    plain("session_state", "{ session: string }", "unknown"),
    plain("sessions_history","{ session: string; before?: number | null; limit?: number | null }", "HistoryPage"),
    plain("session_search", "{ session: string; query: string }", "HistoryPage"),
    plain("session_tool_detail", "{ session: string; tool_id: string }", "ToolDetail"),
    plain("session_command", "{ command: Command; request_id?: string | null }", "unknown"),
    plain("session_panel", "{ session: string; panel: 'worktrees' | 'flows' | 'file_index' | 'documentation' }", "PanelReply"),
    plain("worktrees_cleanup", "{ session: string; mode: 'dry_run' | 'apply'; paths?: string[] | null; token?: string | null }", "WorktreesCleanup"),
    plain("models_list","{ agent: 'claude' | 'codex' | 'cursor'; config?: string | null }", "ModelsList"),
    plain("attachment_add_path", "{ path: string }", "Attachment"),
    Sig { name: "attachment_add_bytes", args: "", ret: "Attachment", kind: Kind::RawBytes },
    plain("attachment_remove", "{ id: string }", "void"),
    plain("export_save", "{ suggested_name: string; content: string }", "string | null"),
    // missions
    plain("team_list", "", "unknown"),
    plain("team_put", "{ team: unknown }", "unknown"),
    plain("mission_start", "{ team_id: string; coordinator: unknown; objective: string; request_id?: string | null }", "unknown"),
    plain("mission_list", "", "unknown"),
    plain("mission_get", "{ mission_id: string }", "unknown"),
    plain("mission_board", "{ mission_id?: string | null }", "MissionBoard"),
    plain("mission_artifact", "{ mission_id: string; artifact_id: string }", "unknown"),
    plain("mission_message", "{ mission_id: string; text: string }", "unknown"),
    plain("mission_accept", "{ mission_id: string }", "unknown"),
    plain("mission_followup", "{ mission_id: string; text: string }", "unknown"),
    plain("mission_pause", "{ mission_id: string }", "unknown"),
    plain("mission_resume", "{ mission_id: string }", "unknown"),
    plain("mission_cancel", "{ mission_id: string }", "unknown"),
    plain("mission_approve", "{ mission_id: string; version: number; fingerprint: string }", "unknown"),
    plain(
        "mission_retry",
        "{ mission_id: string; task_id: string; reconciled: boolean; text?: string | null; fresh?: boolean | null; agent?: unknown }",
        "unknown",
    ),
    plain("mission_resolve", "{ mission_id: string; task_id: string; outcome: 'completed' | 'skipped'; summary: string; confirm: string }", "unknown"),
    plain(
        "mission_answer",
        "{ mission_id: string; task_id: string; request_id: string; allow: boolean; reason?: string | null; answer: unknown }",
        "unknown",
    ),
    // library
    plain("plans_list", "{ cwd?: string | null }", "LibraryEntry[]"),
    plain("plans_read", "{ path: string; cwd?: string | null }", "string"),
    plain("docs_list", "{ cwd?: string | null }", "LibraryEntry[]"),
    plain("docs_read", "{ path: string; cwd?: string | null }", "string"),
    plain("graph_open", "{ cwd?: string | null }", "string"),
    plain("usage_get", "", "UsageSnapshot"),
    plain("fs_dirs", "{ path?: string | null }", "DirListing"),
    plain("github_repos", "{ repository: string }", "GithubRepos"),
    plain("github_clone", "{ repository: string; destination: string }", "CloneJob"),
    plain("github_clone_status", "{ job: string }", "CloneJob"),
    plain("startup_check", "{ apply: boolean }", "unknown"),
    plain("projects_get", "", "ProjectCatalog"),
    plain("projects_add", "{ revision: string; path: string; name?: string | null }", "ProjectCatalog"),
    plain("projects_rename", "{ revision: string; path: string; name: string }", "ProjectCatalog"),
    plain("projects_remove", "{ revision: string; path: string }", "ProjectCatalog"),
    plain("markdown_render", "{ text: string; session?: string | null; sequence?: number | null; rev?: number | null }", "MarkdownDoc"),
    // settings
    plain("settings_get", "{ path?: string | null }", "SettingsDoc"),
    plain("settings_preview", "{ path?: string | null; section: string; key: string; text?: string | null; reset: boolean }", "unknown"),
    plain(
        "settings_save",
        "{ path?: string | null; section: string; key: string; text?: string | null; reset: boolean; revision: string; confirm_risk: boolean }",
        "unknown",
    ),
    plain("permissions_get", "{ cwd?: string | null }", "PermissionsDoc"),
    plain(
        "permissions_update",
        "{ cwd?: string | null; scope: string; list: string; revision: string; add?: string | null; remove?: string | null }",
        "PermissionScope",
    ),
    plain("local_config_get", "", "LocalConfig"),
    plain("local_config_set", "{ config: LocalConfig }", "void"),
    plain("wsl_detect", "{ distro?: string | null }", "WslConfig"),
    plain("link_reconnect", "", "void"),
    // system
    plain("link_status", "", "ConnectionStatus"),
    plain("perf_dump", "", "PerfDump"),
    plain("service_restart", "{ drain_s?: number | null }", "RestartOutcome"),
    plain("bridge_wslpath", "{ path: string; to?: 'linux' | 'windows' | null }", "WslPathResult"),
    plain("set_visible_session", "{ session: string | null; after_rev?: number | null; history_instance?: string | null; panels_rev?: string | null }", "void"),
    plain("sync_select_mission", "{ mission: string | null }", "void"),
    plain("sync_set_paused", "{ paused: boolean }", "void"),
    plain("sync_kick", "", "void"),
    plain("sync_reset_follow", "", "void"),
    plain("sync_stop", "", "void"),
    Sig { name: "sync_start", args: "", ret: "void", kind: Kind::Channel },
    plain("app_version", "", "string"),
    plain("diag_dialogs_enabled", "", "boolean"),
    plain("diag_dialogs_log", "{ lines: string[] }", "void"),
    plain("update_check", "", "UpdateInfo | null"),
    plain("update_install", "", "void"),
    plain("window_effect_set", "{ effect: WindowEffect }", "boolean"),
    plain("dictation_open", "", "void"),
    plain("dictation_status", "", "'unsupported' | 'missing' | 'ready'"),
    plain("dictation_install", "", "void"),
    plain("dictation_transcribe", "{ wav_b64: string }", "string"),
    // terminal de la persona (no pasa por el agente)
    plain("shell_run", "{ cwd: string; command: string; job?: string | null }", "ShellResult"),
    plain("shell_cancel", "{ job: string }", "boolean"),
    plain("prompt_generate", "{ kind: 'code' | 'text' | 'image' | 'analysis'; idea: string }", "string"),
];

/// Tipos generados por ts-rs que usa `commands.ts`.
pub const TS_IMPORTS: &[&str] = &[
    "Attachment", "CloneJob", "Command", "ConnectionStatus", "DirListing", "GithubRepos", "HistoryPage", "LibraryEntry", "LocalConfig",
    "MarkdownDoc", "MissionBoard", "ModelsList", "PanelReply", "PerfDump", "PermissionScope", "PermissionsDoc", "PreviousSession", "ProjectCatalog", "RestartOutcome", "SessionSummary", "SettingsDoc", "SnapshotDelta",
    "ShellResult", "SyncMsg", "ToolDetail", "UpdateInfo", "UsageSnapshot", "WindowEffect", "WorktreesCleanup", "WslConfig", "WslPathResult",
];

/// Genera el contenido de `commands.ts`.
pub fn render_typescript() -> String {
    let mut out = String::from("// Generado por `cargo test -p agent-team-desktop --test export_ts` con UPDATE_TS=1. No editar a mano.\n");
    for name in TS_IMPORTS {
        out.push_str(&format!("import type {{ {name} }} from './{name}';\n"));
    }
    out.push_str(
        "\n/** `invoke` de `@tauri-apps/api/core` (se inyecta para no acoplar este módulo al paquete). */\n\
         export type Invoke = <T = unknown>(cmd: string, args?: unknown, options?: { headers?: Record<string, string> }) => Promise<T>;\n\
         /** Crea un `Channel` de Tauri que entrega los mensajes de sincronización. */\n\
         export type NewChannel = (onMessage: (msg: SyncMsg) => void) => unknown;\n\n\
         export function createCommands(invoke: Invoke, newChannel: NewChannel) {\n  return {\n",
    );
    for sig in COMMANDS {
        let line = match sig.kind {
            Kind::Plain if sig.args.is_empty() => format!("    {}: () => invoke<{}>('{}'),\n", sig.name, sig.ret, sig.name),
            Kind::Plain => format!("    {}: (args: {}) => invoke<{}>('{}', args),\n", sig.name, sig.args, sig.ret, sig.name),
            Kind::RawBytes => format!(
                "    {}: (name: string, bytes: Uint8Array) => invoke<{}>('{}', bytes, {{ headers: {{ 'x-name': encodeURIComponent(name) }} }}),\n",
                sig.name, sig.ret, sig.name
            ),
            Kind::Channel => format!(
                "    {}: (onMessage: (msg: SyncMsg) => void) => invoke<{}>('{}', {{ channel: newChannel(onMessage) }}),\n",
                sig.name, sig.ret, sig.name
            ),
        };
        out.push_str(&line);
    }
    out.push_str("  };\n}\n\nexport type Commands = ReturnType<typeof createCommands>;\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn los_nombres_son_unicos_y_el_typescript_los_incluye_todos() {
        let mut names: Vec<_> = COMMANDS.iter().map(|s| s.name).collect();
        let ts = render_typescript();
        for name in &names {
            assert!(ts.contains(&format!("{name}:")), "{name}");
        }
        names.sort_unstable();
        let before = names.len();
        names.dedup();
        assert_eq!(before, names.len(), "nombre de comando repetido");
    }

    /// Cada comando del catálogo está en `generate_handler!` y viceversa.
    #[test]
    fn el_catalogo_coincide_con_el_registro_de_app() {
        let source = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/src/app.rs")).unwrap();
        let start = source.find("generate_handler![").expect("generate_handler!");
        let body = &source[start..source[start..].find("])").map(|i| start + i).expect("fin de generate_handler!")];
        let mut registered: Vec<&str> = body
            .lines()
            .filter_map(|l| l.trim().trim_end_matches(',').rsplit("::").next())
            .filter(|n| !n.is_empty() && !n.contains('[') && n.chars().all(|c| c.is_ascii_lowercase() || c == '_' || c.is_ascii_digit()))
            .collect();
        let mut cataloged: Vec<&str> = COMMANDS.iter().map(|s| s.name).collect();
        registered.sort_unstable();
        cataloged.sort_unstable();
        assert_eq!(registered, cataloged);
    }
}
