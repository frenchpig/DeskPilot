//! Selector de conversaciones anteriores del proyecto, leído por el servicio.
use crate::{DesktopWindow, SessionRow};
use agent_team_client::Client;
use serde_json::json;
use std::{cell::Cell, rc::Rc, sync::mpsc, time::{Duration, Instant}};

/// Consulta los adaptadores de historial y mantiene la lectura fuera del hilo gráfico.
pub fn bind(window: &DesktopWindow) -> Result<slint::Timer, String> {
    let client = Client::new(crate::socket()?);
    let (send, jobs) = mpsc::channel::<String>();
    let (output, results) = mpsc::channel();
    std::thread::spawn(move || {
        while let Ok(cwd) = jobs.recv() {
            let result = read(&client, &cwd);
            if output.send((cwd, result)).is_err() { break; }
        }
    });
    let busy = Rc::new(Cell::new(false));
    let pending = busy.clone();
    let weak = window.as_weak();
    window.on_previous_sessions(move || {
        let Some(ui) = weak.upgrade() else { return };
        if pending.replace(true) { return; }
        ui.set_previous_busy(true);
        if send.send(ui.get_directory().to_string()).is_err() {
            pending.set(false); ui.set_previous_busy(false);
            ui.set_error("No se pudo consultar el historial".into());
        }
    });
    let weak = window.as_weak();
    let timer = slint::Timer::default();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        let Some(ui) = weak.upgrade() else { return };
        while let Ok((cwd, result)) = results.try_recv() {
            busy.set(false); ui.set_previous_busy(false);
            if ui.get_directory().as_str() != cwd { continue; }
            match result {
                Ok(rows) => ui.set_previous_sessions(rows),
                Err(error) => ui.set_error(error.into()),
            }
        }
    });
    Ok(timer)
}

/// Espera un resultado acotado; los errores no crean ni recuperan sesiones.
fn read(client: &Client, cwd: &str) -> Result<Vec<SessionRow>, String> {
    let deadline = Instant::now() + Duration::from_secs(10);
    while Instant::now() < deadline {
        let result = client.session_call("sessions_previous", json!({"cwd":cwd})).map_err(|error| error.to_string())?;
        if result["ready"] == true {
            return Ok(result["entries"].as_array().into_iter().flatten().map(|entry| SessionRow {
                id: entry["id"].as_str().unwrap_or_default().into(),
                label: entry["label"].as_str().unwrap_or_default().into(),
                detail: entry["provider"].as_str().unwrap_or_default().into(),
            }).collect());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err("La lectura del historial agotó el tiempo de espera".into())
}
