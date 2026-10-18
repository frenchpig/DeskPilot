//! Temas: cada uno fija paleta, fondo, marcos, títulos, voz y estilo del chat para toda la app.
//!
//! `[theme] preset` elige uno; los colores escritos en `[theme]` lo anulan campo a campo.

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::Span;
use ratatui::widgets::{Block, BorderType, Borders};

use crate::config::Theme;

/// Tema por defecto y el que se usa si el nombre no existe.
pub const DEFAULT: &str = "v1.0";

/// Nombres de los temas en el orden de `PRESETS` (para el panel CONFIG).
pub const NAMES: [&str; 6] = ["v1.0", "nordico", "ambar", "papel", "synthwave", "contraste"];

/// Peso de un marco: de menos a más llamativo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Weight {
    /// Cajas del panel lateral.
    Panel,
    /// Cabeceras destacadas del panel (AGENT, ULTRACODE).
    Header,
    /// Chat, entrada y popups que no bloquean.
    Pane,
    /// Ventanas que bloquean (picker, planes, permisos, preguntas, inicio).
    Modal,
}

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

/// Un tema completo tal como se declara: colores en `#rrggbb`.
pub struct Preset {
    /// Colores básicos: accent, dim, warn, error, info, magenta.
    pub colors: [&'static str; 6],
    /// Fondo y texto; `None` respeta los de la terminal.
    pub bg: Option<&'static str>,
    pub fg: Option<&'static str>,
    pub look: Look,
}

/// Temas disponibles, en el orden en que se ciclan.
pub static PRESETS: [Preset; 6] = [
    Preset {
        colors: ["#00ff9c", "#1f8f63", "#ffb000", "#ff3860", "#00d4ff", "#ff4fd8"],
        bg: None,
        fg: None,
        look: Look {
            name: "v1.0",
            panel: BorderType::Plain,
            header: BorderType::Double,
            pane: BorderType::Rounded,
            modal: BorderType::Double,
            title: ("┤ ", " ├"),
            upper: false,
            brand: "▓▒░ AGENT://TEAM ░▒▓",
            prompt: "root@orquestador:~$ ",
            assistant: "◀ orquestador ::",
            user: "❯",
            live: "[ACTIVE]",
            idle: "[STANDBY]",
            chat: "marcos",
        },
    },
    Preset {
        colors: ["#88c0d0", "#7b88a1", "#ebcb8b", "#f28b94", "#81a1c1", "#b48ead"],
        bg: Some("#2e3440"),
        fg: Some("#e5e9f0"),
        look: Look {
            name: "nordico",
            panel: BorderType::Rounded,
            header: BorderType::Rounded,
            pane: BorderType::Rounded,
            modal: BorderType::Rounded,
            title: (" ", " "),
            upper: false,
            brand: "◆ agent team",
            prompt: "› ",
            assistant: "◆ orquestador",
            user: "›",
            live: "● trabajando",
            idle: "○ en espera",
            chat: "original",
        },
    },
    Preset {
        colors: ["#ffb000", "#a87400", "#ffd24a", "#ff5a36", "#ffcf6b", "#ff8c42"],
        bg: Some("#0d0900"),
        fg: Some("#ffcc66"),
        look: Look {
            name: "ambar",
            panel: BorderType::Plain,
            header: BorderType::Thick,
            pane: BorderType::Thick,
            modal: BorderType::Thick,
            title: ("▐ ", " ▌"),
            upper: true,
            brand: "[ AGENT-TEAM ]",
            prompt: "> ",
            assistant: "> AGENT",
            user: ">",
            live: "[RUN]",
            idle: "[IDLE]",
            chat: "marcos",
        },
    },
    Preset {
        colors: ["#0b6e4f", "#6f6a5d", "#9a5b00", "#b3122e", "#1f5fa8", "#8e3b8e"],
        bg: Some("#faf6ee"),
        fg: Some("#2b2b2b"),
        look: Look {
            name: "papel",
            panel: BorderType::Plain,
            header: BorderType::Plain,
            pane: BorderType::Rounded,
            modal: BorderType::Rounded,
            title: (" ", " "),
            upper: false,
            brand: "agent team",
            prompt: "$ ",
            assistant: "orquestador ·",
            user: "›",
            live: "● trabajando",
            idle: "○ en espera",
            chat: "original",
        },
    },
    Preset {
        colors: ["#ff5fd2", "#9a7fd6", "#ffd166", "#ff4d6d", "#4cc9f0", "#b388ff"],
        bg: Some("#1a1033"),
        fg: Some("#f2e9ff"),
        look: Look {
            name: "synthwave",
            panel: BorderType::Rounded,
            header: BorderType::Thick,
            pane: BorderType::Rounded,
            modal: BorderType::Thick,
            title: ("◢ ", " ◣"),
            upper: true,
            brand: "▀▄▀ AGENT TEAM ▀▄▀",
            prompt: "λ ",
            assistant: "◢ orquestador",
            user: "λ",
            live: "▶ ON AIR",
            idle: "■ OFF",
            chat: "marcos",
        },
    },
    Preset {
        colors: ["#ffff00", "#c0c0c0", "#ffa500", "#ff6b6b", "#55ffff", "#ff77ff"],
        bg: Some("#000000"),
        fg: Some("#ffffff"),
        look: Look {
            name: "contraste",
            panel: BorderType::Double,
            header: BorderType::Double,
            pane: BorderType::Double,
            modal: BorderType::Double,
            title: ("[ ", " ]"),
            upper: true,
            brand: "AGENT TEAM",
            prompt: "> ",
            assistant: "[ORQUESTADOR]",
            user: ">",
            live: "[ACTIVO]",
            idle: "[EN ESPERA]",
            chat: "marcos",
        },
    },
];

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
}

#[cfg(test)]
mod tests {
    use super::*;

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
