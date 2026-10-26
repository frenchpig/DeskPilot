//! Conserva la posición de lectura por ventana y sesión; nunca se comparte por IPC.
use crate::DesktopWindow;
use std::collections::BTreeMap;

#[derive(Default)]
pub struct Positions {
    selected: String,
    saved: BTreeMap<String, (f64, bool)>,
}

impl Positions {
    /// Guarda la vista anterior y prepara su restauración antes de cambiar el modelo.
    /// Las posiciones pertenecen solo a esta ventana y desaparecen al cerrarla.
    pub fn switch(&mut self, ui: &DesktopWindow, selected: &str) {
        if self.selected == selected { return; }
        if !self.selected.is_empty() {
            self.saved.insert(self.selected.clone(), ui.reading_position());
        }
        let position = self.saved.get(selected).copied().unwrap_or((0.0, true));
        ui.restore_reading_position(position);
        ui.reset_messages();
        self.selected = selected.into();
    }
}
