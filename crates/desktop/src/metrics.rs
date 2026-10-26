//! Medición optativa del renderizado y entrada sintética por la API pública de Slint.
use crate::DesktopWindow;
use serde_json::json;
use std::{cell::RefCell, io::Write, path::PathBuf, rc::Rc, time::{Duration, Instant}};

#[derive(Default)]
struct Samples {
    graphics: Option<serde_json::Value>,
    started: Option<Instant>,
    last_frame: Option<Instant>,
    pending_input: Option<Instant>,
    intervals: Vec<f64>,
    renders: Vec<f64>,
    inputs: Vec<f64>,
}

/// Fuerza redibujado durante diez segundos y escribe mediciones tras dos de calentamiento.
/// Inyecta caracteres en el borrador, nunca envía mensajes. No mide latencia del sistema operativo
/// ni presentación física: `AfterRendering` ocurre antes del intercambio de buffers.
pub fn bind(
    window: &DesktopWindow,
    path: PathBuf,
    result: Rc<RefCell<Option<Result<(), String>>>>,
) -> Result<slint::Timer, String> {
    let start = Instant::now();
    let samples = Rc::new(RefCell::new(Samples::default()));
    let captured = samples.clone();
    let redraw = window.as_weak();
    window.native().set_rendering_notifier(move |state, api| {
        let now = Instant::now();
        let request_next = matches!(state, slint::RenderingState::AfterRendering) && start.elapsed() < Duration::from_secs(10);
        let mut samples = captured.borrow_mut();
        if samples.graphics.is_none() && matches!(state, slint::RenderingState::BeforeRendering) {
            samples.graphics = Some(graphics_info(api));
        }
        match state {
            slint::RenderingState::BeforeRendering => samples.started = Some(now),
            slint::RenderingState::AfterRendering if start.elapsed() >= Duration::from_secs(2) => {
                if let Some(before) = samples.started.take() { samples.renders.push(ms(now - before)); }
                if let Some(previous) = samples.last_frame.replace(now) { samples.intervals.push(ms(now - previous)); }
                if let Some(input) = samples.pending_input.take() { samples.inputs.push(ms(now - input)); }
            }
            _ => {}
        }
        drop(samples);
        if request_next && let Some(ui) = redraw.upgrade() {
            ui.native().request_redraw();
        }
    }).map_err(|error| format!("el renderer no admite mediciones públicas: {error:?}"))?;
    let weak = window.as_weak();
    let timer = slint::Timer::default();
    let mut focused = false;
    let mut finished = false;
    let mut last_input = Instant::now();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(16), move || {
        let Some(ui) = weak.upgrade() else { return };
        if finished { return; }
        if start.elapsed() >= Duration::from_secs(10) {
            finished = true;
            *result.borrow_mut() = Some(save(&path, &samples.borrow(), ui.get_draft().chars().count()));
            let _ = slint::quit_event_loop();
            return;
        }
        if start.elapsed() >= Duration::from_secs(2) && !focused {
            ui.focus_composer();
            focused = true;
        } else if focused && last_input.elapsed() >= Duration::from_millis(100)
            && samples.borrow().pending_input.is_none() {
            samples.borrow_mut().pending_input = Some(Instant::now());
            ui.native().dispatch_event(slint::platform::WindowEvent::KeyPressed { text: "x".into() });
            ui.native().dispatch_event(slint::platform::WindowEvent::KeyReleased { text: "x".into() });
            last_input = Instant::now();
        }
    });
    Ok(timer)
}

fn ms(duration: Duration) -> f64 { duration.as_secs_f64() * 1000.0 }

/// Consulta el contexto OpenGL actual del notifier para distinguir GPU real de llvmpipe.
/// Devuelve etiquetas del controlador, o la API disponible si no expone OpenGL.
fn graphics_info(api: &slint::GraphicsAPI<'_>) -> serde_json::Value {
    let slint::GraphicsAPI::NativeOpenGL { get_proc_address } = api else {
        return json!({"api":format!("{api:?}")});
    };
    let address = get_proc_address(c"glGetString");
    if address.is_null() { return json!({"api":"OpenGL","renderer":"desconocido"}); }
    // SAFETY: glGetString tiene esta firma en OpenGL; Slint mantiene el contexto
    // actual durante BeforeRendering. Solo leemos cadenas del controlador no nulas.
    unsafe {
        let get_string: unsafe extern "system" fn(u32) -> *const std::ffi::c_char = std::mem::transmute(address);
        let read = |name| {
            let pointer = get_string(name);
            if pointer.is_null() { "desconocido".into() }
            else { std::ffi::CStr::from_ptr(pointer).to_string_lossy().into_owned() }
        };
        json!({"api":"OpenGL","vendor":read(0x1f00),"renderer":read(0x1f01),"version":read(0x1f02)})
    }
}
fn p95(values: &[f64]) -> Option<f64> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    sorted.get(((sorted.len() as f64 * 0.95).ceil() as usize).saturating_sub(1)).copied()
}

/// Crea un artefacto privado; rechaza mediciones sin fotogramas o sin entrada recibida.
fn save(path: &std::path::Path, samples: &Samples, draft_chars: usize) -> Result<(), String> {
    use std::os::unix::fs::OpenOptionsExt;
    if samples.renders.len() < 60 || samples.inputs.len() < 20 || draft_chars < 20 {
        return Err("muestras insuficientes: no se pudo acreditar renderizado y entrada".into());
    }
    let value = json!({
        "scope":"API Slint: entrada sintética hasta AfterRendering; no incluye SO, GPU completada ni presentación física",
        "graphics":samples.graphics,
        "frames":samples.renders.len(),"input_samples":samples.inputs.len(),"draft_characters":draft_chars,
        "render_submit_p95_ms":p95(&samples.renders),"frame_interval_p95_ms":p95(&samples.intervals),
        "input_to_render_submit_p95_ms":p95(&samples.inputs),
        "frame_interval_target_pass":p95(&samples.intervals).is_some_and(|value| value <= 16.7),
        "input_target_pass":p95(&samples.inputs).is_some_and(|value| value < 50.0),
    });
    let mut file = std::fs::OpenOptions::new().create_new(true).write(true).mode(0o600).open(path).map_err(|error| error.to_string())?;
    file.write_all(value.to_string().as_bytes()).and_then(|()| file.sync_all()).map_err(|error| error.to_string())
}
