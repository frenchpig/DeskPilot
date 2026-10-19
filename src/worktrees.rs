//! Worktrees del proyecto activo: lectura con `git`, cambios entre lecturas y vigilancia en segundo plano.

use std::collections::VecDeque;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::task::{Task, take_ready};

/// Cambios recientes que se conservan para el panel y el detalle.
const EVENTS_KEPT: usize = 60;

/// Un worktree con su rama, su último commit y el estado de sus archivos.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Worktree {
    pub path: String,
    /// Rama sin `refs/heads/`; `None` si el HEAD está separado o es un repo bare.
    pub branch: Option<String>,
    /// Commit corto del HEAD.
    pub head: String,
    /// Es el worktree principal (el primero que lista `git worktree list`).
    pub main: bool,
    pub bare: bool,
    pub locked: bool,
    /// Git lo da por desaparecido (la carpeta ya no existe).
    pub prunable: bool,
    /// Archivos con cambios en el índice, sin indexar, sin seguimiento y en conflicto.
    pub staged: u32,
    pub modified: u32,
    pub untracked: u32,
    pub conflicts: u32,
    /// Commits por delante y por detrás de la rama del worktree principal (`None` en el principal).
    pub ahead: Option<u32>,
    pub behind: Option<u32>,
    /// Asunto y fecha (epoch) del último commit.
    pub subject: String,
    pub commit_ts: u64,
}

impl Worktree {
    /// Nombre corto: la rama o, si no hay, el commit.
    pub fn label(&self) -> String {
        match (&self.branch, self.bare) {
            (Some(b), _) => b.clone(),
            (None, true) => "(bare)".into(),
            (None, false) => format!("({})", self.head),
        }
    }

    /// Archivos con cualquier cambio pendiente.
    pub fn dirty(&self) -> u32 {
        self.staged + self.modified + self.untracked + self.conflicts
    }
}

/// Un cambio observado entre dos lecturas.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    /// Epoch en segundos.
    pub at: u64,
    pub text: String,
}

/// Interpreta `git worktree list --porcelain`.
///
/// @param text salida del comando.
/// @returns worktrees en el orden de git, sin estado de archivos; el primero es el principal.
pub fn parse_list(text: &str) -> Vec<Worktree> {
    let mut out: Vec<Worktree> = Vec::new();
    for line in text.lines() {
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key == "worktree" {
            out.push(Worktree { path: value.to_string(), main: out.is_empty(), ..Worktree::default() });
            continue;
        }
        let Some(w) = out.last_mut() else { continue };
        match key {
            "HEAD" => w.head = value.chars().take(7).collect(),
            "branch" => w.branch = Some(value.strip_prefix("refs/heads/").unwrap_or(value).to_string()),
            "bare" => w.bare = true,
            "locked" => w.locked = true,
            "prunable" => w.prunable = true,
            _ => {}
        }
    }
    out
}

/// Suma al worktree los contadores de `git status --porcelain=v2`.
///
/// @param w worktree que recibe los contadores (se ponen a cero antes).
/// @param text salida del comando.
pub fn apply_status(w: &mut Worktree, text: &str) {
    (w.staged, w.modified, w.untracked, w.conflicts) = (0, 0, 0, 0);
    for line in text.lines() {
        let mut fields = line.split(' ');
        match (fields.next(), fields.next()) {
            (Some("?"), _) => w.untracked += 1,
            (Some("u"), _) => w.conflicts += 1,
            (Some("1" | "2"), Some(xy)) => {
                let mut chars = xy.chars();
                w.staged += u32::from(chars.next().is_some_and(|c| c != '.'));
                w.modified += u32::from(chars.next().is_some_and(|c| c != '.'));
            }
            _ => {}
        }
    }
}

/// Interpreta `git rev-list --left-right --count base...HEAD` como (por detrás, por delante).
pub fn parse_counts(text: &str) -> Option<(u32, u32)> {
    let mut it = text.split_whitespace().map(str::parse::<u32>);
    match (it.next(), it.next()) {
        (Some(Ok(behind)), Some(Ok(ahead))) => Some((behind, ahead)),
        _ => None,
    }
}

/// Ejecuta `git -C dir args…` y devuelve su salida estándar.
///
/// @returns la salida, o el error de git (o de lanzarlo) en una línea.
fn git(dir: &str, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("no se pudo ejecutar git: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().next().unwrap_or("git falló").trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Completa un worktree con estado, último commit y distancia a la rama base.
fn fill(w: &mut Worktree, base: Option<&str>) {
    if w.bare || w.prunable || !Path::new(&w.path).is_dir() {
        return;
    }
    if let Ok(text) = git(&w.path, &["status", "--porcelain=v2", "--untracked-files=normal"]) {
        apply_status(w, &text);
    }
    if let Ok(text) = git(&w.path, &["log", "-1", "--format=%ct%x09%s"]) {
        let (ts, subject) = text.trim_end().split_once('\t').unwrap_or(("0", ""));
        w.commit_ts = ts.parse().unwrap_or(0);
        w.subject = subject.to_string();
    }
    if let Some(base) = base.filter(|b| !w.main && w.branch.as_deref() != Some(*b)) {
        let range = format!("{base}...HEAD");
        if let Some((behind, ahead)) = git(&w.path, &["rev-list", "--left-right", "--count", &range]).ok().and_then(|t| parse_counts(&t)) {
            (w.behind, w.ahead) = (Some(behind), Some(ahead));
        }
    }
}

/// Lee todos los worktrees del repo que contiene `dir`.
///
/// @param dir cualquier carpeta del repo (o de uno de sus worktrees).
/// @returns los worktrees completos.
/// @throws el mensaje de git si `dir` no está en un repositorio.
pub fn snapshot(dir: &str) -> Result<Vec<Worktree>, String> {
    let mut list = parse_list(&git(dir, &["worktree", "list", "--porcelain"])?);
    let base = list.first().and_then(|w| w.branch.clone());
    for w in &mut list {
        fill(w, base.as_deref());
    }
    Ok(list)
}

/// Describe lo que cambió entre dos lecturas, en el orden de la nueva.
///
/// @param prev lectura anterior.
/// @param next lectura nueva.
/// @param at epoch que llevan los cambios.
pub fn changes(prev: &[Worktree], next: &[Worktree], at: u64) -> Vec<Change> {
    let mut out = Vec::new();
    let mut push = |text: String| out.push(Change { at, text });
    for n in next {
        let Some(p) = prev.iter().find(|p| p.path == n.path) else {
            push(format!("＋ nuevo worktree {} en {}", n.label(), n.path));
            continue;
        };
        if p.branch != n.branch {
            push(format!("⇄ {}: rama {} → {}", n.path, p.label(), n.label()));
        }
        if p.head != n.head {
            let what = if n.commit_ts > p.commit_ts { format!("commit {} «{}»", n.head, n.subject) } else { format!("HEAD movido a {}", n.head) };
            push(format!("● {}: {what}", n.label()));
        }
        if p.dirty() != n.dirty() {
            let verb = if n.dirty() == 0 { "limpio".to_string() } else { format!("{} → {} archivos con cambios", p.dirty(), n.dirty()) };
            push(format!("✎ {}: {verb}", n.label()));
        }
        if p.conflicts == 0 && n.conflicts > 0 {
            push(format!("⚠ {}: {} conflictos", n.label(), n.conflicts));
        }
        if !p.prunable && n.prunable {
            push(format!("⚠ {}: la carpeta ya no existe (git worktree prune)", n.label()));
        }
    }
    for p in prev.iter().filter(|p| !next.iter().any(|n| n.path == p.path)) {
        push(format!("－ worktree {} retirado", p.label()));
    }
    out
}

/// Vigila los worktrees de un repo releyéndolos en otro hilo cada cierto tiempo.
pub struct Watch {
    /// Carpeta que se vigila (`cwd` de la pestaña activa); vacía = nada.
    pub dir: String,
    pub items: Vec<Worktree>,
    /// Cambios observados, el más reciente al final.
    pub events: VecDeque<Change>,
    /// Último error de git (p. ej. la carpeta no es un repo).
    pub error: Option<String>,
    /// Ya hubo al menos una lectura de `dir`.
    pub loaded: bool,
    task: Option<Task<Result<Vec<Worktree>, String>>>,
    last_poll: Option<Instant>,
}

impl Watch {
    pub fn new() -> Watch {
        Watch { dir: String::new(), items: Vec::new(), events: VecDeque::new(), error: None, loaded: false, task: None, last_poll: None }
    }

    /// Cambia la carpeta vigilada; borra lo leído si es otra.
    pub fn follow(&mut self, dir: &str) {
        if self.dir != dir {
            *self = Watch { dir: dir.to_string(), ..Watch::new() };
        }
    }

    /// Fuerza una lectura en el próximo `tick`.
    pub fn refresh(&mut self) {
        self.last_poll = None;
    }

    /// Recoge una lectura terminada y lanza otra si toca.
    ///
    /// @param now instante actual.
    /// @param period intervalo entre lecturas; cero desactiva la vigilancia.
    /// @param epoch segundos epoch que llevan los cambios observados.
    /// @returns true si cambió algo visible.
    pub fn tick(&mut self, now: Instant, period: Duration, epoch: u64) -> bool {
        let changed = match take_ready(&mut self.task) {
            Some(Ok(result)) => self.absorb(result, epoch),
            Some(Err(())) => {
                self.error = Some("la lectura de worktrees se interrumpió".into());
                true
            }
            None => false,
        };
        let due = self.last_poll.is_none_or(|t| now.duration_since(t) >= period);
        if self.task.is_none() && !self.dir.is_empty() && !period.is_zero() && due {
            self.last_poll = Some(now);
            let dir = self.dir.clone();
            self.task = Some(Task::spawn(move || snapshot(&dir)));
        }
        changed
    }

    /// Incorpora una lectura y anota sus cambios frente a la anterior.
    fn absorb(&mut self, result: Result<Vec<Worktree>, String>, epoch: u64) -> bool {
        let items = match result {
            Ok(items) => items,
            Err(e) => {
                let changed = self.error.as_deref() != Some(&e);
                self.error = Some(e);
                return changed;
            }
        };
        let had_error = self.error.take().is_some();
        if self.loaded {
            self.events.extend(changes(&self.items, &items, epoch));
            while self.events.len() > EVENTS_KEPT {
                self.events.pop_front();
            }
        }
        let changed = had_error || !self.loaded || self.items != items;
        self.items = items;
        self.loaded = true;
        changed
    }
}

/// Tiempo relativo corto: `ahora`, `12m`, `3h`, `5d`.
pub fn ago(now: u64, then: u64) -> String {
    let secs = now.saturating_sub(then);
    match secs {
        0..=59 => "ahora".into(),
        60..=3599 => format!("{}m", secs / 60),
        3600..=86_399 => format!("{}h", secs / 3600),
        _ => format!("{}d", secs / 86_400),
    }
}

/// Resumen de cambios de archivos: `+2 ~3 ?1 !1`, vacío si está limpio.
pub fn dirty_label(w: &Worktree) -> String {
    let parts = [("+", w.staged), ("~", w.modified), ("?", w.untracked), ("!", w.conflicts)];
    parts.iter().filter(|(_, n)| *n > 0).map(|(s, n)| format!("{s}{n}")).collect::<Vec<_>>().join(" ")
}

/// Distancia a la rama base: `↑2 ↓1`, vacío si no aplica o está al día.
pub fn distance_label(w: &Worktree) -> String {
    let parts = [("↑", w.ahead), ("↓", w.behind)];
    parts.iter().filter_map(|(s, n)| n.filter(|n| *n > 0).map(|n| format!("{s}{n}"))).collect::<Vec<_>>().join(" ")
}

/// Detalle en Markdown para el visor: tabla de worktrees y cambios recientes.
///
/// @param w vigilancia del proyecto activo.
/// @param now epoch actual.
pub fn markdown(w: &Watch, now: u64) -> String {
    if w.dir.is_empty() {
        return "Abre una pestaña de un proyecto para ver sus worktrees.".into();
    }
    if let Some(e) = &w.error {
        return format!("No se pudieron leer los worktrees de `{}`:\n\n> {e}", w.dir);
    }
    if !w.loaded {
        return format!("Leyendo los worktrees de `{}`…", w.dir);
    }
    let base = w.items.first().map(Worktree::label).unwrap_or_default();
    let mut out = format!("Repo de `{}` · base `{base}` · {} worktrees\n\n", w.dir, w.items.len());
    out.push_str("| | rama | cambios | vs base | último commit | carpeta |\n|---|---|---|---|---|---|\n");
    for item in &w.items {
        out.push_str(&row_md(item, &w.dir, now));
    }
    out.push_str("\n`+` indexados · `~` modificados · `?` sin seguimiento · `!` conflictos · `↑↓` commits por delante/detrás de la base\n\n## Cambios recientes\n\n");
    if w.events.is_empty() {
        out.push_str("_Sin cambios desde que se abrió el proyecto: se actualiza solo._\n");
    }
    for e in w.events.iter().rev() {
        out.push_str(&format!("- `{}` {}\n", ago(now, e.at), e.text));
    }
    out
}

/// Una fila de la tabla del detalle.
fn row_md(w: &Worktree, current: &str, now: u64) -> String {
    let mark = if w.prunable { "⚠" } else if w.path == current || current.starts_with(&format!("{}/", w.path)) { "▶" } else if w.main { "◆" } else { "·" };
    let mut flags = String::new();
    if w.locked {
        flags.push_str(" 🔒");
    }
    let dirty = dirty_label(w);
    let dirty = if dirty.is_empty() { "limpio".into() } else { dirty };
    let commit = if w.commit_ts == 0 { "—".into() } else { format!("`{}` {} · {}", w.head, w.subject.replace('|', "/"), ago(now, w.commit_ts)) };
    format!("| {mark} | **{}**{flags} | {dirty} | {} | {commit} | `{}` |\n", w.label(), distance_label(w), w.path)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LIST: &str = "worktree /r/app\nHEAD 0123456789abcdef\nbranch refs/heads/master\n\nworktree /r/app-wt-x\nHEAD fedcba9876543210\nbranch refs/heads/feat/x\nlocked\n\nworktree /r/gone\nHEAD aaaaaaaaaaaaaaaa\ndetached\nprunable gitdir file points to non-existent location\n\n";

    #[test]
    fn interpreta_la_lista_de_worktrees() {
        let list = parse_list(LIST);
        assert_eq!(list.len(), 3);
        assert!(list[0].main && !list[1].main);
        assert_eq!((list[0].label(), list[0].head.as_str()), ("master".into(), "0123456"));
        assert_eq!(list[1].branch.as_deref(), Some("feat/x"));
        assert!(list[1].locked);
        assert_eq!(list[2].label(), "(aaaaaaa)", "HEAD separado muestra el commit");
        assert!(list[2].prunable);
        assert!(parse_list("").is_empty());
    }

    #[test]
    fn cuenta_el_estado_de_archivos() {
        let mut w = Worktree::default();
        let status = "1 M. N... 100644 100644 100644 a b src/a.rs\n1 .M N... 100644 100644 100644 a b src/b.rs\n1 MM N... 1 1 1 a b c\n2 R. N... 1 1 1 a b R100 n\to\nu UU N... 1 1 1 1 a b c d\n? nuevo.txt\n";
        apply_status(&mut w, status);
        assert_eq!((w.staged, w.modified, w.untracked, w.conflicts), (3, 2, 1, 1));
        assert_eq!(dirty_label(&w), "+3 ~2 ?1 !1");
        apply_status(&mut w, "");
        assert_eq!((w.dirty(), dirty_label(&w)), (0, String::new()));
    }

    #[test]
    fn lee_la_distancia_a_la_base() {
        assert_eq!(parse_counts("1\t4\n"), Some((1, 4)));
        assert_eq!(parse_counts(""), None);
        assert_eq!(parse_counts("x 2"), None);
        let w = Worktree { ahead: Some(2), behind: Some(0), ..Worktree::default() };
        assert_eq!(distance_label(&w), "↑2");
    }

    #[test]
    fn detecta_los_cambios_entre_lecturas() {
        let base = |path: &str, branch: &str| Worktree { path: path.into(), branch: Some(branch.into()), head: "aaa".into(), commit_ts: 10, ..Worktree::default() };
        let prev = vec![base("/a", "master"), base("/b", "feat/b")];
        let mut next = vec![base("/a", "master"), base("/c", "feat/c")];
        next[0].head = "bbb".into();
        next[0].commit_ts = 20;
        next[0].subject = "fix".into();
        next[0].modified = 2;
        let texts: Vec<String> = changes(&prev, &next, 99).into_iter().map(|c| c.text).collect();
        assert_eq!(texts, vec!["● master: commit bbb «fix»", "✎ master: 0 → 2 archivos con cambios", "＋ nuevo worktree feat/c en /c", "－ worktree feat/b retirado"]);
        assert!(changes(&prev, &prev, 0).is_empty(), "sin cambios no anota nada");
    }

    #[test]
    fn la_vigilancia_anota_cambios_solo_tras_la_primera_lectura() {
        let mut w = Watch::new();
        w.follow("/r");
        let one = vec![Worktree { path: "/r".into(), branch: Some("master".into()), ..Worktree::default() }];
        assert!(w.absorb(Ok(one.clone()), 1));
        assert!(w.events.is_empty(), "la primera lectura no es un cambio");
        assert!(!w.absorb(Ok(one.clone()), 2), "misma lectura no redibuja");
        let mut two = one.clone();
        two.push(Worktree { path: "/r-wt".into(), branch: Some("feat/y".into()), ..Worktree::default() });
        assert!(w.absorb(Ok(two), 3));
        assert_eq!(w.events.len(), 1);
        assert!(w.absorb(Err("not a git repository".into()), 4));
        assert!(markdown(&w, 5).contains("not a git repository"));
        w.follow("/otro");
        assert!(w.items.is_empty() && w.events.is_empty() && !w.loaded, "otro proyecto empieza de cero");
    }

    #[test]
    fn lee_el_repo_real_y_falla_fuera_de_uno() {
        let dir = env!("CARGO_MANIFEST_DIR");
        if Path::new(dir).join(".git").exists() {
            let list = snapshot(dir).expect("repo");
            assert!(list.first().is_some_and(|w| w.main));
        }
        let tmp = std::env::temp_dir().join(format!("wt-none-{}", std::process::id()));
        std::fs::create_dir_all(&tmp).expect("tmp");
        assert!(snapshot(tmp.to_str().expect("utf8")).is_err());
        let _ = std::fs::remove_dir(&tmp);
    }

    #[test]
    fn formatea_tiempos_relativos() {
        assert_eq!(ago(100, 90), "ahora");
        assert_eq!(ago(4000, 100), "1h");
        assert_eq!(ago(0, 100), "ahora", "reloj hacia atrás no rompe");
    }
}
