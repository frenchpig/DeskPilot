//! Guiones optativos de pruebas locales sobre propiedades, callbacks y teclado reales.
use crate::DesktopWindow;
use serde::Deserialize;
use serde_json::Value;
use std::{cell::RefCell, collections::BTreeMap, path::Path, rc::Rc, time::{Duration, Instant}};

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum Step {
    Set { property: String, value: Value },
    Invoke { callback: String, args: Vec<Value> },
    Wait { property: String, value: Value },
    WaitNonempty { property: String },
    Remember { property: String },
    WaitRemembered { property: String },
    Key { text: String },
    Capture { path: String },
}

/// Ejecuta un guion explícito, con límite de tamaño y diez segundos por condición.
/// Informa cualquier fallo y cierra la ventana; no altera el arranque habitual.
pub fn bind(window: &DesktopWindow, path: &Path, result: Rc<RefCell<Option<Result<(), String>>>>) -> Result<slint::Timer, String> {
    let metadata = std::fs::metadata(path).map_err(|error| error.to_string())?;
    if metadata.len() > 1024 * 1024 { return Err("guion de prueba demasiado grande".into()); }
    let steps: Vec<Step> = serde_json::from_slice(&std::fs::read(path).map_err(|error| error.to_string())?).map_err(|error| error.to_string())?;
    if steps.len() > 4096 { return Err("demasiados pasos de prueba".into()); }
    let weak = window.as_weak();
    let timer = slint::Timer::default();
    let mut index = 0;
    let mut started = Instant::now();
    let mut finished = false;
    let mut remembered = BTreeMap::new();
    timer.start(slint::TimerMode::Repeated, Duration::from_millis(50), move || {
        if finished { return; }
        let outcome = (|| -> Result<bool, String> {
            let ui = weak.upgrade().ok_or("ventana cerrada durante la prueba")?;
            let Some(step) = steps.get(index) else { return Ok(true) };
            let complete = execute(&ui, step, &mut remembered)?;
            if complete { index += 1; started = Instant::now(); }
            else if started.elapsed() > Duration::from_secs(10) {
                let actual = match step {
                    Step::Wait { property, .. } | Step::WaitNonempty { property } | Step::WaitRemembered { property } =>
                        format!("{property}={}", ui.test_get(property)?),
                    _ => String::new(),
                };
                return Err(format!("condición no cumplida en paso {} ({actual}); aviso de la interfaz: {}",
                    index + 1, ui.test_get("error")?));
            }
            Ok(index == steps.len())
        })();
        if outcome == Ok(false) { return; }
        finished = true;
        *result.borrow_mut() = Some(outcome.map(|_| ()));
        let _ = slint::quit_event_loop();
    });
    Ok(timer)
}

fn execute(ui: &DesktopWindow, step: &Step, remembered: &mut BTreeMap<String, Value>) -> Result<bool, String> {
    match step {
        Step::Set { property, value } => ui.test_set(property, value)?,
        Step::Invoke { callback, args } => ui.test_invoke(callback, args)?,
        Step::Wait { property, value } => return Ok(ui.test_get(property)? == *value),
        Step::Remember { property } => { remembered.insert(property.clone(), ui.test_get(property)?); }
        Step::WaitRemembered { property } => return Ok(
            &ui.test_get(property)? == remembered.get(property).ok_or("propiedad no registrada previamente")?
        ),
        Step::WaitNonempty { property } => {
            let value = ui.test_get(property)?;
            return Ok(value.as_str().is_some_and(|value| !value.is_empty())
                || value["rows"].as_u64().is_some_and(|rows| rows > 0));
        }
        Step::Key { text } => {
            ui.focus_composer();
            ui.native().dispatch_event(slint::platform::WindowEvent::KeyPressed { text: text.as_str().into() });
            ui.native().dispatch_event(slint::platform::WindowEvent::KeyReleased { text: text.as_str().into() });
        }
        Step::Capture { path } => ui.screenshot(Path::new(path))?,
    }
    Ok(true)
}
