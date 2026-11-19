//! Detalle de una herramienta (entrada y salida acotadas) que el chat pide solo al expandir la fila.
//!
//! El estado de la sesión lo guarda aparte del chat (nunca viaja en las vistas ni en los snapshots) y
//! deja en una bandeja los detalles recién cerrados para que el servicio los persista una sola vez.

use std::collections::{HashMap, VecDeque};

use serde_json::Value;

use crate::event::ToolUse;
use crate::model::MAX_CHAT;

/// Tope de la entrada que se guarda (JSON con sangría).
pub const INPUT_MAX: usize = 4 * 1024;
/// Tope de la salida que se guarda (cabeza y cola).
pub const OUTPUT_MAX: usize = 8 * 1024;
/// Tope de cada campo de texto en herramientas de edición: la UI ya muestra su diff.
const EDIT_FIELD_MAX: usize = 2 * 1024;
/// Herramientas cuyo contenido (`content`, `old_string`, `new_string`…) no se guarda entero.
const EDIT_TOOLS: [&str; 4] = ["Edit", "MultiEdit", "Write", "NotebookEdit"];
/// Espacio que se reserva para la línea «… N líneas omitidas …».
const MARKER_RESERVE: usize = 48;

/// Entrada y salida de una herramienta ya cerrada.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct ToolDetail {
    pub id: String,
    pub name: String,
    /// JSON del `input` con sangría, recortado a `INPUT_MAX`.
    pub input: String,
    /// Salida (también si fue bien), cabeza y cola hasta `OUTPUT_MAX`.
    pub output: String,
    /// Tamaño original de la entrada y de la salida, en bytes.
    pub input_bytes: u64,
    pub output_bytes: u64,
    /// Se recortó la entrada o la salida.
    pub truncated: bool,
}

/// Herramienta abierta: su entrada ya está acotada, a la espera del resultado.
#[derive(Debug)]
struct OpenTool {
    name: String,
    input: String,
    input_bytes: u64,
    truncated: bool,
}

/// Detalles de la sesión: herramientas abiertas, cerradas recientes y la bandeja de pendientes de persistir.
#[derive(Debug, Default)]
pub struct ToolDetails {
    open: HashMap<String, OpenTool>,
    open_order: VecDeque<String>,
    closed: HashMap<String, ToolDetail>,
    closed_order: VecDeque<String>,
    outbox: Vec<ToolDetail>,
}

impl ToolDetails {
    /// Registra la entrada acotada de una herramienta que empieza.
    ///
    /// @param tool la herramienta tal como la pidió el modelo.
    pub fn open(&mut self, tool: &ToolUse) {
        let (input, input_bytes, truncated) = render_input(&tool.name, &tool.input);
        if self.open.insert(tool.id.clone(), OpenTool { name: tool.name.clone(), input, input_bytes, truncated }).is_none() {
            self.open_order.push_back(tool.id.clone());
        }
        while self.open_order.len() > MAX_CHAT {
            if let Some(old) = self.open_order.pop_front() {
                self.open.remove(&old);
            }
        }
    }

    /// Cierra la herramienta `id` con su salida y deja el detalle en RAM y en la bandeja.
    ///
    /// @param id identificador de la herramienta.
    /// @param output salida completa tal como llegó.
    /// @returns `false` si no se vio su inicio (no hay entrada que guardar).
    pub fn close(&mut self, id: &str, output: &str) -> bool {
        let Some(open) = self.open.remove(id) else { return false };
        let (shown, cut) = head_tail(output, OUTPUT_MAX);
        let detail = ToolDetail {
            id: id.to_string(),
            name: open.name,
            input: open.input,
            output: shown,
            input_bytes: open.input_bytes,
            output_bytes: output.len() as u64,
            truncated: open.truncated || cut,
        };
        if self.closed.insert(id.to_string(), detail.clone()).is_none() {
            self.closed_order.push_back(id.to_string());
        }
        while self.closed_order.len() > MAX_CHAT {
            if let Some(old) = self.closed_order.pop_front() {
                self.closed.remove(&old);
            }
        }
        self.outbox.push(detail);
        if self.outbox.len() > MAX_CHAT {
            self.outbox.remove(0);
        }
        true
    }

    /// Detalle en RAM de una herramienta cerrada.
    pub fn get(&self, id: &str) -> Option<&ToolDetail> {
        self.closed.get(id)
    }

    /// Detalle provisional de una herramienta que sigue corriendo: su entrada y aún sin salida.
    pub fn get_running(&self, id: &str) -> Option<ToolDetail> {
        self.open.get(id).map(|open| ToolDetail {
            id: id.to_string(),
            name: open.name.clone(),
            input: open.input.clone(),
            output: String::new(),
            input_bytes: open.input_bytes,
            output_bytes: 0,
            truncated: open.truncated,
        })
    }

    /// Entrega los detalles cerrados desde la última llamada, para escribirlos a disco.
    pub fn take_outbox(&mut self) -> Vec<ToolDetail> {
        std::mem::take(&mut self.outbox)
    }
}

/// Entrada de una herramienta como texto: JSON con sangría y tope, sin los contenidos enteros de las ediciones.
///
/// @returns el texto, el tamaño original (JSON compacto) y si se recortó algo.
pub fn render_input(name: &str, input: &Value) -> (String, u64, bool) {
    if input.is_null() {
        return (String::new(), 0, false);
    }
    let bytes = serde_json::to_string(input).map_or(0, |s| s.len()) as u64;
    let field_max = if EDIT_TOOLS.contains(&name) { EDIT_FIELD_MAX } else { INPUT_MAX };
    let mut clipped = false;
    let value = clip_fields(input, field_max, &mut clipped);
    let pretty = serde_json::to_string_pretty(&value).unwrap_or_default();
    if pretty.len() > INPUT_MAX {
        return (format!("{}\n…", &pretty[..floor_boundary(&pretty, INPUT_MAX)]), bytes, true);
    }
    (pretty, bytes, clipped)
}

/// Copia de `value` con cada texto recortado a `max` bytes (marcado con «…»).
fn clip_fields(value: &Value, max: usize, clipped: &mut bool) -> Value {
    match value {
        Value::String(s) if s.len() > max => {
            *clipped = true;
            Value::String(format!("{}…", &s[..floor_boundary(s, max)]))
        }
        Value::Array(items) => Value::Array(items.iter().map(|v| clip_fields(v, max, clipped)).collect()),
        Value::Object(map) => Value::Object(map.iter().map(|(k, v)| (k.clone(), clip_fields(v, max, clipped))).collect()),
        other => other.clone(),
    }
}

/// Cabeza y cola de un texto largo, con una línea `… N líneas omitidas …` en medio.
///
/// No recoge las líneas en memoria: recorre el texto y corta por bytes en límite de carácter.
///
/// @param max tope aproximado en bytes del resultado.
/// @returns el texto (igual si cabe) y si se recortó.
pub fn head_tail(text: &str, max: usize) -> (String, bool) {
    let text = text.trim_end();
    if text.len() <= max {
        return (text.to_string(), false);
    }
    let budget = max.saturating_sub(MARKER_RESERVE) / 2;
    let head = head_lines(text, budget);
    let tail = tail_lines(text, budget);
    let omitted = text.lines().count().saturating_sub(head.lines().count() + tail.lines().count());
    let marker = if omitted > 0 {
        format!("… {omitted} líneas omitidas …")
    } else {
        format!("… {} bytes omitidos …", text.len() - head.len() - tail.len())
    };
    (format!("{head}\n{marker}\n{tail}"), true)
}

/// Líneas completas del principio que caben en `budget` bytes (o el prefijo si es una sola línea).
fn head_lines(text: &str, budget: usize) -> &str {
    let cut = &text[..floor_boundary(text, budget)];
    cut.rfind('\n').map_or(cut, |nl| &cut[..nl])
}

/// Líneas completas del final que caben en `budget` bytes (o el sufijo si es una sola línea).
fn tail_lines(text: &str, budget: usize) -> &str {
    let cut = &text[ceil_boundary(text, text.len().saturating_sub(budget))..];
    cut.find('\n').map_or(cut, |nl| &cut[nl + 1..])
}

/// Conserva el final de un texto: si pasa de `max` bytes descarta el principio y lo marca con «…».
pub fn keep_end(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    format!("…{}", &text[ceil_boundary(text, text.len() - max)..])
}

/// Mayor índice `<= index` que cae en el límite de un carácter.
fn floor_boundary(text: &str, index: usize) -> usize {
    text.floor_char_boundary(index)
}

/// Menor índice `>= index` que cae en el límite de un carácter.
fn ceil_boundary(text: &str, index: usize) -> usize {
    text.ceil_char_boundary(index)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn tool(id: &str, name: &str, input: Value) -> ToolUse {
        ToolUse { id: id.into(), name: name.into(), input }
    }

    #[test]
    fn una_herramienta_en_curso_da_su_entrada_sin_salida() {
        let mut details = ToolDetails::default();
        details.open(&tool("t1", "Bash", json!({"command": "ls"})));
        let running = details.get_running("t1").expect("en curso");
        assert!(running.input.contains("ls") && running.output.is_empty());
        details.close("t1", "a\nb");
        assert!(details.get_running("t1").is_none() && details.get("t1").is_some());
    }

    #[test]
    fn un_texto_corto_no_se_recorta() {
        assert_eq!(head_tail("uno\ndos\n", 100), ("uno\ndos".to_string(), false));
    }

    #[test]
    fn un_texto_largo_conserva_cabeza_y_cola_con_el_aviso() {
        let text: String = (0..2000).map(|i| format!("línea {i}\n")).collect();
        let (shown, cut) = head_tail(&text, OUTPUT_MAX);
        assert!(cut && shown.len() <= OUTPUT_MAX, "{}", shown.len());
        assert!(shown.starts_with("línea 0\n") && shown.ends_with("línea 1999"));
        assert!(shown.contains(" líneas omitidas …"), "{shown}");
    }

    #[test]
    fn una_sola_linea_enorme_se_corta_por_bytes_en_limite_de_caracter() {
        let text = "ñ".repeat(20_000);
        let (shown, cut) = head_tail(&text, OUTPUT_MAX);
        assert!(cut && shown.contains("bytes omitidos") && shown.len() <= OUTPUT_MAX);
    }

    #[test]
    fn keep_end_descarta_el_principio() {
        assert_eq!(keep_end("abcdef", 3), "…def");
        assert_eq!(keep_end("abc", 3), "abc");
    }

    #[test]
    fn la_entrada_de_una_edicion_no_guarda_el_contenido_entero() {
        let input = json!({ "file_path": "/a.rs", "content": "x".repeat(10_000) });
        let (text, bytes, clipped) = render_input("Write", &input);
        assert!(clipped && bytes > 10_000 && text.len() < 2_300, "{}", text.len());
        assert!(text.contains("/a.rs"));
    }

    #[test]
    fn la_entrada_se_acota_a_4_kib_y_marca_el_recorte() {
        let input = json!({ "items": (0..2000).map(|i| format!("valor {i}")).collect::<Vec<_>>() });
        let (text, _, clipped) = render_input("Otra", &input);
        assert!(clipped && text.len() <= INPUT_MAX + 4 && text.ends_with('…'));
    }

    #[test]
    fn cerrar_guarda_el_detalle_tambien_si_fue_bien_y_lo_deja_en_la_bandeja() {
        let mut d = ToolDetails::default();
        d.open(&tool("t1", "Bash", json!({ "command": "ls" })));
        assert!(d.close("t1", "a\nb"));
        let got = d.get("t1").expect("detalle");
        assert_eq!((got.name.as_str(), got.output.as_str(), got.truncated), ("Bash", "a\nb", false));
        assert!(got.input.contains("\"command\": \"ls\""));
        assert_eq!(d.take_outbox().len(), 1);
        assert!(d.take_outbox().is_empty(), "se entrega una sola vez");
        assert!(!d.close("desconocida", "x"));
    }

    #[test]
    fn la_memoria_conserva_solo_las_ultimas_max_chat() {
        let mut d = ToolDetails::default();
        for i in 0..MAX_CHAT + 20 {
            d.open(&tool(&format!("t{i}"), "Bash", json!({})));
            d.close(&format!("t{i}"), "ok");
        }
        assert!(d.get("t0").is_none() && d.get(&format!("t{}", MAX_CHAT + 19)).is_some());
        assert_eq!(d.closed.len(), MAX_CHAT);
    }
}
