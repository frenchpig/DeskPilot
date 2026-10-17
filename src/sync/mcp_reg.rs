//! Registro del servidor MCP `agent-team` en las tres CLIs: Claude con su CLI (su
//! `~/.claude.json` lo reescribe Claude en caliente), Codex añadiendo la tabla al final de
//! `config.toml` (conserva comentarios y orden) y Cursor en `~/.cursor/mcp.json`.

use serde_json::{Value, json};

use super::{Action, Paths, Plan, read, write_if_changed};

pub const SERVER: &str = "agent-team";
/// Segundos que Codex espera a una herramienta (`ask_agent` puede tardar).
const CODEX_TOOL_TIMEOUT_SECS: u32 = 1800;

/// Añade al plan el registro que falte.
///
/// @param command ejecutable que sirve el MCP (se lanza con el argumento `mcp`).
pub fn plan(paths: &Paths, command: &str, plan: &mut Plan) {
    claude(paths, command, plan);
    codex(paths, command, plan);
    cursor(paths, command, plan);
}

fn claude(paths: &Paths, command: &str, plan: &mut Plan) {
    let registered = read(&paths.home.join(".claude.json"))
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .is_some_and(|v| v["mcpServers"].get(SERVER).is_some());
    if !registered {
        let args = ["mcp", "add", "-s", "user", SERVER, "--", command, "mcp"];
        plan.actions.push(Action::Run { program: "claude".into(), args: args.map(String::from).to_vec() });
    }
}

fn codex(paths: &Paths, command: &str, plan: &mut Plan) {
    let path = paths.codex().join("config.toml");
    let text = read(&path).unwrap_or_default();
    let parsed = match text.parse::<toml::Table>() {
        Ok(t) => t,
        Err(e) => {
            plan.notes.push(format!("{} inválido ({e}): MCP sin registrar en Codex", path.display()));
            return;
        }
    };
    if parsed.get("mcp_servers").and_then(|s| s.get(SERVER)).is_some() {
        return;
    }
    let table = toml::Table::from_iter([
        ("command".to_string(), toml::Value::from(command)),
        ("args".to_string(), toml::Value::from(vec!["mcp"])),
        ("tool_timeout_sec".to_string(), toml::Value::from(CODEX_TOOL_TIMEOUT_SECS)),
        // Sin esto `codex exec` (aprobación `never`) bloquea las herramientas; son de solo lectura.
        ("default_tools_approval_mode".to_string(), toml::Value::from("approve")),
    ]);
    let body = toml::to_string(&table).unwrap_or_default();
    let sep = if text.is_empty() || text.ends_with("\n\n") { "" } else if text.ends_with('\n') { "\n" } else { "\n\n" };
    write_if_changed(plan, path, format!("{text}{sep}[mcp_servers.{SERVER}]\n{body}"));
}

fn cursor(paths: &Paths, command: &str, plan: &mut Plan) {
    let path = paths.cursor().join("mcp.json");
    let mut doc = match read(&path).map(|t| serde_json::from_str::<Value>(&t)) {
        None => json!({ "mcpServers": {} }),
        Some(Ok(v)) if v.is_object() => v,
        Some(_) => {
            plan.notes.push(format!("{} no es JSON válido: MCP sin registrar en Cursor", path.display()));
            return;
        }
    };
    let Some(servers) = doc.as_object_mut().and_then(|o| o.entry("mcpServers").or_insert_with(|| json!({})).as_object_mut()) else { return };
    if servers.contains_key(SERVER) {
        return;
    }
    servers.insert(SERVER.into(), json!({ "command": command, "args": ["mcp"] }));
    write_if_changed(plan, path, serde_json::to_string_pretty(&doc).unwrap_or_default() + "\n");
    plan.actions.push(Action::Run { program: "cursor-agent".into(), args: ["mcp", "enable", SERVER].map(String::from).to_vec() });
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{home, put};
    use super::*;

    #[test]
    fn registra_en_las_tres_si_falta() {
        let p = home("mcp");
        put(&p.codex().join("config.toml"), "# mío\nmodel = \"x\"\n");
        let mut out = Plan::default();
        plan(&p, "/bin/agent-claude", &mut out);
        assert_eq!(out.actions.len(), 4, "{:?}", out.actions);
        let Some(Action::Write { contents, .. }) = out.actions.iter().find(|a| matches!(a, Action::Write { path, .. } if path.ends_with("config.toml"))) else {
            panic!("falta config.toml");
        };
        assert!(contents.starts_with("# mío\nmodel = \"x\"\n\n[mcp_servers.agent-team]\n"));
        let v: toml::Table = contents.parse().expect("toml válido");
        assert_eq!(v["mcp_servers"][SERVER]["args"].as_array().map(Vec::len), Some(1));
    }

    #[test]
    fn ya_registrado_no_hace_nada() {
        let p = home("mcp2");
        put(&p.home.join(".claude.json"), "{\"mcpServers\":{\"agent-team\":{}}}");
        put(&p.codex().join("config.toml"), "[mcp_servers.agent-team]\ncommand = \"x\"\n");
        put(&p.cursor().join("mcp.json"), "{\"mcpServers\":{\"agent-team\":{}}}");
        let mut out = Plan::default();
        plan(&p, "x", &mut out);
        assert!(out.actions.is_empty());
    }
}
