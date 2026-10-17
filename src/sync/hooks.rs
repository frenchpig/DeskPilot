//! Hooks obligatorios en Codex y Cursor: RTK (reescribe comandos de shell) e impeccable (revisa
//! cambios de UI). Solo se añaden las entradas que falten, al final de cada evento, para no mover
//! las que Codex ya tiene confiadas por posición.

use std::path::Path;

use serde_json::{Value, json};

use super::{Paths, Plan, read, write_if_changed};

/// Herramientas de shell de Codex a las que se engancha RTK.
const CODEX_SHELL_MATCHER: &str = "Bash|shell|exec_command|local_shell";

/// Entrada deseada: evento, texto que la identifica y la entrada completa.
struct Wanted {
    event: &'static str,
    needle: &'static str,
    entry: Value,
}

/// Añade al plan los hooks que falten en Codex y Cursor.
pub fn plan(paths: &Paths, plan: &mut Plan) {
    let impeccable = paths.agents_skills().join("impeccable").join("scripts").join("impeccable");
    let codex = paths.codex().join("hooks.json");
    if ensure(&codex, json!({ "hooks": {} }), &codex_wanted(&impeccable), plan) {
        plan.notes.push("hooks de Codex nuevos: ábrelos en `codex` → /hooks y acéptalos".into());
    }
    ensure(&paths.cursor().join("hooks.json"), json!({ "version": 1, "hooks": {} }), &cursor_wanted(&impeccable), plan);
}

/// Comando que ejecuta impeccable solo si está instalado.
///
/// La ruta va entre comillas simples con las comillas simples escapadas (`'\''`): un `HOME` raro no rompe ni inyecta.
fn impeccable_cmd(bin: &Path, sub: &str) -> String {
    let quoted = format!("'{}'", bin.display().to_string().replace('\'', r"'\''"));
    format!("[ ! -f {quoted} ] || {quoted} {sub}")
}

fn codex_wanted(impeccable: &Path) -> Vec<Wanted> {
    let check = impeccable_cmd(impeccable, "hook");
    vec![
        Wanted {
            event: "PostToolUse",
            needle: "impeccable",
            entry: json!({ "matcher": "Edit|Write|apply_patch", "hooks": [{ "type": "command", "command": check, "timeout": 5, "statusMessage": "Checking UI changes" }] }),
        },
        Wanted {
            event: "Stop",
            needle: "impeccable",
            entry: json!({ "hooks": [{ "type": "command", "command": check, "timeout": 30, "statusMessage": "Design deep pass" }] }),
        },
        Wanted {
            event: "PreToolUse",
            needle: "rtk hook",
            entry: json!({ "matcher": CODEX_SHELL_MATCHER, "hooks": [{ "type": "command", "command": "rtk hook claude", "timeout": 10 }] }),
        },
    ]
}

fn cursor_wanted(impeccable: &Path) -> Vec<Wanted> {
    vec![
        Wanted { event: "preToolUse", needle: "rtk hook", entry: json!({ "command": "rtk hook cursor", "matcher": "Shell" }) },
        Wanted { event: "preToolUse", needle: "impeccable", entry: json!({ "command": impeccable_cmd(impeccable, "hook-before-edit"), "timeout": 5 }) },
    ]
}

/// Añade a `path` las entradas que falten.
///
/// @param path `hooks.json` de la CLI.
/// @param empty documento base si el archivo no existe.
/// @param wanted entradas obligatorias.
/// @returns si hubo que cambiar algo. Un JSON ilegible no se toca y queda como aviso.
fn ensure(path: &Path, empty: Value, wanted: &[Wanted], plan: &mut Plan) -> bool {
    let mut doc = match read(path) {
        None => empty,
        Some(text) => match serde_json::from_str::<Value>(&text) {
            Ok(v) if v.is_object() => v,
            _ => {
                plan.notes.push(format!("{} no es JSON válido: hooks sin sincronizar", path.display()));
                return false;
            }
        },
    };
    let mut changed = false;
    for want in wanted {
        changed |= add_missing(&mut doc, want);
    }
    if changed {
        let text = serde_json::to_string_pretty(&doc).unwrap_or_default() + "\n";
        write_if_changed(plan, path.to_path_buf(), text);
    }
    changed
}

/// Añade la entrada al final del evento si ninguna existente contiene `needle`.
fn add_missing(doc: &mut Value, want: &Wanted) -> bool {
    let hooks = doc.as_object_mut().map(|o| o.entry("hooks").or_insert_with(|| json!({})));
    let Some(events) = hooks.and_then(Value::as_object_mut) else { return false };
    let list = events.entry(want.event).or_insert_with(|| json!([]));
    let Some(items) = list.as_array_mut() else { return false };
    if items.iter().any(|item| item.to_string().contains(want.needle)) {
        return false;
    }
    items.push(want.entry.clone());
    true
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{home, put};
    use super::super::Action;
    use super::*;

    #[test]
    fn la_ruta_del_hook_se_escapa_para_el_shell() {
        let cmd = impeccable_cmd(Path::new("/home/o'brien/x"), "hook");
        assert_eq!(cmd, r"[ ! -f '/home/o'\''brien/x' ] || '/home/o'\''brien/x' hook");
    }

    #[test]
    fn anade_rtk_a_codex_al_final_sin_tocar_lo_ajeno() {
        let p = home("hooks");
        let existing = json!({ "hooks": {
            "PostToolUse": [{ "matcher": "Edit", "hooks": [{ "type": "command", "command": "x/impeccable hook" }] }],
            "Stop": [{ "hooks": [{ "type": "command", "command": "impeccable hook" }] }],
            "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "otro" }] }],
        }});
        put(&p.codex().join("hooks.json"), &existing.to_string());
        let mut out = Plan::default();
        plan(&p, &mut out);
        let Some(Action::Write { contents, .. }) = out.actions.iter().find(|a| matches!(a, Action::Write { path, .. } if path.starts_with(p.codex()))) else {
            panic!("falta escribir hooks de Codex: {:?}", out.actions);
        };
        let doc: Value = serde_json::from_str(contents).expect("json");
        let pre = doc["hooks"]["PreToolUse"].as_array().expect("lista");
        assert_eq!(pre[0]["hooks"][0]["command"], "otro");
        assert_eq!(pre[1]["hooks"][0]["command"], "rtk hook claude");
        assert_eq!(doc["hooks"]["PostToolUse"].as_array().map(Vec::len), Some(1));
        assert_eq!(out.notes.len(), 1);
    }

    #[test]
    fn cursor_completo_no_cambia() {
        let p = home("hooks2");
        let full = json!({ "version": 1, "hooks": { "preToolUse": [{ "command": "rtk hook cursor" }, { "command": "impeccable hook-before-edit" }] } });
        put(&p.cursor().join("hooks.json"), &full.to_string());
        let mut out = Plan::default();
        let wanted = cursor_wanted(Path::new("/x/impeccable"));
        assert!(!ensure(&p.cursor().join("hooks.json"), json!({}), &wanted, &mut out));
        assert!(out.actions.is_empty());
    }

    #[test]
    fn json_invalido_no_se_toca() {
        let p = home("hooks3");
        put(&p.cursor().join("hooks.json"), "{roto");
        let mut out = Plan::default();
        assert!(!ensure(&p.cursor().join("hooks.json"), json!({}), &cursor_wanted(Path::new("/x")), &mut out));
        assert!(out.actions.is_empty() && out.notes.len() == 1);
    }
}
