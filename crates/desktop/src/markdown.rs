//! Bloques de conversación con Markdown inline y código literal.
use crate::ChatRow;
use agent_team_core::model::ChatItem;
use agent_team_protocol::SessionSnapshot;
use std::{cell::RefCell, collections::BTreeMap};
use unicode_width::UnicodeWidthStr;

#[derive(Default)]
struct Cache { session: String, entries: BTreeMap<u64, (ChatItem, Vec<ChatRow>)> }
thread_local! { static CACHE: RefCell<Cache> = RefCell::default(); }

/// Reutiliza los bloques de mensajes inmutables durante el streaming de la respuesta actual.
pub fn conversation(snapshot: &SessionSnapshot) -> Vec<ChatRow> {
    CACHE.with_borrow_mut(|cache| {
        if cache.session != snapshot.summary.id.0 {
            cache.entries.clear();
            cache.session.clone_from(&snapshot.summary.id.0);
        }
        let mut result = Vec::new();
        for entry in &snapshot.history.entries {
            let previous = cache.entries.entry(entry.sequence).or_insert_with(|| (entry.item.clone(), Vec::new()));
            if previous.0 != entry.item || previous.1.is_empty() {
                let (role, body) = match &entry.item {
                    ChatItem::User(text) => ("Tú", text.clone()),
                    ChatItem::Assistant(text) => ("Agente", text.clone()),
                    ChatItem::Note(text) => ("Estado", text.clone()),
                    ChatItem::Error(text) => ("Error", text.clone()),
                    ChatItem::Tool { name, label, detail, status, .. } => ("Herramienta", format!("{name} · {status:?}\n{label}\n{detail}")),
                };
                *previous = (entry.item.clone(), rows(role, &body));
            }
            result.extend(previous.1.iter().cloned());
        }
        while cache.entries.len() > 10_000 { cache.entries.pop_first(); }
        if !snapshot.streaming.is_empty() { result.extend(rows("Agente · escribiendo", &snapshot.streaming)); }
        result
    })
}

/// Texto fiel para selección continua entre mensajes, independiente de la presentación Markdown.
pub fn plain(snapshot: &SessionSnapshot) -> String {
    let mut text = snapshot.history.entries.iter().map(|entry| {
        let (role, body) = match &entry.item {
            ChatItem::User(text) => ("Tú", text.clone()),
            ChatItem::Assistant(text) => ("Agente", text.clone()),
            ChatItem::Note(text) => ("Estado", text.clone()),
            ChatItem::Error(text) => ("Error", text.clone()),
            ChatItem::Tool { name, label, detail, .. } => ("Herramienta", format!("{name}\n{label}\n{detail}")),
        };
        format!("{role}\n{body}")
    }).collect::<Vec<_>>().join("\n\n");
    if !snapshot.streaming.is_empty() { text.push_str("\n\nAgente · escribiendo\n"); text.push_str(&snapshot.streaming); }
    text
}

/// Separa bloques antes de usar el subconjunto Markdown público de Slint.
/// Los bloques no compatibles conservan su texto; los enlaces pasan por el validador del escritorio.
pub fn rows(role: &str, text: &str) -> Vec<ChatRow> {
    let mut result = Vec::new();
    let mut paragraph = String::new();
    let mut fence = None;
    let mut lines = text.lines().peekable();
    while let Some(line) = lines.next() {
        if fence.is_none() && line.contains('|')
            && lines.peek().is_some_and(|next| table_separator(next)) {
            push(&mut result, &mut paragraph, false, false);
            lines.next();
            let mut table = vec![cells(line)];
            while lines.peek().is_some_and(|next| !next.trim().is_empty() && next.contains('|')) {
                table.push(cells(lines.next().unwrap()));
            }
            result.push(row(&format_table(&table), true, false));
            continue;
        }
        let trimmed = line.trim_start();
        let marker = if trimmed.starts_with("```") { Some('`') } else if trimmed.starts_with("~~~") { Some('~') } else { None };
        if marker.is_some() && (fence.is_none() || marker == fence) {
            push(&mut result, &mut paragraph, fence.is_some(), false);
            fence = if fence.is_some() { None } else { marker };
            continue;
        }
        let heading = if fence.is_none() {
            let count = trimmed.chars().take_while(|c| *c == '#').count();
            (count > 0 && count <= 6 && trimmed.as_bytes().get(count) == Some(&b' ')).then_some(count)
        } else { None };
        if let Some(count) = heading {
            push(&mut result, &mut paragraph, false, false);
            paragraph.push_str(trimmed[count..].trim());
            push(&mut result, &mut paragraph, false, true);
        } else {
            paragraph.push_str(line);
            paragraph.push('\n');
            if line.is_empty() && fence.is_none() { push(&mut result, &mut paragraph, false, false); }
        }
    }
    push(&mut result, &mut paragraph, fence.is_some(), false);
    if result.is_empty() {
        paragraph.push_str(text);
        result.push(row(text, false, false));
    }
    if let Some(first) = result.first_mut() { first.role = role.into(); first.body = text.into(); }
    result
}

fn cells(line: &str) -> Vec<String> {
    let mut cells = Vec::new();
    let mut cell = String::new();
    let mut escaped = false;
    for character in line.trim().trim_matches('|').chars() {
        if escaped { cell.push(character); escaped = false; }
        else if character == '\\' { escaped = true; }
        else if character == '|' { cells.push(cell.trim().into()); cell.clear(); }
        else { cell.push(character); }
    }
    if escaped { cell.push('\\'); }
    cells.push(cell.trim().into());
    cells
}

fn table_separator(line: &str) -> bool {
    let cells = cells(line);
    cells.len() > 1 && cells.iter().all(|cell| {
        let marker = cell.trim_matches(':');
        marker.len() >= 3 && marker.bytes().all(|byte| byte == b'-')
    })
}

/// Alinea las columnas por ancho visual, preservando caracteres anchos y celdas vacías.
fn format_table(table: &[Vec<String>]) -> String {
    let columns = table.iter().map(Vec::len).max().unwrap_or(0);
    let widths = (0..columns).map(|column| table.iter()
        .filter_map(|row| row.get(column)).map(|cell| cell.width()).max().unwrap_or(0)).collect::<Vec<_>>();
    let mut rows = Vec::new();
    for (index, row) in table.iter().enumerate() {
        rows.push((0..columns).map(|column| {
            let cell = row.get(column).map(String::as_str).unwrap_or("");
            format!("{cell}{}", " ".repeat(widths[column].saturating_sub(cell.width())))
        }).collect::<Vec<_>>().join(" │ "));
        if index == 0 { rows.push(widths.iter().map(|width| "─".repeat(*width)).collect::<Vec<_>>().join("─┼─")); }
    }
    rows.join("\n")
}

fn push(rows: &mut Vec<ChatRow>, text: &mut String, code: bool, heading: bool) {
    if !text.trim().is_empty() { rows.push(row(text.trim_end(), code, heading)); }
    text.clear();
}
fn row(text: &str, code: bool, heading: bool) -> ChatRow {
    let rich = if code { slint::StyledText::from_plain_text(text) } else {
        slint::StyledText::from_markdown(text).unwrap_or_else(|_| slint::StyledText::from_plain_text(text))
    };
    ChatRow { role: "".into(), body: text.into(), rich, code, heading }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn code_preserves_headings_and_unicode() {
        let rows = rows("Agente", "# Título\n\n```rust\n# literal ñ\n```\n**fin**");
        assert_eq!(rows.len(), 3);
        assert!(rows[0].heading);
        assert!(rows[1].code);
        assert!(!rows[2].code);
        assert_eq!(rows[1].body.as_str(), "# literal ñ");
    }
    #[test]
    fn tables_align_unicode_and_keep_escaped_pipes() {
        let result = rows("Agente", "| Nombre | Valor |\n| :--- | ---: |\n| 界 | a\\|b |\n| ñ | 2 |");
        assert_eq!(result.len(), 1);
        assert!(result[0].code);
        assert!(format_table(&[cells("| 界 | a\\|b |"), cells("| largo | 2 |")]).contains("界    │ a|b"));
        assert!(!table_separator("| -- | --- |"));
    }
}
