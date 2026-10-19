//! Panel lateral: cajas apiladas con scroll, dibujadas en un búfer virtual y copiadas a pantalla.

use ratatui::buffer::Buffer;
use ratatui::layout::Rect;
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, BorderType, Borders, Paragraph, Widget};
use unicode_width::UnicodeWidthStr;

use crate::config::Theme;
use crate::theme::{Outline, Weight};

/// Acción que dispara un botón o una tecla.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Compact,
    Ship,
    Interrupt,
    ToggleSaid,
    ToggleChatMode,
    CycleMode,
    TogglePlan,
    CycleModel,
    /// Abre el historial de todas las rondas del swarm.
    SwarmHistory,
    /// Abre el detalle de los worktrees del proyecto activo.
    Worktrees,
    Settings,
}

/// Zona clicable de un botón dentro de una caja (coordenadas internas de la caja).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ButtonHit {
    pub line: usize,
    pub x0: u16,
    pub x1: u16,
    pub action: Action,
}

/// Una caja del panel con su contenido ya ajustado al ancho interior.
pub struct BoxSpec {
    pub title: String,
    pub color: Color,
    /// Peso del marco; el tema decide el borde.
    pub weight: Weight,
    pub lines: Vec<Line<'static>>,
    pub buttons: Vec<ButtonHit>,
}

impl BoxSpec {
    /// Caja normal del panel.
    pub fn new(title: &str, color: Color, lines: Vec<Line<'static>>) -> BoxSpec {
        BoxSpec { title: title.to_string(), color, weight: Weight::Panel, lines, buttons: Vec::new() }
    }

    /// Caja destacada (cabecera).
    pub fn header(title: &str, color: Color, lines: Vec<Line<'static>>) -> BoxSpec {
        BoxSpec { weight: Weight::Header, ..BoxSpec::new(title, color, lines) }
    }

    /// Alto total con la cabecera y los bordes del contorno.
    pub fn height(&self, chrome: Chrome) -> u16 {
        self.lines.len() as u16 + chrome.frame_rows()
    }
}

/// Forma de las cajas del panel: contorno, filas entre cajas y margen interior.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Chrome {
    pub frame: Outline,
    pub gap: u16,
    pub pad: u16,
}

impl Chrome {
    /// Forma del panel según la disposición resuelta y la estructura del tema.
    pub fn new(frame: Outline, s: &crate::theme::Structure) -> Chrome {
        Chrome { frame, gap: s.box_gap, pad: s.box_pad }
    }

    /// Filas que ocupan cabecera y bordes: caja completa 2, regla o título suelto 1.
    fn frame_rows(self) -> u16 {
        if self.frame == Outline::Box { 2 } else { 1 }
    }

    /// Columnas de borde a cada lado.
    fn side_border(self) -> u16 {
        u16::from(self.frame == Outline::Box)
    }

    /// Ancho interior disponible para contenido en una caja de `width` celdas.
    pub fn inner_width(self, width: u16) -> usize {
        (width as usize).saturating_sub(2 * (self.side_border() + self.pad) as usize).max(1)
    }

    /// Bloque de una caja: caja completa, regla con el título o solo el título.
    fn block(self, spec: &BoxSpec, t: &Theme) -> Block<'static> {
        let title = Span::styled(t.look.title(&spec.title), Style::default().fg(t.accent).add_modifier(Modifier::BOLD));
        let border = Style::default().fg(spec.color);
        match self.frame {
            Outline::Box => Block::default().borders(Borders::ALL).border_type(t.look.border(spec.weight)).border_style(border).title(title),
            Outline::Rule => Block::default().borders(Borders::TOP).border_type(t.look.border(spec.weight)).border_style(border).title(title),
            Outline::Bare => Block::default().title(title),
        }
    }
}

/// Ancho en celdas de una línea.
pub fn line_width(line: &Line) -> usize {
    line.spans.iter().map(|s| s.content.width()).sum()
}

/// Recorta una línea a `max` celdas con `…` si se pasa.
pub fn truncate_line(line: Line<'static>, max: usize) -> Line<'static> {
    if line_width(&line) <= max {
        return line;
    }
    let mut out: Vec<Span<'static>> = Vec::new();
    let mut used = 0;
    for span in line.spans {
        let w = span.content.width();
        if used + w < max {
            used += w;
            out.push(span);
            continue;
        }
        let mut cut = String::new();
        for ch in span.content.chars() {
            let cw = ch.to_string().width();
            if used + cw + 1 > max {
                break;
            }
            used += cw;
            cut.push(ch);
        }
        cut.push('…');
        out.push(Span::styled(cut, span.style));
        break;
    }
    Line::from(out)
}

/// Línea con botones (etiqueta, estilo, acción) separados por dos espacios, y sus zonas clicables.
pub fn button_line(line_index: usize, buttons: &[(String, Style, Action)]) -> (Line<'static>, Vec<ButtonHit>) {
    let mut spans = Vec::new();
    let mut hits = Vec::new();
    let mut x: u16 = 0;
    for (i, (label, style, action)) in buttons.iter().enumerate() {
        if i > 0 {
            spans.push(Span::raw("  "));
            x += 2;
        }
        let text = format!("[ {label} ]");
        let w = text.width() as u16;
        hits.push(ButtonHit { line: line_index, x0: x, x1: x + w, action: *action });
        spans.push(Span::styled(text, style.add_modifier(Modifier::BOLD)));
        x += w;
    }
    (Line::from(spans), hits)
}

/// Botones repartidos en tantas filas como hagan falta para no pasar de `width`.
///
/// @param first_line índice de línea (dentro de la caja) de la primera fila.
/// @param buttons (etiqueta, estilo, acción) en orden.
/// @param width ancho interior disponible.
/// @returns las filas y las zonas clicables de todos los botones.
pub fn button_rows(first_line: usize, buttons: &[(String, Style, Action)], width: usize) -> (Vec<Line<'static>>, Vec<ButtonHit>) {
    let mut groups: Vec<Vec<(String, Style, Action)>> = vec![Vec::new()];
    let mut used = 0;
    for b in buttons {
        let w = format!("[ {} ]", b.0).width();
        let current = groups.last_mut().expect("siempre hay un grupo");
        let extra = if current.is_empty() { w } else { w + 2 };
        if !current.is_empty() && used + extra > width {
            groups.push(vec![b.clone()]);
            used = w;
        } else {
            current.push(b.clone());
            used += extra;
        }
    }
    let mut lines = Vec::new();
    let mut hits = Vec::new();
    for group in groups.iter().filter(|g| !g.is_empty()) {
        let (line, h) = button_line(first_line + lines.len(), group);
        lines.push(line);
        hits.extend(h);
    }
    (lines, hits)
}

/// Caja dibujada con caracteres, para anidar dentro de otra caja.
///
/// @param title texto del título (ya con icono).
/// @param color color del marco.
/// @param body líneas del cuerpo, cada una de como mucho `width - 4` celdas.
/// @param width ancho total de la caja anidada.
/// @param kind tipo de borde (el del tema).
pub fn mini_box(title: &str, color: Color, body: Vec<Line<'static>>, width: usize, kind: BorderType) -> Vec<Line<'static>> {
    let width = width.max(8);
    let set = kind.to_border_set();
    let border = Style::default().fg(color);
    let inner = width - 4;
    let head = format!("{}{} {title} ", set.top_left, set.horizontal_top);
    let head_w = head.width();
    let fill = width.saturating_sub(head_w + 1);
    let mut out = vec![Line::from(Span::styled(format!("{head}{}{}", set.horizontal_top.repeat(fill), set.top_right), border))];
    for line in body {
        let line = truncate_line(line, inner);
        let pad = inner.saturating_sub(line_width(&line));
        let mut spans = vec![Span::styled(format!("{} ", set.vertical_left), border)];
        spans.extend(line.spans);
        spans.push(Span::raw(" ".repeat(pad)));
        spans.push(Span::styled(format!(" {}", set.vertical_right), border));
        out.push(Line::from(spans));
    }
    out.push(Line::from(Span::styled(format!("{}{}{}", set.bottom_left, set.horizontal_bottom.repeat(width - 2), set.bottom_right), border)));
    out
}

/// Resultado de apilar las cajas: búfer completo y zonas clicables en coordenadas del búfer.
pub struct Stack {
    pub buf: Buffer,
    pub hits: Vec<(Rect, Action)>,
}

impl Stack {
    /// Alto total del contenido.
    pub fn height(&self) -> usize {
        self.buf.area.height as usize
    }
}

/// Apila las cajas (con `chrome.gap` filas en blanco entre ellas) en un búfer de `width` celdas.
///
/// @param boxes cajas en orden de arriba abajo.
/// @param width ancho del panel.
/// @param t tema: marcos, títulos y fondo.
/// @param chrome contorno, hueco y margen de las cajas.
pub fn build(boxes: &[BoxSpec], width: u16, t: &Theme, chrome: Chrome) -> Stack {
    let total: u16 = boxes.iter().map(|b| b.height(chrome) + chrome.gap).sum::<u16>().saturating_sub(chrome.gap).max(1);
    let area = Rect::new(0, 0, width, total);
    let mut buf = Buffer::empty(area);
    buf.set_style(area, t.base());
    let mut y = 0;
    let mut hits = Vec::new();
    for spec in boxes {
        let rect = Rect::new(0, y, width, spec.height(chrome));
        let block = chrome.block(spec, t);
        let inner = block.inner(rect);
        block.render(rect, &mut buf);
        let inner = Rect::new(inner.x + chrome.pad, inner.y, inner.width.saturating_sub(2 * chrome.pad), inner.height);
        Paragraph::new(spec.lines.clone()).render(inner, &mut buf);
        for b in &spec.buttons {
            hits.push((Rect::new(inner.x + b.x0, inner.y + b.line as u16, b.x1 - b.x0, 1), b.action));
        }
        y += spec.height(chrome) + chrome.gap;
    }
    Stack { buf, hits }
}

/// Copia la ventana visible del búfer al frame y devuelve las zonas clicables en coordenadas de pantalla.
///
/// @param stack panel construido.
/// @param frame_buf búfer del frame de ratatui.
/// @param dest zona de pantalla donde se muestra.
/// @param scroll filas desplazadas desde arriba.
pub fn blit(stack: &Stack, frame_buf: &mut Buffer, dest: Rect, scroll: usize) -> Vec<(Rect, Action)> {
    let scroll = scroll.min(stack.height().saturating_sub(dest.height as usize));
    for dy in 0..dest.height {
        let sy = scroll as u16 + dy;
        if sy >= stack.buf.area.height {
            break;
        }
        for dx in 0..dest.width.min(stack.buf.area.width) {
            frame_buf[(dest.x + dx, dest.y + dy)] = stack.buf[(dx, sy)].clone();
        }
    }
    stack
        .hits
        .iter()
        .filter_map(|(r, a)| {
            let top = r.y as i32 - scroll as i32;
            (top >= 0 && (top as u16) < dest.height).then(|| (Rect::new(dest.x + r.x, dest.y + top as u16, r.width, 1), *a))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(buf: &Buffer) -> String {
        buf.content().iter().map(|c| c.symbol()).collect()
    }

    /// Cajas completas, una fila entre cajas y un espacio de margen (v1.0).
    const BOXED: Chrome = Chrome { frame: Outline::Box, gap: 1, pad: 1 };

    #[test]
    fn apila_cajas_y_calcula_altura() {
        let boxes = vec![BoxSpec::new("A", Color::Green, vec![Line::from("uno")]), BoxSpec::header("B", Color::Red, vec![Line::from("dos"), Line::from("tres")])];
        let stack = build(&boxes, 30, &Theme::mono(), BOXED);
        assert_eq!(stack.height(), 3 + 1 + 4);
        let t = text(&stack.buf);
        assert!(t.contains("┤ A ├") && t.contains("uno") && t.contains("tres"));
    }

    #[test]
    fn las_cajas_pueden_ser_reglas_o_titulos_sueltos_y_pegadas() {
        let boxes = vec![BoxSpec::new("A", Color::Green, vec![Line::from("uno")]), BoxSpec::new("B", Color::Red, vec![Line::from("dos")])];
        for frame in [Outline::Rule, Outline::Bare] {
            let chrome = Chrome { frame, gap: 0, pad: 0 };
            let stack = build(&boxes, 20, &Theme::mono(), chrome);
            assert_eq!(stack.height(), 2 + 2, "{frame:?}: título + línea por caja, sin hueco");
            let t = text(&stack.buf);
            assert!(!t.contains('┌') && !t.contains('└') && !t.contains('│'), "{frame:?}: sin caja\n{t}");
            assert!(t.contains("uno") && t.contains("dos"));
            assert_eq!(chrome.inner_width(20), 20, "sin bordes ni margen se usa todo el ancho");
        }
        assert_eq!(BOXED.inner_width(20), 16);
        assert_eq!(Chrome { frame: Outline::Box, gap: 1, pad: 2 }.inner_width(20), 14, "contraste: más margen");
    }

    #[test]
    fn botones_dan_zonas_clicables_con_scroll() {
        let (line, hits) = button_line(0, &[("a".to_string(), Style::default(), Action::Compact), ("bb".to_string(), Style::default(), Action::Ship)]);
        assert_eq!(line_width(&line), 5 + 2 + 6);
        assert_eq!((hits[0].x0, hits[0].x1, hits[1].x0), (0, 5, 7));
        let mut spec = BoxSpec::new("X", Color::Green, vec![line]);
        spec.buttons = hits;
        let stack = build(&[spec], 30, &Theme::mono(), BOXED);
        let mut frame = Buffer::empty(Rect::new(0, 0, 40, 10));
        let screen = blit(&stack, &mut frame, Rect::new(2, 3, 30, 6), 0);
        assert_eq!(screen[0].0, Rect::new(2 + 2, 3 + 1, 5, 1));
        assert!(blit(&stack, &mut frame, Rect::new(0, 0, 30, 1), 2).is_empty(), "el botón queda fuera de la ventana");
    }

    #[test]
    fn truncar_y_mini_caja_respetan_el_ancho() {
        let long = Line::from(vec![Span::raw("a".repeat(10)), Span::raw("b".repeat(10))]);
        assert!(line_width(&truncate_line(long, 12)) <= 12);
        for kind in [BorderType::Rounded, BorderType::Double, BorderType::Thick, BorderType::Plain] {
            let rows = mini_box("t", Color::Cyan, vec![Line::from("x".repeat(50)), Line::from("ok")], 20, kind);
            assert!(rows.iter().all(|l| line_width(l) == 20), "{kind:?}: {:?}", rows.iter().map(line_width).collect::<Vec<_>>());
            assert_eq!(rows.len(), 4);
        }
        let rounded = mini_box("t", Color::Cyan, vec![], 10, BorderType::Rounded);
        assert!(rounded[0].spans[0].content.starts_with("╭─ t"), "v1.0 conserva el marco redondeado");
    }

    #[test]
    fn blit_no_se_sale_del_buffer_con_scroll_enorme() {
        let stack = build(&[BoxSpec::new("A", Color::Green, vec![Line::from("x")])], 20, &Theme::mono(), BOXED);
        let mut frame = Buffer::empty(Rect::new(0, 0, 20, 5));
        blit(&stack, &mut frame, Rect::new(0, 0, 20, 5), 999);
    }
}
