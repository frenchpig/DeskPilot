//! Subagentes: cada `~/.claude/agents/<n>.md` se traduce a `~/.codex/agents/<n>.toml` y a
//! `~/.cursor/agents/<n>.md`. Un agente sin Edit/Write en `tools` queda en solo lectura.

use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use serde::Serialize;

use super::{Paths, Plan, read, write_if_changed};
use crate::config::SyncCfg;

/// Herramientas de Claude que permiten escribir.
const WRITE_TOOLS: [&str; 5] = ["Edit", "Write", "MultiEdit", "NotebookEdit", "*"];

/// Agente de Claude ya leído.
#[derive(Debug, PartialEq)]
struct ClaudeAgent {
    name: String,
    description: String,
    model: String,
    effort: String,
    readonly: bool,
    body: String,
}

/// Agente de Codex (`~/.codex/agents/*.toml`).
#[derive(Serialize)]
struct CodexAgent<'a> {
    name: &'a str,
    description: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model_reasoning_effort: Option<&'a str>,
    sandbox_mode: &'a str,
    developer_instructions: &'a str,
}

/// Nombre de agente utilizable como nombre de archivo: letras, dígitos, `.`, `_` y `-`, sin empezar por punto.
fn is_safe_name(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

/// Añade al plan los agentes traducidos.
pub fn plan(paths: &Paths, cfg: &SyncCfg, plan: &mut Plan) {
    let Ok(entries) = fs::read_dir(paths.claude.join("agents")) else { return };
    let mut files: Vec<_> = entries.flatten().map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "md")).collect();
    files.sort();
    for file in files {
        let Some(agent) = load(&file) else {
            plan.notes.push(format!("agente sin frontmatter válido: {}", paths.show(&file)));
            continue;
        };
        if cfg.exclude_agents.contains(&agent.name) {
            continue;
        }
        // El nombre forma la ruta de destino: nada de `/`, `..` ni caracteres raros.
        if !is_safe_name(&agent.name) {
            plan.notes.push(format!("agente con nombre no válido, omitido: {:?} ({})", agent.name, paths.show(&file)));
            continue;
        }
        match to_codex(&agent, &cfg.codex_models) {
            Ok(text) => write_if_changed(plan, paths.codex().join("agents").join(format!("{}.toml", agent.name)), text),
            Err(e) => plan.notes.push(format!("agente {} para Codex: {e}", agent.name)),
        }
        write_if_changed(plan, paths.cursor().join("agents").join(format!("{}.md", agent.name)), to_cursor(&agent));
    }
}

/// Lee un agente de Claude; `None` si no tiene frontmatter con `name`.
fn load(path: &Path) -> Option<ClaudeAgent> {
    let text = read(path)?;
    let rest = text.strip_prefix("---\n")?;
    let (front, body) = rest.split_once("\n---\n")?;
    let fields: BTreeMap<&str, String> = front.lines().filter_map(|l| l.split_once(':')).map(|(k, v)| (k.trim(), unquote(v.trim()))).collect();
    let tools = fields.get("tools");
    Some(ClaudeAgent {
        name: fields.get("name").filter(|n| !n.is_empty())?.clone(),
        description: fields.get("description").cloned().unwrap_or_default(),
        model: fields.get("model").cloned().unwrap_or_default(),
        effort: fields.get("effort").cloned().unwrap_or_default(),
        readonly: tools.is_some_and(|t| !t.split(',').any(|x| WRITE_TOOLS.contains(&x.trim()))),
        body: body.trim().to_string(),
    })
}

/// Quita comillas dobles de un valor YAML simple.
fn unquote(value: &str) -> String {
    match value.strip_prefix('"').and_then(|v| v.strip_suffix('"')) {
        Some(inner) => inner.replace("\\\"", "\""),
        None => value.to_string(),
    }
}

/// Modelo de Codex para un modelo de Claude (`haiku`, `claude-opus-5-5`, …).
fn codex_model<'a>(model: &str, map: &'a BTreeMap<String, String>) -> Option<&'a str> {
    map.iter().find(|(family, _)| model.contains(family.as_str())).map(|(_, m)| m.as_str())
}

/// Esfuerzo de Codex equivalente (`max` no existe allí).
fn codex_effort(effort: &str) -> Option<&str> {
    match effort {
        "" => None,
        "max" => Some("xhigh"),
        other => Some(other),
    }
}

/// TOML del agente para Codex.
///
/// @throws el error de serialización.
fn to_codex(agent: &ClaudeAgent, models: &BTreeMap<String, String>) -> Result<String, String> {
    let codex = CodexAgent {
        name: &agent.name,
        description: &agent.description,
        model: codex_model(&agent.model, models),
        model_reasoning_effort: codex_effort(&agent.effort),
        sandbox_mode: if agent.readonly { "read-only" } else { "workspace-write" },
        developer_instructions: &agent.body,
    };
    toml::to_string(&codex).map_err(|e| e.to_string())
}

/// Markdown del agente para Cursor.
fn to_cursor(agent: &ClaudeAgent) -> String {
    let description = serde_json::to_string(&agent.description).unwrap_or_default();
    format!("---\nname: {}\ndescription: {description}\nreadonly: {}\n---\n{}\n", agent.name, agent.readonly, agent.body)
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{home, put};
    use super::*;

    #[test]
    fn un_nombre_con_ruta_no_escribe_fuera_de_agents() {
        let p = home("agente-malo");
        put(&p.claude.join("agents/malo.md"), "---\nname: ../../fuera\ndescription: x\n---\ncuerpo\n");
        let mut out = Plan::default();
        plan(&p, &SyncCfg::default(), &mut out);
        assert!(out.actions.is_empty(), "{:?}", out.actions);
        assert!(out.notes.iter().any(|n| n.contains("no válido")));
        assert!(is_safe_name("revisor-2.v1") && !is_safe_name("a/b") && !is_safe_name(".oculto") && !is_safe_name(""));
    }

    fn agent(p: &Paths, name: &str, extra: &str) -> std::path::PathBuf {
        let path = p.claude.join(format!("agents/{name}.md"));
        put(&path, &format!("---\nname: {name}\ndescription: \"Hace \\\"cosas\\\"\"\nmodel: claude-opus-5-5\neffort: max\n{extra}---\nInstrucciones\n"));
        path
    }

    #[test]
    fn traduce_solo_lectura_modelo_y_esfuerzo() {
        let p = home("agents");
        let a = load(&agent(&p, "revisor", "tools: Read, Grep\n")).expect("agente");
        assert!(a.readonly);
        assert_eq!(a.description, "Hace \"cosas\"");
        let toml_text = to_codex(&a, &SyncCfg::default().codex_models).expect("toml");
        let v: toml::Table = toml::from_str(&toml_text).expect("toml válido");
        assert_eq!(v["model"].as_str(), Some("gpt-6-astra"));
        assert_eq!(v["model_reasoning_effort"].as_str(), Some("xhigh"));
        assert_eq!(v["sandbox_mode"].as_str(), Some("read-only"));
        assert_eq!(v["developer_instructions"].as_str(), Some("Instrucciones"));
        assert!(to_cursor(&a).contains("readonly: true"));
    }

    #[test]
    fn sin_tools_puede_escribir_y_excluye_puentes() {
        let p = home("agents2");
        agent(&p, "constructor", "");
        agent(&p, "codex", "tools: Bash, Read\n");
        let mut out = Plan::default();
        plan(&p, &SyncCfg::default(), &mut out);
        assert_eq!(out.actions.len(), 2, "solo constructor, en Codex y Cursor");
        let a = load(&p.claude.join("agents/constructor.md")).expect("agente");
        assert!(!a.readonly);
    }
}
