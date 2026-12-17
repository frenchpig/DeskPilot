//! Procesos auxiliares sin ventana de consola.
//!
//! El servicio de Windows corre sin consola: cualquier programa de consola que lance (`git`, `curl`,
//! `powershell`…) abriría una ventana nueva y visible por cada ejecución. `hide_window` lo evita; fuera
//! de Windows no hace nada.
use std::process::Command;

/// Marca de creación de procesos que impide abrir una ventana de consola.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Extensión de `Command` para lanzar el proceso sin ventana en Windows.
pub trait HideWindow {
    /// Evita la ventana de consola del hijo (no-op fuera de Windows).
    fn hide_window(&mut self) -> &mut Self;
}

impl HideWindow for Command {
    fn hide_window(&mut self) -> &mut Self {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            self.creation_flags(CREATE_NO_WINDOW);
        }
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encadena_y_no_altera_el_programa() {
        let mut command = Command::new("git");
        command.hide_window().arg("--version");
        assert_eq!(command.get_program(), "git");
        assert_eq!(command.get_args().count(), 1);
    }
}
