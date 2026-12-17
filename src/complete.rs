//! Autocompletado de la entrada: `/comando` al principio del mensaje y `@archivo` en cualquier parte.

use std::collections::BTreeSet;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use agent_team_platform::console::HideWindow;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use crate::event::SlashCommand;
use crate::fuzzy;

/// Máximo de archivos que se indexan por proyecto.
pub const MAX_FILES: usize = 20_000;
/// Sugerencias que se muestran a la vez.
pub const MAX_ITEMS: usize = 8;
/// Carpetas que no se recorren cuando el proyecto no es un repositorio git.
const SKIP_DIRS: [&str; 10] = [".git", "target", "node_modules", "dist", "build", ".next", "vendor", "__pycache__", "graphify-out", ".venv"];

/// Qué se está completando.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Command,
    File,
}

/// Una sugerencia.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Item {
    /// Texto que reemplaza la palabra (incluye `/` o `@` y un espacio final).
    pub insert: String,
    pub label: String,
    pub detail: String,
}

/// Lista de sugerencias para la palabra que termina en el cursor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Popup {
    pub kind: Kind,
    /// Fila y columna donde empieza la palabra que se reemplaza.
    pub row: usize,
    pub start: usize,
    /// Palabra escrita (con su `/` o `@`), para no volver a abrir una lista descartada con Esc.
    pub word: String,
    pub items: Vec<Item>,
    pub sel: usize,
}

impl Popup {
    /// Mueve la selección en círculo.
    pub fn move_by(&mut self, delta: isize) {
        let n = self.items.len() as isize;
        if n > 0 {
            self.sel = (self.sel as isize + delta).rem_euclid(n) as usize;
        }
    }

    /// Sugerencia elegida.
    pub fn selected(&self) -> Option<&Item> {
        self.items.get(self.sel)
    }
}

/// Archivos del proyecto (relativos a `root`) y sus carpetas (terminadas en `/`), las más cortas primero.
///
/// Usa `git ls-files` si es un repositorio (respeta `.gitignore`); si no, recorre el árbol saltando `SKIP_DIRS`.
/// Bloquea: llamarlo fuera del hilo de la interfaz.
///
/// @param root carpeta del proyecto.
/// @param limit máximo de archivos.
pub fn file_index(root: &Path, limit: usize) -> Vec<String> {
    let files = git_files(root, limit).unwrap_or_else(|| walk(root, limit));
    let mut all: BTreeSet<String> = BTreeSet::new();
    for file in files.into_iter().take(limit) {
        let mut dir = Path::new(&file).parent();
        while let Some(d) = dir.filter(|d| !d.as_os_str().is_empty()) {
            all.insert(format!("{}/", d.display()));
            dir = d.parent();
        }
        all.insert(file);
    }
    let mut out: Vec<String> = all.into_iter().collect();
    out.sort_by(|a, b| a.matches('/').count().cmp(&b.matches('/').count()).then(a.len().cmp(&b.len())).then(a.cmp(b)));
    out
}

/// Archivos de un repositorio según git; deja de leer (y corta git) al llegar a `limit`.
fn git_files(root: &Path, limit: usize) -> Option<Vec<String>> {
    if !root.join(".git").exists() {
        return None;
    }
    let mut child = Command::new("git")
        .arg("-C")
        .arg(root)
        .args(["ls-files", "--cached", "--others", "--exclude-standard"])
        .hide_window()
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let stdout = child.stdout.take()?;
    let files: Vec<String> = BufReader::new(stdout).lines().map_while(Result::ok).take(limit).collect();
    let full = files.len() >= limit;
    if full {
        let _ = child.kill();
    }
    let ok = child.wait().ok()?.success();
    (ok || full).then_some(files)
}

/// Cuánto vale un índice ya hecho antes de volver a leer el proyecto.
const INDEX_TTL: Duration = Duration::from_secs(120);

type SharedIndex = Arc<Vec<String>>;

static INDEXES: Mutex<Vec<(PathBuf, Instant, SharedIndex)>> = Mutex::new(Vec::new());

/// Índice de archivos del proyecto compartido entre pestañas: si otra lo leyó hace poco, se reutiliza.
///
/// Bloquea la primera vez (llamarlo fuera del hilo de la interfaz).
///
/// @param root carpeta del proyecto.
/// @returns el índice, compartido.
pub fn shared_index(root: &Path) -> SharedIndex {
    let fresh = |at: &Instant| at.elapsed() < INDEX_TTL;
    if let Ok(cache) = INDEXES.lock()
        && let Some((_, _, index)) = cache.iter().find(|(p, at, _)| p == root && fresh(at))
    {
        return Arc::clone(index);
    }
    let index = Arc::new(file_index(root, MAX_FILES));
    if let Ok(mut cache) = INDEXES.lock() {
        cache.retain(|(p, at, _)| p != root && fresh(at));
        if cache.len() >= 8 { cache.remove(0); }
        cache.push((root.to_path_buf(), Instant::now(), Arc::clone(&index)));
    }
    index
}

fn walk(root: &Path, limit: usize) -> Vec<String> {
    let mut out = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(dir) = pending.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            match entry.file_type() {
                Ok(t) if t.is_dir() && !SKIP_DIRS.contains(&name.as_str()) => pending.push(path),
                Ok(t) if t.is_file() => {
                    if let Ok(rel) = path.strip_prefix(root) {
                        out.push(rel.display().to_string());
                    }
                    if out.len() >= limit {
                        return out;
                    }
                }
                _ => {}
            }
        }
    }
    out
}

/// Texto que se inserta para un archivo: `@ruta` o `@"ruta con espacios"`, más un espacio.
fn mention(path: &str) -> String {
    if path.contains(' ') { format!("@\"{path}\" ") } else { format!("@{path} ") }
}

/// Sugerencias para la palabra que termina en el cursor, si es un `/comando` (solo al principio del mensaje) o un `@archivo`.
///
/// @param row fila del cursor.
/// @param start columna donde empieza la palabra.
/// @param word la palabra.
/// @param commands comandos de la sesión.
/// @param files índice de archivos del proyecto.
/// @returns la lista, o `None` si no hay nada que sugerir.
pub fn suggest(row: usize, start: usize, word: &str, commands: &[SlashCommand], files: &[String]) -> Option<Popup> {
    let (kind, items) = if let Some(query) = word.strip_prefix('/').filter(|_| row == 0 && start == 0) {
        let names: Vec<&str> = commands.iter().map(|c| c.name.as_str()).collect();
        let items = fuzzy::filter(query, &names)
            .into_iter()
            .take(MAX_ITEMS)
            .map(|i| Item { insert: format!("/{} ", commands[i].name), label: format!("/{}", commands[i].name), detail: commands[i].description.clone() })
            .collect();
        (Kind::Command, items)
    } else {
        let query = word.strip_prefix('@')?;
        let items = fuzzy::filter(query, files).into_iter().take(MAX_ITEMS).map(|i| Item { insert: mention(&files[i]), label: files[i].clone(), detail: String::new() }).collect();
        (Kind::File, items)
    };
    let items: Vec<Item> = items;
    (!items.is_empty()).then(|| Popup { kind, row, start, word: word.to_string(), items, sel: 0 })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cmd(name: &str, description: &str) -> SlashCommand {
        SlashCommand { name: name.into(), description: description.into() }
    }

    #[test]
    fn sugiere_comandos_solo_al_principio() {
        let commands = [cmd("compact", "Compacta"), cmd("commit", "Commitea"), cmd("clear", "")];
        let p = suggest(0, 0, "/com", &commands, &[]).expect("popup");
        assert_eq!(p.kind, Kind::Command);
        assert_eq!(p.items.iter().map(|i| i.label.as_str()).collect::<Vec<_>>(), ["/compact", "/commit"]);
        assert_eq!(p.items[0].insert, "/compact ");
        assert!(suggest(0, 5, "/com", &commands, &[]).is_none(), "en medio del texto no es comando");
        assert!(suggest(1, 0, "/com", &commands, &[]).is_none());
        assert!(suggest(0, 0, "/zzz", &commands, &[]).is_none());
        assert!(suggest(0, 0, "hola", &commands, &[]).is_none());
    }

    #[test]
    fn sugiere_archivos_con_arroba_y_entrecomilla_espacios() {
        let files = ["src/".to_string(), "src/main.rs".to_string(), "docs/mi plan.md".to_string()];
        let p = suggest(0, 6, "@main", &[], &files).expect("popup");
        assert_eq!(p.kind, Kind::File);
        assert_eq!(p.items[0].insert, "@src/main.rs ");
        assert_eq!(suggest(0, 0, "@plan", &[], &files).expect("plan").items[0].insert, "@\"docs/mi plan.md\" ");
        assert_eq!(suggest(0, 0, "@", &[], &files).expect("todos").items.len(), 3);
    }

    #[test]
    fn la_seleccion_da_la_vuelta() {
        let mut p = suggest(0, 0, "@", &[], &["a".to_string(), "b".to_string()]).expect("popup");
        p.move_by(-1);
        assert_eq!(p.selected().map(|i| i.label.as_str()), Some("b"));
        p.move_by(1);
        assert_eq!(p.sel, 0);
    }

    #[test]
    fn indexa_archivos_y_carpetas_sin_las_ignoradas() {
        let root = std::env::temp_dir().join(format!("atc-index-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("src/ui")).expect("dirs");
        std::fs::create_dir_all(root.join("target/debug")).expect("target");
        std::fs::write(root.join("src/ui/mod.rs"), "").expect("mod");
        std::fs::write(root.join("README.md"), "").expect("readme");
        std::fs::write(root.join("target/debug/x"), "").expect("x");
        let index = file_index(&root, 100);
        assert_eq!(index, ["README.md", "src/", "src/ui/", "src/ui/mod.rs"]);
        assert_eq!(file_index(&root, 1).len(), 1, "respeta el límite");
    }

    #[test]
    fn el_indice_se_comparte_entre_pestanas_del_mismo_proyecto() {
        let root = std::env::temp_dir().join(format!("atc-indice-compartido-{}", std::process::id()));
        std::fs::create_dir_all(&root).expect("dir");
        std::fs::write(root.join("a.txt"), "x").expect("archivo");
        let first = shared_index(&root);
        let second = shared_index(&root);
        assert!(Arc::ptr_eq(&first, &second), "la segunda pestaña no vuelve a leer el disco");
        assert_eq!(first.as_slice(), ["a.txt"]);
    }

    #[test]
    fn git_se_corta_al_llegar_al_limite() {
        let root = std::env::temp_dir().join(format!("atc-git-limite-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).expect("dir");
        if !Command::new("git").arg("-C").arg(&root).args(["init", "-q"]).status().is_ok_and(|s| s.success()) {
            return;
        }
        for i in 0..30 {
            std::fs::write(root.join(format!("f{i}.txt")), "x").expect("archivo");
        }
        assert_eq!(git_files(&root, 10).map(|f| f.len()), Some(10));
        assert_eq!(git_files(&root, 100).map(|f| f.len()), Some(30));
    }
}
