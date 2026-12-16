//! Tipos TypeScript del IPC (`ui/src/lib/ipc/gen/`). La prueba genera los tipos con ts-rs en un
//! directorio temporal y los compara con los versionados: falla si el Rust cambió sin regenerar.
//!
//! Regenerar: `UPDATE_TS=1 cargo test -p agent-team-desktop --test export_ts`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use agent_team_desktop::attachments::Attachment;
use agent_team_desktop::commands::catalog;
use agent_team_desktop::commands::library::{CloneJob, DirListing, GithubRepos, LibraryEntry, ProjectCatalog, UsageSnapshot};
use agent_team_desktop::commands::shell::ShellResult;
use agent_team_desktop::commands::system::WslPathResult;
use agent_team_desktop::commands::sessions::{CleanupItem, CleanupResult, ModelsList, PanelReply, PreviousSession, WorktreesCleanup};
use agent_team_desktop::commands::settings::{PermissionScope, PermissionsDoc, SettingsDoc};
use agent_team_desktop::config::LocalConfig;
use agent_team_desktop::error::CallError;
use agent_team_desktop::markdown::MarkdownDoc;
use agent_team_desktop::perf::{LatencyStats, PerfDump};
use agent_team_desktop::service_control::{RestartMode, RestartOutcome};
use agent_team_desktop::service_notice::ServiceHealth;
use agent_team_desktop::sync::{SnapshotDelta, SyncMsg};
use agent_team_desktop::transport::wsl::WslConfig;
use agent_team_desktop::transport::{LinkInfo, LinkState};
use agent_team_desktop::updater::UpdateInfo;
use agent_team_desktop::window_fx::WindowEffect;
use agent_team_protocol as protocol;
use agent_team_protocol::ts_mirror;
use ts_rs::{Config, TS};

fn gen_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../ui/src/lib/ipc/gen")
}

fn export_all(cfg: &Config) {
    macro_rules! export {
        ($($t:ty),+ $(,)?) => { $(<$t as TS>::export_all(cfg).unwrap_or_else(|e| panic!("{}: {e}", stringify!($t)));)+ };
    }
    export!(
        protocol::SessionId, protocol::AgentCapabilities, protocol::SessionStatus, protocol::SessionSummary,
        protocol::ChatEntry, protocol::HistoryPage, protocol::Interaction, protocol::InteractionKind,
        protocol::SessionSnapshot, protocol::Cursor, protocol::SessionEvent, protocol::EventEnvelope,
        protocol::InteractionReply, protocol::Command, protocol::Request, protocol::ErrorCode, protocol::ProtocolError,
        ts_mirror::ChatItem, ts_mirror::ToolDetail, ts_mirror::Kind, ts_mirror::ToolStatus, ts_mirror::AgentKind, ts_mirror::AgentCfg,
        CallError, LinkInfo, LinkState, SyncMsg, Attachment, PreviousSession, PerfDump, LatencyStats,
        LocalConfig, WslConfig, WindowEffect, MarkdownDoc, SnapshotDelta, LibraryEntry, UsageSnapshot, SettingsDoc,
        DirListing, GithubRepos, CloneJob, ProjectCatalog, WslPathResult, UpdateInfo, PanelReply, ModelsList, ShellResult,
        CleanupItem, CleanupResult, WorktreesCleanup,
        PermissionScope, PermissionsDoc, RestartMode, RestartOutcome, ServiceHealth,
    );
}

fn read_tree(root: &Path) -> BTreeMap<String, String> {
    fn walk(base: &Path, dir: &Path, out: &mut BTreeMap<String, String>) {
        let Ok(entries) = std::fs::read_dir(dir) else { return };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                walk(base, &path, out);
            } else if path.extension().is_some_and(|e| e == "ts") {
                let rel = path.strip_prefix(base).unwrap().to_string_lossy().replace('\\', "/");
                out.insert(rel, std::fs::read_to_string(&path).unwrap());
            }
        }
    }
    let mut out = BTreeMap::new();
    walk(root, root, &mut out);
    out
}

fn index_of(files: &BTreeMap<String, String>) -> String {
    let mut out = String::from("// Generado por `cargo test -p agent-team-desktop --test export_ts` con UPDATE_TS=1. No editar a mano.\n");
    for path in files.keys().filter(|p| !p.ends_with("commands.ts")) {
        let module = path.trim_end_matches(".ts");
        let name = module.rsplit('/').next().unwrap();
        out.push_str(&format!("export type {{ {name} }} from './{module}';\n"));
    }
    out.push_str("export { createCommands } from './commands';\nexport type { Commands, Invoke, NewChannel } from './commands';\n");
    out
}

#[test]
fn los_tipos_typescript_estan_al_dia() {
    let tmp = tempfile::tempdir().unwrap();
    let cfg = Config::new().with_large_int("number").with_out_dir(tmp.path());
    export_all(&cfg);
    let mut generated = read_tree(tmp.path());
    assert!(generated.len() > 30, "se esperaban los tipos del contrato: {:?}", generated.keys().collect::<Vec<_>>());
    generated.insert("commands.ts".into(), catalog::render_typescript());
    let index = index_of(&generated);
    generated.insert("index.ts".into(), index);

    let dir = gen_dir();
    if std::env::var_os("UPDATE_TS").is_some() {
        if dir.exists() {
            for stale in read_tree(&dir).keys() {
                std::fs::remove_file(dir.join(stale)).unwrap();
            }
        }
        for (rel, content) in &generated {
            let target = dir.join(rel);
            std::fs::create_dir_all(target.parent().unwrap()).unwrap();
            std::fs::write(target, content).unwrap();
        }
    }
    let committed = read_tree(&dir);
    assert_eq!(
        committed.keys().collect::<Vec<_>>(),
        generated.keys().collect::<Vec<_>>(),
        "archivos distintos; regenera con UPDATE_TS=1"
    );
    for (rel, content) in &generated {
        assert_eq!(&committed[rel], content, "{rel} desactualizado; regenera con UPDATE_TS=1");
    }
}

#[test]
fn los_enteros_grandes_salen_como_number() {
    let tmp = tempfile::tempdir().unwrap();
    let cfg = Config::new().with_large_int("number").with_out_dir(tmp.path());
    let text = protocol::SessionSummary::export_to_string(&cfg).unwrap();
    assert!(text.contains("revision: number") && !text.contains("bigint"), "{text}");
}
