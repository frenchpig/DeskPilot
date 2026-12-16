//! Sincroniza el sistema de Claude (`~/.claude`) hacia Codex y Cursor.
//!
//! Primero se calcula un [`Plan`] (lista de acciones) comparando lo deseado con lo que hay en
//! disco; si no cambia nada no se toca nada. Al aplicar, todo lo que se reemplaza o borra se
//! mueve antes a `~/.local/state/agent-team-claude/backups/<segundos>/`.

mod agents;
mod ecc;
mod hooks;
mod mcp_reg;
mod rules;
mod skills;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};
use std::sync::mpsc::{self, Receiver};

use crate::config::{Config, SyncCfg};
use crate::store;

/// Copias de respaldo que se conservan siempre; las más antiguas se borran solo si además pasaron `KEEP_BACKUP_DAYS`.
const KEEP_BACKUPS: usize = 10;
const KEEP_BACKUP_DAYS: u64 = 30;
/// Un lock más viejo que esto se considera abandonado.
const STALE_LOCK_SECS: u64 = 600;
/// Permisos de un archivo nuevo (reglas, agentes).
const NEW_FILE_MODE: u32 = 0o644;

/// Rutas raíz que intervienen en la sincronización.
#[derive(Debug, Clone)]
pub struct Paths {
    pub home: PathBuf,
    pub claude: PathBuf,
}

impl Paths {
    /// Rutas del usuario actual (`$HOME`, `$CLAUDE_CONFIG_DIR` o `~/.claude`).
    ///
    /// @returns `None` si no hay `HOME`.
    pub fn from_env() -> Option<Paths> {
        Some(Paths { home: store::home_dir()?, claude: store::claude_home()? })
    }

    fn agents_skills(&self) -> PathBuf {
        self.home.join(".agents").join("skills")
    }

    fn codex(&self) -> PathBuf {
        self.home.join(".codex")
    }

    fn cursor(&self) -> PathBuf {
        self.home.join(".cursor")
    }

    /// Clones de ECC, uno por versión.
    fn ecc_root(&self) -> PathBuf {
        self.home.join(".local/share/agent-team-claude/ecc")
    }

    /// Ruta abreviada con `~` para mostrar.
    fn show(&self, path: &Path) -> String {
        match path.strip_prefix(&self.home) {
            Ok(rel) => format!("~/{}", rel.display()),
            Err(_) => path.display().to_string(),
        }
    }
}

/// Un cambio concreto sobre el disco o el sistema.
#[derive(Debug, Clone, PartialEq)]
pub enum Action {
    /// `path` pasa a ser un symlink a `target` (lo que hubiera se respalda).
    Link { path: PathBuf, target: PathBuf },
    /// `path` pasa a tener `contents` (el original se respalda).
    Write { path: PathBuf, contents: String },
    /// `path` se mueve al respaldo.
    Remove { path: PathBuf },
    /// Ejecuta un programa (registro de MCP con la CLI de cada agente).
    Run { program: String, args: Vec<String> },
}

/// Acciones pendientes y avisos para el usuario.
#[derive(Debug, Default)]
pub struct Plan {
    pub actions: Vec<Action>,
    pub notes: Vec<String>,
    /// Acciones que pisarían algo que no generó la sincronización: no se aplican sin `--force`.
    pub foreign: Vec<Action>,
}

impl Plan {
    /// Línea legible de una acción.
    fn describe(&self, action: &Action, paths: &Paths) -> String {
        match action {
            Action::Link { path, target } => format!("enlazar {} → {}", paths.show(path), paths.show(target)),
            Action::Write { path, .. } => format!("escribir {}", paths.show(path)),
            Action::Remove { path } => format!("retirar {}", paths.show(path)),
            Action::Run { program, args } => format!("ejecutar {program} {}", args.join(" ")),
        }
    }
}

/// Partes de la instalación que se verifican, en orden, con su nombre visible.
pub const COMPONENTS: [&str; 6] = ["skills", "reglas", "agentes", "hooks", "MCP agent-team", "skills ECC"];

/// Plan de una sola parte de la instalación (índice en `COMPONENTS`), ya filtrado por propiedad.
///
/// @param index parte a verificar.
/// @param paths rutas raíz.
/// @param cfg opciones `[sync]`.
/// @returns el plan (vacío si esa parte está al día).
pub fn component_plan(index: usize, paths: &Paths, cfg: &SyncCfg) -> Plan {
    let mut plan = Plan::default();
    match index {
        0 => skills::plan(paths, cfg, &mut plan),
        1 => rules::plan(paths, &mut plan),
        2 => agents::plan(paths, cfg, &mut plan),
        3 => hooks::plan(paths, &mut plan),
        4 => mcp_reg::plan(paths, &mcp_command(paths, cfg), &mut plan),
        _ => ecc::plan(paths, &cfg.ecc, &mut plan),
    }
    guard(&mut plan, paths);
    plan
}

/// Calcula todo lo que falta para que Codex y Cursor reflejen `~/.claude`.
///
/// @param paths rutas raíz.
/// @param cfg opciones `[sync]`.
/// @returns el plan (vacío si ya está todo al día); lo ajeno queda en `foreign`.
pub fn build_plan(paths: &Paths, cfg: &SyncCfg) -> Plan {
    let mut plan = Plan::default();
    for i in 0..COMPONENTS.len() {
        let part = component_plan(i, paths, cfg);
        plan.actions.extend(part.actions);
        plan.notes.extend(part.notes);
        plan.foreign.extend(part.foreign);
    }
    plan
}

/// Texto que identifica un archivo generado por la sincronización.
pub const GENERATED_MARK: &str = "agent-claude sync";

/// Si `path` es algo que la sincronización puede reemplazar sin preguntar.
///
/// - Lo que no existe, o un symlink que apunta dentro de `~/.claude` o está roto.
/// - Un archivo con el marcador de generado (si se escribe a través de un symlink, cuenta su destino).
/// - Una carpeta de skill duplicada cuyo `SKILL.md` es idéntico al de `~/.claude` (es una copia, no una skill propia).
/// - Los archivos que se fusionan (`hooks.json`) o que se generan uno por agente de Claude (la fuente manda).
fn is_ours(path: &Path, paths: &Paths, action: &Action) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else { return true };
    if meta.file_type().is_symlink() {
        if matches!(action, Action::Write { .. }) {
            return fs::canonicalize(path).is_ok_and(|real| is_ours(&real, paths, action));
        }
        let target = fs::read_link(path).ok();
        let broken = fs::metadata(path).is_err();
        return broken || target.is_some_and(|t| t.starts_with(&paths.claude));
    }
    if meta.is_dir() {
        let name = path.file_name().unwrap_or_default();
        let original = read(&paths.claude.join("skills").join(name).join("SKILL.md"));
        return original.is_some() && read(&path.join("SKILL.md")) == original;
    }
    match action {
        Action::Write { contents, .. } if contents.contains(GENERATED_MARK) => read(path).is_some_and(|t| t.contains(GENERATED_MARK)),
        Action::Write { .. } => true,
        Action::Remove { .. } => path.extension().is_some_and(|e| e == "mdc") && read(path).is_some_and(|t| t.contains(GENERATED_MARK)),
        Action::Link { .. } | Action::Run { .. } => false,
    }
}

/// Si la ruta real de `path` (resolviendo carpetas intermedias enlazadas y el propio enlace al escribir) cae dentro de `~/.claude`.
///
/// Pasa cuando, p. ej., `~/.codex/skills` o `~/.cursor/agents` es un enlace a `~/.claude`: actuar ahí borraría o
/// reescribiría la fuente.
fn lands_in_source(path: &Path, paths: &Paths, action: &Action) -> bool {
    let Ok(source) = paths.claude.canonicalize() else { return false };
    let parent = path.parent().and_then(|p| p.canonicalize().ok());
    let resolved = match action {
        Action::Write { .. } => path.canonicalize().ok().or_else(|| parent.map(|p| p.join(path.file_name().unwrap_or_default()))),
        _ => parent,
    };
    resolved.is_some_and(|r| r.starts_with(&source))
}

/// Aparta a `plan.foreign` las acciones que pisarían algo ajeno y descarta, con un aviso, las que tocarían `~/.claude`.
fn guard(plan: &mut Plan, paths: &Paths) {
    let mut ours = Vec::new();
    for action in std::mem::take(&mut plan.actions) {
        let path = match &action {
            Action::Link { path, .. } | Action::Write { path, .. } | Action::Remove { path } => Some(path.clone()),
            Action::Run { .. } => None,
        };
        match path {
            Some(p) if p == paths.claude.join("skills/team-coordinator/SKILL.md") && matches!(&action, Action::Write { contents, .. } if contents == crate::mission_flow::COORDINATOR_SKILL) => {
                if !p.exists() || read(&p).is_some_and(|s| s.contains("<!-- agent-team bundled skill -->")) { ours.push(action); }
                else { plan.foreign.push(action); }
            }
            Some(p) if is_ecc_skill_action(&p, paths, &action) => {
                if fs::symlink_metadata(&p).is_err() || ecc::is_ecc_link(&p, paths) { ours.push(action); }
                else { plan.foreign.push(action); }
            }
            Some(p) if lands_in_source(&p, paths, &action) => plan.notes.push(format!("{} apunta dentro de ~/.claude: no se toca", paths.show(&p))),
            Some(p) if !is_ours(&p, paths, &action) => plan.foreign.push(action),
            _ => ours.push(action),
        }
    }
    plan.actions = ours;
}

/// Si la acción es el enlace (o su retirada) de una skill de ECC en `~/.claude/skills`, la única escritura permitida en la fuente.
fn is_ecc_skill_action(path: &Path, paths: &Paths, action: &Action) -> bool {
    if path.parent() != Some(paths.claude.join("skills").as_path()) {
        return false;
    }
    match action {
        Action::Link { target, .. } => target.starts_with(paths.ecc_root()),
        Action::Remove { .. } => ecc::is_ecc_link(path, paths),
        _ => false,
    }
}

/// Comando con el que las CLIs lanzan el servidor MCP `agent-team`.
fn mcp_command(paths: &Paths, cfg: &SyncCfg) -> String {
    if !cfg.mcp_command.trim().is_empty() {
        return cfg.mcp_command.trim().to_string();
    }
    let installed = paths.home.join(".local").join("bin").join("agent-claude");
    if installed.exists() {
        return installed.display().to_string();
    }
    std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_else(|_| "agent-claude".into())
}

/// Resultado de aplicar un plan.
#[derive(Debug, Default)]
pub struct Report {
    pub applied: Vec<String>,
    pub errors: Vec<String>,
    pub backup: Option<PathBuf>,
}

/// Aplica el plan respaldando lo que se reemplaza en `backup_dir`.
///
/// Un fallo en una acción no detiene las demás; queda en `Report::errors`.
///
/// @param plan acciones a aplicar.
/// @param paths rutas raíz (para rutas relativas del respaldo).
/// @param backup_dir carpeta de respaldo de esta pasada (se crea solo si hace falta).
/// @returns qué se hizo, qué falló y dónde quedó el respaldo.
pub fn apply(plan: &Plan, paths: &Paths, backup_dir: &Path) -> Report {
    let mut report = Report::default();
    for action in &plan.actions {
        let label = plan.describe(action, paths);
        match apply_one(action, paths, backup_dir, &mut report) {
            Ok(()) => report.applied.push(label),
            Err(e) => report.errors.push(format!("{label}: {e}")),
        }
    }
    report
}

/// Aplica una acción.
///
/// @throws texto del error de E/S o del programa ejecutado.
fn apply_one(action: &Action, paths: &Paths, backup_dir: &Path, report: &mut Report) -> Result<(), String> {
    match action {
        Action::Link { path, target } => {
            backup(path, paths, backup_dir, report, true)?;
            ensure_parent(path)?;
            link_path(target, path).map_err(|e| e.to_string())
        }
        Action::Write { path, contents } => {
            // Si es un enlace (p. ej. dotfiles gestionados), se escribe en su destino y el enlace sigue intacto.
            let real = if fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) { fs::canonicalize(path).map_err(|e| e.to_string())? } else { path.clone() };
            let mode = file_mode(&real).unwrap_or(NEW_FILE_MODE);
            backup(&real, paths, backup_dir, report, false)?;
            store::write_atomic(&real, contents).map_err(|e| e.to_string())?;
            set_mode(&real, mode)
        }
        Action::Remove { path } => backup(path, paths, backup_dir, report, true),
        Action::Run { program, args } => run_program(program, args),
    }
}

/// Lleva `path` al respaldo: lo mueve (`take`) o lo copia. No hace nada si no existe.
///
/// @throws texto del error de E/S.
fn backup(path: &Path, paths: &Paths, backup_dir: &Path, report: &mut Report, take: bool) -> Result<(), String> {
    if fs::symlink_metadata(path).is_err() {
        return Ok(());
    }
    let rel = path.strip_prefix(&paths.home).unwrap_or(path);
    let dest = backup_dir.join(rel.strip_prefix("/").unwrap_or(rel));
    ensure_parent(&dest)?;
    report.backup = Some(backup_dir.to_path_buf());
    let result = if take { fs::rename(path, &dest) } else { fs::copy(path, &dest).map(|_| ()) };
    result.map_err(|e| format!("respaldar en {}: {e}", dest.display()))
}

fn ensure_parent(path: &Path) -> Result<(), String> {
    match path.parent() {
        Some(parent) => fs::create_dir_all(parent).map_err(|e| format!("crear {}: {e}", parent.display())),
        None => Ok(()),
    }
}

/// Crea el enlace `path` hacia `target`.
///
/// En Windows los enlaces simbólicos exigen privilegio o modo desarrollador: si no se pueden crear,
/// un archivo se copia (la copia no sigue después a su origen).
///
/// @throws el error de E/S si no se puede enlazar ni copiar.
fn link_path(target: &Path, path: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(target, path)
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::{symlink_dir, symlink_file};
        let linked = if target.is_dir() { symlink_dir(target, path) } else { symlink_file(target, path) };
        match linked {
            Err(_) if target.is_file() => fs::copy(target, path).map(|_| ()),
            other => other,
        }
    }
}

/// Permisos Unix del archivo; en Windows no existen y se devuelve `None`.
fn file_mode(path: &Path) -> Option<u32> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::metadata(path).ok().map(|m| m.permissions().mode() & 0o777)
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}

/// Fija los permisos Unix del archivo; en Windows no hace nada.
///
/// @throws texto del error de E/S.
fn set_mode(path: &Path, mode: u32) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(mode)).map_err(|e| e.to_string())
    }
    #[cfg(not(unix))]
    {
        let _ = (path, mode);
        Ok(())
    }
}

/// Ejecuta un programa sin shell y falla si no termina bien.
///
/// @throws la salida de error del programa o el motivo por el que no arrancó.
fn run_program(program: &str, args: &[String]) -> Result<(), String> {
    let out = Command::new(program).args(args).output().map_err(|e| format!("no se pudo lanzar: {e}"))?;
    if out.status.success() {
        return Ok(());
    }
    Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
}

/// Lee un archivo como texto; `None` si no existe o no se puede leer.
fn read(path: &Path) -> Option<String> {
    fs::read_to_string(path).ok()
}

/// Añade `Write` si el contenido deseado difiere del actual.
fn write_if_changed(plan: &mut Plan, path: PathBuf, contents: String) {
    if read(&path).as_deref() != Some(contents.as_str()) {
        plan.actions.push(Action::Write { path, contents });
    }
}

/// Lock de una pasada de sincronización; se libera al soltarlo.
struct Lock(PathBuf);

impl Lock {
    /// Toma el lock en `dir`, descartando uno abandonado.
    ///
    /// @throws si otra sincronización está en curso o no se puede crear.
    fn acquire(dir: &Path) -> Result<Lock, String> {
        fs::create_dir_all(dir).map_err(|e| format!("crear {}: {e}", dir.display()))?;
        let path = dir.join("sync.lock");
        if Self::is_stale(&path) {
            let _ = fs::remove_file(&path);
        }
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                use std::io::Write;
                let _ = write!(file, "{}", std::process::id());
                Ok(Lock(path))
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => Err("otra sincronización está en curso".into()),
            Err(e) => Err(format!("lock {}: {e}", path.display())),
        }
    }

    /// Un lock está abandonado si el proceso que lo tomó ya no existe o, sin PID legible, si es muy viejo.
    fn is_stale(path: &Path) -> bool {
        let Ok(meta) = fs::metadata(path) else { return false };
        let pid = fs::read_to_string(path).ok().and_then(|s| s.trim().parse::<u32>().ok());
        let old = meta.modified().ok().and_then(|t| t.elapsed().ok()).is_some_and(|a| a.as_secs() > STALE_LOCK_SECS);
        // Un PID vivo pero con un lock muy viejo es otro proceso que reutilizó el número.
        match pid {
            Some(pid) => old || !Path::new(&format!("/proc/{pid}")).exists(),
            None => old,
        }
    }
}

impl Drop for Lock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Borra los respaldos más antiguos dejando los `KEEP_BACKUPS` más nuevos y todos los de los últimos `KEEP_BACKUP_DAYS` días.
fn prune_backups(root: &Path) {
    let Ok(entries) = fs::read_dir(root) else { return };
    let mut dirs: Vec<PathBuf> = entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    dirs.sort();
    let excess = dirs.len().saturating_sub(KEEP_BACKUPS);
    let recent = |dir: &Path| fs::metadata(dir).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() < KEEP_BACKUP_DAYS * 86_400);
    for dir in dirs.into_iter().take(excess).filter(|d| !recent(d)) {
        let _ = fs::remove_dir_all(dir);
    }
}

/// Pasada completa: lock, plan, aplicación y limpieza de respaldos.
///
/// @param cfg opciones `[sync]`.
/// @param dry_run solo calcula el plan.
/// @param force aplica también lo que pisaría archivos ajenos (con respaldo).
/// @returns plan e informe (vacío en `dry_run`).
/// @throws si faltan `HOME`/estado o hay otra sincronización en curso.
pub fn run(cfg: &SyncCfg, dry_run: bool, force: bool) -> Result<(Plan, Paths, Report), String> {
    let paths = Paths::from_env().ok_or("sin HOME")?;
    let state = store::state_dir().ok_or("sin directorio de estado")?;
    let _lock = Lock::acquire(&state)?;
    let mut plan = build_plan(&paths, cfg);
    if force {
        let foreign = std::mem::take(&mut plan.foreign);
        plan.actions.extend(foreign);
    }
    if dry_run || plan.actions.is_empty() {
        return Ok((plan, paths, Report::default()));
    }
    let backups = state.join("backups");
    let report = apply(&plan, &paths, &backups.join(store::now_secs().to_string()));
    prune_backups(&backups);
    Ok((plan, paths, report))
}

/// Avance de la verificación al arrancar, parte por parte (índices de `COMPONENTS`).
#[derive(Debug, Clone, PartialEq)]
pub enum Progress {
    Checking(usize),
    /// Una parte terminó: cambios aplicados, cosas ajenas omitidas, fallos y avisos.
    Done { index: usize, applied: usize, foreign: Vec<String>, errors: Vec<String>, notes: Vec<String> },
    /// La verificación no pudo hacerse (sin HOME, otra en curso…).
    Failed(String),
    Finished,
}

/// Verifica la instalación parte por parte y sincroniza solo lo que difiere, contando el avance por `tx`.
///
/// Lo ajeno nunca se toca aquí: se informa para hacerlo a mano con `agent-claude sync --force`.
/// Con `apply_changes == false` solo planifica: no toma el candado, no escribe en `~/.claude`,
/// `~/.codex` ni `~/.cursor`, y cada cambio pendiente se informa como aviso `pendiente: …`.
///
/// @param cfg opciones `[sync]`.
/// @param tx canal del avance; si se cierra, se sigue sin informar.
/// @param apply_changes si es `true`, aplica lo pendiente (comportamiento de la pantalla de inicio).
pub fn verify_mode(cfg: &SyncCfg, tx: &mpsc::Sender<Progress>, apply_changes: bool) {
    let send = |p: Progress| {
        let _ = tx.send(p);
    };
    let (Some(paths), Some(state)) = (Paths::from_env(), store::state_dir()) else {
        return send(Progress::Failed("sin HOME o sin directorio de estado".into()));
    };
    let _lock = if apply_changes {
        match Lock::acquire(&state) {
            Ok(lock) => Some(lock),
            Err(e) => return send(Progress::Failed(e)),
        }
    } else {
        None
    };
    let backups = state.join("backups");
    let backup_dir = backups.join(store::now_secs().to_string());
    for index in 0..COMPONENTS.len() {
        send(Progress::Checking(index));
        let mut plan = component_plan(index, &paths, cfg);
        let report = if plan.actions.is_empty() || !apply_changes { Report::default() } else { apply(&plan, &paths, &backup_dir) };
        let foreign = plan.foreign.iter().map(|a| plan.describe(a, &paths)).collect();
        if !apply_changes {
            let pending: Vec<String> = plan.actions.iter().map(|a| format!("pendiente: {}", plan.describe(a, &paths))).collect();
            plan.notes.extend(pending);
        }
        send(Progress::Done { index, applied: report.applied.len(), foreign, errors: report.errors, notes: plan.notes });
    }
    if apply_changes {
        prune_backups(&backups);
    }
    send(Progress::Finished);
}

/// Lanza `verify` en otro hilo.
///
/// @returns el receptor del avance.
pub fn spawn_verify(cfg: SyncCfg) -> Receiver<Progress> {
    spawn_verify_mode(cfg, true)
}

/// Lanza `verify_mode` en otro hilo.
///
/// @param cfg opciones `[sync]`.
/// @param apply_changes si es `false`, solo planifica.
/// @returns el receptor del avance.
pub fn spawn_verify_mode(cfg: SyncCfg, apply_changes: bool) -> Receiver<Progress> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || verify_mode(&cfg, &tx, apply_changes));
    rx
}

/// Resumen de una línea para el aviso de la app.
fn summary(plan: &Plan, report: &Report) -> String {
    let mut text = match (report.applied.len(), report.errors.len()) {
        (0, 0) => "sync: Codex y Cursor al día con ~/.claude".to_string(),
        (n, 0) => format!("sync: {n} cambios aplicados desde ~/.claude"),
        (n, e) => format!("sync: {n} cambios, {e} fallos (agent-claude sync --dry-run)"),
    };
    if let Some(note) = plan.notes.first() {
        text.push_str(" · ");
        text.push_str(note);
    }
    text
}

/// Lanza la sincronización en un hilo y entrega el resumen por el canal.
///
/// @param cfg opciones `[sync]`.
/// @returns receptor de un único mensaje: el resumen, o `None` si no hubo nada que contar.
pub fn spawn_background(cfg: SyncCfg) -> Receiver<Option<String>> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let text = match run(&cfg, false, false) {
            Ok((plan, _, _)) if plan.actions.is_empty() && plan.notes.is_empty() => None,
            Ok((plan, _, report)) => Some(summary(&plan, &report)),
            Err(e) => Some(format!("sync: {e}")),
        };
        let _ = tx.send(text);
    });
    rx
}

/// Subcomando `agent-team-claude sync [--dry-run] [--config RUTA]`.
///
/// @param args argumentos tras `sync`.
/// @returns 0 si todo se aplicó, 1 si hubo fallos, 2 si los argumentos son inválidos.
pub fn run_cli(args: &[String]) -> ExitCode {
    let mut dry_run = false;
    let mut force = false;
    let mut config = None;
    let mut it = args.iter();
    while let Some(arg) = it.next() {
        match arg.as_str() {
            "--dry-run" | "-n" => dry_run = true,
            "--force" => force = true,
            "--config" => config = it.next().map(PathBuf::from),
            other => {
                eprintln!("sync: opción desconocida: {other}\nUso: agent-team-claude sync [--dry-run] [--force] [--config RUTA]");
                return ExitCode::from(2);
            }
        }
    }
    let cfg = match Config::load(config) {
        Ok(c) => c.sync,
        Err(e) => {
            eprintln!("config inválida: {e}");
            return ExitCode::from(2);
        }
    };
    match run(&cfg, dry_run, force) {
        Ok((plan, paths, report)) => print_result(&plan, &paths, &report, dry_run),
        Err(e) => {
            eprintln!("sync: {e}");
            ExitCode::FAILURE
        }
    }
}

/// Imprime el plan (en `dry_run`) o el informe.
fn print_result(plan: &Plan, paths: &Paths, report: &Report, dry_run: bool) -> ExitCode {
    if dry_run {
        for action in &plan.actions {
            println!("· {}", plan.describe(action, paths));
        }
        println!("{} cambios pendientes", plan.actions.len());
    } else {
        for line in &report.applied {
            println!("✓ {line}");
        }
        for line in &report.errors {
            eprintln!("✗ {line}");
        }
        if let Some(dir) = &report.backup {
            println!("respaldo: {}", dir.display());
        }
        println!("{}", summary(plan, report));
    }
    for note in &plan.notes {
        println!("! {note}");
    }
    for action in &plan.foreign {
        println!("~ ajeno, omitido: {} (--force lo aplica con respaldo)", plan.describe(action, paths));
    }
    if report.errors.is_empty() { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}

#[cfg(test)]
pub(crate) mod testutil {
    use super::*;

    /// HOME temporal con un `~/.claude` mínimo.
    pub fn home(name: &str) -> Paths {
        let home = std::env::temp_dir().join(format!("atc-sync-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&home);
        let claude = home.join(".claude");
        fs::create_dir_all(&claude).expect("crear home");
        Paths { home, claude }
    }

    /// Crea `path` con `contents` (y sus carpetas).
    pub fn put(path: &Path, contents: &str) {
        fs::create_dir_all(path.parent().expect("padre")).expect("crear padre");
        fs::write(path, contents).expect("escribir");
    }
}

#[cfg(test)]
mod tests {
    use super::testutil::{home, put};
    use super::*;

    fn sample(name: &str) -> Paths {
        let p = home(name);
        put(&p.claude.join("CLAUDE.md"), "# Reglas\n- uno\n");
        put(&p.claude.join("skills/commit/SKILL.md"), "---\nname: commit\n---\n");
        put(&p.claude.join("agents/explorador.md"), "---\nname: explorador\ndescription: \"Busca\"\nmodel: haiku\neffort: high\ntools: Read, Grep\n---\nCuerpo\n");
        put(&p.agents_skills().join("commit/SKILL.md"), "copia vieja");
        put(&p.codex().join("skills/.system/x/SKILL.md"), "sistema");
        put(&p.cursor().join("skills-cursor/y/SKILL.md"), "propio");
        p
    }

    fn without_runs(actions: Vec<Action>) -> Vec<Action> {
        actions.into_iter().filter(|a| !matches!(a, Action::Run { .. })).collect()
    }

    #[test]
    fn segunda_pasada_no_cambia_nada_y_lo_ajeno_solo_con_force() {
        let p = sample("idem");
        let cfg = SyncCfg { mcp_command: "/bin/true".into(), ..SyncCfg::default() };
        let mut plan = build_plan(&p, &cfg);
        plan.actions.retain(|a| !matches!(a, Action::Run { .. }));
        assert!(!plan.actions.is_empty());
        assert!(plan.foreign.iter().any(|a| matches!(a, Action::Link { path, .. } if path.ends_with(".agents/skills/commit"))), "una skill propia distinta no se pisa: {:?}", plan.foreign);
        let backup = p.home.join("bk");
        let report = apply(&plan, &p, &backup);
        assert!(report.errors.is_empty(), "{:?}", report.errors);
        assert_eq!(read(&p.agents_skills().join("commit/SKILL.md")).as_deref(), Some("copia vieja"), "sin --force sigue intacta");
        let again = build_plan(&p, &cfg);
        assert!(without_runs(again.actions).is_empty());
        assert_eq!(again.foreign.len(), 1, "lo ajeno se sigue informando");
        let forced = apply(&Plan { actions: again.foreign, ..Plan::default() }, &p, &backup);
        assert!(forced.errors.is_empty(), "{:?}", forced.errors);
        assert!(backup.join(".agents/skills/commit/SKILL.md").exists(), "con --force se respalda antes");
        assert!(build_plan(&p, &cfg).foreign.is_empty());
        assert!(p.codex().join("skills/.system/x/SKILL.md").exists());
        assert!(p.cursor().join("skills-cursor/y/SKILL.md").exists());
    }

    #[test]
    fn verificar_con_todo_al_dia_no_escribe_nada() {
        let p = sample("al-dia");
        std::fs::remove_dir_all(p.agents_skills().join("commit")).expect("quitar la copia");
        let cfg = SyncCfg { mcp_command: "/bin/true".into(), ..SyncCfg::default() };
        apply(&Plan { actions: without_runs(build_plan(&p, &cfg).actions), ..Plan::default() }, &p, &p.home.join("bk"));
        let plan = build_plan(&p, &cfg);
        assert!(without_runs(plan.actions).is_empty() && plan.foreign.is_empty());
    }

    #[test]
    fn falta_un_enlace_y_se_crea() {
        let p = sample("enlace");
        std::fs::remove_dir_all(p.agents_skills().join("commit")).expect("quitar");
        let plan = component_plan(0, &p, &SyncCfg::default());
        assert!(plan.foreign.is_empty());
        apply(&plan, &p, &p.home.join("bk"));
        assert_eq!(std::fs::read_link(p.agents_skills().join("commit")).ok(), Some(p.claude.join("skills/commit")));
    }

    #[cfg(unix)]
    #[test]
    fn si_una_carpeta_destino_es_un_enlace_a_claude_no_se_toca_la_fuente() {
        let p = sample("enlace-a-fuente");
        std::fs::remove_dir_all(p.codex().join("skills")).expect("quitar skills de Codex");
        std::os::unix::fs::symlink(p.claude.join("skills"), p.codex().join("skills")).expect("enlace");
        std::fs::create_dir_all(p.cursor()).expect("cursor");
        std::os::unix::fs::symlink(p.claude.join("agents"), p.cursor().join("agents")).expect("enlace");
        let plan = build_plan(&p, &SyncCfg { mcp_command: "/bin/true".into(), ..SyncCfg::default() });
        let touches = |a: &Action| matches!(a, Action::Remove { path } | Action::Link { path, .. } | Action::Write { path, .. } if path.starts_with(p.codex().join("skills")) || path.starts_with(p.cursor().join("agents")));
        assert!(!plan.actions.iter().any(touches) && !plan.foreign.iter().any(touches), "{:?}", plan.actions);
        assert!(plan.notes.iter().any(|n| n.contains("dentro de ~/.claude")));
        apply(&plan, &p, &p.home.join("bk"));
        assert!(p.claude.join("skills/commit/SKILL.md").exists(), "la skill fuente sigue en su sitio");
    }

    #[test]
    fn una_regla_mdc_escrita_a_mano_no_se_retira() {
        let p = sample("mdc-propio");
        put(&p.cursor().join("rules/instrucciones-globales.mdc"), "mis reglas\n");
        let plan = component_plan(1, &p, &SyncCfg::default());
        assert!(plan.foreign.iter().any(|a| matches!(a, Action::Remove { .. })));
    }

    #[test]
    fn un_agents_md_escrito_a_mano_no_se_pisa() {
        let p = sample("reglas-propias");
        put(&p.codex().join("AGENTS.md"), "# mis reglas de Codex, escritas a mano\n");
        let plan = component_plan(1, &p, &SyncCfg::default());
        assert!(plan.foreign.iter().any(|a| matches!(a, Action::Write { path, .. } if path.ends_with(".codex/AGENTS.md"))));
        apply(&plan, &p, &p.home.join("bk"));
        assert_eq!(read(&p.codex().join("AGENTS.md")).as_deref(), Some("# mis reglas de Codex, escritas a mano\n"));
    }

    #[cfg(unix)]
    #[test]
    fn escribir_a_traves_de_un_enlace_de_dotfiles_no_lo_rompe() {
        let p = sample("dotfiles");
        let real = p.home.join("dotfiles/AGENTS.md");
        put(&real, &format!("viejo {GENERATED_MARK}\n"));
        std::fs::create_dir_all(p.codex()).expect("codex");
        std::os::unix::fs::symlink(&real, p.codex().join("AGENTS.md")).expect("enlace");
        let plan = component_plan(1, &p, &SyncCfg::default());
        assert!(plan.foreign.is_empty(), "{:?}", plan.foreign);
        let report = apply(&plan, &p, &p.home.join("bk"));
        assert!(report.errors.is_empty(), "{:?}", report.errors);
        assert!(std::fs::symlink_metadata(p.codex().join("AGENTS.md")).expect("meta").file_type().is_symlink(), "el enlace sigue siendo enlace");
        assert!(read(&real).is_some_and(|t| t.contains("Sistema compartido")), "se actualizó el destino");
    }

    #[test]
    fn sin_cambios_no_crea_respaldo() {
        let p = home("vacio");
        let plan = Plan::default();
        let report = apply(&plan, &p, &p.home.join("bk"));
        assert!(report.backup.is_none());
        assert!(!p.home.join("bk").exists());
    }

    #[test]
    fn escribir_conserva_permisos_del_original() {
        let p = home("modo");
        let file = p.home.join("secreto.json");
        put(&file, "{}");
        set_mode(&file, 0o600).expect("chmod");
        let plan = Plan { actions: vec![Action::Write { path: file.clone(), contents: "{\"a\":1}".into() }], ..Plan::default() };
        apply(&plan, &p, &p.home.join("bk"));
        assert_eq!(file_mode(&file), Some(0o600));
        assert_eq!(read(&p.home.join("bk/secreto.json")).as_deref(), Some("{}"));
    }

    #[test]
    fn lock_impide_dos_pasadas() {
        let p = home("lock");
        let first = Lock::acquire(&p.home).expect("lock");
        assert!(Lock::acquire(&p.home).is_err());
        drop(first);
        assert!(Lock::acquire(&p.home).is_ok());
    }

    #[test]
    fn el_lock_de_un_proceso_muerto_se_descarta() {
        let p = home("lock-muerto");
        std::fs::write(p.home.join("sync.lock"), "999999999").expect("lock viejo");
        assert!(Lock::acquire(&p.home).is_ok(), "ese PID no existe");
        let p = home("lock-vivo");
        std::fs::write(p.home.join("sync.lock"), "1").expect("lock de init");
        assert!(Lock::acquire(&p.home).is_err(), "el PID 1 siempre vive");
    }
}
