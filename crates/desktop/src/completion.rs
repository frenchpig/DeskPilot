//! Sugerencias del proveedor y archivos indexados sin bloquear la interfaz.
use crate::DesktopWindow;
use agent_team_client::Client;
use agent_team_protocol::SessionSnapshot;
use serde_json::json;
use std::{cell::RefCell, collections::BTreeMap, rc::Rc, sync::mpsc, time::{Duration, Instant}};

/// Completa la palabra junto al cursor; Tab acepta y Escape descarta las sugerencias.
/// El índice se lee en el servicio y sus errores se muestran sin reintentar acciones.
pub fn bind(window: &DesktopWindow, state: Rc<RefCell<Option<SessionSnapshot>>>) -> Result<slint::Timer, String> {
    let client = Client::new(crate::socket()?);
    let (send, jobs) = mpsc::channel::<String>();
    let (output, results) = mpsc::channel();
    std::thread::spawn(move || {
        while let Ok(id) = jobs.recv() {
            let result = index(&client, &id);
            if output.send((id, result)).is_err() { break; }
        }
    });
    let weak = window.as_weak();
    window.on_complete_input(move |suggestion| {
        let Some(ui) = weak.upgrade() else { return };
        let draft = ui.get_draft();
        let cursor = ui.get_draft_cursor().max(0) as usize;
        let Some((start, end, _)) = token_at(draft.as_str(), cursor) else { return };
        ui.set_draft(format!("{}{} {}", &draft[..start], suggestion, &draft[end..]).into());
        ui.place_cursor(start + suggestion.len() + 1);
        ui.set_completions(vec![]);
    });
    let weak = window.as_weak();
    let mut files: BTreeMap<String, (Instant, Vec<String>)> = BTreeMap::new();
    let mut pending = None;
    let mut previous = Vec::new();
    let timer = slint::Timer::default();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        while let Ok((id, result)) = results.try_recv() {
            pending = None;
            match result {
                Ok(index) => { files.insert(id, (Instant::now(), index)); }
                Err(error) => { files.insert(id, (Instant::now(), vec![])); ui.set_error(error.into()); }
            }
            if files.len() > 8
                && let Some(oldest) = files.iter().min_by_key(|(_, (at, _))| at).map(|(id, _)| id.clone()) {
                    files.remove(&oldest);
                }
        }
        let current = state.borrow();
        let draft = ui.get_draft();
        let mut items = Vec::new();
        if let Some(snapshot) = current.as_ref()
            && let Some((_, _, word)) = token_at(draft.as_str(), ui.get_draft_cursor().max(0) as usize) {
            if word.starts_with('/') {
                items = snapshot.panels["slash_commands"].as_array().into_iter().flatten()
                    .filter_map(|item| item["name"].as_str()).map(|name| format!("/{}", name.trim_start_matches('/')))
                    .filter(|name| name.starts_with(word)).take(6).collect();
            } else {
                let id = &snapshot.summary.id.0;
                if files.get(id).is_none_or(|(at, _)| at.elapsed() > Duration::from_secs(120)) && pending.is_none() && send.send(id.clone()).is_ok() {
                    pending = Some(id.clone());
                }
                items = files.get(id).into_iter().flat_map(|(_, files)| files)
                    .filter(|path| path.to_lowercase().contains(&word[1..].to_lowercase()))
                    .take(6).map(|path| format!("@{path}")).collect();
            }
        }
        if previous != items {
            previous.clone_from(&items);
            ui.set_completions(items);
        }
    });
    Ok(timer)
}

/// Encuentra el prefijo en el cursor y el final a reemplazar, respetando límites UTF-8.
fn token_at(draft: &str, cursor: usize) -> Option<(usize, usize, &str)> {
    if !draft.is_char_boundary(cursor) { return None; }
    let prefix = draft.get(..cursor)?;
    let (start, word) = token(prefix)?;
    let end = draft[cursor..].find(char::is_whitespace).map_or(draft.len(), |at| cursor + at);
    Some((start, end, word))
}

/// Obtiene el índice preparado por el servicio, con espera máxima de diez segundos.
fn index(client: &Client, id: &str) -> Result<Vec<String>, String> {
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        let value = client.session_call("sessions_panel", json!({"session":id,"panel":"file_index"}))
            .map_err(|error| error.to_string())?;
        if value["ready"] == true {
            return serde_json::from_value(value["content"].clone()).map_err(|error| error.to_string());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("Se agotó el tiempo al indexar archivos para las sugerencias".into())
}

/// Devuelve el inicio UTF-8 y la palabra final; los comandos solo se sugieren al inicio.
fn token(draft: &str) -> Option<(usize, &str)> {
    let start = draft.rfind(char::is_whitespace).map_or(0, |at| at + draft[at..].chars().next().unwrap().len_utf8());
    let word = &draft[start..];
    (word.starts_with('@') || (start == 0 && word.starts_with('/'))).then_some((start, word))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tokens_preserve_unicode_and_command_position() {
        assert_eq!(token("revisa ñ @src/"), Some((10, "@src/")));
        assert_eq!(token("/comp"), Some((0, "/comp")));
        assert_eq!(token("explica /comp"), None);
        assert_eq!(token("@src/ "), None);
        assert_eq!(token_at("ñ @src/old más", 7), Some((3, 11, "@src")));
        assert_eq!(token_at("ñ @src", 1), None);
    }
}
