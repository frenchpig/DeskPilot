//! Acciones explícitas del usuario que necesitan integración con el escritorio.
use crate::DesktopWindow;
use std::{process::{Command, Stdio}, sync::mpsc, time::Duration};

/// Ejecuta herramientas externas fuera del hilo gráfico y muestra los fallos en la ventana.
pub fn bind(ui: &DesktopWindow) -> slint::Timer {
    let (output, errors) = mpsc::channel();
    let copy_output = output.clone();
    ui.on_copy_text(move |text| {
        let output = copy_output.clone();
        std::thread::spawn(move || {
            let result = agent_team_platform::clipboard::copy_with_tool(&text).and_then(|copied| {
                if copied { Ok(()) } else { Err("No hay herramienta de portapapeles disponible (wl-copy o xclip)".into()) }
            });
            if let Err(error) = result { let _ = output.send(error); }
        });
    });
    ui.on_open_link(move |url| {
        let output = output.clone();
        if !(url.starts_with("https://") || url.starts_with("http://")) || url.contains('\0') {
            let _ = output.send("Solo se abren enlaces HTTP y HTTPS desde la conversación".into());
            return;
        }
        std::thread::spawn(move || {
            let result = Command::new("xdg-open").arg(url.as_str()).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
                .status().map_err(|e| e.to_string()).and_then(|status| {
                    if status.success() { Ok(()) } else { Err(format!("No se pudo abrir el enlace: {status}")) }
                });
            if let Err(error) = result { let _ = output.send(error); }
        });
    });
    let timer = slint::Timer::default();
    let weak = ui.as_weak();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(100), move || {
        if let Some(ui) = weak.upgrade() {
            for error in errors.try_iter() { ui.set_error(error.into()); }
        }
    });
    timer
}
