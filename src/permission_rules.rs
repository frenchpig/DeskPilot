//! Reglas de permisos de los agentes (`permissions.allow|ask|deny`) en los archivos de ajustes de
//! Claude (usuario, proyecto compartido y proyecto local) y de Cursor (`~/.cursor/cli-config.json`).
//!
//! Solo se lee y escribe la clave `permissions`; el resto del JSON se conserva en su orden. Cada edición
//! exige la revisión (huella SHA-256) leída, para no pisar cambios hechos fuera de la app.
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

/// Longitud máxima de una regla.
const MAX_RULE: usize = 1024;
/// Listas que entiende Claude Code.
const CLAUDE_LISTS: &[&str] = &["allow", "ask", "deny"];
/// Listas que entiende Cursor CLI (no tiene `ask`).
const CURSOR_LISTS: &[&str] = &["allow", "deny"];

/// Archivo de ajustes con reglas de permisos.
struct Scope {
    id: &'static str,
    label: &'static str,
    path: PathBuf,
    lists: &'static [&'static str],
    /// Carpeta de la que no puede salir el archivo real (los ámbitos de proyecto quedan dentro del proyecto).
    confined_to: Option<PathBuf>,
}

/// Ámbitos disponibles: los de usuario siempre; los de proyecto solo con `cwd`.
fn scopes(claude_home: Option<PathBuf>, home: Option<PathBuf>, cwd: Option<&Path>) -> Vec<Scope> {
    let mut out = Vec::new();
    if let Some(dir) = claude_home {
        out.push(Scope { id: "user", label: "Claude · usuario", path: dir.join("settings.json"), lists: CLAUDE_LISTS, confined_to: None });
    }
    if let Some(cwd) = cwd {
        let dir = cwd.join(".claude");
        let confined_to = Some(cwd.to_path_buf());
        out.push(Scope { id: "project", label: "Claude · proyecto (compartido)", path: dir.join("settings.json"), lists: CLAUDE_LISTS, confined_to: confined_to.clone() });
        out.push(Scope { id: "local", label: "Claude · proyecto (local)", path: dir.join("settings.local.json"), lists: CLAUDE_LISTS, confined_to });
    }
    if let Some(home) = home {
        out.push(Scope { id: "cursor", label: "Cursor · usuario", path: home.join(".cursor").join("cli-config.json"), lists: CURSOR_LISTS, confined_to: None });
    }
    out
}

/// Archivo real de un ámbito: sigue un enlace simbólico y, en los ámbitos de proyecto, exige que el archivo
/// (o la carpeta que lo contendrá) quede dentro del proyecto, para que un repo no redirija la edición a la
/// configuración global.
///
/// # Errores
/// Enlace roto o destino fuera del proyecto.
fn resolve(scope: &Scope) -> Result<PathBuf, String> {
    let target = if scope.path.is_symlink() {
        scope.path.canonicalize().map_err(|_| format!("{} es un enlace roto", scope.path.display()))?
    } else {
        scope.path.clone()
    };
    let Some(root) = &scope.confined_to else { return Ok(target) };
    let anchor = target.ancestors().find(|a| a.exists()).map(Path::canonicalize).transpose().map_err(|e| e.to_string())?;
    match anchor {
        Some(anchor) if anchor.starts_with(root) => Ok(target),
        _ => Err(format!("{} apunta fuera del proyecto", scope.path.display())),
    }
}

/// Directorio del proyecto: ruta absoluta de un directorio existente, canonicalizada.
///
/// # Errores
/// Si la ruta es relativa, no existe o no es un directorio.
fn project_dir(params: &Value) -> Result<Option<PathBuf>, String> {
    let Some(cwd) = params["cwd"].as_str().filter(|c| !c.trim().is_empty()) else { return Ok(None) };
    let path = Path::new(cwd);
    if !path.is_absolute() { return Err("el proyecto debe usar una ruta absoluta".into()); }
    let dir = path.canonicalize().map_err(|e| format!("proyecto {cwd}: {e}"))?;
    if !dir.is_dir() { return Err(format!("el proyecto {cwd} no es un directorio")); }
    Ok(Some(dir))
}

/// Valida la sintaxis de una regla: `Herramienta` o `Herramienta(especificador)`.
///
/// El nombre de la herramienta admite letras, dígitos, `_` y `-` (incluye `mcp__servidor__tool`).
///
/// # Errores
/// Mensaje legible si la regla está vacía, es demasiado larga, tiene caracteres de control o no cumple la forma.
pub(crate) fn validate_rule(rule: &str) -> Result<(), String> {
    if rule.trim().is_empty() { return Err("la regla está vacía".into()); }
    if rule != rule.trim() { return Err("la regla no puede empezar ni terminar con espacios".into()); }
    if rule.len() > MAX_RULE { return Err(format!("la regla supera {MAX_RULE} caracteres")); }
    if rule.chars().any(char::is_control) { return Err("la regla tiene caracteres de control".into()); }
    let (tool, spec) = match rule.find('(') {
        Some(open) => {
            let spec = rule[open + 1..].strip_suffix(')').ok_or("falta el «)» final")?;
            if spec.trim().is_empty() { return Err("el especificador entre paréntesis está vacío".into()); }
            (&rule[..open], Some(spec))
        }
        None => (rule, None),
    };
    let valid_tool = tool.chars().next().is_some_and(|c| c.is_ascii_alphabetic())
        && tool.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if !valid_tool { return Err(format!("«{tool}» no es un nombre de herramienta válido")); }
    if spec.is_none() && rule.contains(')') { return Err("hay un «)» sin «(»".into()); }
    Ok(())
}

/// Contenido del archivo (vacío si no existe) y su huella.
///
/// # Errores
/// Si el archivo existe pero no se puede leer.
fn read(path: &Path) -> Result<(String, String), String> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let revision = format!("{:x}", Sha256::digest(text.as_bytes()));
    Ok((text, revision))
}

/// Objeto raíz del archivo (vacío si no hay contenido).
///
/// # Errores
/// Si el JSON no es válido o la raíz no es un objeto.
fn parse(path: &Path, text: &str) -> Result<Map<String, Value>, String> {
    if text.trim().is_empty() { return Ok(Map::new()); }
    match serde_json::from_str(text) {
        Ok(Value::Object(root)) => Ok(root),
        Ok(_) => Err(format!("{}: la raíz no es un objeto JSON", path.display())),
        Err(e) => Err(format!("{}: JSON inválido ({e})", path.display())),
    }
}

/// Reglas de una lista como texto, ignorando entradas que no son cadenas.
fn rules(root: &Map<String, Value>, list: &str) -> Vec<String> {
    root.get("permissions").and_then(|p| p[list].as_array())
        .map(|items| items.iter().filter_map(|r| r.as_str().map(str::to_owned)).collect())
        .unwrap_or_default()
}

/// Vista de un ámbito para la UI; si el archivo no se puede leer, sale con `error` y no editable.
fn view(scope: &Scope) -> Value {
    let mut out = json!({
        "id": scope.id, "label": scope.label, "path": scope.path, "exists": scope.path.is_file(),
        "lists": scope.lists, "editable": false,
    });
    let loaded = resolve(scope).and_then(|target| {
        let (text, revision) = read(&target)?;
        Ok((parse(&scope.path, &text)?, revision))
    });
    match loaded {
        Ok((root, revision)) => {
            out["revision"] = json!(revision);
            out["editable"] = json!(true);
            for list in scope.lists { out[*list] = json!(rules(&root, list)); }
            if let Some(mode) = root.get("permissions").and_then(|p| p["defaultMode"].as_str()) {
                out["default_mode"] = json!(mode);
            }
        }
        Err(error) => out["error"] = json!(error),
    }
    out
}

/// Aplica `add` o `remove` a una lista del objeto raíz, creando `permissions` y la lista si faltan.
///
/// # Errores
/// Si `permissions` o la lista no tienen la forma esperada, o si se quita una regla que no está.
fn edit(root: &mut Map<String, Value>, list: &str, add: Option<&str>, remove: Option<&str>) -> Result<(), String> {
    let permissions = root.entry("permissions").or_insert_with(|| json!({}));
    let permissions = permissions.as_object_mut().ok_or("«permissions» no es un objeto")?;
    let items = permissions.entry(list).or_insert_with(|| json!([]));
    let items = items.as_array_mut().ok_or_else(|| format!("«permissions.{list}» no es una lista"))?;
    if let Some(rule) = add.filter(|rule| !items.iter().any(|r| r == rule)) {
        items.push(json!(rule));
    }
    if let Some(rule) = remove {
        let before = items.len();
        items.retain(|r| r != rule);
        if items.len() == before { return Err(format!("la regla «{rule}» ya no está en {list}")); }
    }
    Ok(())
}

/// Añade o quita una regla en un ámbito, condicionado a su revisión.
///
/// # Errores
/// Ámbito o lista desconocidos, regla inválida, revisión obsoleta, archivo ilegible o fallo de escritura.
fn update(scopes: &[Scope], params: &Value) -> Result<Value, String> {
    let id = params["scope"].as_str().ok_or("falta el ámbito")?;
    let scope = scopes.iter().find(|s| s.id == id).ok_or_else(|| format!("ámbito desconocido: {id}"))?;
    let list = params["list"].as_str().ok_or("falta la lista")?;
    if !scope.lists.contains(&list) { return Err(format!("{} no admite la lista {list}", scope.label)); }
    let add = params["add"].as_str();
    let remove = params["remove"].as_str();
    if add.is_some() == remove.is_some() { return Err("indica una regla para añadir o una para quitar".into()); }
    if let Some(rule) = add { validate_rule(rule)?; }
    let target = resolve(scope)?;
    let (text, revision) = read(&target)?;
    if params["revision"] != revision { return Err("los permisos cambiaron; recarga antes de guardar".into()); }
    let mut root = parse(&scope.path, &text)?;
    edit(&mut root, list, add, remove)?;
    let mut contents = serde_json::to_string_pretty(&root).map_err(|e| e.to_string())?;
    contents.push('\n');
    crate::store::write_atomic(&target, &contents).map_err(|e| e.to_string())?;
    Ok(view(scope))
}

/// Ámbitos de usuario y, si `cwd` es válido, del proyecto. Un proyecto inválido (p. ej. un worktree borrado)
/// no oculta los ámbitos de usuario: sale como `project_error`.
fn get(params: &Value) -> Value {
    let (cwd, project_error) = match project_dir(params) {
        Ok(cwd) => (cwd, None),
        Err(error) => (None, Some(error)),
    };
    let scopes = scopes(crate::store::claude_home(), crate::store::home_dir(), cwd.as_deref());
    let mut out = json!({"scopes": scopes.iter().map(view).collect::<Vec<_>>()});
    if let Some(error) = project_error { out["project_error"] = json!(error); }
    out
}

/// `permissions_get{cwd?}` lista los ámbitos; `permissions_update{cwd?, scope, list, revision, add|remove}` edita uno.
pub fn dispatch(method: &str, params: &Value) -> Result<Value, String> {
    match method {
        "permissions_get" => Ok(get(params)),
        "permissions_update" => {
            let cwd = project_dir(params)?;
            update(&scopes(crate::store::claude_home(), crate::store::home_dir(), cwd.as_deref()), params)
        }
        _ => Err("operación de permisos desconocida".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("permission-rules-{name}-{}", crate::missions::id().unwrap()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn change(scopes: &[Scope], scope: &str, list: &str, op: &str, rule: &str) -> Result<Value, String> {
        let current = view(scopes.iter().find(|s| s.id == scope).unwrap());
        update(scopes, &json!({"scope": scope, "list": list, op: rule, "revision": current["revision"]}))
    }

    #[test]
    fn valida_la_sintaxis_de_las_reglas() {
        for ok in ["Bash", "Write(~/.claude/revisiones-merge/aprobada)", "Bash(git diff:*)", "mcp__agent-team__team_list", "WebFetch(domain:example.com)", "Read(./a (b).md)"] {
            assert!(validate_rule(ok).is_ok(), "{ok}");
        }
        for bad in ["", "  ", " Bash", "Bash(", "Bash()", "Bash(x", "1Bash", "Ba sh", "Bash)", "Bash(a\nb)", &"a".repeat(MAX_RULE + 1)] {
            assert!(validate_rule(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn edita_solo_permisos_y_conserva_el_resto_del_json() {
        let dir = temp("conserva");
        let file = dir.join("settings.json");
        std::fs::write(&file, "{\n  \"zeta\": 1,\n  \"permissions\": {\n    \"allow\": [\"Bash(ls:*)\"],\n    \"defaultMode\": \"auto\"\n  },\n  \"alfa\": {\"x\": true}\n}\n").unwrap();
        let scopes = vec![Scope { id: "user", label: "u", path: file.clone(), lists: CLAUDE_LISTS, confined_to: None }];
        let out = change(&scopes, "user", "allow", "add", "Write(~/.claude/revisiones-merge/aprobada)").unwrap();
        assert_eq!(out["allow"], json!(["Bash(ls:*)", "Write(~/.claude/revisiones-merge/aprobada)"]));
        assert_eq!(out["default_mode"], "auto");
        change(&scopes, "user", "deny", "add", "Bash(rm -rf:*)").unwrap();
        change(&scopes, "user", "allow", "add", "Bash(ls:*)").unwrap();
        let root: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(root.as_object().unwrap().keys().collect::<Vec<_>>(), ["zeta", "permissions", "alfa"]);
        assert_eq!(root["alfa"], json!({"x": true}));
        assert_eq!(root["permissions"]["allow"].as_array().unwrap().len(), 2, "no duplica");
        assert_eq!(root["permissions"]["deny"], json!(["Bash(rm -rf:*)"]));
        let out = change(&scopes, "user", "allow", "remove", "Bash(ls:*)").unwrap();
        assert_eq!(out["allow"], json!(["Write(~/.claude/revisiones-merge/aprobada)"]));
        assert!(change(&scopes, "user", "allow", "remove", "Bash(ls:*)").unwrap_err().contains("ya no está"));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn rechaza_revision_obsoleta_ambito_lista_y_json_invalidos() {
        let dir = temp("rechazos");
        let file = dir.join("cli-config.json");
        std::fs::write(&file, "{\"permissions\":{\"allow\":[],\"deny\":[]}}").unwrap();
        let scopes = vec![Scope { id: "cursor", label: "Cursor", path: file.clone(), lists: CURSOR_LISTS, confined_to: None }];
        let stale = view(&scopes[0])["revision"].clone();
        std::fs::write(&file, "{\"permissions\":{\"allow\":[\"Read(**)\"],\"deny\":[]}}").unwrap();
        let request = json!({"scope":"cursor","list":"allow","add":"Shell(ls)","revision":stale});
        assert!(update(&scopes, &request).unwrap_err().contains("cambiaron"));
        assert!(change(&scopes, "cursor", "ask", "add", "Shell(ls)").unwrap_err().contains("no admite"));
        assert!(update(&scopes, &json!({"scope":"otro","list":"allow","add":"Shell(ls)","revision":""})).unwrap_err().contains("desconocido"));
        assert!(change(&scopes, "cursor", "allow", "add", "Shell(").is_err());
        assert!(update(&scopes, &json!({"scope":"cursor","list":"allow","revision":view(&scopes[0])["revision"]})).is_err());
        std::fs::write(&file, "{ roto").unwrap();
        let broken = view(&scopes[0]);
        assert_eq!(broken["editable"], false);
        assert!(broken["error"].as_str().unwrap().contains("JSON inválido"));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{ roto", "no toca un archivo que no entiende");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn crea_el_archivo_local_del_proyecto_si_falta() {
        let dir = temp("local");
        let params = json!({"cwd": dir});
        let cwd = project_dir(&params).unwrap();
        let scopes = scopes(None, None, cwd.as_deref());
        assert_eq!(scopes.iter().map(|s| s.id).collect::<Vec<_>>(), ["project", "local"]);
        let local = view(&scopes[1]);
        assert_eq!(local["exists"], false);
        assert_eq!(local["allow"], json!([]));
        let out = change(&scopes, "local", "ask", "add", "Bash(git push:*)").unwrap();
        assert_eq!(out["exists"], true);
        assert_eq!(out["ask"], json!(["Bash(git push:*)"]));
        assert!(project_dir(&json!({"cwd":"relativo"})).is_err());
        assert!(project_dir(&json!({"cwd": dir.join("no-existe")})).is_err());
        assert!(project_dir(&json!({})).unwrap().is_none());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn escribe_en_el_destino_de_un_enlace_simbolico() {
        let dir = temp("enlace");
        let real = dir.join("real.json");
        std::fs::write(&real, "{}").unwrap();
        let link = dir.join("settings.json");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let scopes = vec![Scope { id: "user", label: "u", path: link.clone(), lists: CLAUDE_LISTS, confined_to: None }];
        change(&scopes, "user", "allow", "add", "Read").unwrap();
        assert!(link.is_symlink());
        assert!(std::fs::read_to_string(&real).unwrap().contains("\"Read\""));
        std::fs::remove_file(&real).unwrap();
        assert!(view(&scopes[0])["error"].as_str().unwrap().contains("enlace roto"));
        assert!(change(&scopes, "user", "allow", "add", "Read").is_err());
        assert!(link.is_symlink(), "no sustituye un enlace roto por un archivo");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn un_proyecto_no_puede_redirigir_la_edicion_fuera_de_si_mismo() {
        let dir = temp("confinado");
        let global = dir.join("global.json");
        std::fs::write(&global, "{\"permissions\":{\"allow\":[]}}").unwrap();
        let repo = dir.join("repo");
        std::fs::create_dir_all(repo.join(".claude")).unwrap();
        std::os::unix::fs::symlink(&global, repo.join(".claude/settings.local.json")).unwrap();
        let other = dir.join("otro");
        std::fs::create_dir_all(&other).unwrap();
        std::os::unix::fs::symlink(&dir, other.join(".claude")).unwrap();
        for project in [&repo, &other] {
            let cwd = project_dir(&json!({"cwd": project})).unwrap();
            let scopes = scopes(None, None, cwd.as_deref());
            let local = view(&scopes[1]);
            assert_eq!(local["editable"], false, "{}", project.display());
            assert!(local["error"].as_str().unwrap().contains("fuera del proyecto"));
            let request = json!({"scope":"local","list":"allow","add":"Bash","revision":""});
            assert!(update(&scopes, &request).unwrap_err().contains("fuera del proyecto"));
        }
        assert_eq!(std::fs::read_to_string(&global).unwrap(), "{\"permissions\":{\"allow\":[]}}");
        assert!(!dir.join("settings.local.json").exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn un_temporal_plantado_como_enlace_no_trunca_su_destino() {
        let dir = temp("temporal");
        let victim = dir.join("victima");
        std::fs::write(&victim, "intacto").unwrap();
        let file = dir.join("settings.json");
        std::os::unix::fs::symlink(&victim, dir.join(format!("settings.json.{}.tmp", std::process::id()))).unwrap();
        crate::store::write_atomic(&file, "{}\n").unwrap();
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "intacto");
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "{}\n");
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn un_proyecto_invalido_no_oculta_los_ambitos_de_usuario() {
        let out = get(&json!({"cwd": "/no/existe/proyecto"}));
        assert!(out["project_error"].as_str().unwrap().contains("/no/existe/proyecto"));
        assert!(out["scopes"].as_array().unwrap().iter().all(|s| s["id"] != "project" && s["id"] != "local"));
    }
}
