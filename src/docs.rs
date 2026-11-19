//! Documentación del proyecto de la pestaña activa (`README.md` + `docs/**/*.md`): listado, búsqueda y visor.
//!
//! Lee el frontmatter que deja la skill `normalizar-docs` (`title`, `description`, `order`); sin él, usa el
//! primer encabezado o el nombre del archivo.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use crate::fuzzy;

const DOCS_SUBDIR: &str = "docs";
const README: &str = "README.md";
/// Carpeta que deja graphify; también es el grupo con el que se lista su reporte.
pub const GRAPH_DIR: &str = "graphify-out";
/// Reporte de graphify dentro de `GRAPH_DIR`.
const GRAPH_REPORT: &str = "GRAPH_REPORT.md";
/// Título con el que se lista el reporte de graphify.
const GRAPH_TITLE: &str = "Reporte del grafo";
/// Profundidad máxima bajo `docs/` (1 = archivos directos).
const MAX_DEPTH: usize = 4;
/// Tope de documentos listados, para no recorrer árboles enormes.
const MAX_DOCS: usize = 500;
/// Bytes que se leen de cada doc para sacar su frontmatter o título.
const HEAD_PROBE_BYTES: u64 = 4096;
/// Tamaño máximo de un doc que se abre en el visor.
pub(crate) const MAX_OPEN_BYTES: u64 = 1024 * 1024;
/// Orden de los docs sin `order`: después de los numerados.
const NO_ORDER: u32 = u32::MAX;

/// Un documento del proyecto.
#[derive(Debug, Clone, PartialEq)]
pub struct DocFile {
    pub path: PathBuf,
    /// Ruta relativa a la raíz del proyecto, con `/`.
    pub rel: String,
    /// Carpeta bajo `docs/` (vacía para `README.md` y los docs directos).
    pub group: String,
    pub title: String,
    pub description: String,
    pub order: u32,
}

/// Metadatos del frontmatter que usa la vista.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Meta {
    pub title: Option<String>,
    pub description: Option<String>,
    pub order: Option<u32>,
}

/// Separa el frontmatter (`---` … `---`) del cuerpo.
///
/// @param text contenido completo del Markdown.
/// @returns los metadatos y el cuerpo; sin bloque cerrado, metadatos vacíos y el texto entero.
pub fn parse_frontmatter(text: &str) -> (Meta, &str) {
    let Some(rest) = text.strip_prefix("---\n").or_else(|| text.strip_prefix("---\r\n")) else { return (Meta::default(), text) };
    let mut meta = Meta::default();
    let mut offset = text.len() - rest.len();
    for line in rest.split_inclusive('\n') {
        offset += line.len();
        let line = line.trim_end();
        if line == "---" {
            return (meta, &text[offset..]);
        }
        let Some((key, value)) = line.split_once(':') else { continue };
        let value = value.trim().trim_matches(['"', '\'']).to_string();
        match key.trim() {
            "title" if !value.is_empty() => meta.title = Some(value),
            "description" if !value.is_empty() => meta.description = Some(value),
            "order" => meta.order = value.parse().ok(),
            _ => {}
        }
    }
    (Meta::default(), text)
}

/// Primer encabezado (`# …`) de un texto.
fn first_heading(text: &str) -> Option<String> {
    text.lines().find_map(|l| l.trim_start().strip_prefix('#')).map(|t| t.trim_start_matches('#').trim().to_string()).filter(|t| !t.is_empty())
}

/// Lee el principio del doc y arma su entrada.
fn doc_file(root: &Path, path: PathBuf) -> DocFile {
    let mut head = String::new();
    if let Ok(f) = fs::File::open(&path) {
        let _ = f.take(HEAD_PROBE_BYTES).read_to_string(&mut head);
    }
    let (meta, body) = parse_frontmatter(&head);
    let rel = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/");
    let group = match rel.strip_prefix("docs/") {
        Some(r) => r.rsplit_once('/').map(|(g, _)| g.to_string()).unwrap_or_default(),
        None if rel.starts_with(&format!("{GRAPH_DIR}/")) => GRAPH_DIR.to_string(),
        None => String::new(),
    };
    let name = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    DocFile {
        title: meta.title.or_else(|| first_heading(body)).unwrap_or(name),
        description: meta.description.unwrap_or_default(),
        order: meta.order.unwrap_or(NO_ORDER),
        rel,
        group,
        path,
    }
}

/// Recorre `dir` sin seguir symlinks ni entrar en carpetas ocultas, acumulando los `.md`.
fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.filter_map(Result::ok) {
        if out.len() >= MAX_DOCS {
            return;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let path = entry.path();
        let hidden = entry.file_name().to_string_lossy().starts_with('.');
        if kind.is_dir() && !hidden && depth < MAX_DEPTH {
            walk(&path, depth + 1, out);
        } else if kind.is_file() && path.extension().is_some_and(|x| x == "md") {
            out.push(path);
        }
    }
}

/// Lista la documentación de un proyecto: `README.md` primero, luego `docs/` por carpeta, `order` y nombre,
/// y el reporte de graphify (`graphify-out/GRAPH_REPORT.md`) si el proyecto tiene grafo.
///
/// @param root raíz del proyecto (cwd de la sesión).
/// @returns los docs; vacío si no hay README, `docs/` ni reporte legibles.
pub fn list_docs(root: &Path) -> Vec<DocFile> {
    let is_file = |p: &Path| fs::symlink_metadata(p).is_ok_and(|m| m.is_file());
    let mut paths = Vec::new();
    let readme = root.join(README);
    if is_file(&readme) {
        paths.push(readme);
    }
    walk(&root.join(DOCS_SUBDIR), 1, &mut paths);
    let report = root.join(GRAPH_DIR).join(GRAPH_REPORT);
    if is_file(&report) {
        paths.push(report.clone());
    }
    let mut docs: Vec<DocFile> = paths.into_iter().map(|p| doc_file(root, p)).collect();
    // graphify titula su reporte «Graph Report - <ruta> (<fecha>)»: en la lista se muestra con nombre propio.
    for doc in docs.iter_mut().filter(|d| d.path == report) {
        doc.title = GRAPH_TITLE.to_string();
    }
    docs.sort_by(|a, b| (a.rel != README, &a.group, a.order, &a.rel).cmp(&(b.rel != README, &b.group, b.order, &b.rel)));
    docs
}

/// Estado del selector/visor de docs.
#[derive(Debug, Clone, PartialEq)]
pub struct DocsModal {
    /// Nombre del proyecto, para el título.
    pub project: String,
    pub items: Vec<DocFile>,
    pub query: String,
    /// Fila elegida entre las que coinciden con la búsqueda.
    pub sel: usize,
    /// `Some((cuerpo sin frontmatter, desplazamiento))` mientras se lee un doc.
    pub viewing: Option<(String, u16)>,
}

impl DocsModal {
    pub fn new(project: String, items: Vec<DocFile>) -> DocsModal {
        DocsModal { project, items, query: String::new(), sel: 0, viewing: None }
    }

    /// Índices en `items` de los docs que coinciden con la búsqueda.
    pub fn matches(&self) -> Vec<usize> {
        let texts: Vec<String> = self.items.iter().map(|d| format!("{} {} {}", d.title, d.description, d.rel)).collect();
        fuzzy::filter(&self.query, &texts)
    }

    /// Doc elegido, si hay alguno visible.
    pub fn selected(&self) -> Option<&DocFile> {
        self.matches().get(self.sel).map(|i| &self.items[*i])
    }

    /// Abre el doc elegido en el visor, sin su frontmatter.
    ///
    /// @returns `Err` legible si no hay doc elegido, es demasiado grande o no se puede leer.
    pub fn open_selected(&mut self) -> Result<(), String> {
        let doc = self.selected().ok_or("no hay ningún documento elegido")?;
        let size = fs::metadata(&doc.path).map_err(|e| format!("no se pudo leer {}: {e}", doc.rel))?.len();
        if size > MAX_OPEN_BYTES {
            return Err(format!("{} es demasiado grande para el visor ({} KiB)", doc.rel, size / 1024));
        }
        let text = fs::read_to_string(&doc.path).map_err(|e| format!("no se pudo leer {}: {e}", doc.rel))?;
        let body = parse_frontmatter(&text).1.to_string();
        self.viewing = Some((body, 0));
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
        let d = std::env::temp_dir().join(format!("atc-docs-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).expect("dir");
        d
    }

    #[test]
    fn frontmatter_valido_ausente_y_sin_cerrar() {
        let (meta, body) = parse_frontmatter("---\ntitle: Arquitectura\ndescription: \"Módulos\"\norder: 20\n---\n# Cuerpo\n");
        assert_eq!(meta, Meta { title: Some("Arquitectura".into()), description: Some("Módulos".into()), order: Some(20) });
        assert_eq!(body, "# Cuerpo\n");
        assert_eq!(parse_frontmatter("# Solo texto"), (Meta::default(), "# Solo texto"));
        let open = "---\ntitle: X\n# sin cierre";
        assert_eq!(parse_frontmatter(open), (Meta::default(), open));
        assert_eq!(parse_frontmatter("---\r\norder: no\r\n---\r\nb").0.order, None);
    }

    #[test]
    fn lista_readme_primero_y_ordena_por_carpeta_y_order() {
        let d = dir("lista");
        fs::create_dir_all(d.join("docs/decisiones")).expect("subdir");
        fs::create_dir_all(d.join("docs/.oculta")).expect("oculta");
        fs::write(d.join("README.md"), "# Proyecto").expect("readme");
        fs::write(d.join("docs/uso.md"), "---\ntitle: Uso\norder: 10\n---\n").expect("uso");
        fs::write(d.join("docs/index.md"), "---\ntitle: Inicio\ndescription: Portada\norder: 0\n---\n").expect("index");
        fs::write(d.join("docs/notas.md"), "intro\n## Notas sueltas").expect("notas");
        fs::write(d.join("docs/decisiones/0001-rust.md"), "---\ntitle: Usar Rust\norder: 1\n---\n").expect("adr");
        fs::write(d.join("docs/.oculta/x.md"), "# no").expect("oculta");
        fs::write(d.join("docs/imagen.png"), "png").expect("png");
        let docs = list_docs(&d);
        let titles: Vec<&str> = docs.iter().map(|x| x.title.as_str()).collect();
        assert_eq!(titles, ["Proyecto", "Inicio", "Uso", "Notas sueltas", "Usar Rust"]);
        assert_eq!(docs[1].description, "Portada");
        assert_eq!(docs[4].group, "decisiones");
        assert_eq!(docs[4].rel, "docs/decisiones/0001-rust.md");
    }

    #[test]
    fn lista_el_reporte_de_graphify_en_su_grupo() {
        let d = dir("grafo");
        fs::create_dir_all(d.join("graphify-out")).expect("grafo");
        fs::write(d.join("README.md"), "# Proyecto").expect("readme");
        fs::write(d.join("graphify-out/GRAPH_REPORT.md"), "# Graph Report").expect("reporte");
        fs::write(d.join("graphify-out/otro.md"), "# no").expect("otro");
        let docs = list_docs(&d);
        let rels: Vec<&str> = docs.iter().map(|x| x.rel.as_str()).collect();
        assert_eq!(rels, ["README.md", "graphify-out/GRAPH_REPORT.md"]);
        assert_eq!((docs[1].group.as_str(), docs[1].title.as_str()), (GRAPH_DIR, GRAPH_TITLE));
    }

    #[test]
    fn proyecto_vacio_o_inexistente() {
        assert!(list_docs(&dir("vacio")).is_empty());
        assert!(list_docs(Path::new("/no/existe")).is_empty());
    }

    #[test]
    fn busca_abre_sin_frontmatter_y_desplaza() {
        let d = dir("visor");
        fs::create_dir_all(d.join("docs")).expect("docs");
        fs::write(d.join("docs/a.md"), "---\ntitle: Arquitectura\ndescription: módulos y flujo\n---\n# Arquitectura\ncuerpo").expect("a");
        fs::write(d.join("docs/b.md"), "# Desarrollo").expect("b");
        let mut m = DocsModal::new("demo".into(), list_docs(&d));
        m.query = "flujo".into();
        assert_eq!(m.selected().map(|x| x.title.as_str()), Some("Arquitectura"));
        m.move_by(5);
        assert_eq!(m.sel, 0, "no pasa de la última fila");
        m.open_selected().expect("abre");
        assert!(m.viewing.as_ref().is_some_and(|(t, s)| t.starts_with("# Arquitectura") && !t.contains("description") && *s == 0));
        m.move_by(3);
        m.move_by(-10);
        assert_eq!(m.viewing.as_ref().map(|v| v.1), Some(0));
        m.viewing = None;
        m.query = "zzz".into();
        assert!(m.open_selected().is_err());
    }
}
