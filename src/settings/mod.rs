//! Panel CONFIG: todas las opciones de `config.toml` en una lista editable.
//!
//! La lista sale de la configuración efectiva serializada, así cualquier opción nueva aparece sola;
//! su ayuda, valores cerrados y validación salen de `catalog`. Cada cambio se valida y se guarda al
//! momento en el archivo (`store`), editándolo en el sitio para conservar comentarios.

pub mod catalog;
mod modal;
mod store;

use toml::{Table, Value};

pub use catalog::{Apply, KEY_FORMAT, OptionMeta, section_label};
pub use modal::{Editing, SettingsAction, SettingsModal, Status};
pub use store::save;

use crate::backend::BackendKind;
use crate::config::{CliOverrides, Config, mode_offered};

/// Máximo de opciones que se nombran en el aviso de una recarga.
const RELOAD_NAMES: usize = 4;

/// Cómo se edita una opción.
#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Bool,
    Choice(&'static [&'static str]),
    /// Varios valores de la lista a la vez (los modos disponibles).
    Set(&'static [&'static str]),
    Integer,
    Float,
    Text,
    List,
}

/// Una opción de la lista con su valor efectivo.
#[derive(Debug, Clone, PartialEq)]
pub struct Field {
    pub section: &'static str,
    pub key: String,
    pub kind: Kind,
    pub value: Value,
    /// Valor por defecto, para marcar lo que difiere.
    pub default: Option<Value>,
    pub meta: Option<&'static OptionMeta>,
    /// Flag de la CLI que fuerza esta opción en la ejecución actual.
    pub forced: Option<&'static str>,
}

impl Field {
    /// Valor legible: listas separadas por comas, texto vacío como «(vacío)».
    pub fn shown(&self) -> String {
        show(&self.value)
    }

    /// Texto inicial del editor.
    fn editable(&self) -> String {
        match &self.value {
            Value::String(s) => s.clone(),
            Value::Array(_) => self.shown().replace("(vacío)", ""),
            other => other.to_string(),
        }
    }

    /// Ayuda de la opción (vacía si el catálogo no la describe).
    pub fn help(&self) -> &'static str {
        self.meta.map_or("", |m| m.help)
    }

    /// Cuándo tiene efecto un cambio de esta opción.
    pub fn apply(&self) -> Apply {
        self.meta.map_or(Apply::Live, |m| m.apply)
    }

    /// Si el valor es distinto del de por defecto.
    pub fn modified(&self) -> bool {
        self.default.as_ref().is_some_and(|d| *d != self.value)
    }

    /// `seccion.clave`.
    pub fn label(&self) -> String {
        format!("{}.{}", self.section, self.key)
    }
}

/// Valor legible de un TOML: listas separadas por comas, texto vacío como «(vacío)».
fn show(value: &Value) -> String {
    match value {
        Value::String(s) if s.is_empty() => "(vacío)".into(),
        Value::String(s) => s.clone(),
        Value::Array(items) if items.is_empty() => "(vacío)".into(),
        Value::Array(items) => items.iter().map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string())).collect::<Vec<_>>().join(", "),
        other => other.to_string(),
    }
}

fn kind_of(meta: Option<&OptionMeta>, value: &Value) -> Kind {
    match meta {
        Some(m) if m.multi => return Kind::Set(m.choices),
        Some(m) if !m.choices.is_empty() => return Kind::Choice(m.choices),
        _ => {}
    }
    match value {
        Value::Boolean(_) => Kind::Bool,
        Value::Integer(_) => Kind::Integer,
        Value::Float(_) => Kind::Float,
        Value::Array(_) => Kind::List,
        _ => Kind::Text,
    }
}

/// Configuración serializada por sección, con Codex y Cursor ya completados con sus valores por defecto.
fn effective_table(cfg: &Config) -> Table {
    let mut table = Value::try_from(cfg).ok().and_then(|v| v.as_table().cloned()).unwrap_or_default();
    for (name, agent) in [("codex", cfg.codex()), ("cursor", cfg.cursor())] {
        if let Ok(v) = Value::try_from(agent) {
            table.insert(name.into(), v);
        }
    }
    table
}

/// Opciones de la configuración efectiva.
///
/// @param cfg configuración vigente.
/// @param overrides flags de la CLI, para marcar lo que fuerzan.
/// @returns una entrada por opción, por sección y en orden alfabético dentro de cada una.
pub fn fields(cfg: &Config, overrides: &CliOverrides) -> Vec<Field> {
    let table = effective_table(cfg);
    let defaults = effective_table(&Config::default());
    let mut out = Vec::new();
    for (section, _) in catalog::SECTIONS {
        let Some(Value::Table(values)) = table.get(section) else { continue };
        let mut keys: Vec<&String> = values.keys().filter(|k| !catalog::meta(section, k).is_some_and(|m| m.hidden)).collect();
        keys.sort();
        for key in keys {
            let meta = catalog::meta(section, key);
            let value = values[key].clone();
            let default = defaults.get(section).and_then(|t| t.get(key)).cloned();
            out.push(Field { section, key: key.clone(), kind: kind_of(meta, &value), value, default, meta, forced: overrides.forcing(section, key) });
        }
    }
    out
}

/// Convierte el texto editado al tipo de la opción.
///
/// @returns el valor, o el motivo legible si no es válido.
pub fn parse_value(kind: &Kind, text: &str) -> Result<Value, String> {
    let t = text.trim();
    let items = || t.split(',').map(str::trim).filter(|s| !s.is_empty());
    match kind {
        Kind::Integer => t.parse::<i64>().map(Value::Integer).map_err(|_| format!("«{t}» no es un número entero")),
        Kind::Float => match t.replace(',', ".").parse::<f64>() {
            Ok(f) if f.is_finite() => Ok(Value::Float(f)),
            _ => Err(format!("«{t}» no es un número")),
        },
        Kind::Bool => match t {
            "true" | "sí" | "si" | "on" => Ok(Value::Boolean(true)),
            "false" | "no" | "off" => Ok(Value::Boolean(false)),
            _ => Err("usa sí o no".into()),
        },
        Kind::List => Ok(Value::Array(items().map(|s| Value::String(s.into())).collect())),
        Kind::Set(options) => match items().find(|i| !options.contains(i)) {
            Some(bad) => Err(format!("«{bad}» no es una opción: {}", options.join(", "))),
            None => Ok(Value::Array(items().map(|s| Value::String(s.into())).collect())),
        },
        Kind::Choice(options) => options.iter().find(|o| **o == t).map(|o| Value::String((*o).into())).ok_or_else(|| format!("opciones: {}", options.join(", "))),
        Kind::Text => Ok(Value::String(t.into())),
    }
}

/// Valores cerrados que se ofrecen: los modos de arranque y de aprobar planes, solo entre los disponibles.
fn offered(field: &Field, options: &'static [&'static str], cfg: &Config) -> Vec<&'static str> {
    let cycle = match (BackendKind::from_name(field.section), field.key.as_str()) {
        (Some(kind), "permission_mode") => cfg.agent(kind).mode_cycle,
        (Some(BackendKind::Claude), "plan_approve_mode") => cfg.claude.mode_cycle.clone(),
        _ => return options.to_vec(),
    };
    let available: Vec<&str> = options.iter().copied().filter(|o| mode_offered(&cycle, o)).collect();
    if available.is_empty() { options.to_vec() } else { available }
}

/// Valor siguiente (o anterior) de una opción que se rota sin teclear.
///
/// No da la vuelta hacia un valor que quita protecciones (de `plan` con ← no se salta a `bypassPermissions`).
///
/// @param field opción seleccionada.
/// @param forward → (true) o ← (false).
/// @param cfg configuración vigente (modos disponibles).
/// @returns el valor nuevo, o `None` si no hay otro al que pasar.
pub fn step(field: &Field, forward: bool, cfg: &Config) -> Option<Value> {
    match (&field.kind, &field.value) {
        (Kind::Bool, Value::Boolean(b)) => Some(Value::Boolean(!b)),
        (Kind::Choice(options), Value::String(current)) => {
            let options = offered(field, options, cfg);
            next_choice(field, &options, current, forward).map(|v| Value::String(v.into()))
        }
        _ => None,
    }
}

fn next_choice(field: &Field, options: &[&'static str], current: &str, forward: bool) -> Option<&'static str> {
    let n = options.len();
    let Some(i) = options.iter().position(|o| *o == current) else { return options.first().copied() };
    let (next, wrapped) = match (forward, i) {
        (true, i) if i + 1 == n => (0, true),
        (true, i) => (i + 1, false),
        (false, 0) => (n - 1, true),
        (false, i) => (i - 1, false),
    };
    let risky = catalog::danger(field.section, &field.key, &Value::String(options[next].into()), &field.value).is_some();
    (next != i && !(wrapped && risky)).then_some(options[next])
}

/// Por qué un cambio quita protecciones al agente, contando lo que se ajusta de paso.
///
/// Supr (`None`) se juzga por el valor por defecto; un `mode_cycle` que deja fuera el modo de arranque se
/// juzga también por el modo al que pasaría (dejar solo `never` arranca sin aprobaciones).
///
/// @param field opción seleccionada, con su valor vigente.
/// @param value valor nuevo, o `None` para el de por defecto.
/// @param cfg configuración vigente.
/// @returns el motivo legible, o `None` si el cambio no añade riesgo.
pub fn risk(field: &Field, value: Option<&Value>, cfg: &Config) -> Option<String> {
    let new = value.or(field.default.as_ref())?;
    if let Some(why) = catalog::danger(field.section, &field.key, new, &field.value) {
        return Some(why);
    }
    let kind = BackendKind::from_name(field.section).filter(|_| field.key == "mode_cycle")?;
    let current = cfg.agent(kind).permission_mode;
    let modes = catalog::strings(new);
    let first = modes.first().filter(|_| !modes.contains(&current.as_str()))?;
    catalog::danger(field.section, "permission_mode", &Value::String((*first).into()), &Value::String(current)).map(|why| format!("el modo de arranque pasaría a {first}: {why}"))
}

/// Aviso de una recarga del archivo: qué opciones cambiaron y cuándo tienen efecto.
///
/// @param before opciones antes de recargar.
/// @param after opciones después.
/// @param warnings avisos de la carga.
/// @returns el texto, o `None` si nada cambió ni hay avisos.
pub fn describe_reload(before: &[Field], after: &[Field], warnings: &[String]) -> Option<String> {
    let changed: Vec<&Field> = after.iter().filter(|a| !before.iter().any(|b| b.section == a.section && b.key == a.key && b.value == a.value)).collect();
    if changed.is_empty() && warnings.is_empty() {
        return None;
    }
    let mut parts = vec!["config recargada".to_string()];
    for apply in [Apply::Live, Apply::NewSessions] {
        let names: Vec<String> = changed.iter().filter(|f| f.apply() == apply).map(|f| f.label()).collect();
        if !names.is_empty() {
            parts.push(format!("{}: {}", apply.label(), name_list(&names)));
        }
    }
    parts.extend(warnings.iter().cloned());
    Some(parts.join(" · "))
}

/// Hasta `RELOAD_NAMES` nombres y «y N más».
fn name_list(names: &[String]) -> String {
    let shown = names.iter().take(RELOAD_NAMES).cloned().collect::<Vec<_>>().join(", ");
    match names.len().saturating_sub(RELOAD_NAMES) {
        0 => shown,
        more => format!("{shown} y {more} más"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all() -> Vec<Field> {
        fields(&Config::default(), &CliOverrides::default())
    }

    fn get(f: &[Field], s: &str, k: &str) -> Field {
        f.iter().find(|x| x.section == s && x.key == k).cloned().unwrap_or_else(|| panic!("falta {s}.{k}"))
    }

    #[test]
    fn lista_todas_las_secciones_con_valores_efectivos() {
        let f = all();
        assert_eq!(get(&f, "cursor", "bin").value, Value::String("cursor-agent".into()), "Cursor con sus valores, no vacíos");
        assert_eq!(get(&f, "codex", "sandbox").kind, Kind::Choice(&["read-only", "workspace-write", "danger-full-access"]));
        assert!(matches!(get(&f, "claude", "mode_cycle").kind, Kind::Set(_)));
        assert_eq!(get(&f, "ui", "motion").kind, Kind::Bool);
        assert_eq!(get(&f, "ui", "context_warn_pct").kind, Kind::Float);
        assert_eq!(get(&f, "layout", "modules").kind, Kind::List);
        assert_eq!(get(&f, "keys", "quit").shown(), "f10");
        assert!(!f.iter().any(|x| x.section == "cursor" && x.key == "sandbox"), "oculto");
        for (section, _) in catalog::SECTIONS {
            assert!(f.iter().any(|x| x.section == section), "sección {section}");
        }
    }

    #[test]
    fn toda_opcion_tiene_ayuda() {
        let missing: Vec<String> = all().iter().filter(|f| f.help().is_empty()).map(Field::label).collect();
        assert!(missing.is_empty(), "sin ayuda en el catálogo: {missing:?}");
    }

    #[test]
    fn marca_lo_modificado_y_lo_forzado_por_la_cli() {
        let mut cfg = Config::default();
        cfg.ui.compact = "on".into();
        let overrides = CliOverrides { model: Some("haiku".into()), no_motion: false };
        let f = fields(&cfg, &overrides);
        assert!(get(&f, "ui", "compact").modified() && !get(&f, "ui", "notify").modified());
        assert_eq!(get(&f, "claude", "model").forced, Some("--model"));
    }

    #[test]
    fn convierte_valores() {
        assert_eq!(parse_value(&Kind::List, "a, b,,c "), Ok(Value::Array(["a", "b", "c"].map(|s| Value::String(s.into())).to_vec())));
        assert_eq!(parse_value(&Kind::Float, "72,5"), Ok(Value::Float(72.5)));
        assert!(parse_value(&Kind::Float, "nan").is_err());
        assert!(parse_value(&Kind::Float, "inf").is_err());
        assert!(parse_value(&Kind::Integer, "doce").is_err());
        assert!(parse_value(&Kind::Choice(&["a", "b"]), "c").is_err());
        assert!(parse_value(&Kind::Set(&["a", "b"]), "a, c").is_err());
    }

    #[test]
    fn rota_sin_saltar_a_lo_peligroso() {
        let mut cfg = Config::default();
        cfg.claude.mode_cycle = ["plan", "default", "acceptEdits", "auto", "dontAsk", "bypassPermissions"].map(String::from).to_vec();
        let f = fields(&cfg, &CliOverrides::default());
        let chat = get(&f, "ui", "chat_mode");
        assert_eq!(step(&chat, true, &cfg), Some(Value::String("original".into())), "hacker → original");
        let mut perm = get(&f, "claude", "permission_mode");
        perm.value = Value::String("plan".into());
        assert_eq!(step(&perm, false, &cfg), None, "de plan con ← no da la vuelta a bypassPermissions");
        let mut sandbox = get(&f, "codex", "sandbox");
        sandbox.value = Value::String("read-only".into());
        assert_eq!(step(&sandbox, false, &cfg), None);
        let mut odd = get(&f, "ui", "compact");
        odd.value = Value::String("raro".into());
        assert_eq!(step(&odd, false, &cfg), Some(Value::String("auto".into())), "fuera de la lista va al primero");
    }

    #[test]
    fn rota_solo_entre_los_modos_disponibles() {
        let mut cfg = Config::default();
        cfg.claude.mode_cycle = vec!["auto".into(), "plan".into()];
        cfg.claude.permission_mode = "auto".into();
        let f = fields(&cfg, &CliOverrides::default());
        let perm = get(&f, "claude", "permission_mode");
        assert_eq!(step(&perm, false, &cfg), Some(Value::String("plan".into())));
        assert_eq!(step(&perm, true, &cfg), Some(Value::String("plan".into())), "con dos opciones se alterna");
    }

    #[test]
    fn el_riesgo_cuenta_el_modo_de_arranque_y_supr() {
        let cfg = Config::default();
        let f = all();
        let cycle = get(&f, "codex", "mode_cycle");
        let only_never = Value::Array(vec![Value::String("never".into())]);
        assert!(risk(&cycle, Some(&only_never), &cfg).is_some_and(|w| w.contains("arranque pasaría a never")), "never ya estaba, pero pasaría a ser el de arranque");
        let mut reduced = cycle.clone();
        reduced.value = Value::Array(vec![Value::String("untrusted".into())]);
        assert!(risk(&reduced, None, &cfg).is_some(), "Supr reactiva never");
        let safe = Value::Array(vec![Value::String("untrusted".into()), Value::String("on-request".into())]);
        assert_eq!(risk(&cycle, Some(&safe), &cfg), None);
    }

    #[test]
    fn describe_la_recarga() {
        let before = all();
        let mut cfg = Config::default();
        cfg.theme.accent = "#112233".into();
        cfg.claude.model = "haiku".into();
        let after = fields(&cfg, &CliOverrides::default());
        let text = describe_reload(&before, &after, &[]).expect("hay cambios");
        assert!(text.contains("se aplica al momento: theme.accent") && text.contains("sesiones nuevas: claude.model"), "{text}");
        assert_eq!(describe_reload(&before, &before, &[]), None);
    }
}
