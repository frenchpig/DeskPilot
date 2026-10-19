//! Skills: cada `~/.claude/skills/<n>` se publica como symlink en `~/.agents/skills/<n>`, que leen
//! Codex y Cursor. Las copias duplicadas de `~/.codex/skills` y `~/.cursor/skills` se retiran para
//! que cada CLI vea cada skill una sola vez. No se tocan carpetas ocultas (`.system`),
//! `skills-cursor` ni skills que no existan en `~/.claude`.

use std::fs;
use std::path::{Path, PathBuf};

use super::{Action, Paths, Plan};
use crate::config::SyncCfg;

/// Carpetas de `~/.claude/skills` que no son skills.
const NOT_SKILLS: [&str; 1] = ["synced"];

/// Añade al plan los enlaces y retiradas de skills.
pub fn plan(paths: &Paths, cfg: &SyncCfg, plan: &mut Plan) {
    let source = paths.claude.join("skills");
    if !cfg.exclude_skills.iter().any(|s| s == "team-coordinator") {
        let target = source.join("team-coordinator");
        let skill = target.join("SKILL.md");
        let contents = crate::mission_flow::COORDINATOR_SKILL;
        if fs::read_to_string(&skill).ok().as_deref() != Some(contents) {
            plan.actions.push(Action::Write { path: skill, contents: contents.into() });
        }
        link_if_needed(paths.agents_skills().join("team-coordinator"), target, plan);
        remove_if_present(paths.codex().join("skills/team-coordinator"), plan);
        remove_if_present(paths.cursor().join("skills/team-coordinator"), plan);
    }
    for name in claude_skills(&source, &cfg.exclude_skills) {
        if name == "team-coordinator" { continue; }
        let target = source.join(&name);
        link_if_needed(paths.agents_skills().join(&name), target, plan);
        remove_if_present(paths.codex().join("skills").join(&name), plan);
        remove_if_present(paths.cursor().join("skills").join(&name), plan);
    }
}

/// Nombres de las skills de `dir` (carpetas con `SKILL.md`), ordenados.
///
/// @param dir `~/.claude/skills`.
/// @param exclude nombres a omitir.
/// @returns lista vacía si la carpeta no existe.
fn claude_skills(dir: &Path, exclude: &[String]) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|e| e.path().join("SKILL.md").is_file())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| !n.starts_with('.') && !NOT_SKILLS.contains(&n.as_str()) && !exclude.contains(n))
        .collect();
    names.sort();
    names
}

/// Pide el symlink si `path` no apunta ya a `target`.
fn link_if_needed(path: PathBuf, target: PathBuf, plan: &mut Plan) {
    if fs::read_link(&path).ok().as_deref() != Some(target.as_path()) {
        plan.actions.push(Action::Link { path, target });
    }
}

/// Pide retirar `path` si existe (también un symlink roto).
fn remove_if_present(path: PathBuf, plan: &mut Plan) {
    if fs::symlink_metadata(&path).is_ok() {
        plan.actions.push(Action::Remove { path });
    }
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{home, put};
    use super::*;

    #[test]
    fn enlaza_y_retira_duplicados_sin_tocar_lo_propio() {
        let p = home("skills");
        put(&p.claude.join("skills/commit/SKILL.md"), "x");
        put(&p.claude.join("skills/synced/SKILL.md"), "x");
        put(&p.claude.join("skills/privada/SKILL.md"), "x");
        put(&p.codex().join("skills/commit/SKILL.md"), "copia");
        put(&p.codex().join("skills/playwright/SKILL.md"), "propia");
        let cfg = SyncCfg { exclude_skills: vec!["privada".into(), "team-coordinator".into()], ..SyncCfg::default() };
        let mut out = Plan::default();
        plan(&p, &cfg, &mut out);
        assert_eq!(
            out.actions,
            vec![
                Action::Link { path: p.agents_skills().join("commit"), target: p.claude.join("skills/commit") },
                Action::Remove { path: p.codex().join("skills/commit") },
            ]
        );
    }
}
