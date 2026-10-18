//! Modos de renderizado de los temas: una pasada sobre la pantalla ya dibujada.
//!
//! Cada tema combina efectos que ningún otro repite (fósforo con glitch, aurora, CRT, papel, neón,
//! señalética). Solo se tocan colores RGB: con `NO_COLOR` la pantalla queda igual. Todo es determinista
//! (ruido por hash de la posición y tiempo por `frame`), así que se puede probar.

use ratatui::buffer::Buffer;
use ratatui::style::{Color, Modifier};

use crate::config::{BLACK, Theme, WHITE, hex, mix};
use crate::theme::Fx;

/// Distancia al centro (0-1) desde la que empieza la viñeta.
const VIGNETTE_START: f32 = 0.45;
/// Parte de la viñeta que alcanza al texto (el resto solo oscurece el fondo).
const VIGNETTE_TEXT: f32 = 0.35;
/// Cuadros por fila que baja la línea de barrido, y filas de pausa antes de volver a empezar.
const SWEEP_STRIDE: u64 = 2;
const SWEEP_PAUSE: u16 = 12;
/// Filas que ocupa la aurora y su ondulación.
const AURORA_ROWS: u16 = 7;
const AURORA_WAVE: f32 = 0.05;
const AURORA_SPEED: f32 = 0.08;
/// Filas a cada lado del centro que alcanza la franja.
const AURORA_SPREAD: f32 = 3.0;
/// Velocidad de la respiración de los bordes de neón.
const PULSE_SPEED: f32 = 0.35;

const BOTTOM_RIGHT: [char; 4] = ['┘', '╯', '╝', '┛'];
const BOTTOM_LEFT: [char; 4] = ['└', '╰', '╚', '┗'];
const TOP_RIGHT: [char; 4] = ['┐', '╮', '╗', '┓'];
const VERTICAL: [char; 3] = ['│', '║', '┃'];

/// Aplica el modo de renderizado del tema a toda la pantalla.
///
/// @param buf pantalla ya dibujada.
/// @param t tema activo (su `look.fx` y sus colores).
/// @param frame cuadro de animación del efecto (fijo si no hay animación).
pub fn apply(buf: &mut Buffer, t: &Theme, frame: u64) {
    if !matches!(t.accent, Color::Rgb(..)) {
        return;
    }
    match t.look.fx {
        Fx::Phosphor { every, glitch } => {
            embolden(buf, t.accent);
            glitch_row(buf, every, glitch, frame);
        }
        Fx::Aurora { sky, band, strength } => {
            gradient_sky(buf, t.bg, sky);
            aurora(buf, band, pct(strength), frame);
        }
        Fx::Crt { glow, vignette: edge, scanline, sweep: line } => {
            screen_glow(buf, t.accent, pct(glow));
            sweep(buf, t.accent, pct(line), frame);
            scanlines(buf, pct(scanline));
            vignette(buf, pct(edge));
        }
        Fx::Paper { grain: amount, shadow } => {
            grain(buf, t.bg, pct(amount));
            shadows(buf, pct(shadow));
            embolden(buf, t.accent);
        }
        Fx::Neon { sky, edge, glow, pulse: beat } => {
            gradient_sky(buf, t.bg, sky);
            edge_gradient(buf, edge);
            halo(buf, pct(glow));
            pulse(buf, pct(beat), frame);
        }
        Fx::Signage => {
            plates(buf, t);
            labels(buf, t);
            bold_edges(buf);
        }
    }
}

// ── utilidades ───────────────────────────────────────────────────────────

fn pct(p: u8) -> f32 {
    f32::from(p.min(100)) / 100.0
}

/// Aclara (`amount` > 0) o oscurece (< 0) un color RGB; los demás quedan igual.
fn shade(c: Color, amount: f32) -> Color {
    if amount >= 0.0 { mix(c, WHITE, amount) } else { mix(c, BLACK, -amount) }
}

/// Brillo percibido 0-255; 0 si no es RGB.
#[cfg(test)]
fn luma(c: Color) -> f32 {
    let Color::Rgb(r, g, b) = c else { return 0.0 };
    0.299 * f32::from(r) + 0.587 * f32::from(g) + 0.114 * f32::from(b)
}

/// Si el símbolo es un carácter de caja (bordes y reglas).
fn is_edge(symbol: &str) -> bool {
    symbol.chars().next().is_some_and(|c| ('\u{2500}'..='\u{257F}').contains(&c))
}

fn is_blank(symbol: &str) -> bool {
    symbol.trim().is_empty()
}

fn first_char(buf: &Buffer, x: u16, y: u16) -> Option<char> {
    buf.cell((x, y)).and_then(|c| c.symbol().chars().next())
}

/// Ruido determinista de una posición y una semilla.
fn hash(x: u64, y: u64, seed: u64) -> u64 {
    let mut h = x.wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ y.wrapping_mul(0xBF58_476D_1CE4_E5B9) ^ seed.wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= h >> 31;
    h.wrapping_mul(0xD6E8_FEB8_6659_FD93) ^ (h >> 29)
}

/// Todas las posiciones de la pantalla, fila a fila.
fn positions(buf: &Buffer) -> impl Iterator<Item = (u16, u16)> + use<> {
    let a = buf.area;
    (a.top()..a.bottom()).flat_map(move |y| (a.left()..a.right()).map(move |x| (x, y)))
}

/// Fracción 0-1 de una posición dentro de un tramo de `len` celdas.
fn frac(i: u16, start: u16, len: u16) -> f32 {
    f32::from(i.saturating_sub(start)) / f32::from(len.saturating_sub(1).max(1))
}

// ── efectos ──────────────────────────────────────────────────────────────

/// Pone en negrita el texto del color dado (brillo del fósforo, tinta del papel).
fn embolden(buf: &mut Buffer, color: Color) {
    for p in positions(buf) {
        let cell = &mut buf[p];
        if cell.fg == color && !is_blank(cell.symbol()) {
            cell.modifier.insert(Modifier::BOLD);
        }
    }
}

/// Interferencia: dos cuadros de cada `every`, una fila se corre una celda y cambia de color.
fn glitch_row(buf: &mut Buffer, every: u64, colors: [&str; 2], frame: u64) {
    let every = every.max(3);
    // Al final de cada ciclo; con el cuadro 0 (sin animación) nunca salta.
    if frame % every < every - 2 {
        return;
    }
    let a = buf.area;
    let cycle = frame / every;
    // Solo filas con algo escrito: correr una fila vacía no se vería.
    let rows: Vec<u16> = (a.top()..a.bottom()).filter(|&y| (a.left()..a.right()).any(|x| !is_blank(buf[(x, y)].symbol()))).collect();
    let Some(&y) = rows.get((hash(cycle, 0, 1) % rows.len().max(1) as u64) as usize) else { return };
    let color = hex(colors[(cycle % 2) as usize], Color::Reset);
    for x in (a.left() + 1..a.right()).rev() {
        buf[(x, y)] = buf[(x - 1, y)].clone();
    }
    for x in a.left()..a.right() {
        let cell = &mut buf[(x, y)];
        if !is_blank(cell.symbol()) {
            cell.fg = color;
        }
    }
}

/// Degradado vertical del fondo (solo donde el fondo es el del tema).
fn gradient_sky(buf: &mut Buffer, base: Color, sky: [&str; 2]) {
    let (top, bottom) = (hex(sky[0], base), hex(sky[1], base));
    let a = buf.area;
    for (x, y) in positions(buf) {
        let cell = &mut buf[(x, y)];
        if cell.bg == base {
            cell.bg = mix(top, bottom, frac(y, a.top(), a.height));
        }
    }
}

/// Franja de aurora que ondula por las filas de arriba, de un color a otro a lo ancho.
fn aurora(buf: &mut Buffer, band: [&str; 2], strength: f32, frame: u64) {
    let (from, to) = (hex(band[0], Color::Reset), hex(band[1], Color::Reset));
    let a = buf.area;
    for x in a.left()..a.right() {
        let phase = f32::from(x) * AURORA_WAVE + frame as f32 * AURORA_SPEED;
        let center = 1.5 + (phase.sin() + 1.0) * 1.2;
        let color = mix(from, to, frac(x, a.left(), a.width));
        for row in 0..AURORA_ROWS.min(a.height) {
            let d = (f32::from(row) - center).abs();
            if d < AURORA_SPREAD {
                // Caída suave (coseno): sin bordes duros entre filas.
                let k = 0.5 * (1.0 + (std::f32::consts::PI * d / AURORA_SPREAD).cos());
                let cell = &mut buf[(x, a.top() + row)];
                cell.bg = mix(cell.bg, color, strength * k);
            }
        }
    }
}

/// Distancia 0-1 de una celda al centro de la pantalla (1 = esquina).
fn center_distance(buf: &Buffer, x: u16, y: u16) -> f32 {
    let a = buf.area;
    let (cx, cy) = (f32::from(a.width) / 2.0, f32::from(a.height) / 2.0);
    let dx = (f32::from(x - a.left()) + 0.5 - cx) / cx.max(1.0);
    let dy = (f32::from(y - a.top()) + 0.5 - cy) / cy.max(1.0);
    ((dx * dx + dy * dy).sqrt() / std::f32::consts::SQRT_2).min(1.0)
}

/// Resplandor del cristal: el fondo toma un poco del color del fósforo, más en el centro.
fn screen_glow(buf: &mut Buffer, phosphor: Color, amount: f32) {
    for (x, y) in positions(buf) {
        let k = amount * (1.0 - center_distance(buf, x, y)).powf(1.5);
        let cell = &mut buf[(x, y)];
        cell.bg = mix(cell.bg, phosphor, k);
    }
}

/// Líneas de barrido: las filas impares con el fondo más oscuro; el texto no se toca.
fn scanlines(buf: &mut Buffer, amount: f32) {
    let top = buf.area.top();
    for (x, y) in positions(buf) {
        if (y - top) % 2 == 1 {
            let cell = &mut buf[(x, y)];
            cell.bg = shade(cell.bg, -amount);
        }
    }
}

/// Línea fina y tenue que baja por el fondo, con una pausa antes de volver a empezar.
fn sweep(buf: &mut Buffer, phosphor: Color, amount: f32, frame: u64) {
    let a = buf.area;
    let span = u64::from(a.height + SWEEP_PAUSE);
    let row = ((frame / SWEEP_STRIDE) % span) as u16;
    if row >= a.height {
        return;
    }
    for x in a.left()..a.right() {
        let cell = &mut buf[(x, a.top() + row)];
        cell.bg = mix(cell.bg, phosphor, amount);
    }
}

/// Viñeta: oscurece hacia las esquinas como el cristal curvo; el texto, solo en parte para que se lea.
fn vignette(buf: &mut Buffer, amount: f32) {
    for (x, y) in positions(buf) {
        let d = center_distance(buf, x, y);
        let k = ((d - VIGNETTE_START).max(0.0) / (1.0 - VIGNETTE_START)).powi(2) * amount;
        if k > 0.0 {
            let cell = &mut buf[(x, y)];
            cell.bg = shade(cell.bg, -k);
            cell.fg = shade(cell.fg, -k * VIGNETTE_TEXT);
        }
    }
}

/// Grano de papel: el fondo varía un poco celda a celda.
fn grain(buf: &mut Buffer, base: Color, amount: f32) {
    for (x, y) in positions(buf) {
        let cell = &mut buf[(x, y)];
        if cell.bg == base {
            let n = (hash(u64::from(x), u64::from(y), 3) % 5) as f32 - 2.0;
            cell.bg = shade(cell.bg, n / 2.0 * amount);
        }
    }
}

/// Sombra suave bajo y a la derecha de cada caja dibujada.
fn shadows(buf: &mut Buffer, amount: f32) {
    let corners: Vec<(u16, u16)> = positions(buf).filter(|&(x, y)| first_char(buf, x, y).is_some_and(|c| BOTTOM_RIGHT.contains(&c))).collect();
    for (x, y) in corners {
        let left = (buf.area.left()..x).rev().find(|&lx| first_char(buf, lx, y).is_some_and(|c| BOTTOM_LEFT.contains(&c)));
        if let Some(left) = left {
            darken_run(buf, (left + 1..=x + 1).map(|sx| (sx, y + 1)), amount);
        }
        let mut top = y;
        while top > buf.area.top() && first_char(buf, x, top - 1).is_some_and(|c| VERTICAL.contains(&c)) {
            top -= 1;
        }
        if top < y && first_char(buf, x, top.saturating_sub(1)).is_some_and(|c| TOP_RIGHT.contains(&c)) {
            darken_run(buf, (top..=y).map(|sy| (x + 1, sy)), amount);
        }
    }
}

/// Oscurece el fondo de las posiciones dadas que existan.
fn darken_run(buf: &mut Buffer, cells: impl Iterator<Item = (u16, u16)>, amount: f32) {
    for p in cells {
        if let Some(cell) = buf.cell_mut(p) {
            cell.bg = shade(cell.bg, -amount);
        }
    }
}

/// Bordes en degradado horizontal entre dos colores.
fn edge_gradient(buf: &mut Buffer, edge: [&str; 2]) {
    let (from, to) = (hex(edge[0], Color::Reset), hex(edge[1], Color::Reset));
    let a = buf.area;
    for (x, y) in positions(buf) {
        let cell = &mut buf[(x, y)];
        if is_edge(cell.symbol()) {
            cell.fg = mix(from, to, frac(x, a.left(), a.width));
        }
    }
}

/// Halo de neón: cada borde se ilumina por detrás con su propio color, como un tubo encendido,
/// sin invadir el contenido de la caja.
fn halo(buf: &mut Buffer, amount: f32) {
    for p in positions(buf) {
        let cell = &mut buf[p];
        if is_edge(cell.symbol()) {
            cell.bg = mix(cell.bg, cell.fg, amount);
        }
    }
}

/// Los bordes respiran: su brillo sube y baja con el tiempo.
fn pulse(buf: &mut Buffer, amount: f32, frame: u64) {
    let k = (frame as f32 * PULSE_SPEED).sin() * amount;
    for p in positions(buf) {
        let cell = &mut buf[p];
        if is_edge(cell.symbol()) {
            cell.fg = shade(cell.fg, k);
        }
    }
}

/// Títulos como placas: el texto entre `[` y `]` pegado a un borde se invierte (fondo de acento).
fn plates(buf: &mut Buffer, t: &Theme) {
    let a = buf.area;
    for y in a.top()..a.bottom() {
        let mut x = a.left() + 1;
        while x < a.right() {
            let opens = first_char(buf, x, y) == Some('[') && buf.cell((x - 1, y)).is_some_and(|c| is_edge(c.symbol()));
            let close = if opens { (x..a.right()).find(|&cx| first_char(buf, cx, y) == Some(']')) } else { None };
            let Some(end) = close else {
                x += 1;
                continue;
            };
            for px in x..=end {
                let cell = &mut buf[(px, y)];
                cell.fg = t.bg;
                cell.bg = t.accent;
                cell.modifier.insert(Modifier::BOLD);
            }
            x = end + 1;
        }
    }
}

/// Los errores se leen como etiquetas: fondo del color de error y texto del fondo.
fn labels(buf: &mut Buffer, t: &Theme) {
    for p in positions(buf) {
        let cell = &mut buf[p];
        if cell.fg == t.error && !is_blank(cell.symbol()) {
            cell.bg = t.error;
            cell.fg = t.bg;
            cell.modifier.insert(Modifier::BOLD);
        }
    }
}

/// Bordes en negrita.
fn bold_edges(buf: &mut Buffer) {
    for p in positions(buf) {
        let cell = &mut buf[p];
        if is_edge(cell.symbol()) {
            cell.modifier.insert(Modifier::BOLD);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::theme::Weight;
    use ratatui::layout::Rect;
    use ratatui::style::Style;
    use ratatui::widgets::Widget;

    fn theme(name: &str) -> Theme {
        Theme::from_cfg(&crate::config::ThemeCfg { preset: name.into(), ..crate::config::ThemeCfg::default() })
    }

    /// Pantalla de prueba: fondo del tema, una caja con título, texto de acento y un error.
    fn sample(t: &Theme) -> Buffer {
        let area = Rect::new(0, 0, 40, 12);
        let mut buf = Buffer::empty(area);
        buf.set_style(area, t.base());
        t.block(Weight::Panel, "PLAN", t.accent, true).render(Rect::new(1, 1, 16, 6), &mut buf);
        buf.set_string(20, 8, "hola", Style::default().fg(t.accent));
        buf.set_string(20, 9, "fallo", Style::default().fg(t.error));
        buf
    }

    fn after(t: &Theme, frame: u64) -> Buffer {
        let mut buf = sample(t);
        apply(&mut buf, t, frame);
        buf
    }

    fn red(c: Color) -> u8 {
        if let Color::Rgb(r, _, _) = c { r } else { 0 }
    }

    #[test]
    fn cada_tema_retoca_la_pantalla_a_su_manera() {
        for p in &crate::theme::PRESETS {
            let t = theme(p.look.name);
            let every = if let Fx::Phosphor { every, .. } = p.look.fx { every } else { 1 };
            assert_ne!(after(&t, every - 1), sample(&t), "{}: el efecto no cambió nada", p.look.name);
        }
    }

    #[test]
    fn sin_colores_no_se_toca_nada() {
        let t = Theme::mono();
        assert_eq!(after(&t, 39), sample(&t));
    }

    #[test]
    fn el_crt_tiene_lineas_vineta_y_barrido() {
        let t = theme("ambar");
        let buf = after(&t, 0);
        assert!(luma(buf[(30, 3)].bg) < luma(buf[(30, 4)].bg), "fila impar más oscura");
        assert!(luma(buf[(39, 0)].bg) < luma(buf[(20, 6)].bg), "esquina más oscura que el centro");
        assert!(luma(buf[(20, 6)].bg) > luma(t.bg), "el centro del cristal brilla");
        let before = sample(&t);
        assert_eq!((buf[(20, 8)].fg, buf[(20, 8)].modifier), (before[(20, 8)].fg, before[(20, 8)].modifier), "el texto del centro queda nítido");
        assert!(positions(&buf).all(|p| !is_blank(buf[p].symbol()) || buf[p].symbol() == before[p].symbol()), "no cambia ningún carácter");
        assert_ne!(after(&t, 2), after(&t, 6), "la línea de barrido baja");
    }

    #[test]
    fn el_neon_degrada_bordes_y_cielo_y_brilla() {
        let t = theme("synthwave");
        let buf = after(&t, 0);
        assert!(red(buf[(1, 1)].fg) > red(buf[(16, 1)].fg), "rosa a la izquierda, cian a la derecha");
        assert_ne!(buf[(30, 0)].bg, buf[(30, 11)].bg, "cielo en degradado");
        assert_ne!(buf[(12, 1)].bg, buf[(30, 1)].bg, "el borde se ilumina por detrás");
        assert_eq!(buf[(12, 2)].bg, buf[(30, 2)].bg, "el halo no invade el contenido de la caja");
        assert_ne!(after(&t, 3), after(&t, 0), "los bordes respiran");
    }

    #[test]
    fn el_fosforo_solo_falla_de_vez_en_cuando() {
        let t = theme("v1.0");
        let Fx::Phosphor { every, .. } = t.look.fx else { panic!("v1.0 usa fósforo") };
        assert_eq!(after(&t, 0), after(&t, 5), "sin glitch el resto no depende del cuadro");
        assert_ne!(after(&t, every - 1), after(&t, 0), "al final del ciclo hay glitch");
        assert!(after(&t, 0)[(20, 8)].modifier.contains(Modifier::BOLD), "el acento brilla");
    }

    #[test]
    fn la_aurora_ondula_por_arriba() {
        let t = theme("nordico");
        let buf = after(&t, 0);
        assert_ne!(buf[(30, 2)].bg, buf[(30, 11)].bg);
        assert_ne!(after(&t, 0), after(&t, 20), "la franja se mueve");
    }

    #[test]
    fn el_papel_tiene_grano_y_sombra() {
        let t = theme("papel");
        let buf = after(&t, 0);
        let row: std::collections::HashSet<_> = (20..40).map(|x| format!("{:?}", buf[(x, 11)].bg)).collect();
        assert!(row.len() > 1, "grano: el fondo varía");
        assert!(luma(buf[(17, 3)].bg) < luma(t.bg) * 0.95, "sombra a la derecha de la caja");
        assert!(luma(buf[(5, 7)].bg) < luma(t.bg) * 0.95, "sombra bajo la caja");
        assert_eq!(after(&t, 0), after(&t, 9), "estático");
    }

    #[test]
    fn la_senaletica_invierte_titulos_y_errores_sin_moverse() {
        let t = theme("contraste");
        let buf = after(&t, 0);
        let plate = (1..17).find(|&x| buf[(x, 1)].symbol() == "[").expect("título");
        assert_eq!((buf[(plate, 1)].fg, buf[(plate, 1)].bg), (t.bg, t.accent), "placa invertida");
        assert_eq!(buf[(20, 9)].bg, t.error, "el error es una etiqueta");
        assert!(buf[(1, 1)].modifier.contains(Modifier::BOLD), "bordes gruesos");
        assert_eq!(after(&t, 0), after(&t, 7), "nada se mueve");
    }
}
