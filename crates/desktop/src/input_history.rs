//! Navegación del historial por sesión, conservando el borrador sin enviar.
use crate::DesktopWindow;
use agent_team_core::model::ChatItem;
use agent_team_protocol::SessionSnapshot;
use std::{cell::RefCell, collections::BTreeMap, rc::Rc};

#[derive(Default)]
struct Position {
    index: usize,
    draft: String,
    last: String,
    browsing: bool,
}

/// Alt+Arriba/Abajo recorre los mensajes cargados; al salir restaura el borrador.
pub fn bind(window: &DesktopWindow, state: Rc<RefCell<Option<SessionSnapshot>>>) {
    let positions = RefCell::new(BTreeMap::<String, Position>::new());
    let weak = window.as_weak();
    window.on_input_history(move |direction| {
        let Some(ui) = weak.upgrade() else { return };
        let current = state.borrow();
        let Some(snapshot) = current.as_ref() else { return };
        let entries = snapshot.history.entries.iter().filter_map(|entry| match &entry.item {
            ChatItem::User(text) => Some(text.as_str()), _ => None,
        }).collect::<Vec<_>>();
        let mut positions = positions.borrow_mut();
        let position = positions.entry(snapshot.summary.id.0.clone()).or_default();
        let draft = ui.get_draft().to_string();
        if !position.browsing || draft != position.last {
            position.index = entries.len();
            position.draft = draft;
        }
        position.index = if direction < 0 { position.index.saturating_sub(1) }
            else { (position.index + 1).min(entries.len()) };
        position.browsing = position.index < entries.len();
        let text = entries.get(position.index).copied().unwrap_or(&position.draft).to_owned();
        position.last.clone_from(&text);
        ui.set_draft(text.clone().into());
        ui.place_cursor(text.len());
    });
}
