//! Temas: cada uno fija paleta, fondo, marcos, voz, estructura de pantalla, animación y glifos de toda la app.
//!
//! `[theme] preset` elige uno; los colores escritos en `[theme]` y la disposición de `[layout]` lo anulan campo a campo.

mod look;
mod mascot;
mod presets;

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::Span;
use ratatui::widgets::{Block, BorderType, Borders};

use crate::config::Theme;
pub use look::{Bar, Edge, Fx, Glyphs, MdGlyphs, Mascot, Motion, Outline, Side, Structure, Weight};
pub use presets::{PRESETS, Preset};

/// Tema por defecto y el que se usa si el nombre no existe.
pub const DEFAULT: &str = "v1.0";

/// Nombres de los temas en el orden de `PRESETS` (para el panel CONFIG).
pub const NAMES: [&str; 6] = ["v1.0", "nordico", "ambar", "papel", "synthwave", "contraste"];

/// Rasgos no cromáticos de un tema.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Look {
    pub name: &'static str,
    pub panel: BorderType,
    pub header: BorderType,
    pub pane: BorderType,
    pub modal: BorderType,
    /// Delimitadores del título de las cajas: `(antes, después)`.
    pub title: (&'static str, &'static str),
    /// Títulos en mayúsculas.
    pub upper: bool,
    /// Rótulo de la app en la cabecera y en el inicio.
    pub brand: &'static str,
    /// Prompt de la entrada.
    pub prompt: &'static str,
    /// Etiqueta de las respuestas del asistente.
    pub assistant: &'static str,
    /// Prefijo de los mensajes del usuario.
    pub user: &'static str,
    /// Estado de la cabecera con Claude trabajando y en reposo.
    pub live: &'static str,
    pub idle: &'static str,
    /// Estilo del chat cuando `ui.chat_mode = "auto"`: zen, marcos u original.
    pub chat: &'static str,
    /// Disposición y densidad de la pantalla.
    pub structure: &'static Structure,
    /// Personaje, indicadores y velocidad.
    pub motion: &'static Motion,
    /// Iconos y caracteres de medidores.
    pub glyphs: &'static Glyphs,
    /// Glifos del Markdown.
    pub md: &'static MdGlyphs,
    /// Modo de renderizado propio del tema.
    pub fx: Fx,
}

impl Look {
    /// Tipo de borde para un peso de marco.
    pub fn border(&self, weight: Weight) -> BorderType {
        match weight {
            Weight::Panel => self.panel,
            Weight::Header => self.header,
            Weight::Pane => self.pane,
            Weight::Modal => self.modal,
        }
    }

    /// Título con los delimitadores del tema: `┤ CHAT ├`, `[ CHAT ]`…
    pub fn title(&self, text: &str) -> String {
        let text = if self.upper { text.to_uppercase() } else { text.to_string() };
        format!("{}{text}{}", self.title.0, self.title.1)
    }
}

impl Motion {
    /// Paso de animación de un cuadro: `stride` cuadros por paso.
    pub fn step(&self, frame: u64) -> u64 {
        frame / self.stride.max(1)
    }

    /// Fotograma del indicador de "en marcha".
    pub fn spin(&self, frame: u64) -> &'static str {
        self.spinner[(self.step(frame) as usize) % self.spinner.len().max(1)]
    }

    /// Cursor del cuadro: alterna visible y oculto si el tema parpadea.
    pub fn cursor(&self, frame: u64) -> &'static str {
        if self.blink && !self.step(frame).is_multiple_of(2) { self.cursor[1] } else { self.cursor[0] }
    }

    /// Si un marcador que parpadea se ve en este cuadro (sin parpadeo, siempre).
    pub fn lit(&self, frame: u64) -> bool {
        !self.blink || self.step(frame).is_multiple_of(2)
    }
}

/// Busca un tema por nombre (sin distinguir mayúsculas).
///
/// @param name nombre del tema.
/// @returns el tema, o `None` si no existe.
pub fn find(name: &str) -> Option<&'static Preset> {
    let name = name.trim();
    PRESETS.iter().find(|p| p.look.name.eq_ignore_ascii_case(name))
}

/// Tema por defecto.
pub fn default_preset() -> &'static Preset {
    &PRESETS[0]
}

/// Nombres de todos los temas, en orden.
pub fn names() -> Vec<&'static str> {
    NAMES.to_vec()
}

/// Nombre del tema que sigue a `current` en el ciclo; uno desconocido pasa al primero.
pub fn next_name(current: &str) -> &'static str {
    let i = PRESETS.iter().position(|p| p.look.name.eq_ignore_ascii_case(current.trim())).map_or(0, |i| i + 1);
    PRESETS[i % PRESETS.len()].look.name
}

impl Theme {
    /// Estilo base: texto y fondo del tema.
    pub fn base(&self) -> Style {
        Style::default().fg(self.fg).bg(self.bg)
    }

    /// Caja con el borde, el título y el fondo del tema.
    ///
    /// @param weight peso del marco.
    /// @param title texto del título, sin delimitadores.
    /// @param color color del borde y del título.
    /// @param bold título en negrita.
    /// @returns el bloque listo para dibujar.
    pub fn block(&self, weight: Weight, title: &str, color: Color, bold: bool) -> Block<'static> {
        let title_style = if bold { Style::default().fg(color).add_modifier(Modifier::BOLD) } else { Style::default().fg(color) };
        self.block_styled(weight, title, color, title_style)
    }

    /// Como `block`, con el título en un estilo distinto del borde.
    ///
    /// @param weight peso del marco.
    /// @param title texto del título, sin delimitadores.
    /// @param border color del borde.
    /// @param title_style estilo del título.
    /// @returns el bloque listo para dibujar.
    pub fn block_styled(&self, weight: Weight, title: &str, border: Color, title_style: Style) -> Block<'static> {
        Block::default()
            .borders(Borders::ALL)
            .border_type(self.look.border(weight))
            .border_style(Style::default().fg(border))
            .style(self.base())
            .title(Span::styled(self.look.title(title), title_style))
    }

    /// Zona del chat o de la entrada con el contorno del tema (`pane_frame`): caja, regla arriba o nada.
    ///
    /// @param outline contorno pedido.
    /// @param title texto del título, sin delimitadores.
    /// @param border color del borde o de la regla.
    /// @param title_style estilo del título.
    /// @returns el bloque listo para dibujar.
    pub fn pane(&self, outline: Outline, title: &str, border: Color, title_style: Style) -> Block<'static> {
        match outline {
            Outline::Box => self.block_styled(Weight::Pane, title, border, title_style),
            Outline::Rule => Block::default()
                .borders(Borders::TOP)
                .border_type(BorderType::Plain)
                .border_style(Style::default().fg(border))
                .style(self.base())
                .title(Span::styled(format!(" {} ", self.look.title(title).trim()), title_style.add_modifier(Modifier::BOLD))),
            Outline::Bare => Block::default().style(self.base()).title(Span::styled(self.look.title(title).trim().to_string(), title_style.add_modifier(Modifier::BOLD))),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use unicode_width::UnicodeWidthStr;

    #[test]
    fn hay_al_menos_cinco_temas_con_nombres_unicos_y_colores_validos() {
        let names = names();
        assert!(names.len() >= 5);
        assert_eq!(names, PRESETS.iter().map(|p| p.look.name).collect::<Vec<_>>(), "NAMES sigue el orden de PRESETS");
        let mut unique = names.clone();
        unique.sort_unstable();
        unique.dedup();
        assert_eq!(unique.len(), names.len());
        for p in &PRESETS {
            for c in p.colors.iter().chain(p.bg.iter()).chain(p.fg.iter()) {
                assert!(c.len() == 7 && c.starts_with('#') && u32::from_str_radix(&c[1..], 16).is_ok(), "{}: {c}", p.look.name);
            }
            assert!(["zen", "marcos", "original"].contains(&p.look.chat), "{}", p.look.name);
        }
    }

    #[test]
    fn las_estructuras_son_validas() {
        for p in &PRESETS {
            let s = p.look.structure;
            assert!((10..=70).contains(&s.side_pct), "{}", p.look.name);
            assert!(!s.modules.is_empty() && s.modules.iter().all(|m| crate::config::MODULES.contains(m)), "{}: {:?}", p.look.name, s.modules);
            assert!(!p.look.motion.spinner.is_empty() && p.look.motion.stride > 0, "{}", p.look.name);
        }
    }

    /// Ancho en celdas de cada línea de un fotograma.
    fn widths(art: &look::Art3) -> [usize; 3] {
        art.map(UnicodeWidthStr::width)
    }

    #[test]
    fn los_personajes_nuevos_no_bailan_de_ancho() {
        for p in PRESETS.iter().skip(1) {
            let Some(m) = p.look.motion.mascot else { continue };
            let w = widths(&m.status[0][0]);
            assert!(w.iter().all(|x| *x == w[0]), "{}: {w:?}", p.look.name);
            let frames = m.status.iter().flatten().chain(m.poses.iter().flatten());
            for art in frames {
                assert_eq!(widths(art), w, "{}: {art:?}", p.look.name);
            }
            let mini = m.mini[0].width();
            assert!(m.mini.iter().all(|f| f.width() == mini), "{}: mini", p.look.name);
        }
    }

    #[test]
    fn el_tema_contraste_no_parpadea_ni_se_anima() {
        let m = find("contraste").expect("contraste").look.motion;
        assert!(m.mascot.is_none() && m.bar == Bar::Off && m.typing_cps == 0);
        assert!((0..8).all(|f| m.spin(f) == m.spin(0) && m.cursor(f) == m.cursor(0) && m.lit(f)));
    }

    #[test]
    fn el_paso_de_animacion_respeta_la_velocidad() {
        let m = find("nordico").expect("nordico").look.motion;
        assert_eq!(m.spin(0), m.spin(1), "stride 2: dos cuadros por paso");
        assert_ne!(m.spin(1), m.spin(2));
        let v1 = default_preset().look.motion;
        assert_eq!((v1.cursor(0), v1.cursor(1)), ("█", " "), "v1.0 parpadea como siempre");
    }

    #[test]
    fn busca_y_cicla_por_nombre() {
        assert_eq!(find("V1.0").map(|p| p.look.name), Some("v1.0"));
        assert!(find("hacker").is_none());
        assert_eq!(next_name("v1.0"), PRESETS[1].look.name);
        assert_eq!(next_name(PRESETS[PRESETS.len() - 1].look.name), "v1.0", "vuelve al principio");
        assert_eq!(next_name("no-existe"), "v1.0");
    }

    #[test]
    fn el_titulo_usa_los_delimitadores_del_tema() {
        let v1 = find("v1.0").expect("v1.0").look;
        assert_eq!(v1.title("CHAT"), "┤ CHAT ├");
        let hc = find("contraste").expect("contraste").look;
        assert_eq!(hc.title("chat"), "[ CHAT ]");
    }
}
