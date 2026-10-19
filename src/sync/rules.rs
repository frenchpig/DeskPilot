//! Reglas: `~/.claude/CLAUDE.md` se convierte en `~/.codex/AGENTS.md` y en la regla global de
//! Cursor. Se quitan los bloques marcados `<!-- solo-claude -->` y se añaden `RTK.md`, el ajuste
//! opcional `~/.claude/sync/<cli>.md` y el bloque común de conexión y memoria.

use std::path::PathBuf;

use super::{Action, Paths, Plan, read, write_if_changed};

const ONLY_CLAUDE_START: &str = "<!-- solo-claude -->";
const ONLY_CLAUDE_END: &str = "<!-- /solo-claude -->";
const GENERATED: &str = "<!-- GENERADO por `agent-claude sync` desde ~/.claude/CLAUDE.md; no editar aquí: los cambios se pierden. -->";

/// Reglas antiguas de Cursor que sustituye la generada.
const LEGACY_CURSOR_RULES: [&str; 1] = ["instrucciones-globales.mdc"];

/// Bloque común: de dónde salen las reglas, cómo hablar con otros agentes y dónde está la memoria.
const SHARED: &str = "## Sistema compartido con Claude
- Estas reglas, las skills (`~/.agents/skills`, enlazadas a `~/.claude/skills`) y los subagentes vienen de `~/.claude` y prevalecen sobre `~/AGENTS.md` u otras copias.
- Equivalencias de herramientas: donde las reglas o skills dicen Edit/Write/MultiEdit usa tu herramienta de edición (p. ej. `apply_patch`); Bash es tu shell; Read/Grep/Glob son lectura y búsqueda.
- Otras IAs: servidor MCP `agent-team`. `list_agents` las lista; `ask_agent {target: claude|codex|cursor, prompt, cwd?}` consulta en solo lectura (segunda opinión, revisión de planes o diffs). Con la TUI abierta también `list_sessions`, `send_to_session` y `session_snapshot` (delegar trabajo a otra pestaña). Úsalo cuando aporte, no por rutina.
- Plan por fases: cuando el trabajo tenga varias fases, publica tu plan en un bloque de código con la etiqueta plan, una línea por fase: `- [ ] título` (pendiente), `- [~] título` (en curso), `- [x] título` (hecha). Vuelve a publicar el bloque completo cada vez que una fase cambie de estado y mantén una sola fase en curso a la vez.
- Memoria de proyecto compartida con Claude: `python3 ~/.claude/skills/memoria-proyecto/scripts/memory.py locate --project \"$PWD\"` (o la herramienta MCP `memory_path`). Nunca uses `~/.codex/project-memory` ni memorias propias de la CLI.";

/// CLI destino de las reglas.
#[derive(Clone, Copy)]
enum Cli {
    Codex,
    Cursor,
}

impl Cli {
    fn name(self) -> &'static str {
        match self {
            Cli::Codex => "codex",
            Cli::Cursor => "cursor",
        }
    }
}

/// Añade al plan las reglas generadas y la retirada de las antiguas.
pub fn plan(paths: &Paths, plan: &mut Plan) {
    let Some(source) = read(&paths.claude.join("CLAUDE.md")) else {
        plan.notes.push("sin ~/.claude/CLAUDE.md: reglas sin sincronizar".into());
        return;
    };
    let rtk = read(&paths.claude.join("RTK.md"));
    for (cli, path) in [(Cli::Codex, paths.codex().join("AGENTS.md")), (Cli::Cursor, cursor_rule(paths))] {
        let extra = read(&paths.claude.join("sync").join(format!("{}.md", cli.name())));
        write_if_changed(plan, path, render(&source, rtk.as_deref(), extra.as_deref(), cli));
    }
    for name in LEGACY_CURSOR_RULES {
        let path = paths.cursor().join("rules").join(name);
        if path.exists() {
            plan.actions.push(Action::Remove { path });
        }
    }
}

fn cursor_rule(paths: &Paths) -> PathBuf {
    paths.cursor().join("rules").join("claude-global.mdc")
}

/// Texto final de las reglas para una CLI.
///
/// @param source contenido de `CLAUDE.md`.
/// @param rtk contenido de `RTK.md`, si existe.
/// @param extra ajustes propios de la CLI, si existen.
/// @param cli destino (Cursor lleva cabecera `.mdc` con `alwaysApply`).
/// @returns el documento generado, terminado en salto de línea.
fn render(source: &str, rtk: Option<&str>, extra: Option<&str>, cli: Cli) -> String {
    let mut parts: Vec<String> = Vec::new();
    if let Cli::Cursor = cli {
        parts.push("---\ndescription: Reglas globales del usuario (generadas desde ~/.claude/CLAUDE.md)\nalwaysApply: true\n---".into());
    }
    parts.push(GENERATED.into());
    parts.push(strip_only_claude(source).trim().to_string());
    parts.push(SHARED.into());
    parts.extend([extra, rtk].into_iter().flatten().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()));
    parts.join("\n\n") + "\n"
}

/// Quita las líneas entre los marcadores `solo-claude` (marcadores incluidos).
fn strip_only_claude(text: &str) -> String {
    let mut out = Vec::new();
    let mut skipping = false;
    for line in text.lines() {
        match line.trim() {
            ONLY_CLAUDE_START => skipping = true,
            ONLY_CLAUDE_END => skipping = false,
            _ if !skipping => out.push(line),
            _ => {}
        }
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::super::testutil::{home, put};
    use super::*;

    #[test]
    fn quita_bloques_solo_claude() {
        let text = "a\n<!-- solo-claude -->\nmodelos opus\n<!-- /solo-claude -->\nb";
        assert_eq!(strip_only_claude(text), "a\nb");
    }

    #[test]
    fn cursor_lleva_frontmatter_y_codex_no() {
        let codex = render("# R", Some("RTK"), Some("ajuste"), Cli::Codex);
        let cursor = render("# R", None, None, Cli::Cursor);
        assert!(codex.starts_with(GENERATED) && codex.contains("ajuste") && codex.ends_with("RTK\n"));
        assert!(cursor.starts_with("---\n") && cursor.contains("alwaysApply: true") && cursor.contains("agent-team"));
    }

    #[test]
    fn retira_la_regla_antigua_de_cursor() {
        let p = home("rules");
        put(&p.claude.join("CLAUDE.md"), "# R");
        put(&p.cursor().join("rules/instrucciones-globales.mdc"), "vieja");
        let mut out = Plan::default();
        plan(&p, &mut out);
        assert_eq!(out.actions.len(), 3);
        assert!(out.actions.contains(&Action::Remove { path: p.cursor().join("rules/instrucciones-globales.mdc") }));
    }
}
