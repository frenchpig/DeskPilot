//! Guardado de un cambio del panel CONFIG: edita `config.toml` en el sitio (conserva comentarios y
//! orden), valida el valor y la configuración resultante y mantiene coherentes los modos disponibles.

use std::path::{Path, PathBuf};

use toml::Value;
use toml_edit::{DocumentMut, Item};

use super::catalog;
use crate::backend::BackendKind;
use crate::config::{APPROVE_MODES, Config, mode_allowed, mode_offered};
use crate::keys::Keymap;

/// Cabecera del archivo cuando el panel lo crea.
const HEADER: &str = "# Editado desde el panel CONFIG de agent-team-claude. Opciones en config.example.toml.\n\n";

/// Resultado de guardar un cambio.
pub struct Saved {
    /// Configuración leída del archivo ya escrito (sin los flags de la CLI).
    pub cfg: Config,
    pub keys: Keymap,
    /// Si el archivo cambió; `false` = el valor ya era ese.
    pub changed: bool,
    /// Avisos y ajustes hechos de paso (p. ej. el modo de arranque que pasó al primero disponible).
    pub notes: Vec<String>,
}

/// Aplica un cambio al archivo de configuración y devuelve la configuración nueva ya validada.
///
/// @param path archivo `config.toml` (puede no existir; si es un enlace se escribe en su destino).
/// @param section sección de la opción.
/// @param key nombre de la opción.
/// @param value valor nuevo; `None` la quita del archivo (vuelve al valor por defecto).
/// @returns la configuración, los atajos y si hubo cambio.
/// @throws texto legible si el archivo es inválido, el valor no vale o no se puede escribir; el archivo queda intacto.
pub fn save(path: &Path, section: &str, key: &str, value: Option<Value>) -> Result<Saved, String> {
    let target = resolve(path);
    let current = read(&target)?;
    let mut doc: DocumentMut = current.parse().map_err(|e| format!("{} no es TOML válido: {e}", target.display()))?;
    let mut notes = match (&value, catalog::meta(section, key)) {
        (Some(v), Some(meta)) => catalog::check_value(meta, v).map_err(|e| format!("{section}.{key}: {e}"))?,
        _ => Vec::new(),
    };
    set_key(&mut doc, section, key, value.as_ref())?;
    let draft = parse(&doc.to_string())?;
    notes.extend(reconcile_modes(&mut doc, &draft, section, key)?);
    let text = render(&doc, &current);
    let cfg = parse(&text)?;
    check_config(&cfg)?;
    let keys = cfg.keymap()?;
    let changed = text != current;
    if changed {
        notes.extend(backup_once(&target, &current));
        crate::store::write_atomic(&target, &text).map_err(|e| e.to_string())?;
    }
    Ok(Saved { cfg, keys, changed, notes })
}

/// Ruta real del archivo: sigue los enlaces simbólicos para no sustituirlos por un archivo normal.
fn resolve(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

fn read(path: &Path) -> Result<String, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

fn parse(text: &str) -> Result<Config, String> {
    Config::parse(text).map_err(|e| format!("valor inválido: {e}"))
}

/// Escribe o quita `section.key` conservando el formato y el comentario del valor anterior.
fn set_key(doc: &mut DocumentMut, section: &str, key: &str, value: Option<&Value>) -> Result<(), String> {
    if !doc.contains_key(section) {
        if value.is_none() {
            return Ok(());
        }
        doc.insert(section, Item::Table(toml_edit::Table::new()));
    }
    let table = doc[section].as_table_like_mut().ok_or_else(|| format!("[{section}] no es una sección"))?;
    match value {
        Some(v) => {
            let new = to_edit(v)?;
            match table.get_mut(key).and_then(Item::as_value_mut) {
                Some(old) => {
                    let decor = old.decor().clone();
                    *old = new;
                    *old.decor_mut() = decor;
                }
                None => {
                    table.insert(key, Item::Value(new));
                }
            }
        }
        None => {
            table.remove(key);
        }
    }
    if table.is_empty() {
        doc.remove(section);
    }
    Ok(())
}

fn to_edit(value: &Value) -> Result<toml_edit::Value, String> {
    value.to_string().parse::<toml_edit::Value>().map_err(|e| format!("valor inválido: {e}"))
}

/// Texto final: el documento editado, con cabecera solo si el archivo es nuevo.
fn render(doc: &DocumentMut, current: &str) -> String {
    let body = doc.to_string();
    if current.trim().is_empty() && !body.trim().is_empty() { format!("{HEADER}{body}") } else { body }
}

/// Reglas que cruzan opciones.
fn check_config(cfg: &Config) -> Result<(), String> {
    if cfg.ui.context_hot_pct < cfg.ui.context_warn_pct {
        return Err(format!("ui.context_hot_pct ({}) no puede ser menor que ui.context_warn_pct ({})", cfg.ui.context_hot_pct, cfg.ui.context_warn_pct));
    }
    Ok(())
}

/// Mantiene el modo de arranque y el de aprobar planes dentro de los modos disponibles.
///
/// Al cambiar `mode_cycle`, los que quedan fuera pasan al primero disponible (y se avisa); al cambiar
/// `permission_mode` o `plan_approve_mode` a uno no disponible, se rechaza.
///
/// @returns los ajustes hechos.
/// @throws el motivo legible si el cambio deja una combinación imposible.
fn reconcile_modes(doc: &mut DocumentMut, cfg: &Config, section: &str, key: &str) -> Result<Vec<String>, String> {
    let Some(kind) = BackendKind::from_name(section) else { return Ok(Vec::new()) };
    let agent = cfg.agent(kind);
    let cycle = &agent.mode_cycle;
    let not_available = |mode: &str| format!("{mode} no está entre los modos disponibles ({}); actívalo en {section}.mode_cycle", cycle.join(", "));
    match key {
        "mode_cycle" if cycle.is_empty() => Err("deja al menos un modo disponible".into()),
        "mode_cycle" => {
            let mut notes = Vec::new();
            if !mode_allowed(cycle, &agent.permission_mode) {
                let first = cycle[0].clone();
                set_key(doc, section, "permission_mode", Some(&Value::String(first.clone())))?;
                notes.push(format!("{section}.permission_mode pasó a {first}"));
            }
            if kind == BackendKind::Claude && !mode_allowed(cycle, &cfg.claude.plan_approve_mode) {
                let Some(approve) = cfg.claude.approve_mode() else {
                    return Err(format!("deja disponible al menos uno de {} para poder aprobar planes", APPROVE_MODES.join(", ")));
                };
                set_key(doc, section, "plan_approve_mode", Some(&Value::String(approve.clone())))?;
                notes.push(format!("claude.plan_approve_mode pasó a {approve}"));
            }
            Ok(notes)
        }
        "permission_mode" if !mode_offered(cycle, &agent.permission_mode) => Err(not_available(&agent.permission_mode)),
        "plan_approve_mode" if !mode_offered(cycle, &cfg.claude.plan_approve_mode) => Err(not_available(&cfg.claude.plan_approve_mode)),
        _ => Ok(Vec::new()),
    }
}

/// Copia `<archivo>.bak` (con permisos 0600, como el original) la primera vez que el panel reescribe un archivo existente.
///
/// @returns un aviso si la copia no se pudo hacer (no impide guardar).
fn backup_once(path: &Path, current: &str) -> Option<String> {
    if current.trim().is_empty() {
        return None;
    }
    let mut name = path.as_os_str().to_owned();
    name.push(".bak");
    let bak = PathBuf::from(name);
    if bak.exists() {
        return None;
    }
    crate::store::write_atomic(&bak, current).err().map(|e| format!("aviso: no se pudo crear la copia {}: {e}", bak.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("atc-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("dir");
        dir.join("config.toml")
    }

    fn s(v: &str) -> Option<Value> {
        Some(Value::String(v.into()))
    }

    fn list(items: &[&str]) -> Option<Value> {
        Some(Value::Array(items.iter().map(|i| Value::String((*i).into())).collect()))
    }

    #[test]
    fn guarda_solo_lo_editado_y_conserva_comentarios() {
        let path = tmp("guarda");
        std::fs::write(&path, "# mi config\n[claude]\npermission_mode = \"auto\" # arranque\n").expect("escribe");
        let saved = save(&path, "cursor", "permission_mode", s("plan")).expect("guarda");
        assert!(saved.changed);
        assert_eq!(saved.cfg.cursor().permission_mode, "plan");
        assert_eq!(saved.cfg.claude.permission_mode, "auto", "conserva lo que ya había");
        let text = std::fs::read_to_string(&path).expect("lee");
        assert!(text.starts_with("# mi config") && text.contains("# arranque") && text.contains("[cursor]"), "{text}");
        assert!(!text.contains("[theme]"), "{text}");
        let saved = save(&path, "claude", "permission_mode", s("plan")).expect("cambia");
        assert!(std::fs::read_to_string(&path).expect("lee").contains("permission_mode = \"plan\" # arranque"), "el comentario sigue");
        assert_eq!(saved.cfg.claude.permission_mode, "plan");
        let saved = save(&path, "cursor", "permission_mode", None).expect("restaura");
        assert_eq!(saved.cfg.cursor().permission_mode, "plan");
        assert!(!std::fs::read_to_string(&path).expect("lee").contains("[cursor]"), "sección vacía fuera");
        assert!(path.with_extension("toml.bak").exists(), "copia antes de la primera reescritura");
    }

    #[test]
    fn no_escribe_si_no_hay_cambio() {
        let path = tmp("igual");
        let saved = save(&path, "ui", "compact", None).expect("nada que quitar");
        assert!(!saved.changed && !path.exists());
        save(&path, "ui", "compact", s("on")).expect("guarda");
        let saved = save(&path, "ui", "compact", s("on")).expect("igual");
        assert!(!saved.changed);
    }

    #[test]
    fn rechaza_valores_invalidos_sin_tocar_el_archivo() {
        let path = tmp("invalido");
        let err = save(&path, "keys", "quit", s("f2")).err().expect("choca con new_session");
        assert!(err.contains("mismo atajo"), "{err}");
        assert!(save(&path, "theme", "accent", s("ab€c")).is_err());
        assert!(save(&path, "layout", "side_width_pct", Some(Value::Integer(99))).is_err(), "se rechaza en vez de recortar en silencio");
        assert!(save(&path, "ui", "context_hot_pct", Some(Value::Float(10.0))).is_err(), "rojo antes que ámbar");
        assert!(!path.exists());
    }

    #[test]
    fn mantiene_coherentes_los_modos_disponibles() {
        let path = tmp("modos");
        let saved = save(&path, "claude", "mode_cycle", list(&["auto", "plan"])).expect("guarda");
        assert_eq!(saved.cfg.claude.permission_mode, "auto", "default dejó de estar disponible");
        assert_eq!(saved.cfg.claude.plan_approve_mode, "auto");
        assert!(saved.notes.iter().any(|n| n.contains("permission_mode pasó a auto")), "{:?}", saved.notes);
        let err = save(&path, "claude", "permission_mode", s("default")).err().expect("no disponible");
        assert!(err.contains("no está entre los modos disponibles"), "{err}");
        assert!(save(&path, "claude", "mode_cycle", list(&[])).is_err(), "al menos uno");
        let saved = save(&path, "cursor", "mode_cycle", list(&["plan"])).expect("cursor");
        assert_eq!(saved.cfg.cursor().permission_mode, "plan");
        let err = save(&path, "claude", "mode_cycle", list(&["plan"])).err().expect("sin modo para aprobar planes");
        assert!(err.contains("aprobar planes"), "{err}");
    }

    #[cfg(unix)]
    #[test]
    fn escribe_a_traves_de_un_enlace() {
        let path = tmp("enlace");
        let real = path.with_file_name("real.toml");
        std::fs::write(&real, "").expect("real");
        std::os::unix::fs::symlink(&real, &path).expect("enlace");
        save(&path, "ui", "notify", s("off")).expect("guarda");
        assert!(std::fs::symlink_metadata(&path).expect("meta").file_type().is_symlink(), "el enlace sigue");
        assert!(std::fs::read_to_string(&real).expect("lee").contains("notify = \"off\""));
    }
}
