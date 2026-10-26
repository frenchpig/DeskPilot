//! Selector de carpetas de «agregar proyecto»: el campo es a la vez la ruta y el buscador.
//!
//! La ruta escrita se parte en carpeta base (hasta la última `/`) y filtro (lo que sigue); la
//! lista muestra las subcarpetas de la base que coinciden con el filtro.

use std::fs;
use std::path::{Path, PathBuf};

use crossterm::event::KeyEvent;
use unicode_width::UnicodeWidthStr;

use crate::fuzzy;
use crate::input::Editor;
use crate::store::expand_tilde_with;

/// Máximo de subcarpetas que se leen de un directorio.
const MAX_ENTRIES: usize = 500;

/// Estado del selector.
pub struct PathPicker {
    pub editor: Editor,
    /// Fila elegida: 0 = abrir la ruta escrita, 1.. = subcarpetas que coinciden.
    pub sel: usize,
    pub error: Option<String>,
    home: Option<PathBuf>,
    /// Última carpeta base leída y sus subcarpetas, para no releerla en cada tecla.
    cache: Option<(PathBuf, Vec<String>)>,
}

impl PathPicker {
    /// Selector que arranca en `~/` (o en `/` si no hay carpeta personal).
    pub fn new(home: Option<PathBuf>) -> Self {
        let mut editor = Editor::new();
        editor.set_text(if home.is_some() { "~/" } else { "/" });
        let mut picker = PathPicker { editor, sel: 0, error: None, home, cache: None };
        picker.refresh();
        picker
    }

    /// Ruta escrita tal cual.
    pub fn text(&self) -> String {
        self.editor.text()
    }

    /// Carpeta base escrita (con `~` sin expandir), p. ej. `~/vacio/`.
    pub fn base_text(&self) -> String {
        split_input(&self.text()).0
    }

    /// Subcarpetas de la base que coinciden con el filtro, de mejor a peor.
    pub fn matches(&self) -> Vec<&str> {
        let Some((_, names)) = &self.cache else { return Vec::new() };
        let filter = split_input(&self.text()).1;
        let visible: Vec<&str> = names.iter().map(String::as_str).filter(|n| !n.starts_with('.') || filter.starts_with('.')).collect();
        fuzzy::filter(&filter, &visible).into_iter().map(|i| visible[i]).collect()
    }

    /// Subcarpeta de la fila elegida; con la fila 0, la mejor coincidencia (para Tab).
    pub fn target(&self) -> Option<String> {
        self.matches().get(self.sel.saturating_sub(1)).map(|s| (*s).to_string())
    }

    /// Entra en la subcarpeta `name` de la base: la ruta pasa a `base/name/`.
    pub fn enter(&mut self, name: &str) {
        let text = format!("{}{name}/", self.base_text());
        self.set_text(&text);
    }

    /// Sube un nivel si el filtro está vacío; devuelve `false` si no hizo nada.
    pub fn up(&mut self) -> bool {
        let text = self.text();
        let (base, filter) = split_input(&text);
        if !filter.is_empty() || base.is_empty() || base == "/" {
            return false;
        }
        let parent = match (base.as_str(), &self.home) {
            ("~/", Some(home)) => home.parent().map(|p| with_slash(&p.to_string_lossy())),
            _ => Some(split_input(base.trim_end_matches('/')).0),
        };
        match parent {
            Some(p) => {
                self.set_text(&p);
                true
            }
            None => false,
        }
    }

    /// El cursor está al final de la ruta (→ entra en la carpeta en vez de mover el cursor).
    pub fn cursor_at_end(&self) -> bool {
        self.editor.cursor().1 >= self.text().width()
    }

    /// Pasa la tecla al campo de texto y actualiza la lista.
    pub fn edit_key(&mut self, key: KeyEvent) {
        self.editor.handle_key(key);
        self.after_edit();
    }

    /// Inserta texto pegado en el cursor.
    pub fn insert_str(&mut self, text: &str) {
        self.editor.insert_str(text);
        self.after_edit();
    }

    fn set_text(&mut self, text: &str) {
        self.editor.set_text(text);
        self.after_edit();
    }

    fn after_edit(&mut self) {
        self.sel = 0;
        self.error = None;
        self.refresh();
    }

    /// Relee la carpeta base si cambió.
    fn refresh(&mut self) {
        let base = split_input(&self.text()).0;
        let dir = if base.is_empty() { PathBuf::from(".") } else { expand_tilde_with(&base, self.home.as_deref()) };
        if self.cache.as_ref().is_some_and(|(d, _)| *d == dir) {
            return;
        }
        let names = subdirs(&dir);
        self.cache = Some((dir, names));
    }
}

/// Parte la ruta en carpeta base (hasta la última `/`, incluida) y filtro. `~` solo es `~/`.
fn split_input(input: &str) -> (String, String) {
    if input == "~" {
        return ("~/".into(), String::new());
    }
    match input.rfind('/') {
        Some(i) => (input[..=i].to_string(), input[i + 1..].to_string()),
        None => (String::new(), input.to_string()),
    }
}

fn with_slash(path: &str) -> String {
    if path.ends_with('/') { path.to_string() } else { format!("{path}/") }
}

/// Nombres de las subcarpetas de `dir` (siguiendo enlaces), sin distinguir mayúsculas al ordenar.
/// Si la carpeta no existe o no se puede leer devuelve una lista vacía.
pub(crate) fn subdirs(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut names: Vec<String> = entries
        .filter_map(Result::ok)
        .filter(|e| fs::metadata(e.path()).is_ok_and(|m| m.is_dir()))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .take(MAX_ENTRIES)
        .collect();
    names.sort_by_key(|n| n.to_lowercase());
    names
}

#[cfg(test)]
mod tests {
    use super::*;
    use crossterm::event::{KeyCode, KeyModifiers};

    fn tree(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("atc-pathpick-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        for sub in ["vacio/agent", "vacio/gestor", "Documentos", ".config"] {
            fs::create_dir_all(d.join(sub)).expect("crear carpeta");
        }
        fs::write(d.join("nota.txt"), "x").expect("crear archivo");
        d
    }

    fn type_str(p: &mut PathPicker, s: &str) {
        for c in s.chars() {
            p.edit_key(KeyEvent::new(KeyCode::Char(c), KeyModifiers::NONE));
        }
    }

    #[test]
    fn parte_base_y_filtro() {
        assert_eq!(split_input("~"), ("~/".into(), String::new()));
        assert_eq!(split_input("~/"), ("~/".into(), String::new()));
        assert_eq!(split_input("~/vacio/ag"), ("~/vacio/".into(), "ag".into()));
        assert_eq!(split_input("/etc"), ("/".into(), "etc".into()));
        assert_eq!(split_input("rel"), (String::new(), "rel".into()));
    }

    #[test]
    fn arranca_en_home_sin_ocultas_ni_archivos() {
        let home = tree("inicio");
        let p = PathPicker::new(Some(home.clone()));
        assert_eq!(p.text(), "~/");
        assert_eq!(p.matches(), vec!["Documentos", "vacio"]);
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn ocultas_si_el_filtro_empieza_por_punto() {
        let home = tree("ocultas");
        let mut p = PathPicker::new(Some(home.clone()));
        type_str(&mut p, ".");
        assert_eq!(p.matches(), vec![".config"]);
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn filtra_entra_y_sube() {
        let home = tree("navegar");
        let mut p = PathPicker::new(Some(home.clone()));
        type_str(&mut p, "vac");
        assert_eq!(p.target().as_deref(), Some("vacio"), "con la fila 0, Tab usa la mejor coincidencia");
        p.enter("vacio");
        assert_eq!(p.text(), "~/vacio/");
        assert_eq!(p.matches(), vec!["agent", "gestor"]);
        assert!(p.up());
        assert_eq!(p.text(), "~/");
        assert!(p.up(), "desde ~ sube a la carpeta padre de home");
        assert_eq!(p.text(), with_slash(&home.parent().expect("padre").to_string_lossy()));
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn no_sube_con_filtro_ni_desde_la_raiz() {
        let home = tree("raiz");
        let mut p = PathPicker::new(Some(home.clone()));
        type_str(&mut p, "va");
        assert!(!p.up());
        let mut root = PathPicker::new(None);
        assert_eq!(root.text(), "/");
        assert!(!root.up());
        let _ = fs::remove_dir_all(home);
    }

    #[test]
    fn carpeta_inexistente_da_lista_vacia() {
        let mut p = PathPicker::new(None);
        p.insert_str("no/existe/seguro/");
        assert!(p.matches().is_empty());
        assert!(p.target().is_none());
    }
}
