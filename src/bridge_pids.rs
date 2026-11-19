//! Registro de procesos `agent-claude bridge` y limpieza de los que quedaron colgados.
//!
//! Un puente cuyo cliente (el escritorio) murió o perdió sus latidos puede seguir vivo, ocupando
//! conexiones con el servicio. Cada puente deja un archivo `bridges/<pid>` en la carpeta del servicio
//! y `bridge --kill-stale` termina los demás.

use std::path::{Path, PathBuf};
use std::time::Duration;

/// Subcarpeta de la carpeta del servicio con un archivo por puente vivo.
const PIDS_DIR: &str = "bridges";
/// Espera tras SIGTERM antes de enviar SIGKILL a un puente que no termina.
const TERM_GRACE: Duration = Duration::from_millis(800);

/// Anotación del puente actual; al soltarse (salida normal) borra su archivo.
pub struct Registration {
    path: PathBuf,
}

impl Drop for Registration {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

/// Anota el proceso actual como puente vivo.
///
/// @param service_dir carpeta de estado del servicio.
/// @returns la anotación (mantenerla viva mientras dure el puente); `None` si no se pudo escribir,
///   lo que nunca debe impedir que el puente sirva.
pub fn register(service_dir: &Path) -> Option<Registration> {
    let dir = service_dir.join(PIDS_DIR);
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join(std::process::id().to_string());
    std::fs::write(&path, b"").ok()?;
    Some(Registration { path })
}

/// El `cmdline` de `/proc/<pid>/cmdline` es el de un puente: `<binario> bridge [opciones]`.
fn is_bridge_cmdline(raw: &[u8]) -> bool {
    raw.split(|b| *b == 0).nth(1).is_some_and(|arg| arg == b"bridge")
}

/// El proceso `pid` existe y es un puente (evita matar a otro proceso que reutilizó el pid).
fn is_bridge(pid: u32) -> bool {
    std::fs::read(format!("/proc/{pid}/cmdline")).is_ok_and(|raw| is_bridge_cmdline(&raw))
}

/// El proceso `pid` sigue vivo.
fn alive(pid: u32) -> bool {
    std::path::Path::new(&format!("/proc/{pid}")).exists()
}

/// Envía una señal; ignora el resultado (el proceso pudo terminar ya).
fn signal(pid: u32, signal: libc::c_int) {
    if let Ok(pid) = libc::pid_t::try_from(pid) {
        // SAFETY: `kill` no tiene precondiciones de memoria; `pid` es positivo.
        unsafe { libc::kill(pid, signal) };
    }
}

/// Termina los puentes registrados distintos de `own_pid` y limpia los archivos de los muertos.
///
/// Un puente vivo recibe SIGTERM y, si no termina en `TERM_GRACE`, SIGKILL. Un archivo cuyo pid
/// ya no es un puente (murió o el pid se reutilizó) se borra sin tocar el proceso.
///
/// @param service_dir carpeta de estado del servicio.
/// @param own_pid pid que no se debe matar (el de quien invoca).
/// @returns cuántos puentes se terminaron.
pub fn kill_stale(service_dir: &Path, own_pid: u32) -> usize {
    let Ok(entries) = std::fs::read_dir(service_dir.join(PIDS_DIR)) else { return 0 };
    let mut killed = Vec::new();
    for entry in entries.flatten() {
        let Some(pid) = entry.file_name().to_str().and_then(|name| name.parse::<u32>().ok()) else { continue };
        if pid != own_pid && is_bridge(pid) {
            signal(pid, libc::SIGTERM);
            killed.push(pid);
        } else if pid != own_pid {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    if !killed.is_empty() {
        std::thread::sleep(TERM_GRACE);
    }
    for pid in &killed {
        if alive(*pid) && is_bridge(*pid) {
            signal(*pid, libc::SIGKILL);
        }
        let _ = std::fs::remove_file(service_dir.join(PIDS_DIR).join(pid.to_string()));
    }
    killed.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bridge-pids-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn only_the_bridge_subcommand_counts_as_a_bridge() {
        assert!(is_bridge_cmdline(b"/home/u/.local/bin/agent-claude\0bridge\0--safe\0"));
        assert!(is_bridge_cmdline(b"agent-claude\0bridge\0"));
        assert!(!is_bridge_cmdline(b"agent-claude\0service\0run\0"));
        assert!(!is_bridge_cmdline(b"sleep\0"));
        assert!(!is_bridge_cmdline(b""));
    }

    #[test]
    fn registering_creates_the_file_and_dropping_removes_it() {
        let dir = temp("reg");
        let registration = register(&dir).expect("registra");
        let file = dir.join(PIDS_DIR).join(std::process::id().to_string());
        assert!(file.exists());
        drop(registration);
        assert!(!file.exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn kill_stale_terminates_other_bridges_and_spares_everything_else() {
        let dir = temp("kill");
        let script = dir.join("bridge");
        std::fs::write(&script, "sleep 30\n").unwrap();
        let mut stale = Command::new("sh").arg("bridge").current_dir(&dir).stdout(Stdio::null()).spawn().unwrap();
        let mut innocent = Command::new("sleep").arg("30").stdout(Stdio::null()).spawn().unwrap();
        let pids = dir.join(PIDS_DIR);
        std::fs::create_dir_all(&pids).unwrap();
        for pid in [stale.id(), innocent.id(), 4_000_000] {
            std::fs::write(pids.join(pid.to_string()), b"").unwrap();
        }
        let own = std::process::id();
        std::fs::write(pids.join(own.to_string()), b"").unwrap();
        assert_eq!(kill_stale(&dir, own), 1);
        assert!(stale.wait().is_ok_and(|status| !status.success()), "el puente colgado terminó por señal");
        assert!(innocent.try_wait().unwrap().is_none(), "un proceso ajeno que reutilizó el pid sigue vivo");
        assert!(!pids.join(stale.id().to_string()).exists() && !pids.join("4000000").exists());
        assert!(pids.join(own.to_string()).exists(), "el propio no se toca");
        let _ = innocent.kill();
        let _ = innocent.wait();
        let _ = std::fs::remove_dir_all(dir);
    }
}
