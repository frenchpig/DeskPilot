//! Worktrees del proyecto activo: lectura con `git`, cambios entre lecturas y vigilancia en segundo plano.

use std::collections::VecDeque;
use std::path::Path;
use agent_team_platform::console::HideWindow;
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
        .hide_window()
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

/// Tope de worktrees que una limpieza puede retirar de una vez.
pub const CLEANUP_MAX_PATHS: usize = 64;
/// Rutas ignoradas que se nombran en el motivo de rechazo.
const IGNORED_NAMED: usize = 3;
/// Error de `apply` cuando el token ya no corresponde al estado del repo.
pub const STALE_TOKEN: &str = "el estado de los worktrees cambió desde la simulación: repítela";

/// Un worktree con el veredicto de la limpieza.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Candidate {
    pub worktree: Worktree,
    /// Su rama ya está fusionada en la rama base.
    pub merged: bool,
    /// Se puede retirar sin perder trabajo.
    pub removable: bool,
    /// Por qué no se puede retirar; vacío si `removable`.
    pub reason: String,
}

/// Lectura completa del repo para decidir qué limpiar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Cleanup {
    /// Carpeta del worktree principal.
    pub repo: String,
    /// Rama base (`main` o `master`); `None` si el repo no tiene ninguna.
    pub base: Option<String>,
    pub items: Vec<Candidate>,
}

/// Resultado de retirar un worktree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Removal {
    pub path: String,
    /// `git branch -d` borró la rama local.
    pub branch_deleted: bool,
    /// Motivo de que la rama se conservara, si pasó.
    pub note: Option<String>,
}

/// Resultado por ruta de un `apply`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Outcome {
    pub path: String,
    pub ok: bool,
    pub error: Option<String>,
    pub branch_deleted: bool,
}

/// Elige la rama base: la del worktree principal si es `main`/`master`; si no, la primera que exista.
fn detect_base(dir: &str, list: &[Worktree]) -> Option<String> {
    let main_branch = list.first().and_then(|w| w.branch.clone()).filter(|b| b == "main" || b == "master");
    main_branch.or_else(|| {
        ["main", "master"].iter().find(|b| git(dir, &["rev-parse", "--verify", "--quiet", &format!("refs/heads/{b}")]).is_ok()).map(|b| (*b).to_string())
    })
}

/// Ramas locales ya fusionadas en `base` (`git branch --merged`).
fn merged_branches(dir: &str, base: &str) -> Result<Vec<String>, String> {
    let text = git(dir, &["branch", "--merged", base, "--format=%(refname)"])?;
    Ok(text.lines().filter_map(|l| l.trim().strip_prefix("refs/heads/")).map(str::to_string).collect())
}

/// Etiquetas del reflog de una rama que prueban un commit propio (se excluyen creación y avances rápidos).
const OWN_COMMIT_TAGS: [&str; 4] = ["commit", "cherry-pick", "revert", "am"];

/// La rama tuvo al menos un commit propio, según su reflog.
///
/// Una rama recién creada, o movida solo por avances rápidos, aparece como «fusionada» en
/// `git branch --merged` sin que contenga trabajo. Falla cerrado: sin reflog legible devuelve `false`.
///
/// @param repo carpeta del worktree principal.
/// @param branch rama local sin `refs/heads/`.
fn has_own_commits(repo: &str, branch: &str) -> bool {
    let refname = format!("refs/heads/{branch}");
    git(repo, &["reflog", "show", "--format=%gs", &refname, "--"])
        .map(|text| text.lines().any(|l| l.split(':').next().and_then(|tag| tag.split_whitespace().next()).is_some_and(|t| OWN_COMMIT_TAGS.contains(&t))))
        .unwrap_or(false)
}

/// Rutas ignoradas por git (`! ruta` en `status --porcelain=v2 --ignored`).
fn ignored_paths(text: &str) -> Vec<String> {
    text.lines().filter_map(|l| l.strip_prefix("! ")).map(str::to_string).collect()
}

/// Nombra hasta tres rutas y cuenta las restantes.
fn name_paths(paths: &[String]) -> String {
    let shown = paths.iter().take(IGNORED_NAMED).cloned().collect::<Vec<_>>().join(", ");
    match paths.len().saturating_sub(IGNORED_NAMED) {
        0 => shown,
        more => format!("{shown} y {more} más"),
    }
}

/// Canoniza una ruta; si no existe, la deja como está.
fn canon(path: &str) -> std::path::PathBuf {
    agent_team_platform::fsx::canonicalize(Path::new(path)).unwrap_or_else(|_| std::path::PathBuf::from(path))
}

/// Una sesión abierta trabaja dentro de este worktree.
fn has_open_session(w: &Worktree, open_cwds: &[String]) -> bool {
    let root = canon(&w.path);
    open_cwds.iter().filter(|c| !c.is_empty()).any(|c| canon(c).starts_with(&root))
}

/// Decide si un worktree se puede retirar.
///
/// @param w worktree con su estado de archivos ya leído.
/// @param facts lo averiguado fuera del worktree (fusión, sesión, estado, ignorados, commits propios).
/// @returns el motivo del rechazo, o `None` si es removible.
fn refusal(w: &Worktree, facts: &Facts) -> Option<String> {
    let Facts { merged, open, status_ok, ignored, own_commits } = facts;
    let (merged, open, status_ok, own_commits) = (*merged, *open, *status_ok, *own_commits);
    if w.main {
        return Some("es el worktree principal".into());
    }
    if w.bare {
        return Some("es un repositorio bare".into());
    }
    if w.locked {
        return Some("está bloqueado (locked)".into());
    }
    if w.prunable {
        return Some("su carpeta ya no existe: usa git worktree prune".into());
    }
    if open {
        return Some("hay una sesión abierta en esta carpeta".into());
    }
    if !status_ok {
        return Some("no se pudo leer su estado de archivos".into());
    }
    if w.dirty() > 0 {
        return Some(format!("tiene {} archivos con cambios o sin seguimiento ({})", w.dirty(), dirty_label(w)));
    }
    if !ignored.is_empty() {
        return Some(format!("tiene {} archivos ignorados que se perderían ({})", ignored.len(), name_paths(ignored)));
    }
    if w.branch.is_none() {
        return Some("HEAD separado: sus commits podrían perderse".into());
    }
    if !merged {
        return Some("su rama no está fusionada en la base".into());
    }
    if !own_commits {
        return Some("sin commits propios: la rama no tiene trabajo integrado que respalde retirarla".into());
    }
    None
}

/// Datos de un worktree que `refusal` necesita además de su estado de archivos.
struct Facts {
    merged: bool,
    open: bool,
    status_ok: bool,
    /// Rutas ignoradas que `git worktree remove` borraría sin aviso.
    ignored: Vec<String>,
    own_commits: bool,
}

/// Lectura del repo previa a juzgar worktrees: lista, base y ramas fusionadas.
struct Context {
    list: Vec<Worktree>,
    repo: String,
    base: Option<String>,
    /// `None` si no se pudo leer la lista de ramas fusionadas.
    merged: Option<Vec<String>>,
    /// Carpetas de sesiones abiertas, incluida la del solicitante.
    open: Vec<String>,
}

/// Lee lo común a todos los worktrees del repo que contiene `dir`.
///
/// @throws el mensaje de git si `dir` no está en un repositorio.
fn context(dir: &str, open_cwds: &[String]) -> Result<Context, String> {
    let list = parse_list(&git(dir, &["worktree", "list", "--porcelain"])?);
    let repo = list.first().map(|w| w.path.clone()).ok_or("el repositorio no tiene worktrees")?;
    let base = detect_base(&repo, &list);
    let merged = base.as_deref().map(|b| merged_branches(&repo, b)).and_then(Result::ok);
    let mut open: Vec<String> = open_cwds.to_vec();
    open.push(dir.to_string());
    Ok(Context { list, repo, base, merged, open })
}

/// Lee el estado de un worktree y decide si se puede retirar.
///
/// Es la única comprobación previa al borrado: `classify` la aplica a todos y `remove` a la ruta pedida.
fn judge(ctx: &Context, mut w: Worktree) -> Candidate {
    let open = has_open_session(&w, &ctx.open);
    let skip_status = w.main || w.bare || w.prunable || open || !Path::new(&w.path).is_dir();
    let mut ignored = Vec::new();
    let status_ok = skip_status
        || git(&w.path, &["status", "--porcelain=v2", "--untracked-files=normal", "--ignored"])
            .map(|t| {
                apply_status(&mut w, &t);
                ignored = ignored_paths(&t);
            })
            .is_ok();
    let merged = ctx.merged.as_ref().zip(w.branch.as_ref()).is_some_and(|(set, b)| set.contains(b));
    let own_commits = merged && w.branch.as_deref().is_some_and(|b| has_own_commits(&ctx.repo, b));
    let mut reason = refusal(&w, &Facts { merged, open, status_ok, ignored, own_commits });
    if reason.is_none() && (ctx.base.is_none() || ctx.merged.is_none()) {
        reason = Some("no se pudo determinar la rama base (main o master)".into());
    }
    Candidate { merged, removable: reason.is_none(), reason: reason.unwrap_or_default(), worktree: w }
}

/// Lee el repo que contiene `dir` y clasifica cada worktree como removable o no.
///
/// Falla cerrado: sin base, sin lista de fusionadas o con el estado ilegible nada es removable.
///
/// @param dir cualquier carpeta del repo; su worktree también cuenta como sesión abierta.
/// @param open_cwds carpetas de las sesiones abiertas.
/// @throws el mensaje de git si `dir` no está en un repositorio.
pub fn classify(dir: &str, open_cwds: &[String]) -> Result<Cleanup, String> {
    let ctx = context(dir, open_cwds)?;
    let items = ctx.list.iter().cloned().map(|w| judge(&ctx, w)).collect();
    Ok(Cleanup { repo: ctx.repo, base: ctx.base, items })
}

/// Token de una simulación: huella de los worktrees removibles en este momento.
///
/// Cambia si aparece, desaparece o se mueve cualquier removible, y no sobrevive a un reinicio del servicio.
pub fn cleanup_token(c: &Cleanup) -> String {
    use sha2::{Digest, Sha256};
    use std::sync::OnceLock;
    static SALT: OnceLock<String> = OnceLock::new();
    let salt = SALT.get_or_init(|| {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        format!("{}:{nanos}", std::process::id())
    });
    let mut hasher = Sha256::new();
    hasher.update(salt.as_bytes());
    hasher.update(c.repo.as_bytes());
    let mut removable: Vec<&Candidate> = c.items.iter().filter(|i| i.removable).collect();
    removable.sort_by(|a, b| a.worktree.path.cmp(&b.worktree.path));
    for item in removable {
        for part in [item.worktree.path.as_str(), item.worktree.branch.as_deref().unwrap_or(""), item.worktree.head.as_str()] {
            hasher.update([0]);
            hasher.update(part.as_bytes());
        }
    }
    format!("{:x}", hasher.finalize())
}

/// Simulación: clasifica el repo y devuelve el token que exige `apply`.
///
/// @throws el mensaje de git si `dir` no está en un repositorio.
pub fn plan(dir: &str, open_cwds: &[String]) -> Result<(Cleanup, String), String> {
    let cleanup = classify(dir, open_cwds)?;
    let token = cleanup_token(&cleanup);
    Ok((cleanup, token))
}

/// Retira un worktree y borra su rama local ya fusionada.
///
/// Revalida solo esa ruta (no el repo entero) justo antes de actuar. No existe modo forzado: usa `git worktree remove` sin
/// `--force` y `git branch -d` (nunca `-D`), y termina con `git worktree prune`. No toca ramas remotas.
///
/// @param dir cualquier carpeta del repo.
/// @param path carpeta del worktree; se canoniza y debe estar en la lista de worktrees del repo.
/// @param open_cwds carpetas de las sesiones abiertas.
/// @throws el motivo del rechazo, o el error de git si no pudo retirarlo.
pub fn remove(dir: &str, path: &str, open_cwds: &[String]) -> Result<Removal, String> {
    let requested = agent_team_platform::fsx::canonicalize(Path::new(path)).map_err(|e| format!("ruta inválida: {e}"))?;
    let ctx = context(dir, open_cwds)?;
    let target = ctx.list.iter().find(|w| canon(&w.path) == requested).cloned().ok_or("la ruta no es un worktree de este repositorio")?;
    let item = judge(&ctx, target);
    if !item.removable {
        return Err(item.reason);
    }
    let (listed, branch) = (item.worktree.path.as_str(), item.worktree.branch.clone().ok_or("el worktree no tiene rama")?);
    git(&ctx.repo, &["worktree", "remove", "--", listed])?;
    let mut removal = Removal { path: listed.to_string(), branch_deleted: false, note: None };
    match git(&ctx.repo, &["branch", "-d", "--", &branch]) {
        Ok(_) => removal.branch_deleted = true,
        Err(e) => removal.note = Some(format!("se conserva la rama {branch}: {e}")),
    }
    if let Err(e) = git(&ctx.repo, &["worktree", "prune"]) {
        removal.note = Some(format!("{}; worktree prune falló: {e}", removal.note.unwrap_or_default()));
    }
    Ok(removal)
}

/// Retira los worktrees pedidos si el token de la simulación sigue vigente.
///
/// Cada ruta se revalida por separado: una rechazada no impide las demás.
///
/// @param token el de `plan`; si el estado cambió desde entonces se rechaza todo.
/// @param paths worktrees a retirar (hasta `CLEANUP_MAX_PATHS`, los repetidos cuentan una vez).
/// @throws token vencido, rutas fuera de rango o error de git al leer el repo.
pub fn apply(dir: &str, open_cwds: &[String], paths: &[String], token: &str) -> Result<Vec<Outcome>, String> {
    if paths.is_empty() || paths.len() > CLEANUP_MAX_PATHS {
        return Err(format!("indica entre 1 y {CLEANUP_MAX_PATHS} rutas"));
    }
    if cleanup_token(&classify(dir, open_cwds)?) != token {
        return Err(STALE_TOKEN.into());
    }
    let mut unique: Vec<&String> = Vec::new();
    for path in paths {
        if !unique.contains(&path) {
            unique.push(path);
        }
    }
    Ok(unique.into_iter().map(|path| match remove(dir, path, open_cwds) {
        Ok(r) => Outcome { path: r.path, ok: true, error: r.note, branch_deleted: r.branch_deleted },
        Err(e) => Outcome { path: path.clone(), ok: false, error: Some(e), branch_deleted: false },
    }).collect())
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

    /// Repo temporal con rama `main` y un commit; se borra al soltarlo.
    struct Repo {
        root: std::path::PathBuf,
    }

    impl Repo {
        fn new() -> Repo {
            static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
            let n = N.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let root = std::env::temp_dir().join(format!("wt-clean-{}-{n}", std::process::id()));
            std::fs::create_dir_all(root.join("app")).expect("tmp");
            let root = root.canonicalize().expect("canon");
            let repo = Repo { root };
            repo.git(&repo.main(), &["init", "-q", "-b", "main"]);
            std::fs::write(repo.root.join("app/a.txt"), "a").expect("file");
            repo.git(&repo.main(), &["add", "a.txt"]);
            repo.git(&repo.main(), &["commit", "-q", "-m", "inicio"]);
            repo
        }

        fn main(&self) -> String {
            self.root.join("app").to_string_lossy().into_owned()
        }

        fn git(&self, dir: &str, args: &[&str]) -> String {
            let out = Command::new("git").args(["-c", "user.name=t", "-c", "user.email=t@t"]).arg("-C").arg(dir).args(args).output().expect("git");
            assert!(out.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8_lossy(&out.stdout).into_owned()
        }

        /// Crea un worktree `name` en una rama nueva; con `commit` la rama avanza y queda sin fusionar.
        fn worktree(&self, name: &str, commit: bool) -> String {
            let path = self.root.join(name).to_string_lossy().into_owned();
            self.git(&self.main(), &["worktree", "add", "-q", "-b", name, &path]);
            if commit {
                std::fs::write(Path::new(&path).join("n.txt"), name).expect("file");
                self.git(&path, &["add", "n.txt"]);
                self.git(&path, &["commit", "-q", "-m", name]);
            }
            path
        }

        /// Crea un worktree con un commit propio ya integrado en `main` (rama fusionada y con trabajo).
        fn integrated(&self, name: &str) -> String {
            let path = self.worktree(name, true);
            self.git(&self.main(), &["merge", "-q", "--no-ff", "-m", name, name]);
            path
        }

        fn branches(&self) -> String {
            self.git(&self.main(), &["branch", "--format=%(refname:short)"])
        }
    }

    impl Drop for Repo {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.root);
        }
    }

    fn find<'a>(c: &'a Cleanup, path: &str) -> &'a Candidate {
        c.items.iter().find(|i| i.worktree.path == path).expect("worktree listado")
    }

    #[test]
    fn clasifica_fusionados_sucios_bloqueados_y_abiertos() {
        let repo = Repo::new();
        let clean = repo.integrated("limpio");
        let unmerged = repo.worktree("avanzado", true);
        let dirty = repo.worktree("sucio", false);
        let locked = repo.worktree("fijo", false);
        let open = repo.worktree("abierto", false);
        std::fs::write(Path::new(&dirty).join("suelto.txt"), "x").expect("untracked");
        repo.git(&repo.main(), &["worktree", "lock", &locked]);
        let c = classify(&repo.main(), &[format!("{open}/sub")]).expect("classify");
        assert_eq!(c.base.as_deref(), Some("main"));
        let main = find(&c, &repo.main());
        assert!(!main.removable && main.reason.contains("principal"));
        let ok = find(&c, &clean);
        assert!((ok.merged, ok.removable, ok.reason.as_str()) == (true, true, ""), "{ok:?}");
        let adv = find(&c, &unmerged);
        assert!(!adv.merged && !adv.removable && adv.reason.contains("no está fusionada"));
        let d = find(&c, &dirty);
        assert!(d.merged && !d.removable && d.worktree.untracked == 1 && d.reason.contains("sin seguimiento"), "{d:?}");
        assert!(find(&c, &locked).reason.contains("bloqueado"));
        assert!(find(&c, &open).reason.contains("sesión abierta"));
    }

    #[test]
    fn un_archivo_ignorado_impide_retirar_y_se_nombra() {
        let repo = Repo::new();
        let wt = repo.integrated("con-env");
        std::fs::write(Path::new(&repo.main()).join(".git/info/exclude"), ".env\n*.db\n").expect("exclude");
        let before = classify(&repo.main(), &[]).expect("classify");
        assert!(find(&before, &wt).removable, "sin ignorados es removable");
        for name in [".env", "a.db", "b.db", "c.db"] {
            std::fs::write(Path::new(&wt).join(name), "secreto").expect("ignored");
        }
        let c = classify(&repo.main(), &[]).expect("classify");
        let item = find(&c, &wt);
        assert!(!item.removable && item.worktree.dirty() == 0, "{item:?}");
        assert!(item.reason.contains("ignorados") && item.reason.contains(".env"), "{}", item.reason);
        assert!(item.reason.matches(".db").count() == 2 && item.reason.contains("1 más"), "nombra hasta tres: {}", item.reason);
        let err = remove(&repo.main(), &wt, &[]).expect_err("rechazado");
        assert!(err.contains("ignorados"), "{err}");
        assert!(Path::new(&wt).join(".env").exists());
    }

    #[test]
    fn una_rama_sin_commits_propios_no_es_removible() {
        let repo = Repo::new();
        let fresh = repo.worktree("recien", false);
        let c = classify(&repo.main(), &[]).expect("classify");
        let item = find(&c, &fresh);
        assert!(item.merged && !item.removable && item.reason.contains("sin commits propios"), "{item:?}");
        assert!(remove(&repo.main(), &fresh, &[]).expect_err("rechazado").contains("sin commits propios"));
        repo.git(&repo.main(), &["commit", "-q", "--allow-empty", "-m", "avance de main"]);
        let c = classify(&repo.main(), &[]).expect("classify");
        assert!(!find(&c, &fresh).removable, "una base que avanza no le da trabajo propio");
        assert!(Path::new(&fresh).is_dir() && repo.branches().contains("recien"));
    }

    #[test]
    fn el_worktree_del_solicitante_cuenta_como_sesion_abierta() {
        let repo = Repo::new();
        let own = repo.worktree("propio", false);
        let c = classify(&own, &[]).expect("classify");
        assert!(!find(&c, &own).removable);
    }

    #[test]
    fn retira_un_worktree_fusionado_y_su_rama_local() {
        let repo = Repo::new();
        let wt = repo.integrated("hecho");
        let removal = remove(&repo.main(), &wt, &[]).expect("remove");
        assert!(removal.branch_deleted, "{removal:?}");
        assert!(!Path::new(&wt).exists());
        assert!(!repo.branches().contains("hecho"));
        assert!(!repo.git(&repo.main(), &["worktree", "list", "--porcelain"]).contains(&wt));
    }

    #[test]
    fn un_untracked_no_se_retira_ni_forzando() {
        let repo = Repo::new();
        let wt = repo.worktree("pendiente", false);
        std::fs::write(Path::new(&wt).join("nota.txt"), "no perder").expect("untracked");
        let (plan_before, token) = plan(&repo.main(), &[]).expect("plan");
        assert!(!find(&plan_before, &wt).removable);
        let err = remove(&repo.main(), &wt, &[]).expect_err("rechazado");
        assert!(err.contains("sin seguimiento"), "{err}");
        let outcomes = apply(&repo.main(), &[], std::slice::from_ref(&wt), &token).expect("apply");
        assert!(!outcomes[0].ok && !outcomes[0].branch_deleted);
        assert!(Path::new(&wt).join("nota.txt").exists(), "el archivo sigue ahí");
        assert!(repo.branches().contains("pendiente"));
    }

    #[test]
    fn una_rama_sin_fusionar_nunca_se_borra() {
        let repo = Repo::new();
        let wt = repo.worktree("trabajo", true);
        assert!(remove(&repo.main(), &wt, &[]).expect_err("rechazado").contains("no está fusionada"));
        assert!(Path::new(&wt).is_dir() && repo.branches().contains("trabajo"));
        repo.git(&repo.main(), &["worktree", "remove", &wt]);
        assert!(repo.branches().contains("trabajo"), "retirar la carpeta a mano no borra la rama");
    }

    #[test]
    fn rechaza_rutas_ajenas_al_repo() {
        let repo = Repo::new();
        let wt = repo.worktree("uno", false);
        let outside = repo.root.join("fuera");
        std::fs::create_dir_all(&outside).expect("dir");
        let outside = outside.to_string_lossy().into_owned();
        assert!(remove(&repo.main(), &outside, &[]).expect_err("fuera").contains("no es un worktree"));
        let traversal = format!("{wt}/../fuera");
        assert!(remove(&repo.main(), &traversal, &[]).is_err());
        assert!(remove(&repo.main(), &repo.root.join("no-existe").to_string_lossy(), &[]).expect_err("inexistente").contains("ruta inválida"));
        assert!(remove(&repo.main(), &repo.main(), &[]).expect_err("principal").contains("principal"));
        assert!(Path::new(&wt).is_dir() && Path::new(&outside).is_dir());
    }

    #[test]
    fn apply_exige_un_token_vigente() {
        let repo = Repo::new();
        let wt = repo.integrated("viejo");
        let (_, token) = plan(&repo.main(), &[]).expect("plan");
        assert!(apply(&repo.main(), &[], std::slice::from_ref(&wt), "falso").expect_err("token").contains("cambió"));
        assert!(apply(&repo.main(), &[], &[], &token).is_err(), "sin rutas");
        repo.integrated("nuevo");
        assert!(apply(&repo.main(), &[], std::slice::from_ref(&wt), &token).is_err(), "otro removible invalida el token");
        assert!(Path::new(&wt).is_dir());
        let (_, fresh) = plan(&repo.main(), &[]).expect("plan");
        let outcomes = apply(&repo.main(), &[], &[wt.clone(), wt.clone()], &fresh).expect("apply");
        assert_eq!(outcomes.len(), 1, "los repetidos cuentan una vez");
        assert!(outcomes[0].ok && outcomes[0].branch_deleted);
        assert!(!Path::new(&wt).exists());
    }

    #[test]
    fn sin_rama_base_nada_es_removable() {
        let repo = Repo::new();
        let wt = repo.worktree("x", false);
        repo.git(&repo.main(), &["checkout", "-q", "-b", "otra"]);
        repo.git(&repo.main(), &["branch", "-m", "main", "tronco"]);
        let c = classify(&repo.main(), &[]).expect("classify");
        assert_eq!(c.base, None);
        assert!(!find(&c, &wt).removable);
    }
}
