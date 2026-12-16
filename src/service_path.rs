//! PATH con el que se lanza el servicio desacoplado.
//!
//! Un puente arrancado desde `wsl.exe` hereda un PATH pobre (sin `~/.local/bin` ni fnm), y el
//! servicio lo propaga a `claude`, `codex` y `cursor-agent`. Aquí se reconstruye el PATH de login.
#[cfg(unix)]
use std::io::Read;
use std::path::{Path, PathBuf};
#[cfg(unix)]
use std::process::{Command, Stdio};
#[cfg(unix)]
use std::time::{Duration, Instant};

/// Plazo máximo para que el shell de login imprima su PATH.
#[cfg(unix)]
const LOGIN_PATH_TIMEOUT: Duration = Duration::from_secs(3);
/// Intervalo de sondeo mientras se espera al shell de login.
#[cfg(unix)]
const LOGIN_PATH_POLL: Duration = Duration::from_millis(20);
/// Shell de respaldo cuando `$SHELL` falta o no imprime un PATH.
#[cfg(unix)]
const FALLBACK_SHELL: &str = "/bin/bash";
/// Fragmento que identifica los PATH temporales de fnm (`.../fnm_multishells/<pid>/bin`).
const FNM_MULTISHELL: &str = "fnm_multishells";
/// Directorios bajo `$HOME` que se añaden si existen y faltan en el PATH.
#[cfg(unix)]
const HOME_EXTRAS: &[&str] = &[".local/bin", ".local/share/fnm/aliases/default/bin"];
/// Directorios bajo el perfil del usuario que se añaden si existen y faltan en el PATH (CLIs instalados con npm o a mano).
#[cfg(windows)]
const HOME_EXTRAS: &[&str] = &[".local/bin", "AppData/Roaming/npm"];

/// Imprime el PATH de un shell de login (`-lc`, sin `-i`) con plazo máximo.
///
/// @param shell ejecutable del shell.
/// @param timeout plazo tras el cual se mata al proceso.
/// @returns el PATH, o `None` si el shell no arranca, vence el plazo, falla o devuelve vacío.
#[cfg(unix)]
fn shell_login_path(shell: &str, timeout: Duration) -> Option<String> {
    let mut child = Command::new(shell)
        .args(["-lc", r#"printf %s "$PATH""#])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(LOGIN_PATH_POLL),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    };
    let mut out = String::new();
    child.stdout.take()?.read_to_string(&mut out).ok()?;
    (status.success() && !out.trim().is_empty()).then(|| out.trim().to_owned())
}

/// PATH de login probando `$SHELL` y después `/bin/bash`.
///
/// @param shell valor de `$SHELL`, si existe.
/// @returns el primer PATH obtenido, o `None` si ninguno responde a tiempo.
#[cfg(unix)]
fn login_path(shell: Option<&str>) -> Option<String> {
    shell
        .filter(|s| Path::new(s).is_absolute())
        .into_iter()
        .chain(std::iter::once(FALLBACK_SHELL))
        .find_map(|s| shell_login_path(s, LOGIN_PATH_TIMEOUT))
}

/// Compone el PATH final: sin entradas vacías ni duplicadas, sin los PATH temporales de fnm,
/// y con `~/.local/bin` y el alias `default` de fnm añadidos si existen y faltan.
///
/// @param base PATH de partida (de login o heredado).
/// @param home directorio personal.
/// @param exists predicado de existencia de un directorio.
/// @returns el PATH resultante, con el separador de la plataforma (`:` o `;`); vacío si una entrada lo contiene.
fn compose_path(base: &str, home: &Path, exists: impl Fn(&Path) -> bool) -> String {
    let extras = HOME_EXTRAS.iter().map(|e| home.join(e)).filter(|p| exists(p));
    let mut seen: Vec<PathBuf> = Vec::new();
    let entries = std::env::split_paths(base).chain(extras);
    for entry in entries {
        let temporary = entry.to_string_lossy().contains(FNM_MULTISHELL);
        if !entry.as_os_str().is_empty() && !temporary && !seen.contains(&entry) {
            seen.push(entry);
        }
    }
    std::env::join_paths(&seen).map(|joined| joined.to_string_lossy().into_owned()).unwrap_or_default()
}

/// PATH con el que lanzar el servicio: en Unix el de login si responde y, si no, el heredado; en
/// Windows el heredado más el del registro (así aparecen los CLIs instalados con la app ya abierta) y
/// los directorios habituales de los CLIs.
///
/// @param home directorio personal.
/// @returns el PATH compuesto; el heredado puede ser vacío si el entorno no define PATH.
pub fn service_path(home: &Path) -> String {
    #[cfg(unix)]
    let login = login_path(std::env::var("SHELL").ok().as_deref());
    #[cfg(windows)]
    let login = agent_team_platform::winenv::registry_path()
        .map(|registry| format!("{};{registry}", std::env::var("PATH").unwrap_or_default()));
    let base = login.or_else(|| std::env::var("PATH").ok()).unwrap_or_default();
    compose_path(&base, home, |p| p.is_dir())
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    fn all(_: &Path) -> bool {
        true
    }

    #[test]
    fn deduplica_y_descarta_vacios() {
        let path = compose_path("/usr/bin::/bin:/usr/bin:", Path::new("/h"), |_| false);
        assert_eq!(path, "/usr/bin:/bin");
    }

    #[test]
    fn filtra_multishells_y_anade_el_alias_default() {
        let base = "/h/.local/state/fnm_multishells/123_456/bin:/usr/bin";
        let path = compose_path(base, Path::new("/h"), all);
        assert_eq!(
            path,
            "/usr/bin:/h/.local/bin:/h/.local/share/fnm/aliases/default/bin"
        );
    }

    #[test]
    fn el_fallback_conserva_el_heredado_y_solo_anade_extras_existentes() {
        let only_local = |p: &Path| p.ends_with(".local/bin");
        let path = compose_path("/usr/bin:/bin", Path::new("/h"), only_local);
        assert_eq!(path, "/usr/bin:/bin:/h/.local/bin");
    }

    #[test]
    fn no_duplica_extras_ya_presentes() {
        let path = compose_path("/h/.local/bin:/usr/bin", Path::new("/h"), |p| p.ends_with(".local/bin"));
        assert_eq!(path, "/h/.local/bin:/usr/bin");
    }

    #[cfg(unix)]
    fn fake_shell(body: &str) -> String {
        let dir = std::env::temp_dir().join(format!("service-path-{}-{}", std::process::id(), body.len()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("shell");
        std::fs::write(&file, format!("#!/bin/sh\n{body}\n")).unwrap();
        std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o700)).unwrap();
        file.to_string_lossy().into_owned()
    }

    #[test]
    fn el_shell_de_login_devuelve_su_path() {
        let shell = fake_shell("printf %s /x/bin:/y/bin");
        assert_eq!(shell_login_path(&shell, Duration::from_secs(5)).as_deref(), Some("/x/bin:/y/bin"));
    }

    #[test]
    fn un_shell_lento_vence_el_plazo() {
        let shell = fake_shell("sleep 5; printf %s /tarde");
        let start = Instant::now();
        assert_eq!(shell_login_path(&shell, Duration::from_millis(200)), None);
        assert!(start.elapsed() < Duration::from_secs(3));
    }

    #[test]
    fn un_shell_inexistente_o_que_falla_da_none() {
        assert_eq!(shell_login_path("/no/existe", Duration::from_secs(1)), None);
        let shell = fake_shell("exit 1");
        assert_eq!(shell_login_path(&shell, Duration::from_secs(5)), None);
    }
}
