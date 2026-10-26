//! Verificación y sincronización con el mismo comando y perfil que la aplicación de terminal.
use crate::DesktopWindow;
use std::{cell::Cell, rc::Rc, sync::mpsc, time::Duration};

/// Verifica sin escribir al arrancar; sincroniza únicamente mediante la acción explícita.
/// Los fallos de la CLI se muestran y nunca provocan un reintento automático.
pub fn bind(window: &DesktopWindow) -> Result<slint::Timer, String> {
    let binary = std::env::current_exe().map_err(|error| error.to_string())?.with_file_name("agent-team-claude");
    let (send, jobs) = mpsc::channel::<(bool, String)>();
    let (output, results) = mpsc::channel();
    std::thread::spawn(move || {
        while let Ok((apply, profile)) = jobs.recv() {
            let mut command = std::process::Command::new(&binary);
            command.arg("sync").stdin(std::process::Stdio::null());
            if !apply { command.arg("--dry-run"); }
            if !profile.is_empty() { command.args(["--config", &profile]); }
            let result = command.output().map_err(|error| error.to_string()).and_then(|result| {
                let report = format!("{}{}", String::from_utf8_lossy(&result.stdout), String::from_utf8_lossy(&result.stderr));
                if result.status.success() { Ok(report) } else { Err(report) }
            });
            if output.send((profile, result)).is_err() { break; }
        }
    });
    let busy = Rc::new(Cell::new(true));
    let pending = busy.clone();
    let weak = window.as_weak();
    let initial = window.get_profile_path().to_string();
    send.send((false, initial)).map_err(|error| error.to_string())?;
    window.set_integration_busy(true);
    window.on_integration_action(move |action| {
        let Some(ui) = weak.upgrade() else { return };
        if pending.replace(true) { return; }
        ui.set_integration_busy(true);
        if send.send((action == "apply", ui.get_profile_path().to_string())).is_err() {
            pending.set(false);
            ui.set_integration_busy(false);
            ui.set_error("El proceso de sincronización no está disponible".into());
        }
    });
    let weak = window.as_weak();
    let timer = slint::Timer::default();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(200), move || {
        let Some(ui) = weak.upgrade() else { return };
        while let Ok((profile, result)) = results.try_recv() {
            busy.set(false);
            ui.set_integration_busy(false);
            if ui.get_profile_path().as_str() != profile { continue; }
            match result {
                Ok(report) => ui.set_integration_report(report.into()),
                Err(error) => { ui.set_integration_report(error.clone().into()); ui.set_error(error.into()); }
            }
        }
    });
    Ok(timer)
}
