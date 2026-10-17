//! Trabajo en otro hilo cuyo resultado se recoge sin bloquear la interfaz.

use std::sync::mpsc::{Receiver, TryRecvError};

/// Resultado de consultar una tarea.
#[derive(Debug, PartialEq)]
pub enum Poll<T> {
    /// Todavía no terminó.
    Pending,
    /// Terminó con este valor (la tarea queda consumida).
    Ready(T),
    /// El hilo murió sin entregar nada (la tarea queda consumida).
    Lost,
}

/// Una operación lanzada en otro hilo.
pub struct Task<T> {
    rx: Receiver<T>,
}

impl<T: Send + 'static> Task<T> {
    /// Ejecuta `f` en un hilo nuevo.
    ///
    /// @param f trabajo a realizar; su valor se entrega a `poll`.
    /// @returns la tarea en curso.
    pub fn spawn(f: impl FnOnce() -> T + Send + 'static) -> Task<T> {
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(f());
        });
        Task { rx }
    }

    /// Tarea alimentada por un canal ya existente (para pruebas o productores propios).
    pub fn from_receiver(rx: Receiver<T>) -> Task<T> {
        Task { rx }
    }

    /// Consulta sin bloquear.
    pub fn poll(&self) -> Poll<T> {
        match self.rx.try_recv() {
            Ok(v) => Poll::Ready(v),
            Err(TryRecvError::Empty) => Poll::Pending,
            Err(TryRecvError::Disconnected) => Poll::Lost,
        }
    }
}

/// Consulta la tarea guardada en `slot` y la vacía si terminó.
///
/// @param slot hueco con la tarea (o `None` si no hay ninguna).
/// @returns `Some(Ok(valor))` al terminar, `Some(Err(()))` si el hilo murió, `None` si sigue o no había tarea.
pub fn take_ready<T: Send + 'static>(slot: &mut Option<Task<T>>) -> Option<Result<T, ()>> {
    let result = match slot.as_ref()?.poll() {
        Poll::Pending => return None,
        Poll::Ready(v) => Ok(v),
        Poll::Lost => Err(()),
    };
    *slot = None;
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn entrega_el_valor_y_se_vacia() {
        let mut slot = Some(Task::spawn(|| 41 + 1));
        let start = Instant::now();
        let got = loop {
            if let Some(r) = take_ready(&mut slot) {
                break r;
            }
            assert!(start.elapsed() < Duration::from_secs(5));
            std::thread::sleep(Duration::from_millis(1));
        };
        assert_eq!(got, Ok(42));
        assert!(slot.is_none());
        assert_eq!(take_ready(&mut slot), None, "sin tarea no hay nada");
    }

    #[test]
    fn pendiente_y_perdida() {
        let (tx, rx) = std::sync::mpsc::channel::<u8>();
        let mut slot = Some(Task::from_receiver(rx));
        assert_eq!(take_ready(&mut slot), None);
        assert!(slot.is_some(), "sigue pendiente");
        drop(tx);
        assert_eq!(take_ready(&mut slot), Some(Err(())));
        assert!(slot.is_none());
    }
}
