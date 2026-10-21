//! Planes guardados (`~/.claude/plans` y `~/.cursor/plans`): listado, búsqueda y visor.

/// Instrucción para que el agente publique fases en un bloque ```plan``` (caja PLAN de la TUI).
pub const PLAN_PROMPT: &str = "Cuando el trabajo tenga varias fases, publica tu plan en un bloque de código con la etiqueta plan, una línea por fase: `- [ ] título` (pendiente), `- [~] título` (en curso), `- [x] título` (hecha). Vuelve a publicar el bloque completo cada vez que una fase cambie de estado y mantén una sola fase en curso a la vez.";

use std::collections::HashSet;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crate::fuzzy;
use crate::insights::{PlanItem, PlanStatus, parse_plan};
use crate::store;

/// Bytes que se leen de cada plan para sacar su título.
const TITLE_PROBE_BYTES: u64 = 4096;
const PLANS_SUBDIR: &str = "plans";

/// Origen del plan (carpeta donde vive).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanSource {
    Claude,
    Cursor,
}

impl PlanSource {
    /// Etiqueta corta para la lista.
    pub fn label(self) -> &'static str {
        match self {
            PlanSource::Claude => "claude",
            PlanSource::Cursor => "cursor",
        }
    }
}

/// Un plan guardado.
#[derive(Debug, Clone, PartialEq)]
pub struct PlanFile {
    pub path: PathBuf,
    /// Primer encabezado del Markdown, o el nombre del archivo si no tiene.
    pub title: String,
    /// Última modificación, en segundos Unix.
    pub modified: u64,
    pub source: PlanSource,
}

/// Carpeta de planes de Claude.
pub fn plans_dir(claude_home: &Path) -> PathBuf {
    claude_home.join(PLANS_SUBDIR)
}

/// Carpeta de planes de Cursor (`~/.cursor/plans`).
pub fn cursor_plans_dir(home: &Path) -> PathBuf {
    home.join(".cursor").join(PLANS_SUBDIR)
}

/// Planes del proyecto (`{cwd}/.cursor/plans`).
pub fn project_cursor_plans_dir(cwd: &Path) -> PathBuf {
    cwd.join(".cursor").join(PLANS_SUBDIR)
}

/// Carpetas Cursor visibles para una sesión (global y del proyecto). Claude se filtra aparte.
pub fn plan_dirs_for_cwd(cwd: &Path) -> Vec<(PathBuf, PlanSource)> {
    let mut dirs = Vec::new();
    if let Some(h) = store::home_dir() {
        dirs.push((cursor_plans_dir(&h), PlanSource::Cursor));
    }
    dirs.push((project_cursor_plans_dir(cwd), PlanSource::Cursor));
    dirs
}

/// Lista planes de este proyecto: Cursor del cwd/global, y Claude solo si mencionan el cwd.
pub fn list_plans_for_cwd(cwd: &Path) -> Vec<PlanFile> {
    let mut plans = list_plans_from(&plan_dirs_for_cwd(cwd));
    if let Some(h) = store::claude_home() {
        plans.extend(claude_plans_for_cwd(&plans_dir(&h), cwd));
        plans.sort_by_key(|p| std::cmp::Reverse(p.modified));
    }
    plans
}

/// El markdown nombra esta carpeta o el último segmento del proyecto.
pub fn mentions_cwd(text: &str, cwd: &Path) -> bool {
    let cwd_s = cwd.to_string_lossy();
    if !cwd_s.is_empty() && text.contains(cwd_s.as_ref()) {
        return true;
    }
    cwd.file_name().and_then(|n| n.to_str()).is_some_and(|name| name.len() >= 4 && text.contains(name))
}

fn plan_mentions_cwd(path: &Path, cwd: &Path) -> bool {
    fs::read_to_string(path).is_ok_and(|text| mentions_cwd(&text, cwd))
}

/// Planes Claude de `dir` que hablan del cwd.
pub fn claude_plans_for_cwd(dir: &Path, cwd: &Path) -> Vec<PlanFile> {
    list_plans_in(dir, PlanSource::Claude).into_iter().filter(|p| plan_mentions_cwd(&p.path, cwd)).collect()
}

/// Primer encabezado (`# …`) de los primeros bytes del archivo.
fn title_of(path: &Path) -> Option<String> {
    let mut head = String::new();
    fs::File::open(path).ok()?.take(TITLE_PROBE_BYTES).read_to_string(&mut head).ok()?;
    head.lines().find_map(|l| l.trim_start().strip_prefix('#')).map(|t| t.trim_start_matches('#').trim().to_string()).filter(|t| !t.is_empty())
}

/// Lista los planes `.md` de `dir` con el origen dado, el más reciente primero.
///
/// @param dir carpeta de planes.
/// @param source origen a etiquetar.
/// @returns los planes; vacío si la carpeta no existe o no se puede leer.
pub fn list_plans_in(dir: &Path, source: PlanSource) -> Vec<PlanFile> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut plans: Vec<PlanFile> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "md"))
        .map(|path| {
            let modified = fs::metadata(&path).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
            let name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
            PlanFile { title: title_of(&path).unwrap_or(name), path, modified, source }
        })
        .collect();
    plans.sort_by_key(|p| std::cmp::Reverse(p.modified));
    plans
}

/// Lista los planes `.md` de `dir` (origen Claude; solo tests).
#[cfg(test)]
pub fn list_plans(dir: &Path) -> Vec<PlanFile> {
    list_plans_in(dir, PlanSource::Claude)
}

/// Une planes de varias carpetas, sin duplicar la misma ruta canónica.
///
/// @param dirs pares `(carpeta, origen)`.
/// @returns todos los planes, el más reciente primero.
pub fn list_plans_from(dirs: &[(PathBuf, PlanSource)]) -> Vec<PlanFile> {
    let mut seen = HashSet::new();
    let mut plans = Vec::new();
    for (dir, source) in dirs {
        for plan in list_plans_in(dir, *source) {
            let key = fs::canonicalize(&plan.path).unwrap_or_else(|_| plan.path.clone());
            if seen.insert(key) {
                plans.push(plan);
            }
        }
    }
    plans.sort_by_key(|p| std::cmp::Reverse(p.modified));
    plans
}

/// Planes de Claude y Cursor según el entorno del usuario (sin carpeta del proyecto).
pub fn list_all_plans() -> Vec<PlanFile> {
    let mut dirs = Vec::new();
    if let Some(h) = store::claude_home() {
        dirs.push((plans_dir(&h), PlanSource::Claude));
    }
    if let Some(h) = store::home_dir() {
        dirs.push((cursor_plans_dir(&h), PlanSource::Cursor));
    }
    list_plans_from(&dirs)
}

fn yaml_todo_status(line: &str) -> Option<PlanStatus> {
    let s = line.trim();
    let rest = s.strip_prefix("status:")?.trim();
    match rest.trim_matches('"').trim_matches('\'') {
        "pending" => Some(PlanStatus::Pending),
        "in_progress" | "inProgress" => Some(PlanStatus::InProgress),
        "completed" | "done" => Some(PlanStatus::Completed),
        _ => None,
    }
}

fn yaml_todo_content(line: &str) -> Option<String> {
    let s = line.trim();
    let rest = s.strip_prefix("content:")?.trim();
    if let Some(q) = rest.chars().next().filter(|c| *c == '"' || *c == '\'') {
        let inner = rest[1..].split(q).next()?;
        return Some(inner.trim().to_string());
    }
    Some(rest.to_string())
}

/// Fases desde el front matter YAML de un `.plan.md` de Cursor o desde un bloque ```plan```.
pub fn plan_items_from_markdown(text: &str) -> Option<Vec<PlanItem>> {
    if let Some(block) = parse_plan(text) {
        return Some(block);
    }
    let mut items = Vec::new();
    let mut in_todos = false;
    let mut status = PlanStatus::Pending;
    let mut content = String::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed == "todos:" {
            in_todos = true;
            continue;
        }
        if in_todos {
            if trimmed.starts_with("- id:") || trimmed.starts_with("- id ") {
                if !content.is_empty() {
                    items.push(PlanItem { text: content.clone(), status });
                }
                content.clear();
                status = PlanStatus::Pending;
                continue;
            }
            if let Some(s) = yaml_todo_status(trimmed) {
                status = s;
                continue;
            }
            if let Some(c) = yaml_todo_content(trimmed) {
                content = c;
            }
        } else if trimmed.starts_with("## ") {
            let title = trimmed.trim_start_matches('#').trim();
            if !title.is_empty() {
                items.push(PlanItem { text: title.to_string(), status: PlanStatus::Pending });
            }
        }
    }
    if !content.is_empty() {
        items.push(PlanItem { text: content, status });
    }
    (!items.is_empty()).then_some(items)
}

/// Lee un archivo de plan y devuelve sus fases para la caja PLAN.
pub fn plan_items_from_file(path: &Path) -> Option<Vec<PlanItem>> {
    let text = fs::read_to_string(path).ok()?;
    plan_items_from_markdown(&text)
}

/// Plan `.md` más reciente entre las carpetas dadas.
pub fn newest_plan(dirs: &[(PathBuf, PlanSource)]) -> Option<PlanFile> {
    list_plans_from(dirs).into_iter().next()
}

/// Plan Cursor más reciente del proyecto; si no hay, el de `~/.cursor/plans`.
pub fn newest_plan_for_cwd(cwd: &Path) -> Option<PlanFile> {
    if let Some(p) = list_plans_in(&project_cursor_plans_dir(cwd), PlanSource::Cursor).first() {
        return Some(p.clone());
    }
    let mut dirs = Vec::new();
    if let Some(h) = store::home_dir() {
        dirs.push((cursor_plans_dir(&h), PlanSource::Cursor));
    }
    newest_plan(&dirs)
}

/// Metadatos de un `.plan.md` concreto (para enlazarlo a la sesión sin listar carpetas globales).
pub fn plan_file_at(path: &Path, source: PlanSource) -> Option<PlanFile> {
    if !path.is_file() {
        return None;
    }
    let modified = fs::metadata(path).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs());
    let name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Some(PlanFile { title: title_of(path).unwrap_or(name), path: path.to_path_buf(), modified, source })
}

/// Lee el markdown de un plan para el visor F8.
pub fn read_plan_text(path: &Path) -> Result<String, String> {
    fs::read_to_string(path).map_err(|e| format!("no se pudo leer {}: {e}", path.display()))
}

/// Abre el visor: metadatos + texto.
pub fn open_plan_text(path: &Path) -> Result<(PlanFile, String), String> {
    let meta = plan_file_at(path, PlanSource::Cursor).ok_or_else(|| format!("no existe el plan {}", path.display()))?;
    let text = read_plan_text(path)?;
    Ok((meta, text))
}

/// Estado del selector/visor de planes.
#[derive(Debug, Clone, PartialEq)]
pub struct PlansModal {
    pub items: Vec<PlanFile>,
    pub query: String,
    /// Fila elegida entre las que coinciden con la búsqueda.
    pub sel: usize,
    /// `Some((texto, desplazamiento))` mientras se lee un plan.
    pub viewing: Option<(String, u16)>,
    /// Archivo que se está leyendo; `None` si es el borrador de la sesión.
    pub viewing_path: Option<PathBuf>,
}

impl PlansModal {
    pub fn new(items: Vec<PlanFile>) -> PlansModal {
        PlansModal { items, query: String::new(), sel: 0, viewing: None, viewing_path: None }
    }

    /// Muestra un texto en el visor, con su archivo o como borrador de sesión.
    pub fn view_text(&mut self, text: String, path: Option<PathBuf>) {
        self.viewing = Some((text, 0));
        self.viewing_path = path;
    }

    /// Cierra el visor y vuelve a la lista.
    pub fn close_view(&mut self) {
        self.viewing = None;
        self.viewing_path = None;
    }

    /// Índices en `items` de los planes que coinciden con la búsqueda.
    pub fn matches(&self) -> Vec<usize> {
        let texts: Vec<String> = self.items.iter().map(|p| format!("{} {} {}", p.title, p.source.label(), p.path.file_name().map(|n| n.to_string_lossy()).unwrap_or_default())).collect();
        fuzzy::filter(&self.query, &texts)
    }

    /// Plan elegido, si hay alguno visible.
    pub fn selected(&self) -> Option<&PlanFile> {
        self.matches().get(self.sel).map(|i| &self.items[*i])
    }

    /// Abre el plan elegido en el visor.
    ///
    /// @returns `Err` legible si no hay plan elegido o no se puede leer.
    pub fn open_selected(&mut self) -> Result<(), String> {
        let plan = self.selected().ok_or("no hay ningún plan elegido")?;
        let path = plan.path.clone();
        let text = fs::read_to_string(&path).map_err(|e| format!("no se pudo leer {}: {e}", path.display()))?;
        self.view_text(text, Some(path));
        Ok(())
    }

    /// Mueve la selección o el desplazamiento del visor.
    pub fn move_by(&mut self, delta: isize) {
        match &mut self.viewing {
            Some((_, scroll)) => *scroll = scroll.saturating_add_signed(delta as i16),
            None => self.sel = self.sel.saturating_add_signed(delta).min(self.matches().len().saturating_sub(1)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("atc-plans-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).expect("dir");
        d
    }

    #[test]
    fn lista_md_con_titulo_y_orden_por_fecha() {
        let d = dir("lista");
        fs::write(d.join("viejo.md"), "intro\n## Migrar la base\n").expect("viejo");
        std::thread::sleep(std::time::Duration::from_millis(1100));
        fs::write(d.join("nuevo-plan.md"), "sin encabezado").expect("nuevo");
        fs::write(d.join("nota.txt"), "# no es plan").expect("txt");
        let plans = list_plans(&d);
        assert_eq!(plans.iter().map(|p| p.title.as_str()).collect::<Vec<_>>(), ["nuevo-plan", "Migrar la base"]);
        assert!(list_plans(Path::new("/no/existe")).is_empty());
    }

    #[test]
    fn une_claude_y_cursor_sin_duplicar_ruta() {
        let claude = dir("mix-claude");
        let cursor = dir("mix-cursor");
        fs::write(claude.join("a.md"), "# De Claude\n").expect("a");
        fs::write(cursor.join("b.md"), "# De Cursor\n").expect("b");
        // Mismo contenido en dos sitios: dos entradas; misma ruta canónica solo una.
        let same = claude.join("shared.md");
        fs::write(&same, "# Compartido\n").expect("shared");
        let plans = list_plans_from(&[(claude.clone(), PlanSource::Claude), (cursor, PlanSource::Cursor), (claude, PlanSource::Claude)]);
        assert_eq!(plans.len(), 3, "{plans:?}");
        assert!(plans.iter().any(|p| p.title == "De Claude" && p.source == PlanSource::Claude));
        assert!(plans.iter().any(|p| p.title == "De Cursor" && p.source == PlanSource::Cursor));
        assert_eq!(plans.iter().filter(|p| p.title == "Compartido").count(), 1);
    }

    #[test]
    fn parsea_todos_yaml_de_cursor() {
        let sample = "---\ntodos:\n  - id: a\n    content: \"Hacer login\"\n    status: pending\n  - id: b\n    content: \"Probar API\"\n    status: in_progress\n---\n# Título\n";
        let items = plan_items_from_markdown(sample).expect("todos");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].text, "Hacer login");
        assert_eq!(items[1].status, PlanStatus::InProgress);
    }

    #[test]
    fn busca_abre_y_desplaza() {
        let d = dir("visor");
        fs::write(d.join("a.md"), "# Login con OAuth\npaso").expect("a");
        fs::write(d.join("b.md"), "# Caché de imágenes").expect("b");
        let mut m = PlansModal::new(list_plans(&d));
        m.query = "oauth".into();
        assert_eq!(m.selected().map(|p| p.title.as_str()), Some("Login con OAuth"));
        m.move_by(5);
        assert_eq!(m.sel, 0, "no pasa de la última fila");
        m.open_selected().expect("abre");
        assert!(m.viewing.as_ref().is_some_and(|(t, s)| t.contains("paso") && *s == 0));
        m.move_by(3);
        m.move_by(-10);
        assert_eq!(m.viewing.as_ref().map(|v| v.1), Some(0));
        m.query = "zzz".into();
        m.close_view();
        assert!(m.viewing_path.is_none());
        assert!(m.open_selected().is_err());
    }

    #[test]
    fn claude_solo_lista_planes_que_mencionan_el_cwd() {
        let d = dir("claude-cwd");
        let cwd = Path::new("/home/wiwo/vacio/agent-team-claude");
        fs::write(d.join("procasa.md"), "# Plan · paridad neo wiwo en ProCasa\nWorktree `/home/wiwo/procasarebuild-wt-estilo-neo-wiwo`\n").expect("ajeno");
        fs::write(d.join("local.md"), "# SAID en curso\nTrabajar en /home/wiwo/vacio/agent-team-claude\n").expect("local");
        let listed = claude_plans_for_cwd(&d, cwd);
        assert_eq!(listed.iter().map(|p| p.title.as_str()).collect::<Vec<_>>(), ["SAID en curso"]);
        assert!(!mentions_cwd("# ProCasa T7\n", cwd));
        assert!(mentions_cwd("agent-team-claude SAID", cwd));
    }
}
