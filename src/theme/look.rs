//! Tipos de un tema: marcos, voz, estructura de pantalla, animación y glifos.
//!
//! Todo es `Copy` y `&'static`: un tema son datos, y cambiarlo invalida las cachés por su `Debug`.

use ratatui::style::Modifier;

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

/// Lado de la pantalla donde va el panel lateral (lo decide `layout.side`, no el tema).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
}

/// Borde de la pantalla donde va la barra de pestañas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Edge {
    Top,
    Bottom,
}

/// Cómo se delimita una zona.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outline {
    /// Caja completa con los bordes del tema.
    Box,
    /// Solo una regla arriba con el título: `── PLAN ──`.
    Rule,
    /// Sin bordes: el título en negrita y el contenido debajo.
    Bare,
}

/// Disposición y densidad de la pantalla.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Structure {
    pub tabs: Edge,
    /// Ancho del panel lateral en % (10-70).
    pub side_pct: u16,
    /// Cajas del panel, de arriba abajo.
    pub modules: &'static [&'static str],
    /// Marco de las cajas del panel.
    pub panel_frame: Outline,
    /// Marco del chat y de la entrada.
    pub pane_frame: Outline,
    /// Filas en blanco entre cajas del panel.
    pub box_gap: u16,
    /// Columnas de margen interior a cada lado de una caja.
    pub box_pad: u16,
    /// Líneas en blanco tras cada mensaje del chat.
    pub msg_gap: u16,
    /// Sangría de las insignias de herramientas en el chat.
    pub tool_indent: u16,
    /// Separador entre pestañas.
    pub tab_sep: &'static str,
    /// Estilo de la pestaña activa.
    pub tab_active: Modifier,
    /// Separador entre atajos del pie.
    pub hint_sep: &'static str,
    /// Con menos filas la cabecera del panel va compacta (sin mascota).
    pub compact_rows: usize,
}

/// Barra de actividad de la cabecera.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Bar {
    /// Un bloque recorre la barra: cabeza y estela de dos, sobre el vacío.
    Sweep { head: [char; 3], empty: char },
    /// Ecualizador: cada celda sube y baja por los niveles.
    Wave { levels: &'static [char] },
    /// Sin barra.
    Off,
}

/// Línea de "datos corriendo": prefijo y alfabeto.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Noise {
    pub prefix: &'static str,
    pub alphabet: &'static [u8],
}

/// Tres líneas de arte.
pub type Art3 = [&'static str; 3];

/// Personaje animado: figura por estado, por acción y versión de una línea.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Mascot {
    /// Por estado (Running, Waiting, Completed, Failed, Killed), dos fotogramas.
    pub status: [[Art3; 2]; 5],
    /// Por acción (Search, Edit, Shell, Spawn, Web, Think, Ready), cuatro fotogramas.
    pub poses: [[Art3; 4]; 7],
    /// Versión de una línea, cuatro fotogramas.
    pub mini: [&'static str; 4],
    /// Sufijo de la versión de una línea mientras usa una herramienta.
    pub mini_tool: &'static str,
}

/// Animación del tema.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Motion {
    /// Personaje de la cabecera y del swarm; `None` = sin personaje.
    pub mascot: Option<&'static Mascot>,
    /// Fotogramas del indicador de "en marcha".
    pub spinner: &'static [&'static str],
    /// Cursor visible y oculto (iguales si no parpadea).
    pub cursor: [&'static str; 2],
    /// Si los marcadores parpadean (cursor, alerta de pestaña, borde del log).
    pub blink: bool,
    pub bar: Bar,
    pub noise: Option<Noise>,
    /// Caracteres tecleados por paso en la caja CODE; 0 = aparece entero.
    pub typing_cps: usize,
    /// Cuadros por paso de animación (más = más lento).
    pub stride: u64,
}

/// Iconos y caracteres de medidores.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Glyphs {
    /// Por tipo de acción: Edit, Shell, Spawn, Web, Search, Other.
    pub kinds: [&'static str; 6],
    pub ok: &'static str,
    pub fail: &'static str,
    /// Paso pendiente.
    pub todo: &'static str,
    /// Paso completado en la pantalla de inicio.
    pub check: &'static str,
    /// Reposo de la cabecera compacta y de la bienvenida.
    pub idle: &'static str,
    pub model: &'static str,
    /// Detalle colgante (`↳`).
    pub branch: &'static str,
    /// Pestaña: trabajando (dos fotogramas), alerta, terminada, lista, en reposo.
    pub tab_marks: [&'static str; 6],
    /// Niveles de medidores y sparklines, de menos a más.
    pub levels: [char; 8],
    /// Parte vacía de las barras.
    pub empty: char,
    /// Lleno y vacío de las barras simples.
    pub meter: (char, char),
    pub folder: &'static str,
    pub thought: &'static str,
    pub ship: &'static str,
    pub mode: &'static str,
    pub config: &'static str,
    pub attach: &'static str,
    /// Prefijo de una respuesta plegada en modo zen.
    pub zen: &'static str,
}

/// Glifos del Markdown.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MdGlyphs {
    pub bullet: &'static str,
    pub quote_bar: &'static str,
    pub code_gutter: &'static str,
    pub rule: char,
}

/// Modo de renderizado: una pasada sobre la pantalla ya dibujada, distinta en cada tema.
///
/// Las intensidades van en % (0-100) y los colores en `#rrggbb`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fx {
    /// Fósforo verde: el acento brilla y, cada `every` pasos, una fila sufre un glitch de color y se desplaza.
    Phosphor { every: u64, glitch: [&'static str; 2] },
    /// Cielo frío en degradado y una franja de aurora que ondula por arriba.
    Aurora { sky: [&'static str; 2], band: [&'static str; 2], strength: u8 },
    /// Monitor monocromo de fósforo: todo color pasa a un tono entre `dark` y `light` según su brillo, y los
    /// errores se distinguen por negrita y subrayado en vez de por color.
    Mono { dark: &'static str, light: &'static str },
    /// Papel: grano en el fondo, sombra bajo las cajas y títulos como tinta.
    Paper { grain: u8, shadow: u8 },
    /// Neón: cielo en degradado, bordes de rosa a cian, halo de resplandor y pulso.
    Neon { sky: [&'static str; 2], edge: [&'static str; 2], glow: u8, pulse: u8 },
    /// Señalética: títulos como placas invertidas, errores como etiquetas y bordes gruesos; nada se mueve.
    Signage,
}

impl Fx {
    /// Si el efecto cambia con el tiempo y necesita cuadros aunque nadie trabaje.
    pub fn animated(&self) -> bool {
        !matches!(self, Fx::Mono { .. } | Fx::Paper { .. } | Fx::Signage)
    }
}
