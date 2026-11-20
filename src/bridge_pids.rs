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

/// Pid del padre según el contenido de `/proc/<pid>/stat` (el nombre va entre paréntesis y puede tener espacios).
fn ppid_from_stat(stat: &str) -> Option<u32> {
    stat.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok()
}

/// El cliente del puente ya no existe: su padre murió (el puente pasó a `init`) o no se puede leer.
///
/// Con dos escritorios a la vez, el puente de uno tiene padre vivo y no es «colgado» para el otro.
///
/// @param ppid pid del padre, si se pudo leer.
/// @param parent_alive comprueba si un pid sigue vivo.
fn is_orphaned(ppid: Option<u32>, parent_alive: impl Fn(u32) -> bool) -> bool {
    ppid.is_none_or(|parent| parent <= 1 || !parent_alive(parent))
}

/// El puente `pid` perdió a su cliente.
fn client_gone(pid: u32) -> bool {
    let ppid = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok().and_then(|stat| ppid_from_stat(&stat));
    is_orphaned(ppid, alive)
}

/// Envía una señal; ignora el resultado (el proceso pudo terminar ya).
fn signal(pid: u32, signal: libc::c_int) {
    if let Ok(pid) = libc::pid_t::try_from(pid) {
        // SAFETY: `kill` no tiene precondiciones de memoria; `pid` es positivo.
        unsafe { libc::kill(pid, signal) };
    }
}

/// Termina los puentes huérfanos registrados distintos de `own_pid` y limpia los archivos de los muertos.
///
/// Solo se toca un puente cuyo cliente ya no existe (su padre murió); el de otro escritorio vivo se respeta.
/// Un puente huérfano recibe SIGTERM y, si no termina en `TERM_GRACE`, SIGKILL. Un archivo cuyo pid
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
            if client_gone(pid) {
                signal(pid, libc::SIGTERM);
                killed.push(pid);
            }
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
        assert_eq!(kill_stale(&dir, own), 0, "el puente de un cliente vivo (otro escritorio) no se mata");
        assert!(stale.try_wait().unwrap().is_none());
        assert!(pids.join(stale.id().to_string()).exists(), "y conserva su registro");
        assert!(innocent.try_wait().unwrap().is_none(), "un proceso ajeno que reutilizó el pid sigue vivo");
        assert!(!pids.join(innocent.id().to_string()).exists() && !pids.join("4000000").exists(), "se limpian los registros que no son puentes");
        assert!(pids.join(own.to_string()).exists(), "el propio no se toca");
        let _ = stale.kill();
        let _ = stale.wait();
        let _ = innocent.kill();
        let _ = innocent.wait();
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_bridge_is_stale_only_when_its_client_is_gone() {
        let stat = "123 (agent claude) S 456 123 123 0 -1 4194560";
        assert_eq!(ppid_from_stat(stat), Some(456));
        assert_eq!(ppid_from_stat("sin formato"), None);
        assert!(!is_orphaned(Some(456), |_| true), "padre vivo: el cliente sigue ahí");
        assert!(is_orphaned(Some(456), |_| false), "padre muerto");
        assert!(is_orphaned(Some(1), |_| true), "reasignado a init");
        assert!(is_orphaned(None, |_| true), "sin dato no se puede asegurar que viva");
        assert!(!client_gone(std::process::id()), "este proceso tiene un padre vivo");
    }
}
