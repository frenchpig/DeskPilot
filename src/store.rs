//! Persistencia en disco: proyectos dinámicos, sesiones guardadas y listado de
//! sesiones previas de Claude Code. Toda escritura es atómica (archivo `.tmp` + `rename`)
//! y los archivos nuevos se crean con permisos 0600.

use std::ffi::OsString;
use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

/// Nombre del subdirectorio de estado dentro de `$XDG_STATE_HOME`.
const STATE_SUBDIR: &str = "agent-team-claude";
/// Archivo TOML con los proyectos.
const PROJECTS_FILE: &str = "projects.toml";
/// Archivo TOML con las sesiones guardadas.
const SESSIONS_FILE: &str = "sessions.toml";
const SHARED_SESSIONS_FILE: &str = "sessions-v2.toml";
/// Longitud máxima (en caracteres) del título derivado del primer mensaje del usuario.
const TITLE_MAX_CHARS: usize = 60;
/// Título cuando no hay `ai-title` ni mensaje de usuario con texto.
const UNTITLED: &str = "(sin título)";

/// Errores de persistencia, con mensajes en español listos para mostrar.
#[derive(Debug)]
pub enum StoreError {
    /// La ruta indicada no existe.
    NotFound(String),
    /// La ruta existe pero no es un directorio.
    NotADirectory(String),
    /// Ya hay un proyecto registrado con esa ruta.
    Duplicate(String),
    /// Fallo de entrada/salida; `context` describe la operación.
    Io { context: String, source: io::Error },
    /// El archivo TOML es inválido; `backup` es la ruta donde se apartó el original, si se pudo.
    Toml { file: String, detail: String, backup: Option<String> },
}

impl fmt::Display for StoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound(p) => write!(f, "la ruta no existe: {p}"),
            Self::NotADirectory(p) => write!(f, "la ruta no es un directorio: {p}"),
            Self::Duplicate(p) => write!(f, "el proyecto ya está registrado: {p}"),
            Self::Io { context, source } => write!(f, "error de E/S ({context}): {source}"),
            Self::Toml { file, detail, backup: Some(bad) } => {
                write!(f, "TOML inválido en {file}: {detail} (el original se guardó en {bad})")
            }
            Self::Toml { file, detail, backup: None } => {
                write!(f, "TOML inválido en {file}: {detail}")
            }
        }
    }
}

impl std::error::Error for StoreError {
    fn source(&self) -> Option<&(dyn std::error::Error + 'static)> {
        match self {
            Self::Io { source, .. } => Some(source),
            _ => None,
        }
    }
}

/// Construye un `StoreError::Io` con contexto.
fn io_err(context: impl Into<String>, source: io::Error) -> StoreError {
    StoreError::Io { context: context.into(), source }
}

/// Variable con el directorio del usuario: `HOME` en Unix, `USERPROFILE` en Windows.
#[cfg(unix)]
const HOME_VAR: &str = "HOME";
#[cfg(windows)]
const HOME_VAR: &str = "USERPROFILE";

/// Directorio del usuario (`$HOME`, o `%USERPROFILE%` en Windows), si está definido y no está vacío.
pub(crate) fn home_dir() -> Option<PathBuf> {
    std::env::var_os(HOME_VAR).filter(|h| !h.is_empty()).map(PathBuf::from)
}

/// Directorio de estado de la aplicación: `$XDG_STATE_HOME/agent-team-claude` o
/// `~/.local/state/agent-team-claude`; en Windows, `%LOCALAPPDATA%\agent-team-claude`.
///
/// Retorna `None` si no hay una base utilizable (`XDG_STATE_HOME`/`HOME`, o `LOCALAPPDATA`).
pub fn state_dir() -> Option<PathBuf> {
    #[cfg(unix)]
    let base = std::env::var_os("XDG_STATE_HOME")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|h| h.join(".local").join("state")))?;
    #[cfg(windows)]
    let base = std::env::var_os("LOCALAPPDATA")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|h| h.join("AppData").join("Local")))?;
    Some(base.join(STATE_SUBDIR))
}

/// Directorio de datos de Claude Code: `$CLAUDE_CONFIG_DIR` o `~/.claude`.
///
/// Retorna `None` si no hay `CLAUDE_CONFIG_DIR` ni `HOME` utilizables.
pub fn claude_home() -> Option<PathBuf> {
    std::env::var_os("CLAUDE_CONFIG_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .or_else(|| home_dir().map(|h| h.join(".claude")))
}

/// Segundos desde la época Unix; 0 si el reloj del sistema es anterior a la época.
pub fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

/// Ruta con un sufijo añadido al nombre completo (`projects.toml` -> `projects.toml.bad`).
fn with_suffix(path: &Path, suffix: &str) -> PathBuf {
    let mut name: OsString = path.as_os_str().to_owned();
    name.push(suffix);
    PathBuf::from(name)
}

/// Escribe `contents` en `path` de forma atómica: `<path>.<pid>.tmp` con permisos 0600 y `rename`.
///
/// Crea el directorio padre si falta. El temporal lleva el pid para que dos instancias no se pisen.
///
/// # Errores
/// `StoreError::Io` si falla la creación del directorio, la escritura o el `rename`.
pub(crate) fn write_atomic(path: &Path, contents: &str) -> Result<(), StoreError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| io_err(format!("crear {}", parent.display()), e))?;
    }
    let tmp = with_suffix(path, &format!(".{}.tmp", std::process::id()));
    // Un temporal previo (o un enlace plantado con su nombre) se retira y el nuevo se crea en exclusiva:
    // `create_new` no sigue enlaces, así que nunca se trunca otro archivo.
    match fs::remove_file(&tmp) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(io_err(format!("retirar {}", tmp.display()), e)),
        _ => {}
    }
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options
        .open(&tmp)
        .map_err(|e| io_err(format!("abrir {}", tmp.display()), e))?;
    file.write_all(contents.as_bytes())
        .and_then(|()| file.sync_all())
        .map_err(|e| io_err(format!("escribir {}", tmp.display()), e))?;
    fs::rename(&tmp, path).map_err(|e| io_err(format!("renombrar a {}", path.display()), e))?;
    sync_parent_dir(path);
    Ok(())
}

/// Sincroniza el directorio que contiene `path` para que el `rename` sobreviva a un corte de energía.
///
/// Es de mejor esfuerzo: algunos sistemas de archivos (p. ej. los montajes de Windows en WSL) no admiten
/// `fsync` de directorios y el archivo ya está escrito y renombrado.
fn sync_parent_dir(path: &Path) {
    if let Some(parent) = path.parent().filter(|p| !p.as_os_str().is_empty()) {
        let _ = File::open(parent).and_then(|dir| dir.sync_all());
    }
}

/// Borra los temporales `<path>.<pid>.tmp` que dejó un proceso que murió antes de su `rename`.
///
/// Respeta los de un proceso que sigue vivo (el nuestro incluido).
///
/// @returns cuántos temporales se borraron.
pub(crate) fn remove_stale_tmp(path: &Path) -> usize {
    let (Some(parent), Some(name)) = (path.parent(), path.file_name().and_then(|n| n.to_str())) else { return 0 };
    let Ok(entries) = fs::read_dir(parent) else { return 0 };
    entries
        .flatten()
        .filter(|entry| entry.file_name().to_str().and_then(|file| tmp_owner(file, name)).is_some_and(|pid| !process_alive(pid)))
        .filter(|entry| fs::remove_file(entry.path()).is_ok())
        .count()
}

/// Pid que figura en un temporal `<base>.<pid>.tmp`; `None` si `file` no sigue esa forma.
fn tmp_owner(file: &str, base: &str) -> Option<u32> {
    file.strip_prefix(base)?.strip_prefix('.')?.strip_suffix(".tmp")?.parse().ok()
}

/// `true` si existe un proceso con ese pid.
fn process_alive(pid: u32) -> bool {
    i32::try_from(pid).is_err() || agent_team_platform::proc::exists(pid)
}

/// Serializa `value` a TOML y lo escribe atómicamente en `path`.
///
/// # Errores
/// `StoreError::Toml` si no se puede serializar; `StoreError::Io` si falla la escritura.
pub(crate) fn save_toml<T: Serialize>(path: &Path, value: &T) -> Result<(), StoreError> {
    let text = toml::to_string_pretty(value).map_err(|e| StoreError::Toml {
        file: path.display().to_string(),
        detail: e.to_string(),
        backup: None,
    })?;
    write_atomic(path, &text)
}

/// Carga un TOML desde `path`; si no existe devuelve `T::default()`.
///
/// Si el contenido es inválido, el original se renombra a `<path>.bad` (para no perderlo)
/// y se devuelve `StoreError::Toml`.
///
/// # Errores
/// `StoreError::Io` si falla la lectura o el renombrado; `StoreError::Toml` si el archivo es inválido.
pub(crate) fn load_toml<T: DeserializeOwned + Default>(path: &Path) -> Result<T, StoreError> {
    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => return Err(io_err(format!("leer {}", path.display()), e)),
    };
    let parsed = String::from_utf8(bytes)
        .map_err(|e| e.to_string())
        .and_then(|text| toml::from_str::<T>(&text).map_err(|e| e.to_string()));
    match parsed {
        Ok(value) => Ok(value),
        Err(detail) => {
            let bad = with_suffix(path, ".bad");
            fs::rename(path, &bad)
                .map_err(|e| io_err(format!("apartar {} a .bad", path.display()), e))?;
            Err(StoreError::Toml {
                file: path.display().to_string(),
                detail,
                backup: Some(bad.display().to_string()),
            })
        }
    }
}

/// Expande un `~` inicial (`~`, `~/resto` y, en Windows, `~\resto`) usando `home`; otras rutas quedan intactas.
pub(crate) fn expand_tilde_with(path: &str, home: Option<&Path>) -> PathBuf {
    let Some(home) = home else {
        return PathBuf::from(path);
    };
    if path == "~" {
        home.to_path_buf()
    } else if let Some(rest) = path.strip_prefix("~/").or_else(|| path.strip_prefix("~\\").filter(|_| cfg!(windows))) {
        home.join(rest)
    } else {
        PathBuf::from(path)
    }
}

/// Proyecto registrado por el usuario.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Project {
    /// Nombre visible.
    pub name: String,
    /// Ruta absoluta canónica del directorio.
    pub path: String,
    /// Último uso, en segundos desde la época Unix.
    pub last_used: u64,
}

/// Colección de proyectos persistida en `projects.toml`.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Projects {
    /// Proyectos en orden de alta.
    #[serde(default, rename = "project")]
    pub projects: Vec<Project>,
}

impl Projects {
    /// Carga `projects.toml` desde `dir`; si no existe devuelve una colección vacía.
    ///
    /// # Errores
    /// `StoreError::Toml` si el archivo es inválido (se aparta a `.bad`); `StoreError::Io` si falla la E/S.
    pub fn load(dir: &Path) -> Result<Self, StoreError> {
        load_toml(&dir.join(PROJECTS_FILE))
    }

    /// Guarda la colección en `projects.toml` dentro de `dir` (atómico, 0600).
    ///
    /// # Errores
    /// `StoreError::Io` si falla la escritura; `StoreError::Toml` si no se puede serializar.
    pub fn save(&self, dir: &Path) -> Result<(), StoreError> {
        save_toml(&dir.join(PROJECTS_FILE), self)
    }

    /// Registra un proyecto: expande `~`, canonicaliza y valida la ruta.
    ///
    /// El nombre por defecto (o si `name` está vacío) es el último segmento de la ruta.
    /// `last_used` se inicializa con la hora actual.
    ///
    /// # Parámetros
    /// - `path_str`: ruta del directorio, posiblemente con `~`.
    /// - `name`: nombre opcional.
    ///
    /// # Retorno
    /// Referencia al proyecto recién agregado.
    ///
    /// # Errores
    /// `NotFound` si no existe, `NotADirectory` si no es directorio, `Duplicate` si la ruta
    /// canónica ya está registrada, `Io` ante otros fallos del sistema de archivos.
    pub fn add(&mut self, path_str: &str, name: Option<&str>) -> Result<&Project, StoreError> {
        let expanded = expand_tilde_with(path_str.trim(), home_dir().as_deref());
        let canonical = agent_team_platform::fsx::canonicalize(&expanded).map_err(|e| match e.kind() {
            io::ErrorKind::NotFound => StoreError::NotFound(expanded.display().to_string()),
            _ => io_err(format!("resolver {}", expanded.display()), e),
        })?;
        if !canonical.is_dir() {
            return Err(StoreError::NotADirectory(canonical.display().to_string()));
        }
        let path = canonical.to_string_lossy().into_owned();
        if self.projects.iter().any(|p| p.path == path) {
            return Err(StoreError::Duplicate(path));
        }
        let name = name
            .map(str::trim)
            .filter(|n| !n.is_empty())
            .map(str::to_owned)
            .unwrap_or_else(|| default_name(&canonical));
        self.projects.push(Project { name, path, last_used: now_secs() });
        Ok(&self.projects[self.projects.len() - 1])
    }

    /// Quita el proyecto en `index`; devuelve `None` si el índice no existe.
    pub fn remove(&mut self, index: usize) -> Option<Project> {
        (index < self.projects.len()).then(|| self.projects.remove(index))
    }

    /// Renombra el proyecto en `index`. Devuelve `false` si el índice no existe o el nombre
    /// (recortado) está vacío; en ese caso no cambia nada.
    pub fn rename(&mut self, index: usize, name: &str) -> bool {
        let name = name.trim();
        match self.projects.get_mut(index) {
            Some(project) if !name.is_empty() => {
                project.name = name.to_owned();
                true
            }
            _ => false,
        }
    }

    /// Marca el proyecto en `index` como usado en `now` (epoch secs). Devuelve `false` si el índice no existe.
    pub fn touch(&mut self, index: usize, now: u64) -> bool {
        match self.projects.get_mut(index) {
            Some(project) => {
                project.last_used = now;
                true
            }
            None => false,
        }
    }

    /// Índices de los proyectos ordenados del uso más reciente al más antiguo
    /// (estable: los empates conservan el orden de alta).
    pub fn sorted_by_recent(&self) -> Vec<usize> {
        let mut indices: Vec<usize> = (0..self.projects.len()).collect();
        indices.sort_by_key(|&i| std::cmp::Reverse(self.projects[i].last_used));
        indices
    }
}

/// Nombre por defecto de un proyecto: último segmento de la ruta, o la ruta completa (p. ej. `/`).
fn default_name(path: &Path) -> String {
    path.file_name()
        .map_or_else(|| path.display().to_string(), |n| n.to_string_lossy().into_owned())
}

/// Sesión guardada para restaurar al reabrir la aplicación.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedSession {
    /// Nombre visible de la sesión.
    pub name: String,
    /// Directorio de trabajo.
    pub cwd: String,
    /// Id de sesión de Claude Code, si ya existe.
    #[serde(default)]
    pub session_id: Option<String>,
    /// Nombre del proyecto al que pertenece.
    pub project: String,
    /// Agente principal (`claude`, `codex`, `cursor`); vacío en sesiones guardadas antes de existir = Claude.
    #[serde(default)]
    pub backend: String,
    /// Preferencia de colaboración de la pestaña Codex; None conserva el valor de configuración.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub collaboration_mode: Option<String>,
}

/// Conjunto de sesiones guardadas, persistido en `sessions.toml`.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedSessions {
    /// Índice de la sesión activa.
    #[serde(default)]
    pub active: usize,
    /// Carpetas de los proyectos plegados en el árbol lateral.
    #[serde(default)]
    pub folded: Vec<String>,
    /// Sesiones en orden de pestaña.
    #[serde(default, rename = "session")]
    pub sessions: Vec<SavedSession>,
    /// Equipo multi-proyecto activo (`teams.toml`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_team_id: Option<String>,
}

impl SavedSessions {
    /// Carga `sessions.toml` desde `dir`; si no existe devuelve un conjunto vacío.
    ///
    /// # Errores
    /// `StoreError::Toml` si el archivo es inválido (se aparta a `.bad`); `StoreError::Io` si falla la E/S.
    pub fn load(dir: &Path) -> Result<Self, StoreError> {
        let shared = dir.join(SHARED_SESSIONS_FILE);
        load_toml(&if shared.exists() { shared } else { dir.join(SESSIONS_FILE) })
    }

    /// Guarda el conjunto en `sessions.toml` dentro de `dir` (atómico, 0600).
    ///
    /// # Errores
    /// `StoreError::Io` si falla la escritura; `StoreError::Toml` si no se puede serializar.
    pub fn save(&self, dir: &Path) -> Result<(), StoreError> {
        let shared = dir.join(SHARED_SESSIONS_FILE);
        let migrated = shared.exists() || self.sessions.iter()
            .any(|s| s.session_id.as_deref().is_some_and(|id| id.starts_with("shared:")));
        save_toml(&if migrated { shared } else { dir.join(SESSIONS_FILE) }, self)
    }
}

/// Sesión previa de Claude Code encontrada en disco.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreviousSession {
    /// Id de sesión (nombre del `.jsonl` sin extensión).
    pub session_id: String,
    /// Título (`ai-title`, primer mensaje de usuario o "(sin título)").
    pub title: String,
    /// Última modificación, en segundos desde la época Unix.
    pub modified: u64,
    /// Cantidad aproximada de mensajes (líneas `user` y `assistant`).
    pub messages_hint: usize,
    /// `claude` o `cursor`.
    pub source: &'static str,
}

/// Convierte un cwd al nombre de directorio que usa Claude Code: todo lo que no sea letra o
/// dígito ASCII pasa a `-`.
///
/// Ejemplo: `/home/wiwo/.local/x` -> `-home-wiwo--local-x`.
pub fn mangle_cwd(cwd: &str) -> String {
    cwd.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

/// Lista las sesiones previas de `cwd` en `<claude_home>/projects/<mangle_cwd>/*.jsonl`,
/// de la más reciente a la más antigua por fecha de modificación.
///
/// Solo se leen (en streaming, línea a línea) los `limit` archivos más recientes; las líneas
/// inválidas se ignoran. Un directorio inexistente o ilegible produce una lista vacía.
///
/// # Parámetros
/// - `claude_home`: directorio de datos de Claude Code (ver [`claude_home`]).
/// - `cwd`: directorio de trabajo del proyecto.
/// - `limit`: máximo de sesiones a devolver.
pub fn list_previous(claude_home: &Path, cwd: &str, limit: usize) -> Vec<PreviousSession> {
    let dir = claude_home.join("projects").join(mangle_cwd(cwd));
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut files: Vec<(String, u64, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            if path.extension().is_none_or(|e| e != "jsonl") {
                return None;
            }
            let id = path.file_stem()?.to_string_lossy().into_owned();
            let modified = entry
                .metadata()
                .ok()?
                .modified()
                .ok()?
                .duration_since(UNIX_EPOCH)
                .map_or(0, |d| d.as_secs());
            Some((id, modified, path))
        })
        .collect();
    files.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    files
        .into_iter()
        .take(limit)
        .map(|(session_id, modified, path)| {
            let summary = cached_summary(&path);
            PreviousSession {
                session_id,
                title: summary.title,
                modified,
                messages_hint: summary.messages,
                source: "claude",
            }
        })
        .collect()
}

/// Nombre de carpeta bajo `~/.cursor/projects/` (sin barra inicial, `/` → `-`).
pub fn cursor_project_slug(cwd: &str) -> String {
    cwd.trim_start_matches('/').replace('/', "-")
}

/// Sesiones Cursor en `~/.cursor/projects/<slug>/agent-transcripts/<id>/`.
pub fn list_previous_cursor(cursor_home: &Path, cwd: &str, limit: usize) -> Vec<PreviousSession> {
    let dir = cursor_home.join("projects").join(cursor_project_slug(cwd)).join("agent-transcripts");
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut sessions: Vec<(String, u64, PathBuf)> = entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|entry| {
            let path = entry.path();
            let id = path.file_name()?.to_string_lossy().into_owned();
            let jsonl = path.join(format!("{id}.jsonl"));
            if !jsonl.is_file() {
                return None;
            }
            let modified = fs::metadata(&jsonl)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_secs());
            Some((id, modified, jsonl))
        })
        .collect();
    sessions.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    sessions
        .into_iter()
        .take(limit)
        .map(|(session_id, modified, path)| {
            let summary = cached_summary(&path);
            PreviousSession { session_id, title: summary.title, modified, messages_hint: summary.messages, source: "cursor" }
        })
        .collect()
}

/// Une sesiones Claude y Cursor del mismo `cwd`, más recientes primero.
pub fn list_previous_all(claude_home: Option<&Path>, cursor_home: Option<&Path>, cwd: &str, limit: usize) -> Vec<PreviousSession> {
    let mut all = Vec::new();
    if let Ok(directory) = crate::service::directory()
        && let Ok(client) = agent_team_client::Client::new(directory.join("service.sock"))
            .with_limits(std::time::Duration::from_secs(1), agent_team_client::MAX_RESPONSE_BYTES)
        && let Ok(value) = client.session_call("sessions_list", serde_json::json!({}))
        && let Ok(sessions) = serde_json::from_value::<Vec<agent_team_protocol::SessionSummary>>(value)
    {
        let canonical = agent_team_platform::fsx::canonicalize(std::path::Path::new(cwd)).ok();
        all.extend(sessions.into_iter().filter(|s| canonical.as_deref() == Some(std::path::Path::new(&s.cwd)))
            .map(|s| PreviousSession {
                session_id: format!("shared:{}", s.id.0), title: format!("{} · compartida", s.label),
                modified: now_secs(), messages_hint: 0, source: s.agent.as_str(),
            }));
    }
    if let Some(h) = claude_home {
        all.extend(list_previous(h, cwd, limit));
    }
    if let Some(h) = cursor_home {
        all.extend(list_previous_cursor(h, cwd, limit));
    }
    all.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.session_id.cmp(&b.session_id)));
    all.truncate(limit);
    all
}

/// Resumen extraído de un transcript.
#[derive(Clone)]
struct TranscriptSummary {
    title: String,
    messages: usize,
}

/// Resúmenes ya calculados por (ruta, fecha de modificación, tamaño): abrir el selector otra vez no relee los transcripts que no cambiaron.
type SummaryCache = Vec<(PathBuf, std::time::SystemTime, u64, TranscriptSummary)>;
static SUMMARIES: std::sync::Mutex<SummaryCache> = std::sync::Mutex::new(Vec::new());
/// Resúmenes que se recuerdan como mucho.
const SUMMARY_CACHE_MAX: usize = 256;

/// `summarize_transcript` con memoria: solo relee si el archivo cambió.
fn cached_summary(path: &Path) -> TranscriptSummary {
    let stamp = std::fs::metadata(path).ok().and_then(|m| Some((m.modified().ok()?, m.len())));
    let Some((modified, len)) = stamp else { return summarize_transcript(path) };
    if let Ok(cache) = SUMMARIES.lock()
        && let Some((.., s)) = cache.iter().find(|(p, m, l, _)| p == path && *m == modified && *l == len)
    {
        return s.clone();
    }
    let summary = summarize_transcript(path);
    if let Ok(mut cache) = SUMMARIES.lock() {
        cache.retain(|(p, ..)| p != path);
        if cache.len() >= SUMMARY_CACHE_MAX {
            cache.remove(0);
        }
        cache.push((path.to_path_buf(), modified, len, summary.clone()));
    }
    summary
}

/// Campos mínimos de cada línea del transcript.
#[derive(Deserialize)]
struct LineProbe {
    #[serde(rename = "type")]
    kind: Option<String>,
    #[serde(rename = "aiTitle")]
    ai_title: Option<String>,
}

/// Línea de usuario con su mensaje.
#[derive(Deserialize)]
struct UserLine {
    message: Option<UserMessage>,
}

#[derive(Deserialize)]
struct UserMessage {
    content: Option<serde_json::Value>,
}

/// Recorre un transcript `.jsonl` en streaming (una línea en memoria a la vez) y extrae título
/// y conteo de mensajes. Las líneas inválidas se ignoran; un error de lectura detiene el recorrido.
fn summarize_transcript(path: &Path) -> TranscriptSummary {
    let mut ai_title: Option<String> = None;
    let mut first_user: Option<String> = None;
    let mut messages = 0;
    if let Ok(file) = File::open(path) {
        let mut reader = BufReader::new(file);
        let mut line = Vec::new();
        loop {
            line.clear();
            match reader.read_until(b'\n', &mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            let Ok(probe) = serde_json::from_slice::<LineProbe>(&line) else {
                continue;
            };
            match probe.kind.as_deref() {
                Some("ai-title") => {
                    if let Some(title) = probe.ai_title.filter(|t| !t.trim().is_empty()) {
                        ai_title = Some(title.trim().to_owned());
                    }
                }
                Some("user") => {
                    messages += 1;
                    if first_user.is_none() {
                        first_user = user_text(&line);
                    }
                }
                Some("assistant") => messages += 1,
                _ => {}
            }
        }
    }
    let title = ai_title.or(first_user).unwrap_or_else(|| UNTITLED.to_owned());
    TranscriptSummary { title, messages }
}

/// Normaliza texto libre como título de sesión (primera línea, espacios colapsados, máx. 60 caracteres).
pub fn session_title_from_text(text: &str) -> Option<String> {
    let collapsed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    (!collapsed.is_empty()).then(|| collapsed.chars().take(TITLE_MAX_CHARS).collect())
}

/// Texto de una línea `user` (cadena o primer bloque `text`), con espacios colapsados y
/// recortado a [`TITLE_MAX_CHARS`] caracteres. `None` si no hay texto.
fn user_text(line: &[u8]) -> Option<String> {
    let parsed: UserLine = serde_json::from_slice(line).ok()?;
    let content = parsed.message?.content?;
    let raw = match &content {
        serde_json::Value::String(s) => s.as_str(),
        serde_json::Value::Array(parts) => parts
            .iter()
            .find(|p| p.get("type").and_then(|t| t.as_str()) == Some("text"))
            .and_then(|p| p.get("text"))
            .and_then(|t| t.as_str())?,
        _ => return None,
    };
    session_title_from_text(raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::Duration;

    static COUNTER: AtomicUsize = AtomicUsize::new(0);

    /// Directorio temporal único que se borra al salir de ámbito.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
            let n = COUNTER.fetch_add(1, Ordering::SeqCst);
            let path = std::env::temp_dir()
                .join(format!("atc-store-{}-{nanos}-{n}", std::process::id()));
            fs::create_dir_all(&path).expect("crear temp");
            Self(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn subdir(base: &Path, name: &str) -> PathBuf {
        let p = base.join(name);
        fs::create_dir_all(&p).expect("crear subdir");
        p
    }

    #[test]
    fn add_usa_ultimo_segmento_y_nombre_explicito() {
        let tmp = TempDir::new();
        let a = subdir(tmp.path(), "alfa");
        let b = subdir(tmp.path(), "beta");
        let mut projects = Projects::default();
        let added = projects.add(a.to_str().unwrap(), None).unwrap();
        assert_eq!(added.name, "alfa");
        assert_eq!(added.path, agent_team_platform::fsx::canonicalize(&a).unwrap().to_str().unwrap());
        let added = projects.add(b.to_str().unwrap(), Some("  Mi Beta ")).unwrap();
        assert_eq!(added.name, "Mi Beta");
        let added = projects.add(&format!("{}/", a.display()), Some("")).unwrap_err();
        assert!(matches!(added, StoreError::Duplicate(_)));
    }

    #[test]
    fn add_rechaza_duplicados_por_ruta_canonica() {
        let tmp = TempDir::new();
        let a = subdir(tmp.path(), "alfa");
        let mut projects = Projects::default();
        projects.add(a.to_str().unwrap(), None).unwrap();
        let via_punto = format!("{}/../alfa", a.display());
        let err = projects.add(&via_punto, None).unwrap_err();
        assert!(matches!(err, StoreError::Duplicate(_)));
        assert!(err.to_string().contains("ya está registrado"));
        assert_eq!(projects.projects.len(), 1);
    }

    #[test]
    fn add_ruta_inexistente() {
        let tmp = TempDir::new();
        let missing = tmp.path().join("no-existe");
        let err = Projects::default().add(missing.to_str().unwrap(), None).unwrap_err();
        assert!(matches!(err, StoreError::NotFound(_)));
        assert!(err.to_string().contains("no existe"));
    }

    #[test]
    fn add_archivo_en_vez_de_directorio() {
        let tmp = TempDir::new();
        let file = tmp.path().join("archivo.txt");
        fs::write(&file, "x").unwrap();
        let err = Projects::default().add(file.to_str().unwrap(), None).unwrap_err();
        assert!(matches!(err, StoreError::NotADirectory(_)));
        assert!(err.to_string().contains("no es un directorio"));
    }

    #[test]
    fn expande_tilde() {
        let home = Path::new("/home/prueba");
        assert_eq!(expand_tilde_with("~", Some(home)), home);
        assert_eq!(expand_tilde_with("~/a/b", Some(home)), home.join("a/b"));
        assert_eq!(expand_tilde_with("~otro/a", Some(home)), Path::new("~otro/a"));
        assert_eq!(expand_tilde_with("/x/~", Some(home)), Path::new("/x/~"));
        assert_eq!(expand_tilde_with("~/a", None), Path::new("~/a"));
    }

    #[test]
    fn add_con_tilde_resuelve_home_real() {
        let Some(home) = home_dir().filter(|h| h.is_dir()) else {
            return;
        };
        let mut projects = Projects::default();
        let added = projects.add("~", None).unwrap();
        assert_eq!(added.path, agent_team_platform::fsx::canonicalize(&home).unwrap().to_str().unwrap());
    }

    #[test]
    fn quitar_renombrar_y_touch() {
        let tmp = TempDir::new();
        let mut projects = Projects::default();
        for n in ["uno", "dos", "tres"] {
            let d = subdir(tmp.path(), n);
            projects.add(d.to_str().unwrap(), None).unwrap();
        }
        assert!(projects.rename(1, " Segundo "));
        assert_eq!(projects.projects[1].name, "Segundo");
        assert!(!projects.rename(1, "   "));
        assert!(!projects.rename(9, "x"));
        assert_eq!(projects.projects[1].name, "Segundo");
        assert!(projects.touch(2, 42));
        assert_eq!(projects.projects[2].last_used, 42);
        assert!(!projects.touch(9, 1));
        let removed = projects.remove(0).unwrap();
        assert_eq!(removed.name, "uno");
        assert!(projects.remove(5).is_none());
        assert_eq!(projects.projects.len(), 2);
    }

    #[test]
    fn sorted_by_recent_ordena_desc_y_es_estable() {
        let mk = |name: &str, last_used| Project {
            name: name.into(),
            path: format!("/{name}"),
            last_used,
        };
        let projects = Projects {
            projects: vec![mk("a", 10), mk("b", 30), mk("c", 10), mk("d", 20)],
        };
        assert_eq!(projects.sorted_by_recent(), vec![1, 3, 0, 2]);
        assert!(Projects::default().sorted_by_recent().is_empty());
    }

    #[test]
    fn proyectos_round_trip_y_archivo_ausente() {
        let tmp = TempDir::new();
        assert_eq!(Projects::load(tmp.path()).unwrap(), Projects::default());
        let state = tmp.path().join("anidado/estado");
        let d = subdir(tmp.path(), "proj");
        let mut projects = Projects::default();
        projects.add(d.to_str().unwrap(), Some("Proj")).unwrap();
        projects.touch(0, 1234);
        projects.save(&state).unwrap();
        assert_eq!(Projects::load(&state).unwrap(), projects);
        assert!(!state.join("projects.toml.tmp").exists());
        let text = fs::read_to_string(state.join("projects.toml")).unwrap();
        assert!(text.contains("[[project]]"));
    }

    #[test]
    fn proyectos_vacios_round_trip() {
        let tmp = TempDir::new();
        Projects::default().save(tmp.path()).unwrap();
        assert_eq!(Projects::load(tmp.path()).unwrap(), Projects::default());
    }

    #[cfg(unix)]
    #[test]
    fn archivos_nuevos_son_0600() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = TempDir::new();
        Projects::default().save(tmp.path()).unwrap();
        SavedSessions::default().save(tmp.path()).unwrap();
        for f in ["projects.toml", "sessions.toml"] {
            let mode = fs::metadata(tmp.path().join(f)).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600, "{f}");
        }
    }

    #[test]
    fn toml_corrupto_se_aparta_a_bad() {
        let tmp = TempDir::new();
        let file = tmp.path().join("projects.toml");
        fs::write(&file, "esto = no es [toml").unwrap();
        let err = Projects::load(tmp.path()).unwrap_err();
        assert!(matches!(err, StoreError::Toml { .. }));
        let msg = err.to_string();
        assert!(msg.contains("TOML inválido") && msg.contains("projects.toml.bad"), "{msg}");
        assert!(!file.exists());
        assert_eq!(fs::read_to_string(tmp.path().join("projects.toml.bad")).unwrap(), "esto = no es [toml");
        assert_eq!(Projects::load(tmp.path()).unwrap(), Projects::default());
    }

    #[test]
    fn sesiones_corruptas_y_no_utf8_se_apartan() {
        let tmp = TempDir::new();
        fs::write(tmp.path().join("sessions.toml"), [0xff, 0xfe, 0x00]).unwrap();
        let err = SavedSessions::load(tmp.path()).unwrap_err();
        assert!(matches!(err, StoreError::Toml { backup: Some(_), .. }));
        assert!(tmp.path().join("sessions.toml.bad").exists());
    }

    #[test]
    fn sesiones_round_trip() {
        let tmp = TempDir::new();
        assert_eq!(SavedSessions::load(tmp.path()).unwrap(), SavedSessions::default());
        let saved = SavedSessions {
            active: 1,
            folded: vec!["/home/x/otro".into()],
            sessions: vec![
                SavedSession {
                    name: "Principal".into(),
                    cwd: "/home/x/proj".into(),
                    session_id: Some("abc-123".into()),
                    project: "proj".into(),
                    backend: "codex".into(),
                    collaboration_mode: Some("plan".into()),
                },
                SavedSession {
                    name: "Nueva \"con comillas\"".into(),
                    cwd: "/home/x/otro".into(),
                    session_id: None,
                    project: "otro".into(),
                    backend: String::new(),
                    collaboration_mode: None,
                },
            ],
            active_team_id: None,
        };
        saved.save(tmp.path()).unwrap();
        assert_eq!(SavedSessions::load(tmp.path()).unwrap(), saved);
        let text = fs::read_to_string(tmp.path().join("sessions.toml")).unwrap();
        assert!(text.contains("[[session]]") && text.contains("active = 1"));
    }

    #[test]
    fn guardar_sobrescribe_el_anterior() {
        let tmp = TempDir::new();
        let mut saved = SavedSessions { active: 3, ..SavedSessions::default() };
        saved.save(tmp.path()).unwrap();
        saved.active = 0;
        saved.save(tmp.path()).unwrap();
        assert_eq!(SavedSessions::load(tmp.path()).unwrap().active, 0);
    }

    #[test]
    fn cursor_project_slug_normaliza_ruta() {
        assert_eq!(cursor_project_slug("/home/wiwo/vacio/agent-team-claude"), "home-wiwo-vacio-agent-team-claude");
    }

    #[test]
    fn mangle_cwd_reemplaza_barras_y_puntos() {
        assert_eq!(mangle_cwd("/home/wiwo/.local/x"), "-home-wiwo--local-x");
        assert_eq!(mangle_cwd("/home/wiwo/proj"), "-home-wiwo-proj");
        assert_eq!(mangle_cwd("/a/b.c.d"), "-a-b-c-d");
        assert_eq!(mangle_cwd(""), "");
        assert_eq!(mangle_cwd("/a/mi_proj ñ"), "-a-mi-proj--");
    }

    /// Crea un transcript con las líneas dadas y fija su mtime a `epoch` segundos.
    fn write_transcript(dir: &Path, id: &str, lines: &[&str], epoch: u64) {
        let path = dir.join(format!("{id}.jsonl"));
        let mut text = lines.join("\n");
        if !lines.is_empty() {
            text.push('\n');
        }
        fs::write(&path, text).unwrap();
        let file = OpenOptions::new().write(true).open(&path).unwrap();
        file.set_modified(UNIX_EPOCH + Duration::from_secs(epoch)).unwrap();
    }

    #[test]
    fn session_title_from_text_colapsa_y_recorta() {
        assert_eq!(session_title_from_text("  hola\nmundo  ").as_deref(), Some("hola mundo"));
        assert_eq!(session_title_from_text("   ").as_deref(), None);
        let long = "a".repeat(80);
        assert_eq!(session_title_from_text(&long).map(|s| s.len()), Some(TITLE_MAX_CHARS));
    }

    #[test]
    fn list_previous_titulos_orden_y_tolerancia() {
        let claude = TempDir::new();
        let cwd = "/home/wiwo/.local/x";
        let dir = subdir(&claude.path().join("projects"), &mangle_cwd(cwd));

        write_transcript(
            &dir,
            "con-titulo",
            &[
                r#"{"type":"user","message":{"role":"user","content":"hola"}}"#,
                r#"{"type":"ai-title","aiTitle":"Primer título"}"#,
                r#"{"type":"assistant","message":{"content":[]}}"#,
                r#"{"type":"ai-title","aiTitle":"Título final"}"#,
            ],
            3000,
        );
        write_transcript(
            &dir,
            "sin-titulo",
            &[
                "basura que no es json",
                r#"{"type":"user","message":{"content":[{"type":"tool_result","content":"x"}]}}"#,
                r#"{"type":"user","message":{"content":[{"type":"text","text":"  Arregla\n el   bug de login en la pantalla principal del sistema de pagos ahora mismo "}]}}"#,
                r#"{"type":"assistant","message":{}}"#,
                "{truncado",
            ],
            2000,
        );
        write_transcript(&dir, "basura", &["???", "", "[1,2]", "{\"type\":5}"], 1500);
        write_transcript(&dir, "vacio", &[], 1000);
        fs::write(dir.join("ignorado.txt"), "x").unwrap();

        let list = list_previous(claude.path(), cwd, 10);
        let ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
        assert_eq!(ids, ["con-titulo", "sin-titulo", "basura", "vacio"]);

        assert_eq!(list[0].title, "Título final");
        assert_eq!(list[0].modified, 3000);
        assert_eq!(list[0].messages_hint, 2);

        assert_eq!(list[1].title.chars().count(), 60);
        assert!(list[1].title.starts_with("Arregla el bug de login"), "{}", list[1].title);
        assert_eq!(list[1].messages_hint, 3);

        assert_eq!(list[2].title, "(sin título)");
        assert_eq!(list[3].title, "(sin título)");
        assert_eq!(list[3].messages_hint, 0);
    }

    #[test]
    fn list_previous_respeta_limit_y_directorios_ausentes() {
        let claude = TempDir::new();
        assert!(list_previous(claude.path(), "/no/existe", 5).is_empty());
        let dir = subdir(&claude.path().join("projects"), &mangle_cwd("/p"));
        for (i, id) in ["a", "b", "c"].iter().enumerate() {
            write_transcript(&dir, id, &[], 100 + i as u64);
        }
        let list = list_previous(claude.path(), "/p", 2);
        let ids: Vec<&str> = list.iter().map(|s| s.session_id.as_str()).collect();
        assert_eq!(ids, ["c", "b"]);
        assert!(list_previous(claude.path(), "/p", 0).is_empty());
    }

    #[test]
    fn list_previous_lee_transcripts_grandes_en_streaming() {
        let claude = TempDir::new();
        let dir = subdir(&claude.path().join("projects"), &mangle_cwd("/grande"));
        let relleno = "x".repeat(4096);
        let user = format!(r#"{{"type":"user","message":{{"content":"{relleno}"}}}}"#);
        let mut lines: Vec<&str> = vec![user.as_str(); 1000];
        lines.push(r#"{"type":"ai-title","aiTitle":"Al final"}"#);
        write_transcript(&dir, "grande", &lines, 5000);
        let list = list_previous(claude.path(), "/grande", 1);
        assert_eq!(list[0].title, "Al final");
        assert_eq!(list[0].messages_hint, 1000);
    }

    #[test]
    fn errores_en_espanol() {
        let io = io_err("leer x", io::Error::other("boom"));
        assert!(io.to_string().starts_with("error de E/S (leer x)"));
        assert!(std::error::Error::source(&io).is_some());
        assert!(StoreError::NotFound("/z".into()).to_string().contains("no existe"));
    }

    #[test]
    fn state_dir_y_claude_home_terminan_en_el_nombre_esperado() {
        if let Some(dir) = state_dir() {
            assert!(dir.ends_with("agent-team-claude"));
        }
        if let Some(home) = claude_home() {
            assert!(!home.as_os_str().is_empty());
        }
    }
}
