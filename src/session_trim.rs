//! Topes de lo que `sessions.json` guarda de cada sesión y archivo de lo recortado.
//!
//! La actividad de subagentes y las rondas pasadas del swarm crecían hasta decenas de MB entre todas
//! las sesiones y cada guardado los reescribía. Al abrir el almacén se aplican los topes vigentes a
//! lo ya guardado y lo recortado se anexa a `trimmed-<sesión>.jsonl`, de modo que nada se pierde.

use serde_json::{Value, json};
use std::collections::HashSet;
use std::io::Write;
use agent_team_platform::fsx::PrivateOpen;
use std::path::Path;

/// Eventos de actividad de subagentes que se conservan por sesión en total.
pub const MAX_ACTIVITY_EVENTS: usize = 256;
/// Eventos que se conservan por subagente.
pub const MAX_ACTIVITY_PER_CHILD: usize = 100;
/// Subagentes con actividad que se conservan por sesión.
pub const MAX_ACTIVITY_CHILDREN: usize = 64;
/// Caracteres que se guardan del texto de un evento de actividad.
pub const MAX_ACTIVITY_TEXT_CHARS: usize = 2000;
/// Rondas pasadas del swarm que se guardan por sesión.
pub const MAX_PAST_ROUNDS: usize = 20;

/// Lo que un recorte sacó de los paneles de una sesión.
#[derive(Debug, Default, PartialEq)]
pub struct Trimmed {
    /// Rondas pasadas descartadas, de la más antigua a la más reciente.
    pub rounds: Vec<Value>,
    /// Eventos de actividad descartados o acortados, con el subagente al que pertenecían.
    pub activity: Vec<(String, Value)>,
    /// Vista guardada de la sesión que el modo seguro descartó, sin la conversación (esa vive en su archivo).
    pub view: Option<Value>,
}

impl Trimmed {
    /// No se recortó nada.
    pub fn is_empty(&self) -> bool {
        self.rounds.is_empty() && self.activity.is_empty() && self.view.is_none()
    }
}

/// Aplica los topes a `panels.past_rounds` y `panels.agent_activity` y devuelve lo retirado.
///
/// @param panels paneles persistidos de una sesión; se modifican en sitio.
/// @returns lo recortado (vacío si los paneles ya cumplían los topes).
pub fn trim_panels(panels: &mut Value) -> Trimmed {
    let mut trimmed = Trimmed::default();
    if let Some(rounds) = panels.get_mut("past_rounds").and_then(Value::as_array_mut)
        && rounds.len() > MAX_PAST_ROUNDS {
        let excess = rounds.len() - MAX_PAST_ROUNDS;
        trimmed.rounds = rounds.drain(..excess).collect();
    }
    if let Some(activity) = panels.get_mut("agent_activity").and_then(Value::as_object_mut) {
        let before = activity.values().filter_map(Value::as_array).map(Vec::len).sum::<usize>();
        trim_activity(activity, &mut trimmed);
        let after = activity.values().filter_map(Value::as_array).map(Vec::len).sum::<usize>();
        if before != after && panels.get("agent_activity_total").is_some() {
            panels["agent_activity_total"] = json!(after);
        }
    }
    trimmed
}

/// Retira por completo las rondas pasadas y la actividad de subagentes (modo seguro del servicio).
///
/// @param panels paneles persistidos de una sesión; se modifican en sitio.
/// @returns todo lo retirado, para archivarlo.
pub fn strip_heavy(panels: &mut Value) -> Trimmed {
    let mut trimmed = Trimmed::default();
    if let Some(Value::Array(rounds)) = panels.get_mut("past_rounds").map(Value::take) {
        trimmed.rounds = rounds;
        panels["past_rounds"] = json!([]);
    }
    if let Some(Value::Object(activity)) = panels.get_mut("agent_activity").map(Value::take) {
        for (child, events) in activity {
            if let Value::Array(events) = events {
                trimmed.activity.extend(events.into_iter().map(|event| (child.clone(), event)));
            }
        }
        panels["agent_activity"] = json!({});
        panels["agent_activity_total"] = json!(0);
    }
    trimmed
}

/// Instante de un evento de actividad, 0 si falta.
fn at(event: &Value) -> u64 {
    event["at"].as_u64().unwrap_or(0)
}

/// Aplica texto, tope por hijo, tope de hijos y tope global a un mapa de actividad.
fn trim_activity(activity: &mut serde_json::Map<String, Value>, trimmed: &mut Trimmed) {
    for (child, events) in activity.iter_mut() {
        let Some(events) = events.as_array_mut() else { continue };
        for event in events.iter_mut() {
            let long = event["text"].as_str().is_some_and(|text| text.chars().count() > MAX_ACTIVITY_TEXT_CHARS);
            if long {
                trimmed.activity.push((child.clone(), event.clone()));
                let short: String = event["text"].as_str().unwrap_or("").chars().take(MAX_ACTIVITY_TEXT_CHARS).collect();
                event["text"] = json!(short);
                event["truncated"] = json!(true);
            }
        }
        if events.len() > MAX_ACTIVITY_PER_CHILD {
            let excess = events.len() - MAX_ACTIVITY_PER_CHILD;
            trimmed.activity.extend(events.drain(..excess).map(|event| (child.clone(), event)));
        }
    }
    while activity.len() > MAX_ACTIVITY_CHILDREN {
        let oldest = activity.iter().min_by_key(|(_, events)| events.as_array().and_then(|events| events.last()).map_or(0, at)).map(|(child, _)| child.clone());
        let Some(child) = oldest else { break };
        if let Some(Value::Array(events)) = activity.remove(&child) {
            trimmed.activity.extend(events.into_iter().map(|event| (child.clone(), event)));
        }
    }
    trim_total(activity, trimmed);
    activity.retain(|_, events| events.as_array().is_none_or(|events| !events.is_empty()));
}

/// Descarta los eventos más antiguos hasta cumplir `MAX_ACTIVITY_EVENTS` en total.
fn trim_total(activity: &mut serde_json::Map<String, Value>, trimmed: &mut Trimmed) {
    let mut all: Vec<(u64, String)> = activity.values().filter_map(Value::as_array).flatten()
        .map(|event| (at(event), event["id"].as_str().unwrap_or("").to_owned())).collect();
    if all.len() <= MAX_ACTIVITY_EVENTS { return; }
    all.sort();
    let doomed: HashSet<String> = all.into_iter().take(activity_excess(activity)).map(|(_, id)| id).collect();
    for (child, events) in activity.iter_mut() {
        let Some(events) = events.as_array_mut() else { continue };
        let (gone, kept): (Vec<Value>, Vec<Value>) = events.drain(..).partition(|event| event["id"].as_str().is_some_and(|id| doomed.contains(id)));
        *events = kept;
        trimmed.activity.extend(gone.into_iter().map(|event| (child.clone(), event)));
    }
}

/// Eventos que sobran sobre `MAX_ACTIVITY_EVENTS`.
fn activity_excess(activity: &serde_json::Map<String, Value>) -> usize {
    activity.values().filter_map(Value::as_array).map(Vec::len).sum::<usize>().saturating_sub(MAX_ACTIVITY_EVENTS)
}

/// Anexa lo recortado a `trimmed-<sesión>.jsonl` (una línea por elemento) y lo sincroniza a disco.
///
/// @param directory carpeta de datos del servicio.
/// @param id identificador de la sesión (solo `[A-Za-z0-9_-]`).
/// @param trimmed lo retirado por `trim_panels`.
/// @throws `Err` si el id no es válido o falla la escritura.
pub fn archive(directory: &Path, id: &str, trimmed: &Trimmed) -> Result<(), String> {
    if trimmed.is_empty() { return Ok(()); }
    if id.is_empty() || !id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_') {
        return Err("identificador de archivo inválido".into());
    }
    let mut lines = String::new();
    let now = crate::store::now_secs();
    for round in &trimmed.rounds {
        lines.push_str(&json!({"archived_at":now,"kind":"past_round","round":round}).to_string());
        lines.push('\n');
    }
    for (child, event) in &trimmed.activity {
        lines.push_str(&json!({"archived_at":now,"kind":"agent_activity","child":child,"event":event}).to_string());
        lines.push('\n');
    }
    if let Some(view) = &trimmed.view {
        lines.push_str(&json!({"archived_at":now,"kind":"view","view":view}).to_string());
        lines.push('\n');
    }
    let mut file = std::fs::OpenOptions::new().create(true).append(true).private()
        .open(directory.join(format!("trimmed-{id}.jsonl"))).map_err(|e| e.to_string())?;
    file.write_all(lines.as_bytes()).and_then(|()| file.sync_all()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn event(id: usize, at: u64, text: &str) -> Value {
        json!({"id":id.to_string(),"kind":"message","text":text,"at":at,"truncated":false})
    }

    #[test]
    fn rounds_over_the_cap_are_cut_oldest_first() {
        let mut panels = json!({"past_rounds":(0..MAX_PAST_ROUNDS + 3).map(|n| json!([n])).collect::<Vec<_>>()});
        let trimmed = trim_panels(&mut panels);
        assert_eq!(panels["past_rounds"].as_array().unwrap().len(), MAX_PAST_ROUNDS);
        assert_eq!(panels["past_rounds"][0], json!([3]));
        assert_eq!(trimmed.rounds, vec![json!([0]), json!([1]), json!([2])]);
    }

    #[test]
    fn activity_obeys_child_total_and_text_caps_without_losing_events() {
        let long = "x".repeat(MAX_ACTIVITY_TEXT_CHARS + 50);
        let mut seq = 0;
        let mut activity = serde_json::Map::new();
        for child in 0..4 {
            let events: Vec<Value> = (0..MAX_ACTIVITY_PER_CHILD + 20).map(|_| { seq += 1; event(seq, seq as u64, if seq == 1 { &long } else { "ok" }) }).collect();
            activity.insert(format!("c{child}"), json!(events));
        }
        let mut panels = json!({"agent_activity":activity,"agent_activity_total":999});
        let original = 4 * (MAX_ACTIVITY_PER_CHILD + 20);
        let trimmed = trim_panels(&mut panels);
        let kept: usize = panels["agent_activity"].as_object().unwrap().values().map(|v| v.as_array().unwrap().len()).sum();
        assert_eq!(kept, MAX_ACTIVITY_EVENTS);
        assert_eq!(panels["agent_activity_total"], kept);
        assert!(trimmed.activity.len() >= original - kept, "todo lo retirado queda en el archivo");
        let first = panels["agent_activity"]["c0"].as_array().and_then(|e| e.first()).cloned();
        assert!(first.is_none_or(|e| e["text"].as_str().unwrap().chars().count() <= MAX_ACTIVITY_TEXT_CHARS));
    }

    #[test]
    fn long_text_is_shortened_and_the_original_archived() {
        let long = "y".repeat(MAX_ACTIVITY_TEXT_CHARS * 2);
        let mut panels = json!({"agent_activity":{"a":[event(1, 1, &long)]}});
        let trimmed = trim_panels(&mut panels);
        assert_eq!(panels["agent_activity"]["a"][0]["text"].as_str().unwrap().len(), MAX_ACTIVITY_TEXT_CHARS);
        assert_eq!(panels["agent_activity"]["a"][0]["truncated"], true);
        assert_eq!(trimmed.activity[0].1["text"].as_str().unwrap().len(), MAX_ACTIVITY_TEXT_CHARS * 2);
    }

    #[test]
    fn panels_within_the_caps_are_untouched() {
        let mut panels = json!({"past_rounds":[[1]],"agent_activity":{"a":[event(1, 1, "hola")]},"queue":[]});
        let before = panels.clone();
        assert!(trim_panels(&mut panels).is_empty());
        assert_eq!(panels, before);
    }

    #[test]
    fn archive_appends_and_rejects_bad_ids() {
        let dir = std::env::temp_dir().join(format!("trim-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let trimmed = Trimmed { rounds: vec![json!([1])], activity: vec![("a".into(), event(1, 1, "t"))], view: None };
        archive(&dir, "s-1", &trimmed).unwrap();
        archive(&dir, "s-1", &trimmed).unwrap();
        let text = std::fs::read_to_string(dir.join("trimmed-s-1.jsonl")).unwrap();
        assert_eq!(text.lines().count(), 4);
        assert!(archive(&dir, "../x", &trimmed).is_err());
        assert!(archive(&dir, "../x", &Trimmed::default()).is_ok());
        let _ = std::fs::remove_dir_all(dir);
    }
}
