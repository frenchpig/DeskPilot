//! Cómo se lanza el CLI de un agente (`claude`, `codex`, `cursor-agent`).
//!
//! En Unix es `Command::new(bin)`. En Windows `CreateProcess` no resuelve shims ni `PATHEXT` como un
//! shell, y los CLIs instalados con npm son un `.cmd` que arranca `node` con un `.js`. Aquí se busca
//! el ejecutable en el PATH (heredado más el del registro) y, si es un shim de npm, se lanza su
//! destino real (`node script.js` o el `.exe`): así los argumentos multilínea (prompts de sistema) no
//! pasan por `cmd.exe`, que no los escapa de forma segura. Un `.cmd` que no se reconoce se lanza tal
//! cual y la biblioteca estándar rechaza los argumentos peligrosos en vez de ejecutarlos.
use std::io;
use std::process::Command;

#[cfg(any(windows, test))]
use std::ffi::OsString;
#[cfg(any(windows, test))]
use std::path::{Path, PathBuf};

/// Separador del PATH de Windows (fijo para que la lógica pura se pruebe en cualquier sistema).
#[cfg(any(windows, test))]
const WINDOWS_PATH_SEPARATOR: char = ';';
/// `PATHEXT` por defecto cuando el entorno no lo define.
#[cfg(any(windows, test))]
const DEFAULT_PATHEXT: &str = ".COM;.EXE;.BAT;.CMD";
/// Prefijos con que los shims de npm nombran su propia carpeta.
#[cfg(any(windows, test))]
const SHIM_DIR_PREFIXES: [&str; 2] = ["%dp0%", "%~dp0"];

/// Cómo arrancar un CLI: el programa y los argumentos que van antes de los del agente.
#[cfg(any(windows, test))]
#[derive(Debug, PartialEq)]
struct Launch {
    program: PathBuf,
    prefix: Vec<OsString>,
}

/// Prepara el `Command` que lanza el CLI `bin` (nombre en el PATH o ruta).
///
/// En Unix no resuelve nada: el sistema ya busca el programa en el PATH.
///
/// @param bin nombre o ruta del CLI tal como está en la configuración.
/// @returns el comando, sin argumentos propios del agente.
/// @throws `io::ErrorKind::NotFound` si en Windows no se encuentra el CLI (el mensaje dice dónde se buscó).
pub fn command(bin: &str) -> io::Result<Command> {
    #[cfg(unix)]
    {
        Ok(Command::new(bin))
    }
    #[cfg(windows)]
    {
        windows::command(bin)
    }
}

/// Directorios de un PATH al estilo Windows, sin entradas vacías.
#[cfg(any(windows, test))]
fn search_dirs(path: &str) -> Vec<PathBuf> {
    path.split(WINDOWS_PATH_SEPARATOR).map(str::trim).filter(|d| !d.is_empty()).map(PathBuf::from).collect()
}

/// Extensiones ejecutables en el orden de `PATHEXT` (en minúsculas y con el punto).
#[cfg(any(windows, test))]
fn executable_extensions(pathext: Option<&str>) -> Vec<String> {
    let raw = pathext.filter(|p| !p.trim().is_empty()).unwrap_or(DEFAULT_PATHEXT);
    raw.split(WINDOWS_PATH_SEPARATOR).map(|e| e.trim().to_ascii_lowercase()).filter(|e| e.starts_with('.')).collect()
}

/// Busca `bin` como lo haría `cmd.exe`: tal cual y con cada extensión de `PATHEXT`, primero en su
/// propia carpeta si lleva una ruta y si no en cada directorio del PATH.
///
/// @param is_file predicado de existencia de un archivo.
/// @returns la primera coincidencia, o `None`.
#[cfg(any(windows, test))]
fn resolve_with(bin: &str, dirs: &[PathBuf], extensions: &[String], is_file: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    let literal = Path::new(bin);
    let has_dir = literal.components().count() > 1 || literal.has_root();
    let bases: Vec<PathBuf> = if has_dir { vec![literal.to_path_buf()] } else { dirs.iter().map(|d| d.join(bin)).collect() };
    let has_known_extension = literal.extension().is_some_and(|e| extensions.contains(&format!(".{}", e.to_string_lossy().to_ascii_lowercase())));
    bases.iter().find_map(|base| {
        let exact = has_known_extension.then(|| base.clone());
        let suffixed = extensions.iter().map(|ext| {
            let mut name = base.clone().into_os_string();
            name.push(ext);
            PathBuf::from(name)
        });
        exact.into_iter().chain(suffixed).find(|candidate| is_file(candidate))
    })
}

/// Destino real de un shim de npm (`.cmd`): el script de node o el ejecutable nativo.
///
/// @param text contenido del `.cmd`.
/// @param dir carpeta del shim, que `%dp0%` representa.
/// @returns `(ruta, es_script_de_node)`, o `None` si el archivo no sigue el formato de npm.
#[cfg(any(windows, test))]
fn parse_shim(text: &str, dir: &Path) -> Option<(PathBuf, bool)> {
    let invocation = text.lines().rev().find(|line| line.contains("%*"))?;
    let quoted = invocation.split('"').skip(1).step_by(2);
    let relative = quoted
        .filter_map(|part| SHIM_DIR_PREFIXES.iter().find_map(|prefix| part.strip_prefix(prefix)))
        .last()?
        .replace('\\', "/");
    let target = dir.join(relative.trim_start_matches('/'));
    match target.extension()?.to_string_lossy().to_ascii_lowercase().as_str() {
        "js" | "mjs" | "cjs" => Some((target, true)),
        "exe" => Some((target, false)),
        _ => None,
    }
}

/// Convierte lo encontrado en una orden de lanzamiento: un shim reconocido se salta `cmd.exe`.
///
/// @param found archivo hallado por `resolve_with`.
/// @param shim_text contenido de `found` si es un `.cmd`/`.bat` legible.
/// @param node `node.exe` de la carpeta del shim o del PATH; solo hace falta si el shim lanza un `.js`.
#[cfg(any(windows, test))]
fn launch_for(found: PathBuf, shim_text: Option<&str>, node: impl Fn() -> Option<PathBuf>) -> Launch {
    let target = shim_text.zip(found.parent()).and_then(|(text, dir)| parse_shim(text, dir));
    match target {
        Some((script, true)) => match node() {
            Some(node) => Launch { program: node, prefix: vec![script.into_os_string()] },
            None => Launch { program: found, prefix: Vec::new() },
        },
        Some((exe, false)) => Launch { program: exe, prefix: Vec::new() },
        None => Launch { program: found, prefix: Vec::new() },
    }
}

#[cfg(windows)]
mod windows {
    use super::*;
    use std::os::windows::process::CommandExt;

    /// El servicio corre sin consola: sin esta marca Windows abre una ventana de terminal vacía por cada CLI lanzado.
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    /// Variable con la que Claude Code localiza el `bash.exe` de Git for Windows.
    const GIT_BASH_ENV: &str = "CLAUDE_CODE_GIT_BASH_PATH";
    /// Ubicaciones habituales de `bash.exe`, relativas a las variables de carpetas de programas.
    const GIT_BASH_LOCATIONS: [(&str, &str); 3] = [
        ("ProgramFiles", r"Git\bin\bash.exe"),
        ("ProgramFiles(x86)", r"Git\bin\bash.exe"),
        ("LOCALAPPDATA", r"Programs\Git\bin\bash.exe"),
    ];

    /// PATH heredado más el del registro, para ver CLIs instalados con el proceso ya en marcha.
    fn effective_path() -> String {
        let inherited = std::env::var("PATH").unwrap_or_default();
        match agent_team_platform::winenv::registry_path() {
            Some(registry) => format!("{inherited}{WINDOWS_PATH_SEPARATOR}{registry}"),
            None => inherited,
        }
    }

    /// `bash.exe` de Git for Windows en una ubicación habitual, si existe.
    fn git_bash() -> Option<PathBuf> {
        GIT_BASH_LOCATIONS
            .iter()
            .filter_map(|(var, relative)| std::env::var_os(var).map(|base| Path::new(&base).join(relative)))
            .find(|candidate| candidate.is_file())
    }

    /// Comando para `bin`: resuelve PATH/PATHEXT, abre los shims de npm y, si falta, indica a Claude Code su bash.
    pub fn command(bin: &str) -> io::Result<Command> {
        let dirs = search_dirs(&effective_path());
        let extensions = executable_extensions(std::env::var("PATHEXT").ok().as_deref());
        let found = resolve_with(bin, &dirs, &extensions, |p| p.is_file()).ok_or_else(|| {
            io::Error::new(io::ErrorKind::NotFound, format!("no se encontró `{bin}` en el PATH ni en el registro; instálalo o fija su ruta en la configuración"))
        })?;
        let is_shim = found.extension().is_some_and(|e| e.eq_ignore_ascii_case("cmd") || e.eq_ignore_ascii_case("bat"));
        let text = if is_shim { std::fs::read_to_string(&found).ok() } else { None };
        let node = || {
            let beside = found.parent().map(|d| d.join("node.exe")).filter(|p| p.is_file());
            beside.or_else(|| resolve_with("node", &dirs, &extensions, |p| p.is_file()))
        };
        let launch = launch_for(found.clone(), text.as_deref(), node);
        let mut command = Command::new(launch.program);
        command.args(launch.prefix).creation_flags(CREATE_NO_WINDOW);
        if std::env::var_os(GIT_BASH_ENV).is_none() {
            if let Some(bash) = git_bash() {
                command.env(GIT_BASH_ENV, bash);
            }
        }
        Ok(command)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NODE_SHIM: &str = "@ECHO off\r\nGOTO start\r\n:start\r\nSETLOCAL\r\nIF EXIST \"%dp0%\\node.exe\" (\r\n  SET \"_prog=%dp0%\\node.exe\"\r\n) ELSE (\r\n  SET \"_prog=node\"\r\n)\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%_prog%\"  \"%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js\" %*\r\n";
    const EXE_SHIM: &str = "@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & \"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe\"   %*\r\n";

    fn exts() -> Vec<String> {
        executable_extensions(None)
    }

    fn files(existing: &'static [&'static str]) -> impl Fn(&Path) -> bool {
        move |path| existing.iter().any(|f| Path::new(f) == path)
    }

    #[test]
    fn path_and_pathext_are_split_without_empty_entries() {
        assert_eq!(search_dirs(r"C:\a;;C:\b; "), vec![PathBuf::from(r"C:\a"), PathBuf::from(r"C:\b")]);
        assert_eq!(executable_extensions(Some(".EXE;;.Cmd;x")), vec![".exe", ".cmd"]);
        assert_eq!(executable_extensions(Some("  ")), exts());
    }

    #[test]
    fn an_exe_wins_over_a_cmd_in_the_same_directory_and_earlier_directories_win() {
        let dirs = vec![PathBuf::from("a"), PathBuf::from("b")];
        let found = resolve_with("claude", &dirs, &exts(), files(&["a/claude.cmd", "b/claude.exe"]));
        assert_eq!(found, Some(PathBuf::from("a/claude.cmd")));
        let found = resolve_with("claude", &dirs, &exts(), files(&["a/claude.cmd", "a/claude.exe"]));
        assert_eq!(found, Some(PathBuf::from("a/claude.exe")));
    }

    #[test]
    fn a_name_with_a_known_extension_is_tried_as_given_and_a_path_skips_the_search() {
        let dirs = vec![PathBuf::from("a")];
        assert_eq!(resolve_with("codex.cmd", &dirs, &exts(), files(&["a/codex.cmd"])), Some(PathBuf::from("a/codex.cmd")));
        assert_eq!(resolve_with("tools/claude", &dirs, &exts(), files(&["tools/claude.exe", "a/tools/claude.exe"])), Some(PathBuf::from("tools/claude.exe")));
        assert_eq!(resolve_with("claude", &dirs, &exts(), files(&[])), None);
    }

    #[test]
    fn the_npm_shim_target_is_the_node_script_or_the_native_exe() {
        let dir = Path::new("npm");
        assert_eq!(parse_shim(NODE_SHIM, dir), Some((PathBuf::from("npm/node_modules/@openai/codex/bin/codex.js"), true)));
        assert_eq!(parse_shim(EXE_SHIM, dir), Some((PathBuf::from("npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe"), false)));
        assert_eq!(parse_shim("@echo off\r\nfoo.bat %*\r\n", dir), None);
        assert_eq!(parse_shim("@echo off\r\n\"%dp0%\\x.ps1\" %*\r\n", dir), None);
    }

    #[test]
    fn a_node_shim_launches_node_with_the_script_and_never_goes_through_cmd() {
        let launch = launch_for(PathBuf::from("npm/codex.cmd"), Some(NODE_SHIM), || Some(PathBuf::from("npm/node.exe")));
        assert_eq!(launch.program, PathBuf::from("npm/node.exe"));
        assert_eq!(launch.prefix, vec![OsString::from("npm/node_modules/@openai/codex/bin/codex.js")]);
    }

    #[test]
    fn an_exe_shim_launches_the_exe_and_unknown_or_nodeless_shims_fall_back_to_the_shim() {
        let launch = launch_for(PathBuf::from("npm/claude.cmd"), Some(EXE_SHIM), || None);
        assert_eq!((launch.program, launch.prefix.len()), (PathBuf::from("npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe"), 0));
        let fallback = launch_for(PathBuf::from("npm/codex.cmd"), Some(NODE_SHIM), || None);
        assert_eq!(fallback, Launch { program: PathBuf::from("npm/codex.cmd"), prefix: Vec::new() });
        let direct = launch_for(PathBuf::from("bin/claude.exe"), None, || None);
        assert_eq!(direct, Launch { program: PathBuf::from("bin/claude.exe"), prefix: Vec::new() });
    }

    #[cfg(unix)]
    #[test]
    fn on_unix_the_command_is_the_given_program() {
        assert_eq!(command("claude").unwrap().get_program(), "claude");
    }
}
