//! Edición del catálogo compartido mediante el servicio.
use crate::{DesktopWindow, SessionRow};
use agent_team_client::Client;
use serde_json::{Value, json};
use std::{cell::{Cell, RefCell}, rc::Rc, sync::mpsc, time::Duration};

/// Conecta el catálogo existente, la búsqueda local y mutaciones condicionadas a revisión.
pub fn bind(window: &DesktopWindow) -> Result<slint::Timer, String> {
    let client = Client::new(crate::socket()?);
    let (send, jobs) = mpsc::channel::<(String, Value)>();
    let (output, results) = mpsc::channel();
    std::thread::spawn(move || {
        while let Ok((method, params)) = jobs.recv() {
            let result = client.call(&method, params).map_err(|error| error.to_string());
            if output.send(result).is_err() { break; }
        }
    });
    let revision = Rc::new(RefCell::new(String::new()));
    let catalog = Rc::new(RefCell::new(Vec::<SessionRow>::new()));
    let pending = Rc::new(Cell::new(false));
    {
        let rows = catalog.clone();
        let weak = window.as_weak();
        window.on_project_search(move |query| {
            if let Some(ui) = weak.upgrade() {
                let query = query.to_lowercase();
                ui.set_projects(rows.borrow().iter().filter(|row|
                    row.label.to_lowercase().contains(&query) || row.id.to_lowercase().contains(&query)
                ).cloned().collect());
            }
        });
    }
    let weak = window.as_weak();
    let busy = pending.clone();
    let current_revision = revision.clone();
    window.on_project_action(move |action| {
        let Some(ui) = weak.upgrade() else { return };
        if busy.get() { ui.set_error("Espera a que termine la operación de proyectos.".into()); return; }
        let method = match action.as_str() {
            "load" => "projects_get", "add" => "projects_add", "rename" => "projects_rename",
            "remove" => "projects_remove", _ => return,
        };
        let path = if action == "add" { ui.get_directory() } else { ui.get_project_path() };
        let params = json!({"revision":*current_revision.borrow(),"path":path.as_str(),"name":ui.get_project_name().as_str()});
        if send.send((method.into(), params)).is_err() { ui.set_error("El catálogo se desconectó.".into()); }
        else { busy.set(true); }
    });
    let weak = window.as_weak();
    let timer = slint::Timer::default();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        while let Ok(result) = results.try_recv() {
            pending.set(false);
            match result {
                Ok(value) => {
                    *revision.borrow_mut() = value["revision"].as_str().unwrap_or("").into();
                    let rows = value["projects"].as_array().into_iter().flatten().map(|project| SessionRow {
                        id: project["path"].as_str().unwrap_or("").into(),
                        label: project["name"].as_str().unwrap_or("").into(), detail: "".into(),
                    }).collect::<Vec<_>>();
                    ui.set_projects(rows.clone());
                    *catalog.borrow_mut() = rows;
                }
                Err(error) => ui.set_error(error.into()),
            }
        }
    });
    Ok(timer)
}
