//! Cola durable: una entrega incierta requiere revisión y nunca se repite sola.
use crate::attach::Attachment;
use serde::{Deserialize, Serialize};

pub const MAX_ITEMS: usize = 32;
pub const MAX_BYTES: usize = 64 * 1024 * 1024;

#[derive(Default, Serialize, Deserialize)]
pub struct Queue {
    pub paused: bool,
    pub items: std::collections::VecDeque<Item>,
}

#[derive(Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub text: String,
    pub files: Vec<File>,
    #[serde(default)]
    pub uncertain: bool,
}

#[derive(Serialize, Deserialize)]
pub struct File {
    name: String,
    media_type: String,
    data: String,
    bytes: usize,
    size: Option<(u32, u32)>,
    resized: bool,
}

impl From<Attachment> for File {
    fn from(file: Attachment) -> Self {
        Self {
            name: file.name, media_type: file.media_type.into(), data: file.data,
            bytes: file.bytes, size: file.size, resized: file.resized,
        }
    }
}

impl Item {
    /// Reconstruye adjuntos validados; rechaza tipos alterados en almacenamiento.
    pub fn attachments(&self) -> Result<Vec<Attachment>, String> {
        self.files.iter().map(|file| {
            let media_type = match file.media_type.as_str() {
                "image/png" => "image/png",
                "image/jpeg" => "image/jpeg",
                "image/webp" => "image/webp",
                "image/gif" => "image/gif",
                "application/pdf" => "application/pdf",
                _ => return Err("tipo de adjunto inválido en la cola".into()),
            };
            Ok(Attachment {
                name: file.name.clone(), media_type, data: file.data.clone(),
                bytes: file.bytes, size: file.size, resized: file.resized,
            })
        }).collect()
    }
}

impl Queue {
    pub fn bytes(&self) -> usize {
        self.items.iter().map(|item| item.text.len() + item.files.iter().map(|file| file.data.len()).sum::<usize>()).sum()
    }

    /// Expone texto y nombres para revisión sin copiar los adjuntos binarios al IPC.
    pub fn view(&self) -> serde_json::Value {
        serde_json::json!({
            "paused": self.paused,
            "items": self.items.iter().map(|item| serde_json::json!({
                "id": item.id, "text": item.text, "uncertain": item.uncertain,
                "attachments": item.files.iter().map(|file| &file.name).collect::<Vec<_>>(),
            })).collect::<Vec<_>>(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attachments_survive_storage_without_exposing_data_in_the_view() {
        let original = Attachment {
            name: "ejemplo.pdf".into(), media_type: "application/pdf",
            data: "JVBERg==".into(), bytes: 4, size: None, resized: false,
        };
        let mut queue = Queue::default();
        queue.items.push_back(Item {
            id: "message".into(), text: "revisa".into(),
            files: vec![original.clone().into()], uncertain: false,
        });
        let encoded = serde_json::to_vec(&queue).unwrap();
        let recovered: Queue = serde_json::from_slice(&encoded).unwrap();
        assert_eq!(recovered.items[0].attachments().unwrap(), [original]);
        assert_eq!(recovered.bytes(), 14);
        assert!(!recovered.view().to_string().contains("JVBERg"));
    }
}
