//! Exportación paginada sin mezclarla con los borradores locales.
use crate::DesktopWindow;
use agent_team_client::Client;
use agent_team_protocol::{HistoryPage, SessionSnapshot};
use agent_team_core::model::ChatItem;
use serde_json::json;
use std::{cell::RefCell, io::Write, path::PathBuf, rc::Rc, sync::mpsc, time::Duration};

/// Escribe en un archivo nuevo; un fallo elimina solamente el archivo incompleto creado aquí.
fn write(client: &Client, session: &str, path: &std::path::Path) -> Result<(), String> {
    let mut pages = Vec::new();
    let mut before = None;
    loop {
        let mut params = json!({"session":session,"limit":200});
        if let Some(cursor) = before { params["before"] = json!(cursor); }
        let page: HistoryPage = serde_json::from_value(client.session_call("sessions_history", params).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        before = page.next_before;
        pages.push(page.entries);
        if before.is_none() { break; }
    }
    use std::os::unix::fs::OpenOptionsExt;
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(path).map_err(|e| e.to_string())?;
    let result = (|| -> std::io::Result<()> {
        for entry in pages.into_iter().rev().flatten() {
            let (role, text) = match entry.item {
                ChatItem::User(text) => ("Tú", text),
                ChatItem::Assistant(text) => ("Agente", text),
                ChatItem::Note(text) => ("Estado", text),
                ChatItem::Error(text) => ("Error", text),
                ChatItem::Tool { name, label, detail, .. } => ("Herramienta", format!("{name}\n{label}\n{detail}")),
            };
            writeln!(file, "## {role}\n\n{text}\n")?;
        }
        file.sync_all()
    })();
    if result.is_err() { let _ = std::fs::remove_file(path); }
    result.map_err(|e| e.to_string())
}

pub fn bind(ui: &DesktopWindow, state: Rc<RefCell<Option<SessionSnapshot>>>) -> Result<slint::Timer, String> {
    let client = Client::new(crate::socket()?);
    let (output, results) = mpsc::channel();
    ui.on_export_history(move |path| {
        let Some(session) = state.borrow().as_ref().map(|s| s.summary.id.0.clone()) else { return };
        let client = client.clone();
        let output = output.clone();
        let path = PathBuf::from(path.as_str());
        std::thread::spawn(move || {
            let result = write(&client, &session, &path).map(|()| format!("Conversación exportada a {}", path.display()));
            let _ = output.send(result);
        });
    });
    let timer = slint::Timer::default();
    let weak = ui.as_weak();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        if let Some(ui) = weak.upgrade() {
            for result in results.try_iter() { ui.set_error(result.unwrap_or_else(|e| format!("No se exportó: {e}")).into()); }
        }
    });
    Ok(timer)
}
