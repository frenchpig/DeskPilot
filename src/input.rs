//! Editor de texto multilínea con cursor e historial para el prompt del usuario.
//!
//! El cursor se expresa en caracteres (no bytes), por lo que UTF-8 y emojis
//! nunca caen en mitad de un carácter. `layout` traduce el contenido a filas
//! de pantalla ya envueltas y a la posición del cursor en celdas.

use crossterm::event::{KeyCode, KeyEvent, KeyEventKind, KeyModifiers};
use unicode_width::UnicodeWidthChar;

/// Máximo de envíos que conserva el historial.
const HISTORY_LIMIT: usize = 100;
/// Espacios que reemplazan a un tabulador al escribir o pegar.
const TAB_SPACES: usize = 4;

/// Edita un campo de búsqueda de una línea: letras sin Ctrl/Alt se añaden, Retroceso borra.
///
/// @returns si la búsqueda cambió.
pub fn edit_query(query: &mut String, key: &KeyEvent) -> bool {
    match key.code {
        KeyCode::Char(c) if !key.modifiers.intersects(KeyModifiers::CONTROL | KeyModifiers::ALT) => {
            query.push(c);
            true
        }
        KeyCode::Backspace => query.pop().is_some(),
        _ => false,
    }
}

/// Editor de texto multilínea con historial de envíos.
#[derive(Debug, Clone)]
pub struct Editor {
    lines: Vec<String>,
    row: usize,
    col: usize,
    want_col: usize,
    history: Vec<String>,
    nav: Option<usize>,
    draft: String,
}

/// Resultado de procesar una tecla en el editor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyOutcome {
    /// El editor consumió la tecla.
    Handled,
    /// El usuario envió el texto (ya recortado).
    Submit(String),
    /// La tecla no es del editor; la maneja la aplicación.
    Ignored,
}

/// Contenido del editor envuelto a un ancho, listo para dibujar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout {
    /// Filas visibles (como máximo `max_rows`).
    pub rows: Vec<String>,
    /// Fila del cursor relativa a `rows`.
    pub cursor_row: usize,
    /// Columna del cursor en celdas de pantalla.
    pub cursor_col: usize,
}

impl Default for Editor {
    fn default() -> Self {
        Self::new()
    }
}

impl Editor {
    /// Crea un editor vacío con historial vacío.
    pub fn new() -> Self {
        Self {
            lines: vec![String::new()],
            row: 0,
            col: 0,
            want_col: 0,
            history: Vec::new(),
            nav: None,
            draft: String::new(),
        }
    }

    /// Devuelve el texto completo con las líneas unidas por `\n`.
    pub fn text(&self) -> String {
        self.lines.join("\n")
    }

    /// Indica si el editor no contiene ningún carácter.
    pub fn is_empty(&self) -> bool {
        self.lines.len() == 1 && self.lines[0].is_empty()
    }

    /// Posición del cursor como `(fila, columna)`, la columna en caracteres.
    pub fn cursor(&self) -> (usize, usize) {
        (self.row, self.col)
    }

    /// Vacía el editor y abandona cualquier navegación del historial.
    pub fn clear(&mut self) {
        self.lines = vec![String::new()];
        self.row = 0;
        self.col = 0;
        self.want_col = 0;
        self.nav = None;
    }

    /// Reemplaza el contenido por `text` y deja el cursor al final.
    ///
    /// Parámetros: `text`, admite saltos de línea; los tabuladores se
    /// convierten en espacios y los caracteres de control se descartan.
    pub fn set_text(&mut self, text: &str) {
        self.clear();
        self.insert_str(text);
    }

    /// Palabra que termina en el cursor (desde el último espacio de la línea).
    ///
    /// @returns `(fila, columna de inicio, palabra)`; la palabra puede ir vacía.
    pub fn word_before_cursor(&self) -> (usize, usize, String) {
        let before: Vec<char> = self.lines[self.row].chars().take(self.col).collect();
        let start = before.iter().rposition(|c| c.is_whitespace()).map_or(0, |i| i + 1);
        (self.row, start, before[start..].iter().collect())
    }

    /// Reemplaza lo que va de `start` al cursor en la línea actual por `text` (para autocompletar).
    ///
    /// @param start columna de inicio, en caracteres; si es mayor que el cursor no hace nada.
    /// @param text texto que queda en su lugar; el cursor termina al final de él.
    pub fn replace_before_cursor(&mut self, start: usize, text: &str) {
        if start > self.col {
            return;
        }
        let line = &mut self.lines[self.row];
        let (from, to) = (byte_index(line, start), byte_index(line, self.col));
        line.replace_range(from..to, "");
        self.col = start;
        self.want_col = start;
        text.chars().for_each(|c| self.insert_char(c));
    }

    /// Inserta un carácter en el cursor.
    ///
    /// Parámetros: `c`; `\n` equivale a `newline`, `\t` inserta espacios y el
    /// resto de caracteres de control se ignoran.
    pub fn insert_char(&mut self, c: char) {
        match c {
            '\n' => self.newline(),
            '\t' => (0..TAB_SPACES).for_each(|_| self.insert_plain(' ')),
            c if c.is_control() => {}
            c => self.insert_plain(c),
        }
    }

    /// Inserta texto (p. ej. un pegado) en el cursor, respetando saltos de línea.
    ///
    /// Parámetros: `text`; `\r\n` y `\r` se tratan como un salto de línea.
    pub fn insert_str(&mut self, text: &str) {
        let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
        normalized.chars().for_each(|c| self.insert_char(c));
    }

    /// Parte la línea actual en el cursor y mueve el cursor al inicio de la nueva.
    pub fn newline(&mut self) {
        let at = byte_index(&self.lines[self.row], self.col);
        let rest = self.lines[self.row].split_off(at);
        self.row += 1;
        self.lines.insert(self.row, rest);
        self.col = 0;
        self.edited();
    }

    /// Borra el carácter anterior al cursor; al inicio de línea la une con la anterior.
    pub fn backspace(&mut self) {
        if self.col > 0 {
            let at = byte_index(&self.lines[self.row], self.col - 1);
            self.lines[self.row].remove(at);
            self.col -= 1;
        } else if self.row > 0 {
            let current = self.lines.remove(self.row);
            self.row -= 1;
            self.col = self.line_len(self.row);
            self.lines[self.row].push_str(&current);
        }
        self.edited();
    }

    /// Borra el carácter bajo el cursor; al final de línea une la siguiente.
    pub fn delete(&mut self) {
        if self.col < self.line_len(self.row) {
            let at = byte_index(&self.lines[self.row], self.col);
            self.lines[self.row].remove(at);
        } else if self.row + 1 < self.lines.len() {
            let next = self.lines.remove(self.row + 1);
            self.lines[self.row].push_str(&next);
        }
        self.edited();
    }

    /// Mueve el cursor un carácter a la izquierda, saltando a la línea anterior si hace falta.
    pub fn left(&mut self) {
        if self.col > 0 {
            self.col -= 1;
        } else if self.row > 0 {
            self.row -= 1;
            self.col = self.line_len(self.row);
        }
        self.want_col = self.col;
    }

    /// Mueve el cursor un carácter a la derecha, saltando a la línea siguiente si hace falta.
    pub fn right(&mut self) {
        if self.col < self.line_len(self.row) {
            self.col += 1;
        } else if self.row + 1 < self.lines.len() {
            self.row += 1;
            self.col = 0;
        }
        self.want_col = self.col;
    }

    /// Mueve el cursor al inicio de la línea actual.
    pub fn home(&mut self) {
        self.col = 0;
        self.want_col = 0;
    }

    /// Mueve el cursor al final de la línea actual.
    pub fn end(&mut self) {
        self.col = self.line_len(self.row);
        self.want_col = self.col;
    }

    /// Sube una línea conservando la columna deseada.
    ///
    /// En la primera línea de un editor de una sola línea (o durante una
    /// navegación del historial) retrocede por el historial.
    pub fn up(&mut self) {
        if self.row > 0 {
            self.move_to_row(self.row - 1);
        } else if self.lines.len() == 1 || self.nav.is_some() {
            self.history_prev();
        }
    }

    /// Baja una línea conservando la columna deseada.
    ///
    /// En la última línea de un editor de una sola línea (o durante una
    /// navegación del historial) avanza por el historial.
    pub fn down(&mut self) {
        if self.row + 1 < self.lines.len() {
            self.move_to_row(self.row + 1);
        } else if self.lines.len() == 1 || self.nav.is_some() {
            self.history_next();
        }
    }

    /// Envía el contenido: lo guarda en el historial y limpia el editor.
    ///
    /// Retorna el texto recortado, o `None` (sin tocar nada) si queda vacío.
    /// No duplica envíos consecutivos iguales y conserva como máximo
    /// `HISTORY_LIMIT` entradas.
    pub fn submit(&mut self) -> Option<String> {
        let text = self.text().trim().to_string();
        if text.is_empty() {
            return None;
        }
        if self.history.last() != Some(&text) {
            self.history.push(text.clone());
            if self.history.len() > HISTORY_LIMIT {
                self.history.remove(0);
            }
        }
        self.clear();
        Some(text)
    }

    /// Antepone envíos anteriores (p. ej. de una sesión retomada) al historial, sin duplicados consecutivos.
    ///
    /// @param earlier textos en orden cronológico; los más antiguos se descartan si superan `HISTORY_LIMIT`.
    pub fn seed_history(&mut self, earlier: Vec<String>) {
        let mut merged: Vec<String> = Vec::with_capacity(earlier.len() + self.history.len());
        for text in earlier.into_iter().chain(std::mem::take(&mut self.history)) {
            let text = text.trim().to_string();
            if !text.is_empty() && merged.last() != Some(&text) {
                merged.push(text);
            }
        }
        let extra = merged.len().saturating_sub(HISTORY_LIMIT);
        merged.drain(..extra);
        self.history = merged;
        self.nav = None;
    }

    /// Envuelve el contenido al ancho dado y devuelve las filas visibles y el cursor.
    ///
    /// Parámetros: `width` en celdas (mínimo 1); `max_rows` filas máximas
    /// (mínimo 1). Corta por palabras y parte las palabras que no caben.
    /// Retorna solo las últimas `max_rows` filas, desplazando la ventana si
    /// hace falta para incluir siempre la fila del cursor. El cursor nunca
    /// queda en una columna igual o mayor que `width`.
    pub fn layout(&self, width: usize, max_rows: usize) -> Layout {
        let width = width.max(1);
        let max_rows = max_rows.max(1);
        let mut rows: Vec<String> = Vec::new();
        let (mut cursor_row, mut cursor_col) = (0, 0);

        for (index, line) in self.lines.iter().enumerate() {
            let chars: Vec<char> = line.chars().collect();
            let mut spans = split_rows(&chars, width);
            if index == self.row {
                let (span_idx, col) = locate_cursor(&mut spans, &chars, self.col, width);
                cursor_row = rows.len() + span_idx;
                cursor_col = col;
            }
            let last = spans.len() - 1;
            rows.extend(
                spans
                    .iter()
                    .enumerate()
                    .map(|(i, &span)| row_text(&chars, span, width, i == last)),
            );
        }

        let mut start = rows.len().saturating_sub(max_rows);
        if cursor_row < start {
            start = (cursor_row + 1).saturating_sub(max_rows);
        }
        let end = (start + max_rows).min(rows.len());
        Layout {
            rows: rows[start..end].to_vec(),
            cursor_row: cursor_row - start,
            cursor_col,
        }
    }

    /// Procesa una tecla.
    ///
    /// Parámetros: `key`; solo se atienden eventos `Press`.
    /// Retorna `Submit` con el texto al pulsar Enter, `Handled` si el editor
    /// consumió la tecla e `Ignored` si debe manejarla la aplicación (Ctrl+C,
    /// otras combinaciones con Ctrl, Alt+carácter, Esc, Tab...).
    pub fn handle_key(&mut self, key: KeyEvent) -> KeyOutcome {
        if key.kind != KeyEventKind::Press {
            return KeyOutcome::Ignored;
        }
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        let alt = key.modifiers.contains(KeyModifiers::ALT);
        let shift = key.modifiers.contains(KeyModifiers::SHIFT);

        if ctrl {
            return self.handle_ctrl(key.code);
        }
        match key.code {
            KeyCode::Enter if shift || alt => self.newline(),
            KeyCode::Enter => {
                return self.submit().map_or(KeyOutcome::Handled, KeyOutcome::Submit);
            }
            KeyCode::Char(_) if alt => return KeyOutcome::Ignored,
            KeyCode::Char(c) => self.insert_char(c),
            KeyCode::Backspace => self.backspace(),
            KeyCode::Delete => self.delete(),
            KeyCode::Left => self.left(),
            KeyCode::Right => self.right(),
            KeyCode::Up => self.up(),
            KeyCode::Down => self.down(),
            KeyCode::Home => self.home(),
            KeyCode::End => self.end(),
            _ => return KeyOutcome::Ignored,
        }
        KeyOutcome::Handled
    }

    /// Atajos con Ctrl: A (inicio), E (fin), U (borrar la línea actual) y J (salto de línea).
    ///
    /// Ctrl+J existe porque Windows Terminal se queda con Alt+Enter (pantalla completa) y no distingue Shift+Enter.
    fn handle_ctrl(&mut self, code: KeyCode) -> KeyOutcome {
        match code {
            KeyCode::Char('j') => self.newline(),
            KeyCode::Char('a') => self.home(),
            KeyCode::Char('e') => self.end(),
            KeyCode::Char('u') => self.kill_line(),
            _ => return KeyOutcome::Ignored,
        }
        KeyOutcome::Handled
    }

    /// Borra todo el contenido de la línea actual y deja el cursor en su inicio.
    fn kill_line(&mut self) {
        self.lines[self.row].clear();
        self.col = 0;
        self.edited();
    }

    /// Retrocede una entrada del historial, guardando el borrador la primera vez.
    fn history_prev(&mut self) {
        let index = match self.nav {
            None if self.history.is_empty() => return,
            None => {
                self.draft = self.text();
                self.history.len() - 1
            }
            Some(0) => return,
            Some(i) => i - 1,
        };
        self.show_history(index);
    }

    /// Avanza una entrada del historial; tras la última restaura el borrador.
    fn history_next(&mut self) {
        let Some(index) = self.nav else { return };
        if index + 1 < self.history.len() {
            self.show_history(index + 1);
        } else {
            let draft = std::mem::take(&mut self.draft);
            self.set_text(&draft);
        }
    }

    /// Carga la entrada `index` del historial en el editor manteniendo la navegación activa.
    fn show_history(&mut self, index: usize) {
        let entry = self.history[index].clone();
        self.set_text(&entry);
        self.nav = Some(index);
    }

    /// Mueve el cursor a la fila `target` aplicando la columna deseada.
    fn move_to_row(&mut self, target: usize) {
        self.row = target;
        self.col = self.want_col.min(self.line_len(target));
    }

    /// Inserta un carácter ya validado en el cursor.
    fn insert_plain(&mut self, c: char) {
        let at = byte_index(&self.lines[self.row], self.col);
        self.lines[self.row].insert(at, c);
        self.col += 1;
        self.edited();
    }

    /// Registra una edición: sale del historial y fija la columna deseada.
    fn edited(&mut self) {
        self.nav = None;
        self.want_col = self.col;
    }

    /// Longitud en caracteres de la línea `row`.
    fn line_len(&self, row: usize) -> usize {
        self.lines[row].chars().count()
    }
}

/// Índice en bytes del carácter número `col` (o el final si `col` se pasa).
fn byte_index(line: &str, col: usize) -> usize {
    line.char_indices().nth(col).map_or(line.len(), |(byte, _)| byte)
}

/// Ancho en celdas de un carácter (0 para los que no ocupan celda).
fn char_width(c: char) -> usize {
    c.width().unwrap_or(0)
}

/// Ancho en celdas de una secuencia de caracteres.
fn span_width(chars: &[char]) -> usize {
    chars.iter().map(|&c| char_width(c)).sum()
}

/// Divide una línea en rangos contiguos `[inicio, fin)` de caracteres, uno por fila.
///
/// Siempre devuelve al menos un rango; el de una línea vacía es `(0, 0)`.
fn split_rows(chars: &[char], width: usize) -> Vec<(usize, usize)> {
    let mut spans = Vec::new();
    let mut start = 0;
    loop {
        let end = next_break(chars, start, width);
        spans.push((start, end));
        if end >= chars.len() {
            return spans;
        }
        start = end;
    }
}

/// Fin (exclusivo) de la fila que empieza en `start`.
///
/// Corta tras el último espacio que cabe; los espacios del corte quedan al
/// final de la fila anterior. Una palabra más ancha que `width` se parte donde
/// se llena la fila. Siempre avanza al menos un carácter.
fn next_break(chars: &[char], start: usize, width: usize) -> usize {
    let mut used = 0;
    let mut fit = start;
    while fit < chars.len() {
        let w = char_width(chars[fit]);
        if used + w > width && fit > start {
            break;
        }
        used += w;
        fit += 1;
    }
    if fit >= chars.len() {
        return chars.len();
    }
    if chars[fit] == ' ' {
        return fit + chars[fit..].iter().take_while(|&&c| c == ' ').count();
    }
    let row = &chars[start..fit];
    let first_word = row.iter().position(|&c| c != ' ');
    let last_space = row.iter().rposition(|&c| c == ' ');
    match (first_word, last_space) {
        (Some(word), Some(space)) if space > word => start + space + 1,
        _ => fit,
    }
}

/// Ubica el cursor (carácter `col`) entre los rangos de una línea.
///
/// Retorna `(índice de rango, columna en celdas)`. Si el cursor está al final
/// de una última fila ya llena, añade un rango vacío para que quede en una fila
/// nueva. En cualquier otro caso la columna se acota a `width - 1`.
fn locate_cursor(
    spans: &mut Vec<(usize, usize)>,
    chars: &[char],
    col: usize,
    width: usize,
) -> (usize, usize) {
    let last = spans.len() - 1;
    let idx = spans
        .iter()
        .position(|&(_, end)| col < end)
        .unwrap_or(last);
    let (start, _) = spans[idx];
    let used = span_width(&chars[start..col.min(chars.len())]);
    if idx == last && col >= chars.len() && used >= width {
        spans.push((chars.len(), chars.len()));
        return (last + 1, 0);
    }
    (idx, used.min(width - 1))
}

/// Texto visible de una fila: sin los espacios sobrantes del corte ni los que desbordan el ancho.
fn row_text(chars: &[char], span: (usize, usize), width: usize, is_last: bool) -> String {
    let mut text = chars[span.0..span.1].to_vec();
    while text.last() == Some(&' ') && (!is_last || span_width(&text) > width) {
        text.pop();
    }
    text.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn press(code: KeyCode) -> KeyEvent {
        KeyEvent::new(code, KeyModifiers::NONE)
    }

    fn press_mod(code: KeyCode, modifiers: KeyModifiers) -> KeyEvent {
        KeyEvent::new(code, modifiers)
    }

    fn with_text(text: &str) -> Editor {
        let mut editor = Editor::new();
        editor.set_text(text);
        editor
    }

    #[test]
    fn palabra_antes_del_cursor_y_su_reemplazo() {
        let mut e = with_text("mira @src/ma");
        assert_eq!(e.word_before_cursor(), (0, 5, "@src/ma".to_string()));
        e.replace_before_cursor(5, "@src/main.rs ");
        assert_eq!(e.text(), "mira @src/main.rs ");
        assert_eq!(e.word_before_cursor().2, "");
        let mut e = with_text("ñandú /co");
        e.replace_before_cursor(6, "/compact");
        assert_eq!(e.text(), "ñandú /compact");
        e.replace_before_cursor(99, "x");
        assert_eq!(e.text(), "ñandú /compact", "un inicio pasado el cursor no cambia nada");
    }

    fn submit_all(editor: &mut Editor, entries: &[&str]) {
        for entry in entries {
            editor.set_text(entry);
            editor.submit();
        }
    }

    #[test]
    fn editor_nuevo_esta_vacio() {
        let editor = Editor::new();
        assert!(editor.is_empty());
        assert_eq!(editor.text(), "");
        assert_eq!(editor.cursor(), (0, 0));
    }

    #[test]
    fn inserta_al_final_y_en_medio() {
        let mut editor = with_text("hl");
        editor.left();
        editor.insert_char('o');
        assert_eq!(editor.text(), "hol");
        assert_eq!(editor.cursor(), (0, 2));
        editor.home();
        editor.insert_char('¡');
        assert_eq!(editor.text(), "¡hol");
        assert!(!editor.is_empty());
    }

    #[test]
    fn backspace_en_medio_inicio_y_vacio() {
        let mut editor = with_text("abc");
        editor.left();
        editor.backspace();
        assert_eq!(editor.text(), "ac");
        assert_eq!(editor.cursor(), (0, 1));
        editor.home();
        editor.backspace();
        assert_eq!(editor.text(), "ac");
        let mut vacio = Editor::new();
        vacio.backspace();
        assert!(vacio.is_empty());
    }

    #[test]
    fn delete_en_medio_final_y_vacio() {
        let mut editor = with_text("abc");
        editor.home();
        editor.right();
        editor.delete();
        assert_eq!(editor.text(), "ac");
        assert_eq!(editor.cursor(), (0, 1));
        editor.end();
        editor.delete();
        assert_eq!(editor.text(), "ac");
        let mut vacio = Editor::new();
        vacio.delete();
        assert!(vacio.is_empty());
    }

    #[test]
    fn utf8_y_emojis_se_editan_por_caracter() {
        let mut editor = Editor::new();
        for c in "añ😀".chars() {
            editor.insert_char(c);
        }
        assert_eq!(editor.cursor(), (0, 3));
        editor.left();
        editor.insert_char('x');
        assert_eq!(editor.text(), "añx😀");
        editor.backspace();
        editor.backspace();
        assert_eq!(editor.text(), "a😀");
        editor.home();
        editor.right();
        editor.delete();
        assert_eq!(editor.text(), "a");
        editor.backspace();
        editor.backspace();
        assert!(editor.is_empty());
    }

    #[test]
    fn movimiento_horizontal_no_se_sale_de_los_limites() {
        let mut editor = with_text("ñ😀");
        editor.right();
        assert_eq!(editor.cursor(), (0, 2));
        editor.left();
        editor.left();
        editor.left();
        assert_eq!(editor.cursor(), (0, 0));
        editor.end();
        assert_eq!(editor.cursor(), (0, 2));
        editor.home();
        assert_eq!(editor.cursor(), (0, 0));
    }

    #[test]
    fn newline_parte_la_linea_en_el_cursor() {
        let mut editor = with_text("hola mundo");
        for _ in 0..5 {
            editor.left();
        }
        editor.newline();
        assert_eq!(editor.text(), "hola \nmundo");
        assert_eq!(editor.cursor(), (1, 0));
        editor.insert_char('\n');
        assert_eq!(editor.text(), "hola \n\nmundo");
        assert_eq!(editor.cursor(), (2, 0));
    }

    #[test]
    fn backspace_y_delete_unen_lineas() {
        let mut editor = with_text("ab\ncd");
        editor.home();
        editor.backspace();
        assert_eq!(editor.text(), "abcd");
        assert_eq!(editor.cursor(), (0, 2));
        editor.newline();
        editor.left();
        editor.delete();
        assert_eq!(editor.text(), "abcd");
        assert_eq!(editor.cursor(), (0, 2));
    }

    #[test]
    fn izquierda_derecha_cruzan_lineas() {
        let mut editor = with_text("añ\n😀b");
        editor.home();
        editor.left();
        assert_eq!(editor.cursor(), (0, 2));
        editor.right();
        assert_eq!(editor.cursor(), (1, 0));
        editor.end();
        editor.right();
        assert_eq!(editor.cursor(), (1, 2));
    }

    #[test]
    fn pegado_multilinea_inserta_en_el_cursor() {
        let mut editor = with_text("ac");
        editor.left();
        editor.insert_str("b1\nb2\r\nb3\rb4");
        assert_eq!(editor.text(), "ab1\nb2\nb3\nb4c");
        assert_eq!(editor.cursor(), (3, 2));
    }

    #[test]
    fn pegado_normaliza_tabuladores_y_descarta_controles() {
        let mut editor = Editor::new();
        editor.insert_str("a\tb\u{7}\u{1b}c");
        assert_eq!(editor.text(), "a    bc");
        editor.insert_char('\u{0}');
        assert_eq!(editor.text(), "a    bc");
    }

    #[test]
    fn set_text_reemplaza_y_deja_cursor_al_final() {
        let mut editor = with_text("viejo\ntexto");
        editor.set_text("uno\ndós😀");
        assert_eq!(editor.text(), "uno\ndós😀");
        assert_eq!(editor.cursor(), (1, 4));
        editor.clear();
        assert!(editor.is_empty());
        assert_eq!(editor.cursor(), (0, 0));
    }

    #[test]
    fn arriba_abajo_conservan_la_columna_deseada() {
        let mut editor = with_text("abcdef\nab\nabcdef");
        editor.up();
        assert_eq!(editor.cursor(), (1, 2));
        editor.up();
        assert_eq!(editor.cursor(), (0, 6));
        editor.down();
        editor.down();
        assert_eq!(editor.cursor(), (2, 6));
        editor.left();
        editor.up();
        editor.up();
        assert_eq!(editor.cursor(), (0, 5));
    }

    #[test]
    fn arriba_abajo_multilinea_en_los_bordes_no_navegan_historial() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["antiguo"]);
        editor.set_text("a\nb");
        editor.down();
        assert_eq!(editor.text(), "a\nb");
        editor.up();
        editor.up();
        assert_eq!(editor.text(), "a\nb");
        assert_eq!(editor.cursor().0, 0);
    }

    #[test]
    fn historial_restaura_y_vuelve_al_borrador() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["uno", "dos"]);
        editor.insert_str("bor");
        editor.up();
        assert_eq!(editor.text(), "dos");
        editor.up();
        assert_eq!(editor.text(), "uno");
        editor.up();
        assert_eq!(editor.text(), "uno");
        editor.down();
        assert_eq!(editor.text(), "dos");
        editor.down();
        assert_eq!(editor.text(), "bor");
        assert_eq!(editor.cursor(), (0, 3));
        editor.down();
        assert_eq!(editor.text(), "bor");
    }

    #[test]
    fn historial_vacio_no_hace_nada() {
        let mut editor = with_text("borrador");
        editor.up();
        editor.down();
        assert_eq!(editor.text(), "borrador");
    }

    #[test]
    fn historial_con_entradas_multilinea_se_recorre_por_sus_bordes() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["primero", "a\nb"]);
        editor.up();
        assert_eq!(editor.text(), "a\nb");
        assert_eq!(editor.cursor().0, 1);
        editor.up();
        assert_eq!(editor.text(), "a\nb");
        assert_eq!(editor.cursor().0, 0);
        editor.up();
        assert_eq!(editor.text(), "primero");
        editor.down();
        assert_eq!(editor.text(), "a\nb");
        editor.down();
        assert_eq!(editor.text(), "");
    }

    #[test]
    fn editar_tras_navegar_sale_del_historial() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["uno", "dos"]);
        editor.up();
        editor.insert_char('!');
        assert_eq!(editor.text(), "dos!");
        editor.down();
        assert_eq!(editor.text(), "dos!");
        editor.up();
        assert_eq!(editor.text(), "dos");
        editor.down();
        assert_eq!(editor.text(), "dos!");
    }

    #[test]
    fn submit_recorta_limpia_y_guarda_historial() {
        let mut editor = with_text("  hola\nmundo \n ");
        assert_eq!(editor.submit(), Some("hola\nmundo".to_string()));
        assert!(editor.is_empty());
        assert_eq!(editor.history, vec!["hola\nmundo"]);
    }

    #[test]
    fn el_historial_se_siembra_antes_de_lo_enviado_y_respeta_el_limite() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["nuevo"]);
        editor.seed_history(vec!["viejo 1".into(), "viejo 2".into(), "viejo 2".into(), "  ".into()]);
        assert_eq!(editor.history, vec!["viejo 1", "viejo 2", "nuevo"]);
        editor.seed_history((0..150).map(|i| format!("m{i}")).collect());
        assert_eq!(editor.history.len(), HISTORY_LIMIT);
        assert_eq!(editor.history.last().map(String::as_str), Some("nuevo"));
    }

    #[test]
    fn submit_vacio_devuelve_none_y_no_guarda() {
        let mut editor = Editor::new();
        assert_eq!(editor.submit(), None);
        editor.set_text("  \n  ");
        assert_eq!(editor.submit(), None);
        assert!(editor.history.is_empty());
        assert_eq!(editor.text(), "  \n  ");
    }

    #[test]
    fn submit_no_duplica_consecutivos_pero_si_alternados() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["a", "a", "b", "a"]);
        assert_eq!(editor.history, vec!["a", "b", "a"]);
    }

    #[test]
    fn historial_tiene_tope_de_cien() {
        let mut editor = Editor::new();
        for i in 0..105 {
            editor.set_text(&format!("m{i}"));
            editor.submit();
        }
        assert_eq!(editor.history.len(), HISTORY_LIMIT);
        assert_eq!(editor.history.first().map(String::as_str), Some("m5"));
        assert_eq!(editor.history.last().map(String::as_str), Some("m104"));
    }

    #[test]
    fn layout_texto_corto_cabe_en_una_fila() {
        let layout = with_text("hola mundo").layout(20, 5);
        assert_eq!(layout.rows, vec!["hola mundo"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (0, 10));
    }

    #[test]
    fn layout_editor_vacio() {
        let layout = Editor::new().layout(10, 3);
        assert_eq!(layout.rows, vec![""]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (0, 0));
    }

    #[test]
    fn layout_corta_por_palabras_y_cursor_al_final_baja_si_la_fila_esta_llena() {
        let layout = with_text("hola mundo").layout(5, 5);
        assert_eq!(layout.rows, vec!["hola", "mundo", ""]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (2, 0));
    }

    #[test]
    fn layout_cursor_en_medio_de_texto_envuelto() {
        let mut editor = with_text("hola mundo");
        for _ in 0..3 {
            editor.left();
        }
        let layout = editor.layout(5, 5);
        assert_eq!(layout.rows, vec!["hola", "mundo"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (1, 2));
    }

    #[test]
    fn layout_cursor_al_inicio_de_la_segunda_fila() {
        let mut editor = with_text("hola mundo");
        for _ in 0..5 {
            editor.left();
        }
        let layout = editor.layout(5, 5);
        assert_eq!((layout.cursor_row, layout.cursor_col), (1, 0));
    }

    #[test]
    fn layout_parte_palabras_gigantes() {
        let layout = with_text("abcdefghij").layout(4, 10);
        assert_eq!(layout.rows, vec!["abcd", "efgh", "ij"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (2, 2));
    }

    #[test]
    fn layout_palabra_gigante_tras_otra_palabra() {
        let layout = with_text("ab abcdefghij").layout(4, 10);
        assert_eq!(layout.rows, vec!["ab", "abcd", "efgh", "ij"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (3, 2));
    }

    #[test]
    fn layout_ancho_uno_no_se_cuelga() {
        let layout = with_text("abc 😀").layout(1, 10);
        assert_eq!(layout.rows.len(), 5);
        assert_eq!(layout.cursor_col, 0);
        let vacio = Editor::new().layout(0, 0);
        assert_eq!(vacio.rows, vec![""]);
    }

    #[test]
    fn layout_emojis_cuentan_dos_celdas() {
        let layout = with_text("😀😀😀").layout(4, 5);
        assert_eq!(layout.rows, vec!["😀😀", "😀"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (1, 2));
    }

    #[test]
    fn layout_cursor_en_celdas_con_acentos_y_emojis() {
        let mut editor = with_text("á😀ñ");
        editor.left();
        let layout = editor.layout(20, 5);
        assert_eq!(layout.rows, vec!["á😀ñ"]);
        assert_eq!(layout.cursor_col, 3);
    }

    #[test]
    fn layout_espacios_de_corte_no_sacan_el_cursor_del_ancho() {
        let mut editor = with_text("hello   world");
        for _ in 0..7 {
            editor.left();
        }
        let layout = editor.layout(5, 5);
        assert_eq!(layout.rows, vec!["hello", "world"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (0, 4));
    }

    #[test]
    fn layout_espacios_finales_desbordantes_se_recortan() {
        let layout = with_text("hello     ").layout(5, 5);
        assert!(layout.rows.iter().all(|r| r.chars().count() <= 5));
        assert_eq!(layout.rows[0], "hello");
        assert_eq!(layout.cursor_col, 0);
    }

    #[test]
    fn layout_multilinea_y_lineas_vacias() {
        let mut editor = with_text("ab\n\ncd");
        let layout = editor.layout(10, 10);
        assert_eq!(layout.rows, vec!["ab", "", "cd"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (2, 2));
        editor.up();
        let layout = editor.layout(10, 10);
        assert_eq!((layout.cursor_row, layout.cursor_col), (1, 0));
    }

    #[test]
    fn layout_filas_de_lineas_previas_desplazan_el_cursor() {
        let layout = with_text("uno dos\ntres cuatro").layout(5, 10);
        assert_eq!(layout.rows, vec!["uno", "dos", "tres", "cuatr", "o"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (4, 1));
    }

    #[test]
    fn layout_respeta_el_ancho_y_conserva_las_palabras() {
        let text = "uno dos tres cuatro cinco seis siete";
        let layout = with_text(text).layout(7, 20);
        assert!(layout.rows.iter().all(|r| unicode_width::UnicodeWidthStr::width(r.as_str()) <= 7));
        assert_eq!(layout.rows.join(" "), text);
    }

    #[test]
    fn layout_max_rows_muestra_las_ultimas_filas() {
        let layout = with_text("a\nb\nc\nd").layout(10, 2);
        assert_eq!(layout.rows, vec!["c", "d"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (1, 1));
    }

    #[test]
    fn layout_max_rows_incluye_siempre_la_fila_del_cursor() {
        let mut editor = with_text("a\nb\nc\nd");
        for _ in 0..3 {
            editor.up();
        }
        let layout = editor.layout(10, 2);
        assert_eq!(layout.rows, vec!["a", "b"]);
        assert_eq!(layout.cursor_row, 0);
        editor.down();
        editor.down();
        let layout = editor.layout(10, 2);
        assert_eq!(layout.rows, vec!["c", "d"]);
        assert_eq!(layout.cursor_row, 0);
        editor.up();
        editor.up();
        editor.up();
        editor.down();
        let layout = editor.layout(10, 2);
        assert_eq!(layout.rows, vec!["a", "b"]);
        assert_eq!(layout.cursor_row, 1);
    }

    #[test]
    fn layout_max_rows_cuenta_filas_envueltas() {
        let layout = with_text("abcdefghij").layout(4, 2);
        assert_eq!(layout.rows, vec!["efgh", "ij"]);
        assert_eq!((layout.cursor_row, layout.cursor_col), (1, 2));
    }

    #[test]
    fn tecla_caracter_inserta_con_y_sin_shift() {
        let mut editor = Editor::new();
        assert_eq!(editor.handle_key(press(KeyCode::Char('a'))), KeyOutcome::Handled);
        assert_eq!(
            editor.handle_key(press_mod(KeyCode::Char('B'), KeyModifiers::SHIFT)),
            KeyOutcome::Handled
        );
        assert_eq!(editor.handle_key(press(KeyCode::Char('😀'))), KeyOutcome::Handled);
        assert_eq!(editor.text(), "aB😀");
    }

    #[test]
    fn tecla_alt_caracter_se_ignora() {
        let mut editor = Editor::new();
        let outcome = editor.handle_key(press_mod(KeyCode::Char('x'), KeyModifiers::ALT));
        assert_eq!(outcome, KeyOutcome::Ignored);
        assert!(editor.is_empty());
    }

    #[test]
    fn tecla_enter_envia_y_vacio_no_envia() {
        let mut editor = with_text(" hola ");
        assert_eq!(
            editor.handle_key(press(KeyCode::Enter)),
            KeyOutcome::Submit("hola".to_string())
        );
        assert!(editor.is_empty());
        assert_eq!(editor.handle_key(press(KeyCode::Enter)), KeyOutcome::Handled);
    }

    #[test]
    fn tecla_shift_enter_y_alt_enter_insertan_salto() {
        let mut editor = with_text("ab");
        assert_eq!(
            editor.handle_key(press_mod(KeyCode::Enter, KeyModifiers::SHIFT)),
            KeyOutcome::Handled
        );
        editor.insert_char('c');
        assert_eq!(
            editor.handle_key(press_mod(KeyCode::Enter, KeyModifiers::ALT)),
            KeyOutcome::Handled
        );
        assert_eq!(editor.text(), "ab\nc\n");
    }

    #[test]
    fn tecla_backspace_y_delete() {
        let mut editor = with_text("abc");
        editor.left();
        assert_eq!(editor.handle_key(press(KeyCode::Backspace)), KeyOutcome::Handled);
        assert_eq!(editor.text(), "ac");
        assert_eq!(editor.handle_key(press(KeyCode::Delete)), KeyOutcome::Handled);
        assert_eq!(editor.text(), "a");
    }

    #[test]
    fn tecla_flechas_home_y_end() {
        let mut editor = with_text("ab\ncd");
        assert_eq!(editor.handle_key(press(KeyCode::Left)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (1, 1));
        assert_eq!(editor.handle_key(press(KeyCode::Up)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (0, 1));
        assert_eq!(editor.handle_key(press(KeyCode::Right)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (0, 2));
        assert_eq!(editor.handle_key(press(KeyCode::Down)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (1, 2));
        assert_eq!(editor.handle_key(press(KeyCode::Home)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (1, 0));
        assert_eq!(editor.handle_key(press(KeyCode::End)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (1, 2));
    }

    #[test]
    fn tecla_flechas_navegan_el_historial() {
        let mut editor = Editor::new();
        submit_all(&mut editor, &["uno"]);
        assert_eq!(editor.handle_key(press(KeyCode::Up)), KeyOutcome::Handled);
        assert_eq!(editor.text(), "uno");
        assert_eq!(editor.handle_key(press(KeyCode::Down)), KeyOutcome::Handled);
        assert!(editor.is_empty());
    }

    #[test]
    fn tecla_ctrl_a_y_ctrl_e() {
        let mut editor = with_text("hola");
        let ctrl = KeyModifiers::CONTROL;
        assert_eq!(editor.handle_key(press_mod(KeyCode::Char('a'), ctrl)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (0, 0));
        assert_eq!(editor.handle_key(press_mod(KeyCode::Char('e'), ctrl)), KeyOutcome::Handled);
        assert_eq!(editor.cursor(), (0, 4));
        assert_eq!(editor.text(), "hola");
    }

    #[test]
    fn tecla_ctrl_j_hace_salto_de_linea_sin_enviar() {
        let mut editor = with_text("hola");
        let outcome = editor.handle_key(press_mod(KeyCode::Char('j'), KeyModifiers::CONTROL));
        assert_eq!(outcome, KeyOutcome::Handled);
        editor.insert_str("mundo");
        assert_eq!(editor.text(), "hola\nmundo");
    }

    #[test]
    fn tecla_ctrl_u_borra_solo_la_linea_actual() {
        let mut editor = with_text("uno\ndos\ntres");
        editor.up();
        let outcome = editor.handle_key(press_mod(KeyCode::Char('u'), KeyModifiers::CONTROL));
        assert_eq!(outcome, KeyOutcome::Handled);
        assert_eq!(editor.text(), "uno\n\ntres");
        assert_eq!(editor.cursor(), (1, 0));
        let mut solo = with_text("unica");
        solo.handle_key(press_mod(KeyCode::Char('u'), KeyModifiers::CONTROL));
        assert!(solo.is_empty());
    }

    #[test]
    fn tecla_ctrl_c_y_otras_combinaciones_se_ignoran() {
        let mut editor = with_text("x");
        let ctrl = KeyModifiers::CONTROL;
        for code in [KeyCode::Char('c'), KeyCode::Char('k'), KeyCode::Enter, KeyCode::Left, KeyCode::Backspace] {
            assert_eq!(editor.handle_key(press_mod(code, ctrl)), KeyOutcome::Ignored);
        }
        assert_eq!(editor.text(), "x");
        assert_eq!(editor.cursor(), (0, 1));
    }

    #[test]
    fn tecla_no_editables_se_ignoran() {
        let mut editor = Editor::new();
        for code in [KeyCode::Esc, KeyCode::Tab, KeyCode::PageUp, KeyCode::F(1)] {
            assert_eq!(editor.handle_key(press(code)), KeyOutcome::Ignored);
        }
        assert!(editor.is_empty());
    }

    #[test]
    fn tecla_solo_se_atienden_eventos_press() {
        let mut editor = Editor::new();
        for kind in [KeyEventKind::Release, KeyEventKind::Repeat] {
            let event = KeyEvent::new_with_kind(KeyCode::Char('a'), KeyModifiers::NONE, kind);
            assert_eq!(editor.handle_key(event), KeyOutcome::Ignored);
        }
        assert!(editor.is_empty());
    }
}
