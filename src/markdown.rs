//! Renderizador de Markdown a líneas con estilo para ratatui.
//!
//! Parser propio, línea a línea (bloques) más un parser inline (negrita,
//! cursiva, código y enlaces). El ajuste de ancho es consciente de spans y
//! mide en celdas con `unicode-width`. Cada línea fuente de un párrafo se
//! conserva como línea propia (no se unen líneas consecutivas).

use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use unicode_width::UnicodeWidthStr;

use crate::theme::MdGlyphs;

/// Ancho mínimo efectivo de renderizado y de `wrap_spans`.
const MIN_WIDTH: usize = 8;
/// Ancho mínimo reservado para el texto dentro de listas y citas.
const MIN_INNER: usize = 4;
/// Separador entre celdas de tabla.
const TABLE_SEP: &str = " │ ";
/// Línea horizontal de los bordes de tabla.
const TABLE_RULE: char = '─';
/// Marca de recorte en bloques de código.
const ELLIPSIS: char = '…';
/// Máximo de dígitos aceptados en un marcador de lista ordenada.
const MAX_ORDERED_DIGITS: usize = 3;
/// Espacios que sustituyen a cada tabulador.
const TAB_SPACES: &str = "    ";

/// Estilos usados al renderizar Markdown.
#[derive(Debug, Clone)]
pub struct MdTheme {
    /// Texto normal.
    pub text: Style,
    /// Títulos `#`..`######`.
    pub heading: Style,
    /// Fragmentos en negrita.
    pub bold: Style,
    /// Código en línea.
    pub code: Style,
    /// Líneas de bloques de código.
    pub code_block: Style,
    /// Texto y barra de las citas.
    pub quote: Style,
    /// Viñetas y números de lista.
    pub bullet: Style,
    /// Elementos secundarios (reglas, URLs, separadores de tabla).
    pub dim: Style,
    /// Resaltado de los bloques de código: palabras clave, cadenas, comentarios y números.
    pub code_kw: Style,
    pub code_str: Style,
    pub code_comment: Style,
    pub code_num: Style,
    /// Fondo de los bloques de código.
    pub code_bg: Color,
    /// Viñeta, barra de cita, barra lateral del código y regla del tema.
    pub glyphs: &'static MdGlyphs,
}

impl MdTheme {
    /// Construye el tema a partir de la paleta de la aplicación.
    ///
    /// - `accent`: títulos y viñetas.
    /// - `dim`: elementos secundarios y citas.
    /// - `info`: bloques de código.
    /// - `warn`: código en línea.
    ///
    /// Retorna el tema con texto normal sin color propio.
    pub fn from_colors(accent: Color, dim: Color, info: Color, warn: Color) -> MdTheme {
        MdTheme {
            text: Style::default(),
            heading: Style::default().fg(accent).add_modifier(Modifier::BOLD),
            bold: Style::default().add_modifier(Modifier::BOLD),
            code: Style::default().fg(warn),
            code_block: Style::default().fg(info),
            quote: Style::default().fg(dim).add_modifier(Modifier::ITALIC),
            bullet: Style::default().fg(accent),
            dim: Style::default().fg(dim),
            code_kw: Style::default().fg(accent).add_modifier(Modifier::BOLD),
            code_str: Style::default().fg(warn),
            code_comment: Style::default().fg(dim).add_modifier(Modifier::ITALIC),
            code_num: Style::default().fg(warn),
            code_bg: Color::Reset,
            glyphs: crate::theme::default_preset().look.md,
        }
    }
}

/// Palabras clave comunes a los lenguajes que más aparecen en el chat (Rust, TS/JS, Python, Go, shell, SQL).
const KEYWORDS: [&str; 64] = [
    "fn", "let", "mut", "const", "static", "if", "else", "for", "while", "loop", "return", "match", "struct", "enum", "impl", "trait", "pub", "use", "mod", "crate", "self", "Self", "super", "async",
    "await", "move", "where", "type", "def", "class", "import", "from", "as", "function", "var", "export", "default", "new", "this", "true", "false", "null", "None", "True", "False", "nil", "func",
    "package", "interface", "in", "of", "do", "done", "then", "fi", "elif", "case", "esac", "select", "insert", "update", "delete", "lambda", "try",
];

/// Prefijo de comentario de línea según el lenguaje del bloque.
fn comment_prefix(lang: &str) -> &'static str {
    match lang {
        "python" | "py" | "sh" | "bash" | "zsh" | "shell" | "toml" | "yaml" | "yml" | "ruby" | "rb" | "dockerfile" | "make" => "#",
        "sql" | "lua" | "haskell" => "--",
        _ => "//",
    }
}

/// Resalta una línea de código con un tokenizador mínimo: comentarios, cadenas, números y palabras clave.
///
/// @param line línea ya sin tabuladores.
/// @param lang etiqueta del bloque (puede ir vacía).
/// @param theme estilos.
/// @returns spans de la línea (sin fondo).
fn highlight(line: &str, lang: &str, theme: &MdTheme) -> Vec<Span<'static>> {
    let comment = comment_prefix(lang);
    let chars: Vec<char> = line.chars().collect();
    let mut spans: Vec<Span<'static>> = Vec::new();
    let mut plain = String::new();
    let flush = |plain: &mut String, spans: &mut Vec<Span<'static>>| {
        if !plain.is_empty() {
            spans.push(Span::styled(std::mem::take(plain), theme.code_block));
        }
    };
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if chars[i..].iter().copied().take(comment.len()).eq(comment.chars()) {
            flush(&mut plain, &mut spans);
            spans.push(Span::styled(chars[i..].iter().collect::<String>(), theme.code_comment));
            break;
        }
        if matches!(c, '"' | '\'' | '`') {
            flush(&mut plain, &mut spans);
            let end = chars[i + 1..].iter().position(|x| *x == c).map_or(chars.len(), |p| i + 2 + p);
            spans.push(Span::styled(chars[i..end].iter().collect::<String>(), theme.code_str));
            i = end;
            continue;
        }
        if c.is_alphanumeric() || c == '_' {
            let end = chars[i..].iter().position(|x| !(x.is_alphanumeric() || *x == '_')).map_or(chars.len(), |p| i + p);
            let word: String = chars[i..end].iter().collect();
            let style = if word.chars().next().is_some_and(|d| d.is_ascii_digit()) {
                Some(theme.code_num)
            } else if KEYWORDS.contains(&word.as_str()) {
                Some(theme.code_kw)
            } else {
                None
            };
            match style {
                Some(s) => {
                    flush(&mut plain, &mut spans);
                    spans.push(Span::styled(word, s));
                }
                None => plain.push_str(&word),
            }
            i = end;
            continue;
        }
        plain.push(c);
        i += 1;
    }
    flush(&mut plain, &mut spans);
    spans
}

/// Carácter con el estilo de su span de origen.
type StyledChar = (char, Style);

/// Parte una secuencia de spans en líneas de como mucho `width` celdas.
///
/// Corta en espacios conservando el estilo de cada trozo; las palabras más
/// largas que el ancho se parten por caracteres. Los espacios en el punto de
/// corte se descartan; los tabuladores cuentan como espacio y se ignoran los
/// demás caracteres de control.
///
/// - `spans`: contenido a ajustar.
/// - `width`: ancho máximo en celdas (mínimo efectivo 8).
///
/// Retorna al menos una línea; la entrada vacía produce una línea vacía.
pub fn wrap_spans(spans: &[Span<'static>], width: usize) -> Vec<Line<'static>> {
    wrap_exact(spans, width.max(MIN_WIDTH))
}

/// Renderiza texto Markdown a líneas con estilo de como mucho `width` celdas.
///
/// Soporta títulos, párrafos, negrita, cursiva, código en línea, bloques de
/// código (recortados con `…`, sin envolver), listas anidadas, citas, reglas,
/// enlaces y tablas simples. Marcadores sin cerrar se muestran literales.
///
/// - `text`: Markdown de entrada.
/// - `width`: ancho disponible en celdas (mínimo efectivo 8).
/// - `theme`: estilos a aplicar.
///
/// Retorna al menos una línea (vacía si no hay contenido); nunca falla.
pub fn render(text: &str, width: usize, theme: &MdTheme) -> Vec<Line<'static>> {
    let width = width.max(MIN_WIDTH);
    let mut doc = Doc::default();
    // `Some(lenguaje)` dentro de un bloque de código.
    let mut code: Option<String> = None;
    let mut list_stack: Vec<usize> = Vec::new();
    // Filas de la tabla en curso: se dibujan juntas para alinear columnas.
    let mut table: Vec<String> = Vec::new();

    for raw in text.lines() {
        let line = raw.replace('\t', TAB_SPACES);
        if code.is_none() && is_table_row(&line) {
            table.push(line);
            list_stack.clear();
            continue;
        }
        if !table.is_empty() {
            doc.push(table_block(&std::mem::take(&mut table), width, theme));
        }
        if let Some(lang) = &code {
            if is_fence(&line) {
                code = None;
            } else {
                doc.push(vec![code_line(&line, lang, width, theme)]);
            }
            continue;
        }
        if is_fence(&line) {
            let lang = line.trim_start().trim_start_matches('`').trim().to_lowercase();
            if !lang.is_empty() {
                doc.push(vec![Line::from(vec![Span::styled(theme.glyphs.code_gutter, theme.dim), Span::styled(lang.clone(), theme.dim.add_modifier(Modifier::ITALIC))])]);
            }
            code = Some(lang);
            list_stack.clear();
            continue;
        }
        if line.trim().is_empty() {
            doc.blank();
            continue;
        }
        let lines = render_block(&line, width, theme, &mut list_stack);
        doc.push(lines);
    }
    if !table.is_empty() {
        doc.push(table_block(&table, width, theme));
    }

    doc.finish()
}

/// Acumulador de líneas que colapsa las separaciones en blanco.
#[derive(Default)]
struct Doc {
    lines: Vec<Line<'static>>,
    last_blank: bool,
}

impl Doc {
    /// Añade líneas de contenido.
    fn push(&mut self, lines: Vec<Line<'static>>) {
        if !lines.is_empty() {
            self.lines.extend(lines);
            self.last_blank = false;
        }
    }

    /// Añade una separación, salvo al inicio o tras otra separación.
    fn blank(&mut self) {
        if !self.lines.is_empty() && !self.last_blank {
            self.lines.push(Line::default());
            self.last_blank = true;
        }
    }

    /// Retira la separación final y garantiza al menos una línea.
    fn finish(mut self) -> Vec<Line<'static>> {
        if self.last_blank {
            self.lines.pop();
        }
        if self.lines.is_empty() {
            self.lines.push(Line::default());
        }
        self.lines
    }
}

/// Renderiza una línea fuente que no está en blanco ni dentro de un bloque de código.
///
/// - `line`: línea con tabuladores ya expandidos.
/// - `width`: ancho total efectivo.
/// - `theme`: estilos.
/// - `list_stack`: sangrías de lista abiertas; se reinicia fuera de listas.
///
/// Retorna las líneas visuales resultantes.
fn render_block(
    line: &str,
    width: usize,
    theme: &MdTheme,
    list_stack: &mut Vec<usize>,
) -> Vec<Line<'static>> {
    if let Some(item) = parse_list_item(line)
        && !is_rule(line)
    {
        let level = list_level(list_stack, item.leading);
        return list_lines(&item, level, width, theme);
    }
    list_stack.clear();

    if let Some(text) = parse_heading(line) {
        let spans = parse_inline_str(text, theme.heading, theme);
        return wrap_exact(&spans, width);
    }
    if is_rule(line) {
        let rule = theme.glyphs.rule.to_string().repeat(width);
        return vec![Line::from(Span::styled(rule, theme.dim))];
    }
    if let Some((depth, text)) = parse_quote(line) {
        return quote_lines(depth, text, width, theme);
    }
    let spans = parse_inline_str(line.trim_end(), theme.text, theme);
    wrap_exact(&spans, width)
}

/// Indica si la línea abre o cierra un bloque de código con ```.
fn is_fence(line: &str) -> bool {
    line.trim_start().starts_with("```")
}

/// Extrae el texto de un título `#`..`######`.
///
/// Retorna `None` si no es título válido (sin espacio tras los `#`, más de
/// seis `#` o texto vacío).
fn parse_heading(line: &str) -> Option<&str> {
    let trimmed = line.trim_start();
    let hashes = trimmed.chars().take_while(|&c| c == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = &trimmed[hashes..];
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let text = rest.trim();
    (!text.is_empty()).then_some(text)
}

/// Indica si la línea es una regla horizontal (`---`, `***`, `___`).
fn is_rule(line: &str) -> bool {
    let mut marks = line.chars().filter(|c| !c.is_whitespace());
    let Some(first) = marks.next() else {
        return false;
    };
    if !matches!(first, '-' | '*' | '_') {
        return false;
    }
    let mut count = 1;
    for c in marks {
        if c != first {
            return false;
        }
        count += 1;
    }
    count >= 3
}

/// Extrae la profundidad y el texto de una línea de cita `>`.
///
/// Retorna `None` si la línea no empieza por `>`.
fn parse_quote(line: &str) -> Option<(usize, &str)> {
    let mut rest = line.trim_start();
    let mut depth = 0;
    while let Some(after) = rest.strip_prefix('>') {
        depth += 1;
        rest = after.trim_start();
    }
    (depth > 0).then_some((depth, rest))
}

/// Indica si la línea parece una fila de tabla `| a | b |`.
fn is_table_row(line: &str) -> bool {
    let trimmed = line.trim();
    trimmed.starts_with('|') && trimmed.matches('|').count() >= 2
}

/// Elemento de lista detectado en una línea.
struct ListItem<'a> {
    /// Espacios de sangría de la línea fuente.
    leading: usize,
    /// Número con punto (`1.`); vacío = viñeta del tema.
    marker: String,
    /// Texto tras el marcador.
    text: &'a str,
}

/// Detecta un elemento de lista `-`/`*`/`+` o `N.`/`N)`.
///
/// Retorna `None` si la línea no es un elemento de lista.
fn parse_list_item(line: &str) -> Option<ListItem<'_>> {
    let rest = line.trim_start();
    let leading = line.len() - rest.len();
    let mut chars = rest.chars();
    let first = chars.next()?;

    if matches!(first, '-' | '*' | '+') {
        let text = chars.as_str().strip_prefix(' ')?;
        return Some(ListItem { leading, marker: String::new(), text });
    }

    let digits = rest.chars().take_while(char::is_ascii_digit).count();
    if digits == 0 || digits > MAX_ORDERED_DIGITS {
        return None;
    }
    let after = &rest[digits..];
    let after = after.strip_prefix('.').or_else(|| after.strip_prefix(')'))?;
    let text = after.strip_prefix(' ')?;
    Some(ListItem { leading, marker: format!("{}.", &rest[..digits]), text })
}

/// Calcula el nivel de anidación de un elemento según las sangrías abiertas.
///
/// - `stack`: sangrías de los niveles abiertos (se actualiza).
/// - `leading`: sangría del nuevo elemento.
///
/// Retorna el nivel (0 para el más externo).
fn list_level(stack: &mut Vec<usize>, leading: usize) -> usize {
    while stack.last().is_some_and(|&top| top > leading) {
        stack.pop();
    }
    if stack.last().is_none_or(|&top| top < leading) {
        stack.push(leading);
    }
    stack.len() - 1
}

/// Renderiza un elemento de lista con continuación alineada bajo el texto.
///
/// - `item`: elemento detectado.
/// - `level`: nivel de anidación.
/// - `width`: ancho total efectivo.
/// - `theme`: estilos.
///
/// Retorna las líneas visuales del elemento.
fn list_lines(item: &ListItem<'_>, level: usize, width: usize, theme: &MdTheme) -> Vec<Line<'static>> {
    let marker = if item.marker.is_empty() { theme.glyphs.bullet } else { item.marker.as_str() };
    let marker_w = marker.width();
    let cap = width.saturating_sub(marker_w + 1 + MIN_INNER);
    let indent = (level * 2).min(cap);
    let prefix_w = indent + marker_w + 1;

    let inline = parse_inline_str(item.text, theme.text, theme);
    let body = wrap_exact(&inline, width.saturating_sub(prefix_w).max(1));
    let pad = " ".repeat(prefix_w);

    body.into_iter()
        .enumerate()
        .map(|(idx, line)| {
            let mut spans = Vec::with_capacity(line.spans.len() + 3);
            if idx == 0 {
                spans.push(Span::styled(" ".repeat(indent), theme.text));
                spans.push(Span::styled(marker.to_string(), theme.bullet));
                spans.push(Span::styled(" ", theme.text));
            } else {
                spans.push(Span::styled(pad.clone(), theme.text));
            }
            spans.extend(line.spans);
            Line::from(spans)
        })
        .collect()
}

/// Renderiza una cita con una barra por nivel de profundidad.
///
/// - `depth`: niveles de `>` (se limita para dejar espacio al texto).
/// - `text`: contenido de la cita.
/// - `width`: ancho total efectivo.
/// - `theme`: estilos.
///
/// Retorna las líneas visuales de la cita.
fn quote_lines(depth: usize, text: &str, width: usize, theme: &MdTheme) -> Vec<Line<'static>> {
    let quote_bar = theme.glyphs.quote_bar;
    let bar_w = quote_bar.width().max(1);
    let depth = depth.min(width.saturating_sub(MIN_INNER) / bar_w).max(1);
    let bars = quote_bar.repeat(depth);
    let inline = parse_inline_str(text, theme.quote, theme);
    let body = wrap_exact(&inline, width.saturating_sub(depth * bar_w).max(1));

    body.into_iter()
        .map(|line| {
            let mut spans = Vec::with_capacity(line.spans.len() + 1);
            spans.push(Span::styled(bars.clone(), theme.quote));
            spans.extend(line.spans);
            Line::from(spans)
        })
        .collect()
}

/// Celdas de una fila `| a | b |`, sin espacios alrededor.
fn table_cells(line: &str) -> Vec<&str> {
    let trimmed = line.trim();
    let inner = trimmed.strip_prefix('|').unwrap_or(trimmed);
    let inner = inner.strip_suffix('|').unwrap_or(inner);
    inner.split('|').map(str::trim).collect()
}

/// Indica si las celdas forman una fila separadora (`|---|:---:|`).
fn is_separator_row(cells: &[&str]) -> bool {
    cells.iter().all(|cell| cell.contains('-') && cell.chars().all(|c| matches!(c, '-' | ':' | ' ')))
}

/// Línea de borde de tabla: `izq` + `─` por columna unidas con `medio` + `der`.
fn table_border(widths: &[usize], (left, mid, right): (char, char, char), theme: &MdTheme) -> Line<'static> {
    let inner: Vec<String> = widths.iter().map(|w| TABLE_RULE.to_string().repeat(w + 2)).collect();
    Line::from(Span::styled(format!("{left}{}{right}", inner.join(&mid.to_string())), theme.dim))
}

/// Renderiza una tabla completa con columnas alineadas y bordes de caja.
///
/// La fila anterior a la primera separadora se trata como cabecera (negrita y regla debajo). Si la tabla
/// no cabe en `width`, cae a filas planas que se ajustan al ancho (`table_lines`).
///
/// - `rows`: filas fuente consecutivas.
/// - `width`: ancho total efectivo.
/// - `theme`: estilos.
///
/// Retorna las líneas visuales de la tabla.
fn table_block(rows: &[String], width: usize, theme: &MdTheme) -> Vec<Line<'static>> {
    let header = rows.get(1).is_some_and(|r| is_separator_row(&table_cells(r)));
    let body: Vec<Vec<Vec<Span<'static>>>> = rows
        .iter()
        .map(|r| table_cells(r))
        .filter(|cells| !is_separator_row(cells))
        .enumerate()
        .map(|(i, cells)| {
            let base = if header && i == 0 { theme.text.add_modifier(Modifier::BOLD) } else { theme.text };
            cells.iter().map(|c| parse_inline_str(c, base, theme)).collect()
        })
        .collect();
    let cols = body.iter().map(Vec::len).max().unwrap_or(0);
    let cell_width = |spans: &[Span<'static>]| spans.iter().map(|s| s.content.width()).sum::<usize>();
    let widths: Vec<usize> = (0..cols).map(|c| body.iter().filter_map(|r| r.get(c)).map(|s| cell_width(s)).max().unwrap_or(0)).collect();
    let total = widths.iter().sum::<usize>() + 3 * cols + 1;
    if cols == 0 || total > width {
        return rows.iter().flat_map(|r| table_lines(r, width, theme)).collect();
    }

    let mut out = vec![table_border(&widths, ('┌', '┬', '┐'), theme)];
    for (i, row) in body.iter().enumerate() {
        let mut spans = vec![Span::styled("│ ", theme.dim)];
        for (c, w) in widths.iter().enumerate() {
            if c > 0 {
                spans.push(Span::styled(TABLE_SEP, theme.dim));
            }
            let cell = row.get(c).map_or(&[][..], Vec::as_slice);
            spans.extend(cell.iter().cloned());
            spans.push(Span::raw(" ".repeat(w - cell_width(cell))));
        }
        spans.push(Span::styled(" │", theme.dim));
        out.push(Line::from(spans));
        if header && i == 0 && body.len() > 1 {
            out.push(table_border(&widths, ('├', '┼', '┤'), theme));
        }
    }
    out.push(table_border(&widths, ('└', '┴', '┘'), theme));
    out
}

/// Renderiza una fila de tabla como línea plana con ` │ ` entre celdas.
///
/// Las filas separadoras (`|---|---|`) no producen líneas.
///
/// - `line`: fila fuente.
/// - `width`: ancho total efectivo.
/// - `theme`: estilos.
///
/// Retorna las líneas visuales de la fila (vacío si es separadora).
fn table_lines(line: &str, width: usize, theme: &MdTheme) -> Vec<Line<'static>> {
    let cells = table_cells(line);
    if is_separator_row(&cells) {
        return Vec::new();
    }

    let mut spans: Vec<Span<'static>> = Vec::new();
    for (idx, cell) in cells.iter().enumerate() {
        if idx > 0 {
            spans.push(Span::styled(TABLE_SEP, theme.dim));
        }
        spans.extend(parse_inline_str(cell, theme.text, theme));
    }
    wrap_exact(&spans, width)
}

/// Renderiza una línea de bloque de código: barra lateral, resaltado y fondo, recortada al ancho con `…`.
fn code_line(line: &str, lang: &str, width: usize, theme: &MdTheme) -> Line<'static> {
    let gutter = theme.glyphs.code_gutter;
    let room = width.saturating_sub(gutter.width());
    let clipped = truncate_to_width(line, room);
    let mut spans = vec![Span::styled(gutter, theme.dim)];
    spans.extend(highlight(&clipped, lang, theme));
    // Sin color de fondo (p. ej. NO_COLOR) no se rellena: el bloque se distingue por la barra.
    if theme.code_bg == Color::Reset {
        return Line::from(spans);
    }
    let used: usize = spans.iter().map(|s| s.content.width()).sum();
    spans.push(Span::raw(" ".repeat(width.saturating_sub(used))));
    Line::from(spans.into_iter().map(|s| s.patch_style(Style::default().bg(theme.code_bg))).collect::<Vec<_>>())
}

/// Recorta `text` a `width` celdas añadiendo `…` si hubo recorte.
fn truncate_to_width(text: &str, width: usize) -> String {
    if text.width() <= width {
        return text.to_string();
    }
    let mut out = String::new();
    for c in text.chars() {
        out.push(c);
        out.push(ELLIPSIS);
        let fits = out.width() <= width;
        out.pop();
        if !fits {
            out.pop();
            break;
        }
    }
    out.push(ELLIPSIS);
    out
}

/// Parsea texto inline a spans (ver [`parse_inline`]).
fn parse_inline_str(text: &str, base: Style, theme: &MdTheme) -> Vec<Span<'static>> {
    let chars: Vec<char> = text.chars().collect();
    parse_inline(&chars, base, theme)
}

/// Parsea marcadores inline: `**negrita**`, `*cursiva*`, `` `código` `` y `[txt](url)`.
///
/// Los marcadores sin cerrar se emiten como texto literal.
///
/// - `chars`: texto a parsear.
/// - `base`: estilo heredado por el texto plano.
/// - `theme`: estilos de cada marcador.
///
/// Retorna los spans resultantes (sin spans vacíos).
fn parse_inline(chars: &[char], base: Style, theme: &MdTheme) -> Vec<Span<'static>> {
    let mut spans: Vec<Span<'static>> = Vec::new();
    let mut literal = String::new();
    let mut i = 0;

    while i < chars.len() {
        match parse_marker(chars, i, base, theme) {
            Some((mut produced, next)) => {
                flush_literal(&mut literal, base, &mut spans);
                spans.append(&mut produced);
                i = next;
            }
            None => {
                literal.push(chars[i]);
                i += 1;
            }
        }
    }
    flush_literal(&mut literal, base, &mut spans);
    spans
}

/// Vuelca el texto literal acumulado como span, si no está vacío.
fn flush_literal(literal: &mut String, style: Style, spans: &mut Vec<Span<'static>>) {
    if !literal.is_empty() {
        spans.push(Span::styled(std::mem::take(literal), style));
    }
}

/// Intenta interpretar un marcador inline que empieza en `start`.
///
/// Retorna los spans producidos y el índice siguiente al marcador, o `None`
/// si en `start` no hay un marcador cerrado y válido.
fn parse_marker(
    chars: &[char],
    start: usize,
    base: Style,
    theme: &MdTheme,
) -> Option<(Vec<Span<'static>>, usize)> {
    match chars[start] {
        '`' => parse_code(chars, start, base, theme),
        '*' if chars.get(start + 1) == Some(&'*') => parse_bold(chars, start, base, theme),
        '*' => parse_italic(chars, start, base, theme),
        '[' => parse_link(chars, start, base, theme),
        _ => None,
    }
}

/// Interpreta `` `código` `` con apertura en `start`.
fn parse_code(
    chars: &[char],
    start: usize,
    base: Style,
    theme: &MdTheme,
) -> Option<(Vec<Span<'static>>, usize)> {
    let end = find_char(chars, start + 1, '`')?;
    if end == start + 1 {
        return None;
    }
    let content: String = chars[start + 1..end].iter().collect();
    Some((vec![Span::styled(content, base.patch(theme.code))], end + 1))
}

/// Interpreta `**negrita**` con apertura en `start`.
fn parse_bold(
    chars: &[char],
    start: usize,
    base: Style,
    theme: &MdTheme,
) -> Option<(Vec<Span<'static>>, usize)> {
    let inner_start = start + 2;
    let first = chars.get(inner_start)?;
    if first.is_whitespace() {
        return None;
    }
    let end = (inner_start + 1..chars.len().saturating_sub(1))
        .find(|&j| chars[j] == '*' && chars[j + 1] == '*')?;
    let inner = parse_inline(&chars[inner_start..end], base.patch(theme.bold), theme);
    Some((inner, end + 2))
}

/// Interpreta `*cursiva*` con apertura en `start`.
fn parse_italic(
    chars: &[char],
    start: usize,
    base: Style,
    theme: &MdTheme,
) -> Option<(Vec<Span<'static>>, usize)> {
    let inner_start = start + 1;
    let first = chars.get(inner_start)?;
    if first.is_whitespace() {
        return None;
    }
    let end = (inner_start + 1..chars.len()).find(|&j| chars[j] == '*' && !chars[j - 1].is_whitespace())?;
    let inner = parse_inline(&chars[inner_start..end], base.add_modifier(Modifier::ITALIC), theme);
    Some((inner, end + 1))
}

/// Interpreta `[txt](url)` como `txt (url)` con apertura en `start`.
fn parse_link(
    chars: &[char],
    start: usize,
    base: Style,
    theme: &MdTheme,
) -> Option<(Vec<Span<'static>>, usize)> {
    let close = find_char(chars, start + 1, ']')?;
    if close == start + 1 || chars.get(close + 1) != Some(&'(') {
        return None;
    }
    let url_end = find_char(chars, close + 2, ')')?;
    if url_end == close + 2 {
        return None;
    }
    let url: String = chars[close + 2..url_end].iter().collect();
    let mut spans = parse_inline(&chars[start + 1..close], base, theme);
    spans.push(Span::styled(format!(" ({url})"), theme.dim));
    Some((spans, url_end + 1))
}

/// Busca `target` en `chars` desde el índice `from` (inclusive).
fn find_char(chars: &[char], from: usize, target: char) -> Option<usize> {
    let tail = chars.get(from..)?;
    tail.iter().position(|&c| c == target).map(|pos| pos + from)
}

/// Ajusta spans a exactamente `width` celdas (mínimo 1), sin imponer el mínimo de 8.
///
/// Siempre progresa: un carácter más ancho que `width` ocupa su propia línea.
fn wrap_exact(spans: &[Span<'static>], width: usize) -> Vec<Line<'static>> {
    let width = width.max(1);
    let chars = flatten(spans);
    let mut lines: Vec<Line<'static>> = Vec::new();
    let mut cur: Vec<StyledChar> = Vec::new();
    let mut pending: &[StyledChar] = &[];
    let mut i = 0;

    while i < chars.len() {
        let is_space = chars[i].0.is_whitespace();
        let run_len = chars[i..].iter().take_while(|(c, _)| c.is_whitespace() == is_space).count();
        let run = &chars[i..i + run_len];
        i += run_len;

        if is_space {
            if !cur.is_empty() || lines.is_empty() {
                pending = run;
            }
            continue;
        }

        let run_w = chars_width(run);
        let pending_w = chars_width(pending);
        if chars_width(&cur) + pending_w + run_w <= width {
            cur.extend_from_slice(pending);
            cur.extend_from_slice(run);
        } else {
            if !cur.is_empty() {
                lines.push(line_from_chars(&cur));
                cur.clear();
            }
            if run_w <= width {
                cur.extend_from_slice(run);
            } else {
                split_long_word(run, width, &mut cur, &mut lines);
            }
        }
        pending = &[];
    }

    if !cur.is_empty() || lines.is_empty() {
        lines.push(line_from_chars(&cur));
    }
    lines
}

/// Parte una palabra más ancha que `width` por caracteres.
///
/// - `word`: palabra a partir.
/// - `width`: ancho máximo por línea.
/// - `cur`: línea en curso (se deja con el último trozo).
/// - `lines`: líneas completas ya emitidas.
fn split_long_word(
    word: &[StyledChar],
    width: usize,
    cur: &mut Vec<StyledChar>,
    lines: &mut Vec<Line<'static>>,
) {
    for &item in word {
        cur.push(item);
        if cur.len() > 1 && chars_width(cur) > width {
            cur.pop();
            lines.push(line_from_chars(cur));
            cur.clear();
            cur.push(item);
        }
    }
}

/// Aplana spans a caracteres con estilo; tabuladores pasan a espacio y se omiten los de control.
fn flatten(spans: &[Span<'static>]) -> Vec<StyledChar> {
    spans
        .iter()
        .flat_map(|span| {
            span.content.chars().filter_map(|c| match c {
                '\t' => Some((' ', span.style)),
                c if c.is_control() => None,
                c => Some((c, span.style)),
            })
        })
        .collect()
}

/// Ancho en celdas de una secuencia de caracteres con estilo.
fn chars_width(chars: &[StyledChar]) -> usize {
    chars.iter().map(|(c, _)| *c).collect::<String>().width()
}

/// Agrupa caracteres contiguos del mismo estilo en spans de una línea.
fn line_from_chars(chars: &[StyledChar]) -> Line<'static> {
    let mut spans: Vec<Span<'static>> = Vec::new();
    let mut text = String::new();
    let mut style = Style::default();

    for &(c, s) in chars {
        if !text.is_empty() && s != style {
            spans.push(Span::styled(std::mem::take(&mut text), style));
        }
        style = s;
        text.push(c);
    }
    if !text.is_empty() {
        spans.push(Span::styled(text, style));
    }
    Line::from(spans)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn theme() -> MdTheme {
        MdTheme::from_colors(Color::Cyan, Color::DarkGray, Color::Blue, Color::Yellow)
    }

    fn text_of(line: &Line<'_>) -> String {
        line.spans.iter().map(|s| s.content.as_ref()).collect()
    }

    fn texts(lines: &[Line<'_>]) -> Vec<String> {
        lines.iter().map(text_of).collect()
    }

    fn span_with<'a>(lines: &'a [Line<'static>], content: &str) -> Option<&'a Span<'static>> {
        lines.iter().flat_map(|l| l.spans.iter()).find(|s| s.content == content)
    }

    fn assert_fits(lines: &[Line<'_>], width: usize) {
        for line in lines {
            let w = text_of(line).width();
            assert!(w <= width, "línea de {w} celdas excede {width}: {:?}", text_of(line));
        }
    }

    fn plain(text: &str) -> Vec<Span<'static>> {
        vec![Span::raw(text.to_string())]
    }

    #[test]
    fn wrap_vacio_da_una_linea_vacia() {
        let lines = wrap_spans(&[], 20);
        assert_eq!(lines.len(), 1);
        assert_eq!(text_of(&lines[0]), "");
        assert_eq!(texts(&wrap_spans(&plain(""), 20)), vec![""]);
        assert_eq!(texts(&wrap_spans(&plain("   "), 20)), vec![""]);
    }

    #[test]
    fn wrap_corta_en_espacios() {
        let lines = wrap_spans(&plain("uno dos tres cuatro cinco"), 10);
        assert_eq!(texts(&lines), vec!["uno dos", "tres", "cuatro", "cinco"]);
        assert_fits(&lines, 10);
    }

    #[test]
    fn wrap_conserva_estilo_entre_spans() {
        let bold = Style::default().add_modifier(Modifier::BOLD);
        let spans = vec![Span::raw("hola ".to_string()), Span::styled("mundo grande".to_string(), bold)];
        let lines = wrap_spans(&spans, 10);
        assert_eq!(texts(&lines), vec!["hola mundo", "grande"]);
        assert_eq!(lines[0].spans[1].style, bold);
        assert_eq!(lines[1].spans[0].style, bold);
    }

    #[test]
    fn wrap_palabra_cruzando_spans_no_se_separa() {
        let bold = Style::default().add_modifier(Modifier::BOLD);
        let spans = vec![Span::raw("aa ".to_string()), Span::raw("bb".to_string()), Span::styled("cc".to_string(), bold)];
        let lines = wrap_spans(&spans, 8);
        assert_eq!(texts(&lines), vec!["aa bbcc"]);
        assert_eq!(lines[0].spans.len(), 2);
    }

    #[test]
    fn wrap_palabra_larga_se_parte_por_caracteres() {
        let lines = wrap_spans(&plain("abcdefghijklmnopqrstuvwxyz"), 10);
        assert_eq!(texts(&lines), vec!["abcdefghij", "klmnopqrst", "uvwxyz"]);
    }

    #[test]
    fn wrap_palabra_larga_tras_texto_empieza_linea_nueva() {
        let lines = wrap_spans(&plain("hi abcdefghijklmnop"), 10);
        assert_eq!(texts(&lines), vec!["hi", "abcdefghij", "klmnop"]);
    }

    #[test]
    fn wrap_ancho_minimo_efectivo_es_8() {
        let lines = wrap_spans(&plain("abcdefghijklmnopqrstuvwxyz"), 0);
        assert_eq!(texts(&lines), vec!["abcdefgh", "ijklmnop", "qrstuvwx", "yz"]);
        assert_eq!(texts(&wrap_spans(&plain("abcdefghijkl"), 1)), vec!["abcdefgh", "ijkl"]);
    }

    #[test]
    fn wrap_mide_celdas_con_caracteres_anchos() {
        let lines = wrap_spans(&plain("日本語日本語日本語日本語"), 8);
        assert_eq!(lines.len(), 3);
        assert_fits(&lines, 8);
        let emojis = wrap_spans(&plain("😀😀😀😀😀😀😀😀😀😀"), 9);
        assert_fits(&emojis, 9);
    }

    #[test]
    fn wrap_conserva_sangria_inicial_si_cabe() {
        let lines = wrap_spans(&plain("  hola mundo"), 20);
        assert_eq!(texts(&lines), vec!["  hola mundo"]);
    }

    #[test]
    fn wrap_ignora_control_y_tabuladores() {
        let lines = wrap_spans(&plain("a\tb\u{7}c"), 20);
        assert_eq!(texts(&lines), vec!["a bc"]);
    }

    #[test]
    fn titulos_sin_almohadillas_y_con_estilo() {
        let t = theme();
        for level in 1..=6 {
            let md = format!("{} Título {level}", "#".repeat(level));
            let lines = render(&md, 40, &t);
            assert_eq!(texts(&lines), vec![format!("Título {level}")]);
            assert_eq!(lines[0].spans[0].style, t.heading);
        }
    }

    #[test]
    fn almohadilla_invalida_es_parrafo() {
        let t = theme();
        assert_eq!(texts(&render("#sinespacio", 40, &t)), vec!["#sinespacio"]);
        assert_eq!(texts(&render("####### siete", 40, &t)), vec!["####### siete"]);
        assert_eq!(texts(&render("#", 40, &t)), vec!["#"]);
        assert_eq!(texts(&render("# ", 40, &t)), vec!["#"]);
    }

    #[test]
    fn parrafo_se_envuelve() {
        let lines = render("uno dos tres cuatro cinco seis siete ocho", 16, &theme());
        assert!(lines.len() > 1);
        assert_fits(&lines, 16);
        assert_eq!(texts(&lines).join(" "), "uno dos tres cuatro cinco seis siete ocho");
    }

    #[test]
    fn negrita_cursiva_y_codigo_en_linea() {
        let t = theme();
        let lines = render("a **fuerte** b *suave* c `cod` d", 80, &t);
        assert_eq!(texts(&lines), vec!["a fuerte b suave c cod d"]);
        assert!(span_with(&lines, "fuerte").unwrap().style.add_modifier.contains(Modifier::BOLD));
        assert!(span_with(&lines, "suave").unwrap().style.add_modifier.contains(Modifier::ITALIC));
        assert_eq!(span_with(&lines, "cod").unwrap().style, t.code);
    }

    #[test]
    fn negrita_y_cursiva_anidadas() {
        let lines = render("**a *b* c**", 80, &theme());
        assert_eq!(texts(&lines), vec!["a b c"]);
        let style = span_with(&lines, "b").unwrap().style;
        assert!(style.add_modifier.contains(Modifier::BOLD));
        assert!(style.add_modifier.contains(Modifier::ITALIC));
    }

    #[test]
    fn negrita_dentro_de_titulo_conserva_titulo() {
        let t = theme();
        let lines = render("# Hola **mundo**", 80, &t);
        assert_eq!(texts(&lines), vec!["Hola mundo"]);
        for span in &lines[0].spans {
            assert_eq!(span.style.fg, t.heading.fg);
            assert!(span.style.add_modifier.contains(Modifier::BOLD));
        }
    }

    #[test]
    fn marcadores_sin_cerrar_son_literales() {
        let t = theme();
        assert_eq!(texts(&render("hola **sin cerrar", 80, &t)), vec!["hola **sin cerrar"]);
        assert_eq!(texts(&render("hola *sin cerrar", 80, &t)), vec!["hola *sin cerrar"]);
        assert_eq!(texts(&render("hola `sin cerrar", 80, &t)), vec!["hola `sin cerrar"]);
        assert_eq!(texts(&render("[texto](sin cerrar", 80, &t)), vec!["[texto](sin cerrar"]);
        assert_eq!(texts(&render("[texto] (url)", 80, &t)), vec!["[texto] (url)"]);
        assert_eq!(texts(&render("2 * 3 * 4", 80, &t)), vec!["2 * 3 * 4"]);
        assert_eq!(texts(&render("a ****", 80, &t)), vec!["a ****"]);
        assert_eq!(texts(&render("**", 80, &t)), vec!["**"]);
        assert_eq!(texts(&render("``", 80, &t)), vec!["``"]);
    }

    #[test]
    fn negrita_sin_cerrar_no_estiliza() {
        let lines = render("hola **sin cerrar", 80, &theme());
        assert!(lines[0].spans.iter().all(|s| !s.style.add_modifier.contains(Modifier::BOLD)));
    }

    #[test]
    fn enlace_se_muestra_con_url() {
        let t = theme();
        let lines = render("mira [la web](https://ej.com/a) ya", 80, &t);
        assert_eq!(texts(&lines), vec!["mira la web (https://ej.com/a) ya"]);
        assert_eq!(span_with(&lines, " (https://ej.com/a)").unwrap().style, t.dim);
    }

    #[test]
    fn bloque_de_codigo_con_y_sin_lenguaje() {
        let t = theme();
        let md = "antes\n```rust\nfn main() {\n    let x = **1**;\n}\n```\ndespués\n```\nplano\n```";
        let lines = render(md, 40, &t);
        assert_eq!(
            texts(&lines),
            vec!["antes", "▎ rust", "▎ fn main() {", "▎     let x = **1**;", "▎ }", "después", "▎ plano"]
        );
        assert_eq!(span_with(&lines, "fn").map(|s| s.style), Some(t.code_kw), "palabra clave resaltada");
        assert_eq!(span_with(&lines, "1").map(|s| s.style), Some(t.code_num), "el Markdown no se interpreta dentro del código");
        assert_eq!(span_with(&lines, "plano").map(|s| s.style), Some(t.code_block));
    }

    #[test]
    fn el_resaltado_reconoce_cadenas_y_comentarios_segun_el_lenguaje() {
        let t = theme();
        let lines = render("```python\nx = \"hola # no\"  # nota\n```\n```rust\nlet s = 'a'; // fin\n```", 60, &t);
        assert_eq!(span_with(&lines, "\"hola # no\"").map(|s| s.style), Some(t.code_str), "el # dentro de una cadena no es comentario");
        assert_eq!(span_with(&lines, "# nota").map(|s| s.style), Some(t.code_comment));
        assert_eq!(span_with(&lines, "// fin").map(|s| s.style), Some(t.code_comment));
        let open = render("```\nprint(\"sin cerrar\n```", 60, &t);
        assert_eq!(span_with(&open, "\"sin cerrar").map(|s| s.style), Some(t.code_str), "una cadena sin cerrar llega al final");
    }

    #[test]
    fn bloque_de_codigo_largo_se_recorta() {
        let t = theme();
        let md = format!("```\n{}\n```", "x".repeat(100));
        let lines = render(&md, 20, &t);
        assert_eq!(lines.len(), 1);
        let text = text_of(&lines[0]);
        assert_eq!(text.width(), 20);
        assert!(text.ends_with('…'));
        assert_eq!(text, format!("▎ {}…", "x".repeat(17)));
    }

    #[test]
    fn bloque_de_codigo_ancho_exacto_no_se_recorta() {
        let md = format!("```\n{}\n```", "y".repeat(18));
        assert_eq!(texts(&render(&md, 20, &theme())), vec![format!("▎ {}", "y".repeat(18))], "18 + la barra = 20");
    }

    #[test]
    fn bloque_de_codigo_recorta_caracteres_anchos() {
        let md = format!("```\n{}\n```", "日".repeat(30));
        let lines = render(&md, 11, &theme());
        assert!(text_of(&lines[0]).width() <= 11);
        assert!(text_of(&lines[0]).ends_with('…'));
    }

    #[test]
    fn bloque_de_codigo_sin_cerrar_llega_al_final() {
        let lines = render("```\na\n\nb", 40, &theme());
        assert_eq!(texts(&lines), vec!["▎ a", "▎ ", "▎ b"]);
    }

    #[test]
    fn bloque_de_codigo_conserva_lineas_vacias_consecutivas() {
        let lines = render("```\na\n\n\nb\n```", 40, &theme());
        assert_eq!(texts(&lines), vec!["▎ a", "▎ ", "▎ ", "▎ b"]);
    }

    #[test]
    fn con_fondo_el_bloque_ocupa_todo_el_ancho() {
        let mut t = theme();
        t.code_bg = Color::Rgb(0, 20, 10);
        let lines = render("```\nab\n```", 12, &t);
        assert_eq!(text_of(&lines[0]).width(), 12);
        assert!(lines[0].spans.iter().all(|s| s.style.bg == Some(Color::Rgb(0, 20, 10))));
    }

    #[test]
    fn listas_con_distintos_marcadores() {
        let t = theme();
        let lines = render("- uno\n* dos\n+ tres\n1. cuatro\n2) cinco", 40, &t);
        assert_eq!(texts(&lines), vec!["• uno", "• dos", "• tres", "1. cuatro", "2. cinco"]);
        assert_eq!(lines[0].spans[1].style, t.bullet);
        assert_eq!(lines[3].spans[1].content, "1.");
    }

    #[test]
    fn listas_anidadas_con_sangria() {
        let md = "- a\n  - b\n    - c\n  - d\n- e";
        let lines = render(md, 40, &theme());
        assert_eq!(texts(&lines), vec!["• a", "  • b", "    • c", "  • d", "• e"]);
    }

    #[test]
    fn listas_anidadas_con_cuatro_espacios() {
        let md = "- a\n    - b\n        - c\n- d";
        let lines = render(md, 40, &theme());
        assert_eq!(texts(&lines), vec!["• a", "  • b", "    • c", "• d"]);
    }

    #[test]
    fn lista_con_tabuladores() {
        let lines = render("- a\n\t- b", 40, &theme());
        assert_eq!(texts(&lines), vec!["• a", "  • b"]);
    }

    #[test]
    fn continuacion_de_lista_alineada_bajo_el_texto() {
        let lines = render("- uno dos tres cuatro cinco seis", 14, &theme());
        let rows = texts(&lines);
        assert!(rows.len() > 1);
        assert!(rows[0].starts_with("• "));
        for row in &rows[1..] {
            assert!(row.starts_with("  ") && !row[2..].starts_with(' '), "{row:?}");
        }
        assert_fits(&lines, 14);
    }

    #[test]
    fn continuacion_de_lista_ordenada_y_anidada() {
        let md = "1. primero\n   - interno con bastante texto para envolver";
        let lines = render(md, 20, &theme());
        let rows = texts(&lines);
        assert_eq!(rows[0], "1. primero");
        assert!(rows[1].starts_with("  • "));
        assert!(rows[2].starts_with("    ") && !rows[2][4..].starts_with(' '));
        assert_fits(&lines, 20);
    }

    #[test]
    fn item_de_lista_vacio_no_falla() {
        let lines = render("- \n- x", 40, &theme());
        assert_eq!(texts(&lines), vec!["• ", "• x"]);
    }

    #[test]
    fn negrita_al_inicio_no_es_lista() {
        let lines = render("**negrita** inicial", 40, &theme());
        assert_eq!(texts(&lines), vec!["negrita inicial"]);
    }

    #[test]
    fn citas_con_barra() {
        let t = theme();
        let lines = render("> dicho *x*\n>> anidada", 40, &t);
        assert_eq!(texts(&lines), vec!["│ dicho x", "│ │ anidada"]);
        assert_eq!(lines[0].spans[0].style, t.quote);
    }

    #[test]
    fn cita_larga_se_envuelve_con_barra_en_cada_linea() {
        let lines = render("> uno dos tres cuatro cinco seis siete ocho", 16, &theme());
        assert!(lines.len() > 1);
        assert!(texts(&lines).iter().all(|row| row.starts_with("│ ")));
        assert_fits(&lines, 16);
    }

    #[test]
    fn reglas_horizontales() {
        let t = theme();
        for md in ["---", "***", "___", "- - -", "-----"] {
            let lines = render(md, 12, &t);
            assert_eq!(texts(&lines), vec!["─".repeat(12)], "{md}");
            assert_eq!(lines[0].spans[0].style, t.dim);
        }
        assert_eq!(texts(&render("--", 12, &t)), vec!["--"]);
    }

    #[test]
    fn lineas_vacias_se_colapsan() {
        let lines = render("\n\na\n\n\n\nb\n\n", 40, &theme());
        assert_eq!(texts(&lines), vec!["a", "", "b"]);
    }

    #[test]
    fn tablas_simples() {
        let md = "| a | **b** | c |\n|---|:---:|---|\n| 1 | 2 | 3 |";
        let lines = render(md, 40, &theme());
        assert_eq!(texts(&lines), vec!["┌───┬───┬───┐", "│ a │ b │ c │", "├───┼───┼───┤", "│ 1 │ 2 │ 3 │", "└───┴───┴───┘"]);
        assert!(span_with(&lines, "b").unwrap().style.add_modifier.contains(Modifier::BOLD));
        assert!(span_with(&lines, "a").unwrap().style.add_modifier.contains(Modifier::BOLD), "la cabecera va en negrita");
        assert!(!span_with(&lines, "1").unwrap().style.add_modifier.contains(Modifier::BOLD));
    }

    #[test]
    fn tabla_alinea_columnas_con_acentos_y_filas_cortas() {
        let md = "| Módulo | Archivo |\n|---|---|\n| canción | src/a.rs |\n| x |";
        let lines = render(md, 40, &theme());
        assert_eq!(
            texts(&lines),
            vec!["┌─────────┬──────────┐", "│ Módulo  │ Archivo  │", "├─────────┼──────────┤", "│ canción │ src/a.rs │", "│ x       │          │", "└─────────┴──────────┘"]
        );
        assert_fits(&lines, 40);
        let sin_cabecera = render("| a | bb |\n| ccc | d |\nfin", 40, &theme());
        assert_eq!(texts(&sin_cabecera), vec!["┌─────┬────┐", "│ a   │ bb │", "│ ccc │ d  │", "└─────┴────┘", "fin"]);
    }

    #[test]
    fn tabla_sin_pipes_finales_y_fila_larga() {
        let lines = render("| a | b\n| aaaa bbbb cccc | dddd eeee ffff", 14, &theme());
        assert_eq!(texts(&lines)[0], "a │ b");
        assert!(lines.len() > 2);
        assert_fits(&lines, 14);
    }

    #[test]
    fn barra_suelta_no_es_tabla() {
        assert_eq!(texts(&render("a | b", 40, &theme())), vec!["a | b"]);
        assert_eq!(texts(&render("|", 40, &theme())), vec!["|"]);
    }

    #[test]
    fn acentos_y_emojis() {
        let t = theme();
        let lines = render("**canción** ñandú 🎉 ❤️ 日本 café", 80, &t);
        assert_eq!(texts(&lines), vec!["canción ñandú 🎉 ❤️ 日本 café"]);
        let narrow = render("canción ñandú 🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉 ❤️❤️❤️❤️❤️ 日本語 café", 12, &t);
        assert_fits(&narrow, 12);
    }

    #[test]
    fn ancho_cero_y_uno_no_fallan() {
        let t = theme();
        let md = "# T\n- a\n> q\n| a | b |\n```\ncódigo largo\n```\n**x** y";
        for width in [0, 1, 2, 7, 8] {
            let lines = render(md, width, &t);
            assert!(!lines.is_empty());
            assert_fits(&lines, width.max(MIN_WIDTH));
        }
    }

    #[test]
    fn texto_vacio_da_una_linea_vacia() {
        let lines = render("", 40, &theme());
        assert_eq!(texts(&lines), vec![""]);
        assert_eq!(texts(&render("\n\n   \n", 40, &theme())), vec![""]);
    }

    #[test]
    fn entradas_raras_no_hacen_panic() {
        let t = theme();
        let casos = [
            "*", "**", "***", "`", "[", "]", "(", "[]()", "[a]()", "[](x)", "*a", "a*", "** a **",
            "* ", "- ", "1.", "1. ", "999999. x", "> ", ">", "|", "||", "|-|", "```", "```\n```",
            "\u{0}\u{1}", "\r\n\r\n", "é🎉日\u{301}", "*日*本**語**`é`[ñ](ü)", "# ", "#\t#",
            "[[a](b)](c)", "**`a**`", "`**a`**", "*a **b* c**", "- [x](y)\n\t\t- **z",
        ];
        for caso in casos {
            for width in [0, 1, 3, 8, 20, 200] {
                let lines = render(caso, width, &t);
                assert!(!lines.is_empty(), "{caso:?}");
            }
        }
    }

    #[test]
    fn texto_largo_variado_nunca_excede_el_ancho() {
        let t = theme();
        let md = "\
# Título principal con **negrita** y un nombre bastante largo para envolver

Un párrafo con *cursiva*, `código en línea`, acentos (canción, ñandú), emojis 🎉🚀✨ y un enlace \
[documentación](https://ejemplo.com/una/ruta/muy/larga/que/no/cabe/en/una/sola/linea) final.

- Elemento uno con bastante texto para que tenga que continuar en otra línea
  - Anidado con **negrita larga que se envuelve** y más texto
    - Tercer nivel con `código` y supercalifragilisticoespialidosoextraordinariamentelargo
- Elemento dos
1. Primero ordenado con texto largo largo largo largo largo
2. Segundo 日本語日本語日本語日本語日本語日本語

> Una cita con mucho texto que debe envolverse manteniendo la barra en cada línea
>> Cita anidada con 🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉🎉

---

| columna uno | columna dos | columna tres con texto largo |
|---|---|---|
| a | b | cccccccccccccccccccccccccccccccccccccccc |

```rust
fn main() { println!(\"una línea de código extremadamente larga que debe recortarse al ancho\"); }
```

Cierre con aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa y **sin cerrar";
        for width in [8, 9, 10, 12, 16, 20, 33, 40, 80, 120] {
            let lines = render(md, width, &t);
            assert!(lines.len() > 10);
            assert_fits(&lines, width);
        }
    }
}
