//! Memoria pequeña de Markdown ya convertido, para textos grandes que se dibujan cada cuadro
//! (respuesta final, plan propuesto, historial del swarm). Vive en el hilo de la interfaz.

use std::cell::RefCell;
use std::collections::VecDeque;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::rc::Rc;

use ratatui::text::Line;

use crate::markdown::{MdTheme, render};

/// Entradas que se conservan; las más viejas se descartan.
const CAPACITY: usize = 8;

thread_local! {
    static CACHE: RefCell<VecDeque<(u64, Rc<Vec<Line<'static>>>)>> = const { RefCell::new(VecDeque::new()) };
}

fn key(text: &str, width: usize, md: &MdTheme) -> u64 {
    let mut h = DefaultHasher::new();
    (text, width, format!("{md:?}")).hash(&mut h);
    h.finish()
}

/// `markdown::render` con memoria: el mismo texto, ancho y estilos devuelven las líneas ya hechas.
///
/// @param text Markdown.
/// @param width ancho en celdas.
/// @param md estilos (si cambia el tema, cambia la clave).
/// @returns líneas compartidas; clonarlas es barato si solo se usa una parte.
pub fn render_md(text: &str, width: usize, md: &MdTheme) -> Rc<Vec<Line<'static>>> {
    let k = key(text, width, md);
    let hit = CACHE.with(|c| c.borrow().iter().find(|(kk, _)| *kk == k).map(|(_, v)| Rc::clone(v)));
    if let Some(lines) = hit {
        return lines;
    }
    let lines = Rc::new(render(text, width, md));
    CACHE.with(|c| {
        let mut c = c.borrow_mut();
        if c.len() == CAPACITY {
            c.pop_front();
        }
        c.push_back((k, Rc::clone(&lines)));
    });
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_mismo_texto_reutiliza_las_lineas_y_otro_ancho_no() {
        let md = MdTheme::from_colors(ratatui::style::Color::Green, ratatui::style::Color::Gray, ratatui::style::Color::Cyan, ratatui::style::Color::Yellow);
        let a = render_md("# hola\n\nmundo", 40, &md);
        let b = render_md("# hola\n\nmundo", 40, &md);
        assert!(Rc::ptr_eq(&a, &b));
        let c = render_md("# hola\n\nmundo", 20, &md);
        assert!(!Rc::ptr_eq(&a, &c));
        for i in 0..(CAPACITY + 2) {
            render_md(&format!("texto {i}"), 40, &md);
        }
        assert!(!Rc::ptr_eq(&a, &render_md("# hola\n\nmundo", 40, &md)), "lo viejo se descarta");
    }
}
