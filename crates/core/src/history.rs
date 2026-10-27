//! Conversación recuperada, independiente del formato y origen de almacenamiento.

use crate::model::ChatItem;

#[derive(Debug, Default, Clone, PartialEq)]
pub struct History {
    pub chat: Vec<ChatItem>,
    pub last_plan: Option<String>,
    pub first_user: Option<String>,
}

impl History {
    /// Devuelve los mensajes editables en orden, excluyendo marcas de adjuntos.
    pub fn prompts(&self) -> Vec<String> {
        self.chat
            .iter()
            .filter_map(|c| match c {
                ChatItem::User(t) => Some(t.lines().filter(|l| !l.starts_with("📎 ")).collect::<Vec<_>>().join("\n")),
                _ => None,
            })
            .filter(|t| !t.trim().is_empty())
            .collect()
    }
}
