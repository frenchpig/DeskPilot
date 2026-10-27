//! Formulario de `AskUserQuestion`: opciones únicas o múltiples más texto libre, como en el mod v1.0.

use serde_json::{Map, Value, json};

const OTHER_LABEL: &str = "✎ otra";

/// Una opción de una pregunta.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct AskOption {
    pub label: String,
    pub description: String,
}

/// Una pregunta con sus opciones.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct AskQuestion {
    pub id: String,
    pub secret: bool,
    pub question: String,
    pub header: String,
    pub multi: bool,
    pub options: Vec<AskOption>,
}

/// Fila navegable del formulario.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Row {
    Option { q: usize, o: usize },
    Other { q: usize },
    Send,
}

/// Formulario pendiente y su progreso.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct AskForm {
    pub request_id: String,
    pub questions: Vec<AskQuestion>,
    /// Etiquetas elegidas por pregunta.
    pub picks: Vec<Vec<String>>,
    /// Texto libre por pregunta.
    pub others: Vec<String>,
    /// Fila con el cursor.
    pub cursor: usize,
    /// Entrada original de la herramienta, que se devuelve junto con las respuestas.
    raw: Value,
}

fn text(v: &Value, key: &str) -> String {
    v.get(key).and_then(Value::as_str).unwrap_or_default().to_string()
}

impl AskForm {
    /// Construye el formulario desde la entrada de `AskUserQuestion`.
    ///
    /// @param request_id id de la `control_request` a responder.
    /// @param input entrada de la herramienta (`{questions: [...]}`).
    /// @returns `None` si no hay preguntas válidas (se debe denegar o tratar como permiso normal).
    pub fn from_input(request_id: &str, input: &Value) -> Option<AskForm> {
        let questions: Vec<AskQuestion> = input
            .get("questions")?
            .as_array()?
            .iter()
            .filter_map(|q| {
                let question = {
                    let qtext = text(q, "question");
                    if qtext.is_empty() { text(q, "prompt") } else { qtext }
                };
                if question.is_empty() {
                    return None;
                }
                let options = q.get("options").and_then(Value::as_array).map(|o| o.iter().map(|x| {
                    if let Some(label) = x.as_str() {
                        return AskOption { label: label.to_string(), description: String::new() };
                    }
                    AskOption { label: text(x, "label"), description: text(x, "description") }
                }).filter(|o| !o.label.is_empty()).collect()).unwrap_or_default();
                Some(AskQuestion { id: text(q, "id"), secret: q["isSecret"].as_bool().unwrap_or(false), question, header: text(q, "header"), multi: q.get("multiSelect").and_then(Value::as_bool).unwrap_or(false), options })
            })
            .collect();
        if questions.is_empty() {
            return None;
        }
        let n = questions.len();
        Some(AskForm { request_id: request_id.to_string(), questions, picks: vec![Vec::new(); n], others: vec![String::new(); n], cursor: 0, raw: input.clone() })
    }

    /// Filas navegables en orden: opciones y "otra" de cada pregunta, y al final ENVIAR.
    pub fn rows(&self) -> Vec<Row> {
        let mut rows = Vec::new();
        for (q, question) in self.questions.iter().enumerate() {
            rows.extend((0..question.options.len()).map(|o| Row::Option { q, o }));
            rows.push(Row::Other { q });
        }
        rows.push(Row::Send);
        rows
    }

    /// Fila bajo el cursor.
    pub fn current(&self) -> Row {
        let rows = self.rows();
        rows[self.cursor.min(rows.len() - 1)]
    }

    /// Mueve el cursor sin salirse de la lista.
    pub fn move_cursor(&mut self, delta: isize) {
        let last = self.rows().len() - 1;
        self.cursor = self.cursor.saturating_add_signed(delta).min(last);
    }

    /// Elige o alterna una opción: en selección simple reemplaza y borra el texto libre; en múltiple alterna.
    pub fn toggle(&mut self, q: usize, o: usize) {
        let Some(label) = self.questions.get(q).and_then(|x| x.options.get(o)).map(|x| x.label.clone()) else { return };
        if self.questions[q].multi {
            match self.picks[q].iter().position(|p| *p == label) {
                Some(i) => {
                    self.picks[q].remove(i);
                }
                None => self.picks[q].push(label),
            }
        } else {
            self.picks[q] = vec![label];
            self.others[q].clear();
        }
    }

    /// Escribe en el texto libre de una pregunta; en selección simple quita la opción elegida.
    pub fn type_other(&mut self, q: usize, c: char) {
        let Some(other) = self.others.get_mut(q) else { return };
        other.push(c);
        if !self.questions[q].multi {
            self.picks[q].clear();
        }
    }

    /// Borra el último carácter del texto libre.
    pub fn backspace_other(&mut self, q: usize) {
        if let Some(other) = self.others.get_mut(q) {
            other.pop();
        }
    }

    /// Todas las preguntas tienen una opción o texto.
    pub fn is_complete(&self) -> bool {
        (0..self.questions.len()).all(|q| !self.picks[q].is_empty() || !self.others[q].trim().is_empty())
    }

    /// Respuesta de cada pregunta: etiquetas y texto libre unidos con coma.
    pub fn answers(&self) -> Map<String, Value> {
        let mut out = Map::new();
        for (q, question) in self.questions.iter().enumerate() {
            let mut parts = self.picks[q].clone();
            if !self.others[q].trim().is_empty() {
                parts.push(self.others[q].trim().to_string());
            }
            let key = if question.id.is_empty() { &question.question } else { &question.id };
            out.insert(key.clone(), Value::String(parts.join(", ")));
        }
        out
    }

    /// Entrada actualizada que se devuelve a Claude: la original más `answers`.
    pub fn updated_input(&self) -> Value {
        let mut input = self.raw.clone();
        if let Some(obj) = input.as_object_mut() {
            obj.insert("answers".to_string(), Value::Object(self.answers()));
        }
        input
    }

    /// Etiqueta de la fila "otra".
    pub fn other_label() -> &'static str {
        OTHER_LABEL
    }
}

/// Respuesta de control cuando el usuario cierra la pregunta sin responder.
pub fn cancelled_response() -> Value {
    json!({ "behavior": "deny", "message": "El usuario cerró la pregunta sin responder" })
}

/// Texto de usuario para reanudar Cursor tras responder `AskQuestion` en el stream.
pub fn cursor_follow_up_text(response: &Value) -> std::io::Result<String> {
    if response.get("behavior").and_then(Value::as_str) == Some("deny") {
        return Ok("Cancelé las preguntas pendientes.".into());
    }
    let updated = response.get("updatedInput").unwrap_or(response);
    let answers = updated.get("answers").and_then(Value::as_object);
    let Some(answers) = answers else {
        return Ok("Continúa con el plan.".into());
    };
    if answers.is_empty() {
        return Ok("Continúa con el plan.".into());
    }
    let mut lines = vec!["Mis respuestas:".to_string()];
    for (key, val) in answers {
        let text = match val {
            Value::String(s) => s.clone(),
            _ => val.to_string(),
        };
        lines.push(format!("- {key}: {text}"));
    }
    Ok(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form() -> AskForm {
        let input = json!({"questions": [
            {"question": "¿Color?", "header": "Color", "multiSelect": false, "options": [{"label": "Rojo", "description": "r"}, {"label": "Azul"}]},
            {"question": "¿Extras?", "header": "Extras", "multiSelect": true, "options": [{"label": "A"}, {"label": "B"}]}
        ]});
        AskForm::from_input("req", &input).expect("form")
    }

    #[test]
    fn rechaza_entradas_sin_preguntas() {
        assert!(AskForm::from_input("r", &json!({})).is_none());
        assert!(AskForm::from_input("r", &json!({"questions": []})).is_none());
        assert!(AskForm::from_input("r", &json!({"questions": [{"options": []}]})).is_none());
    }

    #[test]
    fn acepta_prompt_como_question_y_opciones_texto() {
        let f = AskForm::from_input(
            "r",
            &json!({"questions": [{"id": "c", "prompt": "¿Color?", "options": ["Claro", {"label": "Oscuro"}]}]}),
        )
        .expect("form");
        assert_eq!(f.questions[0].question, "¿Color?");
        assert_eq!(f.questions[0].options.len(), 2);
    }

    #[test]
    fn filas_en_orden_con_otra_y_enviar() {
        let f = form();
        let rows = f.rows();
        assert_eq!(rows.len(), 2 + 1 + 2 + 1 + 1);
        assert_eq!(rows[0], Row::Option { q: 0, o: 0 });
        assert_eq!(rows[2], Row::Other { q: 0 });
        assert_eq!(*rows.last().expect("fila"), Row::Send);
    }

    #[test]
    fn seleccion_simple_reemplaza_y_texto_deselecciona() {
        let mut f = form();
        f.toggle(0, 0);
        f.toggle(0, 1);
        assert_eq!(f.picks[0], vec!["Azul"]);
        f.type_other(0, 'x');
        assert!(f.picks[0].is_empty());
        f.toggle(0, 0);
        assert!(f.others[0].is_empty(), "elegir borra el texto");
    }

    #[test]
    fn seleccion_multiple_suma_texto_y_opciones() {
        let mut f = form();
        f.toggle(1, 0);
        f.toggle(1, 1);
        f.toggle(1, 0);
        for c in "otro".chars() {
            f.type_other(1, c);
        }
        assert_eq!(f.picks[1], vec!["B"]);
        f.toggle(0, 0);
        assert!(f.is_complete());
        let answers = f.answers();
        assert_eq!(answers["¿Color?"], "Rojo");
        assert_eq!(answers["¿Extras?"], "B, otro");
        f.backspace_other(1);
        assert_eq!(f.answers()["¿Extras?"], "B, otr");
    }

    #[test]
    fn incompleto_hasta_responder_todo_y_cursor_acotado() {
        let mut f = form();
        assert!(!f.is_complete());
        f.toggle(0, 0);
        assert!(!f.is_complete());
        f.move_cursor(100);
        assert_eq!(f.current(), Row::Send);
        f.move_cursor(-100);
        assert_eq!(f.cursor, 0);
    }

    #[test]
    fn la_entrada_actualizada_conserva_las_preguntas() {
        let mut f = form();
        f.toggle(0, 1);
        f.toggle(1, 0);
        let input = f.updated_input();
        assert!(input["questions"].is_array());
        assert_eq!(input["answers"]["¿Color?"], "Azul");
        assert_eq!(cancelled_response()["behavior"], "deny");
    }
}
