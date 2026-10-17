//! Panel CONFIG: todas las opciones de `config.toml` en una lista editable.
//!
//! La lista sale de la configuración efectiva serializada, así cualquier opción nueva
//! aparece sola. Cada cambio se valida (TOML y atajos) y se guarda al momento en el
//! archivo, que solo conserva lo que difiere de lo que ya había más lo editado.

use std::path::{Path, PathBuf};

use toml::{Table, Value};

use crate::config::Config;
use crate::fuzzy;
use crate::input::Editor;

/// Secciones en el orden en que se muestran, con su nombre visible.
const SECTIONS: [(&str, &str); 7] = [
    ("claude", "Claude"),
    ("codex", "Codex"),
    ("cursor", "Cursor"),
    ("ui", "Interfaz"),
    ("layout", "Panel"),
    ("theme", "Colores"),
    ("keys", "Atajos"),
];

/// Opciones con valores cerrados: Enter y ←/→ rotan entre ellos.
const CHOICES: [(&str, &str, &[&str]); 8] = [
    ("ui", "compact", &["auto", "on", "off"]),
    ("ui", "notify", &["bell", "osc9", "off"]),
    ("claude", "permission_mode", &["default", "acceptEdits", "auto", "plan", "dontAsk", "bypassPermissions"]),
    ("claude", "plan_approve_mode", &["auto", "acceptEdits", "default"]),
    ("codex", "permission_mode", &["untrusted", "on-request", "never"]),
    ("codex", "sandbox", &["read-only", "workspace-write", "danger-full-access"]),
    ("cursor", "permission_mode", &["ask", "plan", "default", "force"]),
    ("ui", "chat_mode", &["zen", "hacker", "original"]),
];

/// Opciones que existen en la estructura pero no aplican a ese agente.
const HIDDEN: [(&str, &str); 1] = [("cursor", "sandbox")];

/// Ayuda de las opciones menos obvias.
const HELP: [(&str, &str, &str); 17] = [
    ("ui", "notify", "aviso cuando una pestaña de fondo termina o pide permiso: campana, notificación OSC 9 o nada"),
    ("ui", "compact", "cabecera compacta: auto (con menos de 36 filas) · on siempre · off nunca"),
    ("theme", "border", "roles vacíos se derivan de los colores básicos"),
    ("claude", "model", "vacío = el predeterminado de claude; alias opus / sonnet / haiku o id completo"),
    ("claude", "permission_mode", "modo con que arranca cada sesión nueva de Claude"),
    ("claude", "context_window", "ventana inicial antes de que Claude informe la real"),
    ("claude", "plugin_dirs", "rutas de plugins que cargan los claude hijos; vacío = ninguno"),
    ("claude", "plan_prompt", "pide a Claude publicar su plan por fases para la caja PLAN"),
    ("codex", "permission_mode", "untrusted pide aprobación casi siempre · on-request cuando el modelo lo pide · never nunca"),
    ("codex", "sandbox", "qué puede tocar Codex: solo leer, escribir en el proyecto o todo"),
    ("codex", "model", "vacío = el de tu cuenta; p. ej. gpt-6-sol"),
    ("cursor", "permission_mode", "ask solo lectura · plan planifica · default lo que diga cli-config.json · force ejecuta todo"),
    ("cursor", "model", "vacío = auto; lista con `cursor-agent models`"),
    ("layout", "modules", "cajas del panel de arriba abajo: header, plan, diff, code, origin, asked, said, flows, swarm, activity, recap, log"),
    ("layout", "side_width_pct", "ancho del panel lateral, 10-70 %"),
    ("ui", "busy_tick_ms", "milisegundos entre cuadros mientras se trabaja (50-1000)"),
    ("theme", "accent", "colores en #rrggbb"),
];

/// Cómo se edita una opción.
#[derive(Debug, Clone, PartialEq)]
pub enum Kind {
    Bool,
    Choice(&'static [&'static str]),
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
}

impl Field {
    /// Valor legible: listas separadas por comas, texto vacío como «(vacío)».
    pub fn shown(&self) -> String {
        match &self.value {
            Value::String(s) if s.is_empty() => "(vacío)".into(),
            Value::String(s) => s.clone(),
            Value::Array(items) if items.is_empty() => "(vacío)".into(),
            Value::Array(items) => items.iter().map(|v| v.as_str().map(str::to_string).unwrap_or_else(|| v.to_string())).collect::<Vec<_>>().join(", "),
            other => other.to_string(),
        }
    }

    /// Texto inicial del editor.
    fn editable(&self) -> String {
        match &self.value {
            Value::String(s) => s.clone(),
            Value::Array(_) => self.shown().replace("(vacío)", ""),
            other => other.to_string(),
        }
    }

    pub fn help(&self) -> Option<&'static str> {
        HELP.iter().find(|(s, k, _)| *s == self.section && *k == self.key).map(|(_, _, h)| *h)
    }

    fn label(&self) -> String {
        format!("{}.{}", self.section, self.key)
    }
}

fn kind_of(section: &str, key: &str, value: &Value) -> Kind {
    if let Some((_, _, options)) = CHOICES.iter().find(|(s, k, _)| *s == section && *k == key) {
        return Kind::Choice(options);
    }
    match value {
        Value::Boolean(_) => Kind::Bool,
        Value::Integer(_) => Kind::Integer,
        Value::Float(_) => Kind::Float,
        Value::Array(_) => Kind::List,
        _ => Kind::Text,
    }
}

/// Opciones de la configuración efectiva (Codex y Cursor ya con sus valores por defecto).
///
/// @param cfg configuración vigente.
/// @returns una entrada por opción, por sección y en orden alfabético dentro de cada una.
pub fn fields(cfg: &Config) -> Vec<Field> {
    let mut table = Value::try_from(cfg).ok().and_then(|v| v.as_table().cloned()).unwrap_or_default();
    for (name, agent) in [("codex", cfg.codex()), ("cursor", cfg.cursor())] {
        if let Ok(v) = Value::try_from(agent) {
            table.insert(name.into(), v);
        }
    }
    let mut out = Vec::new();
    for (section, _) in SECTIONS {
        let Some(Value::Table(values)) = table.get(section) else { continue };
        let mut keys: Vec<&String> = values.keys().filter(|k| !HIDDEN.contains(&(section, k.as_str()))).collect();
        keys.sort();
        for key in keys {
            let value = values[key].clone();
            out.push(Field { section, key: key.clone(), kind: kind_of(section, key, &value), value });
        }
    }
    out
}

/// Nombre visible de una sección.
pub fn section_label(section: &str) -> &'static str {
    SECTIONS.iter().find(|(s, _)| *s == section).map(|(_, l)| *l).unwrap_or("")
}

/// Convierte el texto editado al tipo de la opción.
///
/// @returns el valor, o el motivo legible si no es válido.
pub fn parse_value(kind: &Kind, text: &str) -> Result<Value, String> {
    let t = text.trim();
    match kind {
        Kind::Integer => t.parse::<i64>().map(Value::Integer).map_err(|_| format!("«{t}» no es un número entero")),
        Kind::Float => t.replace(',', ".").parse::<f64>().map(Value::Float).map_err(|_| format!("«{t}» no es un número")),
        Kind::Bool => match t {
            "true" | "sí" | "si" => Ok(Value::Boolean(true)),
            "false" | "no" => Ok(Value::Boolean(false)),
            _ => Err("usa sí o no".into()),
        },
        Kind::List => Ok(Value::Array(t.split(',').map(str::trim).filter(|s| !s.is_empty()).map(|s| Value::String(s.into())).collect())),
        Kind::Choice(options) => options.iter().find(|o| **o == t).map(|o| Value::String((*o).into())).ok_or_else(|| format!("opciones: {}", options.join(", "))),
        Kind::Text => Ok(Value::String(t.into())),
    }
}

/// Valor siguiente (o anterior) de una opción que se rota sin teclear.
pub fn step(field: &Field, forward: bool) -> Option<Value> {
    match (&field.kind, &field.value) {
        (Kind::Bool, Value::Boolean(b)) => Some(Value::Boolean(!b)),
        (Kind::Choice(options), Value::String(current)) => {
            let i = options.iter().position(|o| o == current).unwrap_or(0);
            let n = options.len();
            let next = if forward { (i + 1) % n } else { (i + n - 1) % n };
            Some(Value::String(options[next].into()))
        }
        _ => None,
    }
}

/// Cabecera del archivo cuando se guarda desde el panel.
const HEADER: &str = "# Editado desde el panel CONFIG de agent-team-claude. Opciones en config.example.toml.\n\n";

/// Aplica un cambio al archivo de configuración y devuelve la configuración nueva ya validada.
///
/// @param path archivo `config.toml` (puede no existir).
/// @param section sección de la opción.
/// @param key nombre de la opción.
/// @param value valor nuevo; `None` la quita del archivo (vuelve al valor por defecto).
/// @returns la configuración resultante.
/// @throws texto legible si el archivo actual es inválido, el valor rompe la configuración o no se puede escribir.
pub fn save(path: &Path, section: &str, key: &str, value: Option<Value>) -> Result<Config, String> {
    let current = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let mut table: Table = current.parse().map_err(|e| format!("{} no es TOML válido: {e}", path.display()))?;
    let entry = table.entry(section).or_insert_with(|| Value::Table(Table::new()));
    let Value::Table(values) = entry else { return Err(format!("[{section}] no es una sección")) };
    match value {
        Some(v) => {
            values.insert(key.into(), v);
        }
        None => {
            values.remove(key);
        }
    }
    table.retain(|_, v| !matches!(v, Value::Table(t) if t.is_empty()));
    let text = format!("{HEADER}{}", toml::to_string_pretty(&table).map_err(|e| e.to_string())?);
    let cfg = Config::parse(&text).map_err(|e| format!("valor inválido: {e}"))?;
    cfg.keymap()?;
    crate::store::write_atomic(path, &text).map_err(|e| e.to_string())?;
    Ok(cfg)
}

/// Estado del panel abierto.
pub struct SettingsModal {
    pub path: PathBuf,
    pub fields: Vec<Field>,
    pub query: String,
    /// Fila seleccionada entre las que coinciden con la búsqueda.
    pub sel: usize,
    /// Edición de texto en curso de la opción seleccionada.
    pub editing: Option<Editor>,
    pub error: Option<String>,
}

impl SettingsModal {
    pub fn new(path: PathBuf, cfg: &Config) -> SettingsModal {
        SettingsModal { path, fields: fields(cfg), query: String::new(), sel: 0, editing: None, error: None }
    }

    /// Índices de las opciones que coinciden con la búsqueda (por sección, nombre o valor).
    pub fn matches(&self) -> Vec<usize> {
        let labels: Vec<String> = self.fields.iter().map(|f| format!("{} {} {}", section_label(f.section), f.label(), f.shown())).collect();
        fuzzy::filter(&self.query, &labels)
    }

    pub fn selected(&self) -> Option<&Field> {
        self.matches().get(self.sel).map(|&i| &self.fields[i])
    }

    pub fn move_by(&mut self, delta: isize) {
        let n = self.matches().len();
        if n > 0 {
            self.sel = (self.sel as isize + delta).clamp(0, n as isize - 1) as usize;
        }
    }

    /// Filas visibles: `Sección  clave = valor`.
    pub fn rows(&self) -> Vec<String> {
        self.matches().into_iter().map(|i| &self.fields[i]).map(|f| format!("{:<9} {:<22} {}", section_label(f.section), f.key, f.shown())).collect()
    }

    /// Empieza a editar como texto la opción seleccionada (las que se rotan no se teclean).
    pub fn start_edit(&mut self) {
        let Some(field) = self.selected() else { return };
        let mut editor = Editor::new();
        editor.set_text(&field.editable());
        self.editing = Some(editor);
    }

    /// Recarga la lista tras guardar, manteniendo la fila seleccionada.
    pub fn refresh(&mut self, cfg: &Config) {
        self.fields = fields(cfg);
        self.editing = None;
        self.error = None;
        self.sel = self.sel.min(self.matches().len().saturating_sub(1));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("atc-settings-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("dir");
        dir.join("config.toml")
    }

    #[test]
    fn lista_todas_las_secciones_con_valores_efectivos() {
        let f = fields(&Config::default());
        let get = |s: &str, k: &str| f.iter().find(|x| x.section == s && x.key == k).cloned().unwrap_or_else(|| panic!("falta {s}.{k}"));
        assert_eq!(get("cursor", "bin").value, Value::String("cursor-agent".into()), "Cursor con sus valores, no vacíos");
        assert_eq!(get("codex", "sandbox").kind, Kind::Choice(&["read-only", "workspace-write", "danger-full-access"]));
        assert_eq!(get("ui", "motion").kind, Kind::Bool);
        assert_eq!(get("ui", "context_warn_pct").kind, Kind::Float);
        assert_eq!(get("layout", "modules").kind, Kind::List);
        assert!(get("keys", "quit").shown() == "f10");
        for (section, _) in SECTIONS {
            assert!(f.iter().any(|x| x.section == section), "sección {section}");
        }
    }

    #[test]
    fn convierte_y_rota_valores() {
        assert_eq!(parse_value(&Kind::List, "a, b,,c "), Ok(Value::Array(["a", "b", "c"].map(|s| Value::String(s.into())).to_vec())));
        assert_eq!(parse_value(&Kind::Float, "72,5"), Ok(Value::Float(72.5)));
        assert!(parse_value(&Kind::Integer, "doce").is_err());
        assert!(parse_value(&Kind::Choice(&["a", "b"]), "c").is_err());
        let f = Field { section: "ui", key: "chat_mode".into(), kind: Kind::Choice(&["zen", "hacker", "original"]), value: Value::String("zen".into()) };
        assert_eq!(step(&f, false), Some(Value::String("original".into())));
        assert_eq!(step(&f, true), Some(Value::String("hacker".into())));
    }

    #[test]
    fn guarda_solo_lo_editado_y_valida() {
        let path = tmp("guarda");
        std::fs::write(&path, "[claude]\npermission_mode = \"auto\"\n").expect("escribe");
        let cfg = save(&path, "cursor", "permission_mode", Some(Value::String("plan".into()))).expect("guarda");
        assert_eq!(cfg.cursor().permission_mode, "plan");
        assert_eq!(cfg.claude.permission_mode, "auto", "conserva lo que ya había");
        let text = std::fs::read_to_string(&path).expect("lee");
        assert!(text.contains("[cursor]") && !text.contains("[theme]"), "{text}");
        let cfg = save(&path, "cursor", "permission_mode", None).expect("restaura");
        assert_eq!(cfg.cursor().permission_mode, "ask");
        assert!(!std::fs::read_to_string(&path).expect("lee").contains("[cursor]"), "sección vacía fuera");
    }

    #[test]
    fn rechaza_atajos_repetidos_sin_tocar_el_archivo() {
        let path = tmp("atajo");
        let err = save(&path, "keys", "quit", Some(Value::String("f2".into()))).expect_err("choca con new_session");
        assert!(err.contains("mismo atajo"), "{err}");
        assert!(!path.exists());
    }

    #[test]
    fn busca_por_seccion_y_valor() {
        let mut m = SettingsModal::new(PathBuf::from("/x"), &Config::default());
        m.query = "cursor permission".into();
        assert_eq!(m.selected().map(|f| (f.section, f.key.as_str())), Some(("cursor", "permission_mode")));
    }
}
