//! Exportar la conversación de una pestaña a Markdown (`/export`).

use std::path::{Path, PathBuf};

use crate::model::{ChatItem, State, ToolStatus};

/// Comandos `/` que resuelve la app sin pasar por el agente: (nombre, descripción).
pub const LOCAL_COMMANDS: [(&str, &str); 5] = [
    ("export", "(local) guarda la conversación en Markdown en la carpeta del proyecto; acepta una ruta"),
    ("worktrees", "(local) worktrees del proyecto y sus cambios recientes"),
    ("mision", "(local) equipos, planes y misiones coordinadas"),
    ("equipo", "(local) activa un equipo de pestañas"),
    ("team", "(local) activa un equipo de pestañas"),
];

/// Si el texto es un comando local, su nombre y su argumento.
pub fn local_command(text: &str) -> Option<(&'static str, String)> {
    let trimmed = text.trim();
    let rest = trimmed.strip_prefix('/')?;
    let (name, arg) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
    LOCAL_COMMANDS.iter().find(|(n, _)| *n == name).map(|(n, _)| (*n, arg.trim().to_string()))
}

/// La conversación en Markdown: mensajes, respuestas, herramientas y avisos en orden.
///
/// @param state estado de la pestaña.
/// @param title encabezado del documento.
pub fn chat_markdown(state: &State, title: &str) -> String {
    let mut out = format!("# {title}\n\n");
    if !state.model.is_empty() {
        out.push_str(&format!("_Modelo: {} · carpeta: `{}` · costo: ${:.4}_\n\n", state.model, state.cwd, state.cost_usd));
    }
    if state.trimmed > 0 {
        out.push_str(&format!("> {} mensajes anteriores no estaban en memoria y no se incluyen.\n\n", state.trimmed));
    }
    for item in &state.chat {
        match item {
            ChatItem::User(text) => out.push_str(&format!("## ❯ Usuario\n\n{text}\n\n")),
            ChatItem::Assistant(text) => out.push_str(&format!("## ◀ Asistente\n\n{text}\n\n")),
            ChatItem::Tool { name, label, status, detail, .. } => {
                let mark = match status {
                    ToolStatus::Done => "✔",
                    ToolStatus::Failed => "✗",
                    ToolStatus::Running => "…",
                };
                out.push_str(&format!("- `{name}` {label} {mark}\n"));
                for line in detail.lines() {
                    out.push_str(&format!("  > {line}\n"));
                }
            }
            ChatItem::Note(text) => out.push_str(&format!("\n> {}\n\n", text.replace('\n', "\n> "))),
            ChatItem::Error(text) => out.push_str(&format!("\n> **Error:** {}\n\n", text.replace('\n', "\n> "))),
            ChatItem::Thinking(text) => out.push_str(&format!("\n> _Razonamiento:_ {}\n\n", text.replace('\n', "\n> "))),
        }
    }
    out
}

/// Ruta donde se escribe la exportación: la pedida (relativa a la carpeta del proyecto) o `chat-<epoch>.md`.
pub fn target_path(cwd: &str, arg: &str, now_secs: u64) -> PathBuf {
    let base = Path::new(cwd);
    if arg.is_empty() {
        return base.join(format!("chat-{now_secs}.md"));
    }
    let p = Path::new(arg);
    if p.is_absolute() { p.to_path_buf() } else { base.join(p) }
}

/// Escribe la conversación sin pisar un archivo existente.
///
/// @returns la ruta escrita.
/// @throws el motivo legible si ya existe o no se puede escribir.
pub fn write_chat(state: &State, title: &str, path: &Path) -> Result<PathBuf, String> {
    use std::io::Write;
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    file.write_all(chat_markdown(state, title).as_bytes()).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(path.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconoce_solo_los_comandos_locales() {
        assert_eq!(local_command("/export"), Some(("export", String::new())));
        assert_eq!(local_command("  /export notas/hoy.md "), Some(("export", "notas/hoy.md".into())));
        assert_eq!(local_command("/exportar"), None);
        assert_eq!(local_command("/compact"), None);
        assert_eq!(local_command("export"), None);
    }

    #[test]
    fn exporta_en_orden_y_no_pisa() {
        let mut s = State::new("/p");
        s.user_sent("hola");
        s.chat.push(ChatItem::Assistant("**listo**".into()));
        s.chat.push(ChatItem::Error("falló\nfeo".into()));
        let md = chat_markdown(&s, "proyecto · sesión 1");
        let (u, a, e) = (md.find("hola").expect("u"), md.find("**listo**").expect("a"), md.find("**Error:** falló\n> feo").expect("e"));
        assert!(u < a && a < e, "{md}");
        let dir = std::env::temp_dir().join(format!("atc-export-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("dir");
        let path = target_path(&dir.to_string_lossy(), "", 42);
        assert_eq!(path, dir.join("chat-42.md"));
        let _ = std::fs::remove_file(&path);
        assert!(write_chat(&s, "t", &path).is_ok());
        assert!(write_chat(&s, "t", &path).is_err(), "no pisa");
        assert_eq!(target_path("/p", "/abs.md", 1), PathBuf::from("/abs.md"));
    }
}
