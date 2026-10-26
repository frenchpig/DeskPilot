//! Editor de perfiles: validación y escritura en el servicio, fuera del hilo gráfico.
use crate::{DesktopWindow, SettingRow};
use agent_team_client::Client;
use serde_json::{Value, json};
use std::{cell::RefCell, rc::Rc, sync::mpsc, time::Duration};

/// Conecta el catálogo y una vista previa ligada a la revisión y valor exactos.
pub fn bind(window: &DesktopWindow) -> Result<slint::Timer, String> {
    let client = Client::new(crate::socket()?);
    let (send, receive) = mpsc::channel::<(u64, String, Value)>();
    let (output, updates) = mpsc::channel();
    std::thread::spawn(move || {
        while let Ok((generation, method, params)) = receive.recv() {
            let result = client.call(&method, params).map_err(|error| error.to_string());
            if output.send((generation, method, result)).is_err() { break; }
        }
    });
    let generation = Rc::new(RefCell::new(0u64));
    let preview = Rc::new(RefCell::new(None::<Value>));
    let catalog = Rc::new(RefCell::new(Vec::<SettingRow>::new()));
    {
        let catalog = catalog.clone();
        let weak = window.as_weak();
        window.on_settings_search(move |query| {
            if let Some(ui) = weak.upgrade() {
                let query = query.to_lowercase();
                ui.set_settings(catalog.borrow().iter().filter(|row| row.id.to_lowercase().contains(&query) || row.help.to_lowercase().contains(&query)).cloned().collect());
            }
        });
    }
    let weak = window.as_weak();
    let current_generation = generation.clone();
    let current_preview = preview.clone();
    window.on_settings_action(move |action| {
        let Some(ui) = weak.upgrade() else { return };
        *current_generation.borrow_mut() += 1;
        let generation = *current_generation.borrow();
        if action == "select" {
            current_preview.borrow_mut().take();
            ui.set_setting_save_ready(false);
            ui.set_setting_preview("".into());
            return;
        }
        let mut params = json!({
            "section":ui.get_setting_section().as_str(), "key":ui.get_setting_key().as_str(),
            "text":ui.get_setting_value().as_str(), "reset":action == "reset",
        });
        let profile = ui.get_profile_path();
        if !profile.trim().is_empty() {
            match std::path::absolute(profile.as_str()) {
                Ok(path) => params["path"] = json!(path),
                Err(error) => { ui.set_error(error.to_string().into()); return; }
            }
        }
        let method = match action.as_str() {
            "load" => "settings_get",
            "preview" | "reset" => "settings_preview",
            "save" => {
                let Some(validated) = current_preview.borrow_mut().take() else { return };
                params = validated;
                params["confirm_risk"] = json!(ui.get_setting_confirm());
                "settings_save"
            }
            _ => return,
        };
        ui.set_setting_save_ready(false);
        if method == "settings_preview" { *current_preview.borrow_mut() = Some(params.clone()); }
        if send.send((generation, method.into(), params)).is_err() {
            ui.set_error("El editor de configuración se desconectó".into());
        }
    });
    let timer = slint::Timer::default();
    let weak = window.as_weak();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        while let Ok((version, method, result)) = updates.try_recv() {
            if version != *generation.borrow() { continue; }
            match result {
                Err(error) => { preview.borrow_mut().take(); ui.set_error(error.into()); }
                Ok(value) if method == "settings_get" => {
                    let rows = value["fields"].as_array().into_iter().flatten().map(|f| SettingRow {
                        id: text(f, "id"), section: text(f, "section"), key: text(f, "key"),
                        value: text(f, "value"), help: text(f, "help"), apply: text(f, "apply"),
                    }).collect::<Vec<_>>();
                    catalog.borrow_mut().clone_from(&rows);
                    ui.set_settings(rows);
                    ui.set_setting_preview("Selecciona una opción del perfil".into());
                }
                Ok(value) if method == "settings_preview" => {
                    if let Some(params) = preview.borrow_mut().as_mut() { params["revision"] = value["revision"].clone(); }
                    ui.set_setting_preview(format!("{}\n{}\n{}", value["path"].as_str().unwrap_or(""), value["apply"].as_str().unwrap_or(""),
                        value["risk"].as_str().unwrap_or("Valor válido; sin riesgos adicionales")).into());
                    ui.set_setting_save_ready(true);
                }
                Ok(_) => ui.set_setting_preview("Perfil guardado. Recarga para ver los valores actuales.".into()),
            }
        }
    });
    Ok(timer)
}

fn text(value: &Value, key: &str) -> slint::SharedString {
    value[key].as_str().unwrap_or("").into()
}
