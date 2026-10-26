//! Verificación de la instalación al arrancar: estado de la pantalla de carga que muestra cada
//! parte (skills, reglas, agentes, hooks, MCP) mientras `sync::verify_mode` trabaja en otro hilo.

use std::sync::mpsc::{Receiver, TryRecvError};
use std::time::{Duration, Instant};

use crate::sync::{COMPONENTS, Progress};

/// Tiempo mínimo en pantalla si todo estaba al día (evita un parpadeo ilegible).
pub const MIN_SHOWN: Duration = Duration::from_millis(700);

/// Estado de una parte de la instalación.
#[derive(Debug, Clone, PartialEq)]
pub enum Step {
    Pending,
    Checking,
    /// Al día, o con `n` cambios aplicados.
    Ok(usize),
    /// Con cosas ajenas omitidas y/o fallos.
    Issues { applied: usize, foreign: Vec<String>, errors: Vec<String> },
}

/// Pantalla de verificación en curso o terminada.
pub struct Startup {
    rx: Option<Receiver<Progress>>,
    pub steps: Vec<Step>,
    pub notes: Vec<String>,
    pub failed: Option<String>,
    pub finished: bool,
    pub started: Instant,
    /// El usuario la ocultó con Esc; la verificación sigue.
    pub hidden: bool,
}

impl Startup {
    /// Empieza a escuchar el avance de una verificación.
    pub fn new(rx: Receiver<Progress>) -> Startup {
        Startup { rx: Some(rx), steps: vec![Step::Pending; COMPONENTS.len()], notes: Vec::new(), failed: None, finished: false, started: Instant::now(), hidden: false }
    }

    /// Aplica lo que llegó del hilo; true si cambió algo.
    pub fn poll(&mut self) -> bool {
        let mut changed = false;
        while let Some(rx) = &self.rx {
            match rx.try_recv() {
                Ok(p) => {
                    self.apply(p);
                    changed = true;
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => {
                    self.rx = None;
                    if !self.finished {
                        self.failed.get_or_insert_with(|| "la verificación se cortó".into());
                        self.finished = true;
                    }
                    changed = true;
                }
            }
        }
        changed
    }

    fn apply(&mut self, p: Progress) {
        match p {
            Progress::Checking(i) => self.set(i, Step::Checking),
            Progress::Done { index, applied, foreign, errors, notes } => {
                self.notes.extend(notes);
                let step = if foreign.is_empty() && errors.is_empty() { Step::Ok(applied) } else { Step::Issues { applied, foreign, errors } };
                self.set(index, step);
            }
            Progress::Failed(e) => {
                self.failed = Some(e);
                self.finished = true;
            }
            Progress::Finished => self.finished = true,
        }
    }

    fn set(&mut self, i: usize, step: Step) {
        if let Some(s) = self.steps.get_mut(i) {
            *s = step;
        }
    }

    /// Cambios aplicados en total.
    pub fn applied(&self) -> usize {
        self.steps
            .iter()
            .map(|s| match s {
                Step::Ok(n) | Step::Issues { applied: n, .. } => *n,
                _ => 0,
            })
            .sum()
    }

    /// Si hay algo que el usuario debería leer antes de cerrar (cambios, ajenos, fallos o avisos).
    pub fn has_news(&self) -> bool {
        self.failed.is_some() || !self.notes.is_empty() || self.applied() > 0 || self.steps.iter().any(|s| matches!(s, Step::Issues { .. }))
    }

    /// Se cierra sola: terminó sin novedades y ya se vio el tiempo mínimo.
    pub fn can_auto_close(&self, now: Instant) -> bool {
        self.finished && !self.has_news() && now.duration_since(self.started) >= MIN_SHOWN
    }

    /// Resumen de una línea para el aviso que queda al cerrarla.
    pub fn summary(&self) -> Option<String> {
        if let Some(e) = &self.failed {
            return Some(format!("verificación de la instalación: {e}"));
        }
        let foreign: usize = self.steps.iter().map(|s| if let Step::Issues { foreign, .. } = s { foreign.len() } else { 0 }).sum();
        let errors: usize = self.steps.iter().map(|s| if let Step::Issues { errors, .. } = s { errors.len() } else { 0 }).sum();
        match (self.applied(), foreign, errors) {
            (0, 0, 0) => None,
            (n, 0, 0) => Some(format!("instalación sincronizada: {n} cambios desde ~/.claude")),
            (n, f, e) => Some(format!("instalación: {n} cambios · {f} ajenos sin tocar · {e} fallos (agent-claude sync --dry-run)")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn al_dia_se_cierra_sola_tras_el_minimo_y_con_novedades_no() {
        let (tx, rx) = std::sync::mpsc::channel();
        let mut s = Startup::new(rx);
        for i in 0..COMPONENTS.len() {
            tx.send(Progress::Checking(i)).expect("send");
            tx.send(Progress::Done { index: i, applied: 0, foreign: Vec::new(), errors: Vec::new(), notes: Vec::new() }).expect("send");
        }
        tx.send(Progress::Finished).expect("send");
        assert!(s.poll());
        assert!(s.finished && !s.has_news());
        assert!(!s.can_auto_close(s.started), "no antes del mínimo");
        assert!(s.can_auto_close(s.started + MIN_SHOWN));
        assert_eq!(s.summary(), None);

        let (tx, rx) = std::sync::mpsc::channel();
        let mut s = Startup::new(rx);
        tx.send(Progress::Done { index: 1, applied: 1, foreign: vec!["escribir ~/.codex/AGENTS.md".into()], errors: Vec::new(), notes: Vec::new() }).expect("send");
        tx.send(Progress::Finished).expect("send");
        s.poll();
        assert!(s.has_news() && !s.can_auto_close(s.started + MIN_SHOWN));
        assert!(s.summary().is_some_and(|t| t.contains("1 ajenos")));
    }

    #[test]
    fn si_el_hilo_muere_queda_terminada_con_el_motivo() {
        let (tx, rx) = std::sync::mpsc::channel::<Progress>();
        let mut s = Startup::new(rx);
        drop(tx);
        s.poll();
        assert!(s.finished && s.failed.is_some());
    }
}
