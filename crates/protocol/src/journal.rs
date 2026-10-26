//! Ventana acotada de eventos para reconectar clientes sin repetir efectos.

use std::collections::VecDeque;

use crate::{Cursor, EventEnvelope, SessionEvent};

#[derive(Debug, PartialEq)]
pub enum Replay {
    Events(Vec<EventEnvelope>),
    /// El cliente debe obtener un snapshot antes de continuar.
    SnapshotRequired,
}

pub struct Journal {
    instance: String,
    sequence: u64,
    capacity: usize,
    entries: VecDeque<EventEnvelope>,
}

impl Journal {
    pub fn new(instance: String, capacity: usize) -> Self {
        Self { instance, sequence: 0, capacity, entries: VecDeque::new() }
    }

    pub fn cursor(&self) -> Cursor {
        Cursor { instance: self.instance.clone(), sequence: self.sequence }
    }

    /// Añade un evento y expulsa los antiguos; devuelve su cursor para el emisor.
    pub fn push(&mut self, event: SessionEvent) -> Cursor {
        self.sequence = self.sequence.checked_add(1).expect("secuencia agotada");
        let cursor = self.cursor();
        self.entries.push_back(EventEnvelope { cursor: cursor.clone(), event });
        while self.entries.len() > self.capacity {
            self.entries.pop_front();
        }
        cursor
    }

    /// Recupera eventos posteriores al cursor o exige snapshot si ya no están.
    ///
    /// Un cursor futuro o de otra instancia nunca se considera sincronizado.
    pub fn replay(&self, cursor: &Cursor) -> Replay {
        if cursor.instance != self.instance || cursor.sequence > self.sequence {
            return Replay::SnapshotRequired;
        }
        let oldest = self.entries.front().map_or(self.sequence, |e| e.cursor.sequence - 1);
        if cursor.sequence < oldest {
            return Replay::SnapshotRequired;
        }
        Replay::Events(self.entries.iter().filter(|e| e.cursor.sequence > cursor.sequence).cloned().collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::SessionId;

    fn event(id: &str) -> SessionEvent {
        SessionEvent::Removed { session: SessionId(id.into()) }
    }

    #[test]
    fn reanuda_sin_duplicar_y_detecta_cliente_lento() {
        let mut journal = Journal::new("boot".into(), 2);
        let initial = journal.cursor();
        let first = journal.push(event("one"));
        journal.push(event("two"));
        let Replay::Events(events) = journal.replay(&first) else { panic!("replay"); };
        assert_eq!(events.len(), 1);
        assert_eq!(events[0].event, event("two"));
        journal.push(event("three"));
        assert_eq!(journal.replay(&initial), Replay::SnapshotRequired);
        assert_eq!(journal.replay(&journal.cursor()), Replay::Events(vec![]));
    }

    #[test]
    fn reinicio_o_cursor_futuro_exigen_snapshot() {
        let journal = Journal::new("boot".into(), 2);
        assert_eq!(journal.replay(&Cursor { instance: "old".into(), sequence: 0 }), Replay::SnapshotRequired);
        assert_eq!(journal.replay(&Cursor { instance: "boot".into(), sequence: 1 }), Replay::SnapshotRequired);
    }

    #[test]
    fn sin_retencion_el_cliente_atrasado_pide_snapshot() {
        let mut journal = Journal::new("boot".into(), 0);
        let before = journal.cursor();
        journal.push(event("one"));
        assert_eq!(journal.replay(&before), Replay::SnapshotRequired);
        assert_eq!(journal.replay(&journal.cursor()), Replay::Events(vec![]));
    }
}
