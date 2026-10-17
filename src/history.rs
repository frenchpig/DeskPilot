//! Historial de una sesión retomada: reconstruye el chat desde el transcript JSONL de Claude.

use std::collections::VecDeque;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::event::ToolUse;
use crate::insights::{parse_plan, strip_plan_block};
use crate::model::{ChatItem, ToolStatus, describe};
use crate::store::mangle_cwd;

/// Chat reconstruido y el último bloque ```plan``` publicado, si lo hubo.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct History {
    pub chat: Vec<ChatItem>,
    pub last_plan: Option<String>,
    /// Primer mensaje real del usuario en todo el transcript (aunque `chat` esté recortado).
    pub first_user: Option<String>,
}

/// Ruta del transcript de una sesión: `<claude_home>/projects/<cwd>/<id>.jsonl`.
pub fn transcript_path(claude_home: &Path, cwd: &str, session_id: &str) -> PathBuf {
    claude_home.join("projects").join(mangle_cwd(cwd)).join(format!("{session_id}.jsonl"))
}

/// Si el texto de usuario es una orden interna (`<command-name>`, `<local-command-stdout>`, recordatorios…).
fn is_internal(text: &str) -> bool {
    text.trim_start().starts_with('<')
}

/// Elementos de chat de una línea del transcript (vacío si no es un mensaje visible de la conversación principal).
fn items_of(v: &Value, last_plan: &mut Option<String>) -> Vec<ChatItem> {
    if v["isSidechain"].as_bool().unwrap_or(false) || v["isMeta"].as_bool().unwrap_or(false) {
        return Vec::new();
    }
    let content = &v["message"]["content"];
    match (v["type"].as_str(), content) {
        (Some("user"), Value::String(text)) if !is_internal(text) => vec![ChatItem::User(text.clone())],
        (Some("user"), Value::Array(blocks)) => blocks
            .iter()
            .filter(|b| b["type"] == "text")
            .filter_map(|b| b["text"].as_str())
            .filter(|t| !is_internal(t))
            .map(|t| ChatItem::User(t.to_string()))
            .collect(),
        (Some("assistant"), Value::Array(blocks)) => blocks.iter().filter_map(|b| assistant_item(b, last_plan)).collect(),
        _ => Vec::new(),
    }
}

fn assistant_item(block: &Value, last_plan: &mut Option<String>) -> Option<ChatItem> {
    match block["type"].as_str()? {
        "text" => {
            let text = block["text"].as_str()?;
            if parse_plan(text).is_some() {
                *last_plan = Some(text.to_string());
            }
            let visible = strip_plan_block(text);
            (!visible.trim().is_empty()).then_some(ChatItem::Assistant(visible))
        }
        "tool_use" => {
            let tool = ToolUse { id: block["id"].as_str().unwrap_or_default().to_string(), name: block["name"].as_str().unwrap_or_default().to_string(), input: block["input"].clone() };
            let (kind, label) = describe(&tool);
            Some(ChatItem::Tool { id: tool.id, name: tool.name, label, kind, status: ToolStatus::Done })
        }
        _ => None,
    }
}

/// Lee el transcript y se queda con los últimos `limit` elementos de chat.
///
/// @param path transcript JSONL.
/// @param limit máximo de elementos que se conservan (los más recientes).
/// @returns el historial; vacío si el archivo no existe. Las líneas inválidas se saltan.
pub fn load(path: &Path, limit: usize) -> History {
    let Ok(file) = File::open(path) else { return History::default() };
    let mut chat: VecDeque<ChatItem> = VecDeque::with_capacity(limit.min(1024));
    let mut last_plan = None;
    let mut first_user = None;
    for line in BufReader::new(file).lines().map_while(Result::ok) {
        let Ok(v) = serde_json::from_str::<Value>(&line) else { continue };
        for item in items_of(&v, &mut last_plan) {
            if first_user.is_none()
                && let ChatItem::User(text) = &item
                && !text.trim_start().starts_with('/')
            {
                first_user = Some(text.clone());
            }
            if chat.len() == limit {
                chat.pop_front();
            }
            chat.push_back(item);
        }
    }
    History { chat: chat.into(), last_plan, first_user }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TRANSCRIPT: &str = r#"{"type":"user","message":{"role":"user","content":"arregla el bug"},"isSidechain":false}
{"type":"user","message":{"role":"user","content":"<command-name>/model</command-name>"}}
{"type":"assistant","message":{"content":[{"type":"thinking","thinking":"secreto"},{"type":"text","text":"Voy.\n```plan\n- [x] Leer\n- [~] Arreglar\n```"}]}}
{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t1","name":"Bash","input":{"command":"cargo test"}}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"ok"}]}}
{"type":"assistant","isSidechain":true,"message":{"content":[{"type":"text","text":"subagente"}]}}
no es json
{"type":"api-request-blob","message":{"content":"x"}}
{"type":"assistant","message":{"content":[{"type":"text","text":"Listo."}]}}"#;

    fn write(name: &str, text: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("atc-hist-{name}-{}.jsonl", std::process::id()));
        std::fs::write(&p, text).expect("transcript");
        p
    }

    #[test]
    fn reconstruye_el_chat_sin_internos_ni_subagentes() {
        let h = load(&write("ok", TRANSCRIPT), 100);
        assert_eq!(h.chat.len(), 4, "{:?}", h.chat);
        assert_eq!(h.chat[0], ChatItem::User("arregla el bug".into()));
        assert_eq!(h.chat[1], ChatItem::Assistant("Voy.".into()));
        assert!(matches!(&h.chat[2], ChatItem::Tool { name, status: ToolStatus::Done, .. } if name == "Bash"));
        assert_eq!(h.chat[3], ChatItem::Assistant("Listo.".into()));
        assert!(h.last_plan.as_deref().is_some_and(|p| p.contains("[~] Arreglar")));
    }

    #[test]
    fn respeta_el_limite_y_tolera_archivos_ausentes() {
        let h = load(&write("lim", TRANSCRIPT), 2);
        assert_eq!(h.chat.len(), 2);
        assert_eq!(h.chat[1], ChatItem::Assistant("Listo.".into()));
        assert_eq!(h.first_user.as_deref(), Some("arregla el bug"), "el recorte no pierde la solicitud original");
        assert_eq!(load(Path::new("/no/existe.jsonl"), 10), History::default());
    }

    /// `ATC_TRANSCRIPT=<ruta.jsonl> cargo test carga_un_transcript_real -- --ignored --nocapture`
    #[test]
    #[ignore = "necesita un transcript real"]
    fn carga_un_transcript_real() {
        let path = std::env::var("ATC_TRANSCRIPT").expect("ATC_TRANSCRIPT");
        let h = load(Path::new(&path), 500);
        let users = h.chat.iter().filter(|c| matches!(c, ChatItem::User(_))).count();
        let texts = h.chat.iter().filter(|c| matches!(c, ChatItem::Assistant(_))).count();
        println!("items={} usuario={users} asistente={texts} plan={}", h.chat.len(), h.last_plan.is_some());
        assert!(users > 0 && texts > 0);
    }

    #[test]
    fn la_ruta_usa_la_carpeta_codificada() {
        assert_eq!(transcript_path(Path::new("/h"), "/home/u/p", "abc"), PathBuf::from("/h/projects/-home-u-p/abc.jsonl"));
    }
}
