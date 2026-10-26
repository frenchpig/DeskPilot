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
    /// Cambia solo el texto de un mensaje no entregado, conservando sus adjuntos. La cola debe estar pausada.
    pub fn edit(&mut self, id: &str, text: String) -> Result<(), String> {
        if !self.paused { return Err("pausa la cola antes de editar".into()); }
        let index = self.items.iter().position(|item| item.id == id).ok_or("el mensaje ya no está en la cola")?;
        let item = &self.items[index];
        if item.uncertain { return Err("la entrega es incierta; revisa el historial antes de descartarla".into()); }
        if text.trim().is_empty() && item.files.is_empty() { return Err("el mensaje está vacío".into()); }
        if text.len() > agent_team_protocol::MAX_MESSAGE_BYTES || text.contains('\0') || self.bytes() - item.text.len() + text.len() > MAX_BYTES {
            return Err("mensaje fuera de límites".into());
        }
        self.items[index].text = text;
        Ok(())
    }

    /// Mueve un mensaje antes de otro (o al final). Rechaza entregas inciertas y destinos caducados sin modificar la cola.
    pub fn move_before(&mut self, id: &str, before: Option<&str>) -> Result<(), String> {
        if !self.paused { return Err("pausa la cola antes de reordenar".into()); }
        if self.items.iter().any(|item| item.uncertain) { return Err("resuelve la entrega incierta antes de reordenar".into()); }
        let from = self.items.iter().position(|item| item.id == id).ok_or("el mensaje ya no está en la cola")?;
        let target = match before {
            Some(before) => self.items.iter().position(|item| item.id == before).ok_or("el destino ya no está en la cola")?,
            None => self.items.len(),
        };
        if from == target { return Ok(()); }
        let item = self.items.remove(from).ok_or("mensaje desaparecido")?;
        self.items.insert(if from < target { target - 1 } else { target }, item);
        Ok(())
    }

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
    fn edits_and_moves_require_pause_and_preserve_order_on_failure() {
        let mut q = Queue::default();
        for id in ["a", "b", "c"] { q.items.push_back(Item { id: id.into(), text: id.into(), files: vec![], uncertain: false }); }
        assert!(q.edit("a", "nuevo".into()).is_err());
        assert!(q.move_before("c", Some("a")).is_err());
        q.paused = true;
        q.edit("a", "nuevo".into()).unwrap();
        assert_eq!(q.items[0].text, "nuevo");
        assert!(q.edit("a", " ".into()).is_err());
        assert!(q.move_before("a", Some("missing")).is_err());
        q.move_before("c", Some("a")).unwrap();
        assert_eq!(q.items.iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), ["c", "a", "b"]);
        q.move_before("c", None).unwrap();
        assert_eq!(q.items.iter().map(|i| i.id.as_str()).collect::<Vec<_>>(), ["a", "b", "c"]);
        q.items[0].uncertain = true;
        assert!(q.edit("a", "otro".into()).is_err());
        assert!(q.move_before("b", None).is_err());
    }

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
