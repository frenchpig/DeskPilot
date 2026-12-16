//! ECC: skills elegidas de [ECC](https://github.com/affaan-m/ecc) sin instalar el paquete entero.
//!
//! El repositorio se clona una vez por versión en `~/.local/share/agent-team-claude/ecc/<ref>` y cada
//! skill de `[sync.ecc] skills` se enlaza en `~/.claude/skills/<n>` (Claude) y `~/.agents/skills/<n>`
//! (Codex y Cursor). Así solo cuesta contexto lo que se eligió: sin reglas siempre cargadas, agentes,
//! comandos ni hooks de ECC. Las skills que salen de la lista se retiran; lo que no apunta al clon no se toca.

use std::fs;
use std::path::{Path, PathBuf};

use super::{Action, Paths, Plan};
use crate::config::EccCfg;

/// Añade al plan el clon de la versión pedida y los enlaces de las skills elegidas.
///
/// @param paths rutas raíz.
/// @param cfg opciones `[sync.ecc]`; sin skills no hace nada salvo retirar enlaces viejos.
/// @param plan plan al que se añaden acciones y avisos.
pub fn plan(paths: &Paths, cfg: &EccCfg, plan: &mut Plan) {
    let mut wanted: Vec<&String> = cfg.skills.iter().filter(|s| valid_skill(s, plan)).collect();
    if !wanted.is_empty() && (!valid_arg(&cfg.repo) || !valid_arg(&cfg.git_ref)) {
        plan.notes.push("ECC: `repo` o `ref` vacíos o empiezan por «-»: no se clona".into());
        return;
    }
    let checkout = paths.ecc_root().join(&cfg.git_ref);
    let cloned = checkout.join(".git").exists();
    if cloned {
        wanted.retain(|name| exists_in(&checkout, name, &cfg.git_ref, plan));
    }
    retire_unlisted(paths, &wanted, plan);
    if wanted.is_empty() {
        return;
    }
    if !cloned {
        let args = ["clone", "--quiet", "--depth", "1", "--branch", &cfg.git_ref, &cfg.repo];
        let mut args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
        args.push(checkout.display().to_string());
        plan.actions.push(Action::Run { program: "git".into(), args });
    }
    for name in wanted {
        let target = checkout.join("skills").join(name);
        let claude_link = paths.claude.join("skills").join(name);
        link_if_needed(claude_link.clone(), target, plan);
        link_if_needed(paths.agents_skills().join(name), claude_link, plan);
    }
}

/// Si `path` es un enlace de `~/.claude/skills` creado por este componente (apunta al clon de ECC).
///
/// @param path ruta a comprobar.
/// @param paths rutas raíz.
/// @returns `true` solo para symlinks cuyo destino cae dentro de `ecc_root`.
pub fn is_ecc_link(path: &Path, paths: &Paths) -> bool {
    fs::read_link(path).is_ok_and(|t| t.starts_with(paths.ecc_root()))
}

/// Retira los enlaces a ECC de `~/.claude/skills` (y su publicación en `~/.agents/skills`) que ya no están en la lista.
fn retire_unlisted(paths: &Paths, wanted: &[&String], plan: &mut Plan) {
    let Ok(entries) = fs::read_dir(paths.claude.join("skills")) else { return };
    let mut stale: Vec<(String, PathBuf)> = entries
        .flatten()
        .filter(|e| is_ecc_link(&e.path(), paths))
        .filter_map(|e| Some((e.file_name().into_string().ok()?, e.path())))
        .filter(|(name, _)| !wanted.contains(&name))
        .collect();
    stale.sort();
    for (name, path) in stale {
        let published = paths.agents_skills().join(&name);
        if fs::read_link(&published).ok().as_deref() == Some(path.as_path()) {
            plan.actions.push(Action::Remove { path: published });
        }
        plan.actions.push(Action::Remove { path });
    }
}

/// Si el clon trae la skill; si no, lo avisa (y sus enlaces se retiran como si no estuviera en la lista).
fn exists_in(checkout: &Path, name: &str, git_ref: &str, plan: &mut Plan) -> bool {
    let found = checkout.join("skills").join(name).join("SKILL.md").is_file();
    if !found {
        plan.notes.push(format!("ECC {git_ref}: no existe la skill «{name}»"));
    }
    found
}

/// Un nombre de skill solo admite minúsculas, dígitos y guiones (evita rutas como `../x`).
fn valid_skill(name: &str, plan: &mut Plan) -> bool {
    let ok = !name.is_empty() && name.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-');
    if !ok {
        plan.notes.push(format!("ECC: nombre de skill no válido «{name}»: se omite"));
    }
    ok
}

/// Un argumento para `git` no puede estar vacío ni parecer una opción.
fn valid_arg(value: &str) -> bool {
    !value.trim().is_empty() && !value.starts_with('-')
}

/// Pide el symlink si `path` no apunta ya a `target`.
fn link_if_needed(path: PathBuf, target: PathBuf, plan: &mut Plan) {
    if fs::read_link(&path).ok().as_deref() != Some(target.as_path()) {
        plan.actions.push(Action::Link { path, target });
    }
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{home, put};
    use super::*;

    fn cfg(skills: &[&str]) -> EccCfg {
        EccCfg { skills: skills.iter().map(|s| s.to_string()).collect(), ..EccCfg::default() }
    }

    #[test]
    fn sin_skills_no_clona_ni_enlaza() {
        let p = home("ecc-vacio");
        let mut plan = Plan::default();
        plan_for(&p, &cfg(&[]), &mut plan);
        assert!(plan.actions.is_empty());
    }

    #[test]
    fn clona_una_vez_y_enlaza_en_claude_y_agents() {
        let p = home("ecc-clona");
        let c = cfg(&["council"]);
        let mut plan = Plan::default();
        plan_for(&p, &c, &mut plan);
        assert!(matches!(&plan.actions[0], Action::Run { program, args } if program == "git" && args.contains(&c.git_ref)));
        let checkout = p.ecc_root().join(&c.git_ref);
        let claude_link = p.claude.join("skills/council");
        assert_eq!(plan.actions[1], Action::Link { path: claude_link.clone(), target: checkout.join("skills/council") });
        assert_eq!(plan.actions[2], Action::Link { path: p.agents_skills().join("council"), target: claude_link });

        put(&checkout.join(".git/HEAD"), "x");
        put(&checkout.join("skills/council/SKILL.md"), "x");
        let mut plan = Plan::default();
        plan_for(&p, &cfg(&["council", "no-existe", "../fuera"]), &mut plan);
        assert!(!plan.actions.iter().any(|a| matches!(a, Action::Run { .. })));
        assert_eq!(plan.actions.len(), 2);
        assert_eq!(plan.notes.len(), 2);
    }

    #[cfg(unix)]
    #[test]
    fn retira_lo_que_sale_de_la_lista_y_respeta_lo_ajeno() {
        let p = home("ecc-retira");
        let skills = p.claude.join("skills");
        fs::create_dir_all(&skills).expect("skills");
        fs::create_dir_all(p.agents_skills()).expect("agents");
        std::os::unix::fs::symlink(p.ecc_root().join("v1/skills/council"), skills.join("council")).expect("link");
        std::os::unix::fs::symlink(skills.join("council"), p.agents_skills().join("council")).expect("link");
        put(&skills.join("propia/SKILL.md"), "x");
        let mut plan = Plan::default();
        plan_for(&p, &cfg(&[]), &mut plan);
        assert_eq!(plan.actions, vec![Action::Remove { path: p.agents_skills().join("council") }, Action::Remove { path: skills.join("council") }]);
    }

    #[test]
    fn la_guarda_deja_enlazar_en_claude_pero_no_pisar_una_skill_propia() {
        let p = home("ecc-guarda");
        put(&p.claude.join("skills/council/SKILL.md"), "propia");
        let sync = crate::config::SyncCfg { ecc: cfg(&["council", "search-first"]), ..Default::default() };
        let plan = super::super::component_plan(5, &p, &sync);
        let search_first = p.claude.join("skills/search-first");
        assert!(plan.actions.iter().any(|a| matches!(a, Action::Link { path, .. } if *path == search_first)));
        let council = p.claude.join("skills/council");
        assert!(plan.foreign.iter().any(|a| matches!(a, Action::Link { path, .. } if *path == council)));
        assert!(!plan.actions.iter().any(|a| matches!(a, Action::Link { path, .. } if *path == council)));
    }

    fn plan_for(p: &Paths, c: &EccCfg, plan: &mut Plan) {
        super::plan(p, c, plan);
    }
}
