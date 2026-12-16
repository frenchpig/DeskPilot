//! Consultas y control de procesos por pid: `/proc` y señales en Unix, la API Win32 en Windows.
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};

/// Bandera que marcan los manejadores de parada del sistema (solo se fija una vez).
static STOP_FLAG: OnceLock<&'static AtomicBool> = OnceLock::new();

/// Marca la bandera de parada; lo único que hacen los manejadores (seguro en señales).
fn mark_stop() {
    if let Some(flag) = STOP_FLAG.get() {
        flag.store(true, Ordering::SeqCst);
    }
}

/// Hace que la parada del sistema (SIGTERM/SIGHUP en Unix; Ctrl+C, cierre de consola, cierre de
/// sesión o apagado en Windows) marque `flag`, para que el servicio cierre de forma ordenada.
pub fn install_stop_handler(flag: &'static AtomicBool) {
    let _ = STOP_FLAG.set(flag);
    imp::install_stop_handler();
}

/// El proceso `pid` existe (un zombi cuenta como existente).
pub fn exists(pid: u32) -> bool {
    imp::exists(pid)
}

/// El proceso `pid` existe y no es un zombi.
pub fn is_alive(pid: u32) -> bool {
    imp::exists(pid) && !imp::is_zombie(pid)
}

/// Instante de arranque del proceso, en una unidad opaca estable mientras viva; distingue a un
/// proceso de otro que reutilice su pid. `None` si no se puede leer.
pub fn start_time(pid: u32) -> Option<u64> {
    imp::start_time(pid)
}

/// Pid del proceso padre, si se puede leer.
pub fn parent_pid(pid: u32) -> Option<u32> {
    imp::parent_pid(pid)
}

/// Memoria residente del proceso actual en bytes, si se puede leer.
pub fn resident_bytes() -> Option<u64> {
    imp::resident_bytes()
}

/// `pid` ejecuta una línea de comandos que `matches` reconoce.
///
/// En Unix `matches` recibe el `cmdline` crudo (argumentos separados por NUL). En Windows no hay
/// línea de comandos accesible sin privilegios: se comprueba que la imagen sea la del ejecutable
/// actual (mismo nombre de archivo) y `matches` no se usa.
pub fn is_command(pid: u32, matches: impl Fn(&[u8]) -> bool) -> bool {
    imp::is_command(pid, matches)
}

/// Termina el proceso `pid`.
///
/// En Unix envía SIGTERM, o SIGKILL con `force`. En Windows termina el proceso en ambos casos
/// (la parada ordenada va antes por RPC).
pub fn terminate(pid: u32, force: bool) {
    imp::terminate(pid, force);
}

#[cfg(unix)]
mod imp {
    pub fn exists(pid: u32) -> bool {
        let Ok(raw) = i32::try_from(pid) else { return false };
        // SAFETY: la señal 0 solo comprueba la existencia del proceso; no envía nada.
        unsafe { libc::kill(raw, 0) == 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM) }
    }

    /// Un proceso terminado que nadie ha recogido sigue en `/proc` con estado `Z`.
    pub fn is_zombie(pid: u32) -> bool {
        std::fs::read_to_string(format!("/proc/{pid}/stat"))
            .ok()
            .and_then(|stat| stat.rsplit_once(')').and_then(|(_, rest)| rest.trim_start().chars().next()))
            .is_some_and(|state| state == 'Z')
    }

    pub fn start_time(pid: u32) -> Option<u64> {
        parse_start(&std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?)
    }

    /// Campo `starttime` de una línea de `/proc/<pid>/stat` (el nombre puede llevar espacios y paréntesis).
    pub fn parse_start(stat: &str) -> Option<u64> {
        stat.rsplit_once(')')?.1.split_whitespace().nth(19)?.parse().ok()
    }

    pub fn parent_pid(pid: u32) -> Option<u32> {
        parse_ppid(&std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?)
    }

    /// Pid del padre según una línea de `/proc/<pid>/stat`.
    pub fn parse_ppid(stat: &str) -> Option<u32> {
        stat.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok()
    }

    pub fn resident_bytes() -> Option<u64> {
        let pages: u64 = std::fs::read_to_string("/proc/self/statm").ok()?.split_whitespace().nth(1)?.parse().ok()?;
        // SAFETY: sysconf no tiene precondiciones de memoria.
        let page = u64::try_from(unsafe { libc::sysconf(libc::_SC_PAGESIZE) }).ok()?;
        Some(pages * page)
    }

    pub fn is_command(pid: u32, matches: impl Fn(&[u8]) -> bool) -> bool {
        std::fs::read(format!("/proc/{pid}/cmdline")).is_ok_and(|raw| matches(&raw))
    }

    extern "C" fn on_signal(_signal: libc::c_int) {
        super::mark_stop();
    }

    pub fn install_stop_handler() {
        let handler = on_signal as extern "C" fn(libc::c_int) as libc::sighandler_t;
        for signal in [libc::SIGTERM, libc::SIGHUP] {
            // SAFETY: el manejador solo carga un `OnceLock` y escribe un `AtomicBool`, operaciones permitidas en señales.
            unsafe { libc::signal(signal, handler) };
        }
    }

    pub fn terminate(pid: u32, force: bool) {
        if let Ok(raw) = i32::try_from(pid) {
            let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
            // SAFETY: kill no toca memoria propia; el llamador verificó el pid.
            unsafe { libc::kill(raw, signal) };
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn lee_arranque_y_padre_aunque_el_nombre_tenga_parentesis() {
            let stat = "42 (a b) c) S 7 1 1 0 -1 4194304 1 0 0 0 0 0 0 0 20 0 1 0 12345 100 5 18446744073709551615";
            assert_eq!(parse_ppid(stat), Some(7));
            assert_eq!(parse_start(stat), Some(12345));
        }
    }
}

#[cfg(windows)]
mod imp {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Console::SetConsoleCtrlHandler;
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::ProcessStatus::{GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::Threading::{
        GetCurrentProcess, GetExitCodeProcess, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE, QueryFullProcessImageNameW, TerminateProcess,
    };

    /// Código que `GetExitCodeProcess` devuelve mientras el proceso sigue vivo.
    const STILL_ACTIVE: u32 = 259;

    /// Handle de proceso que se cierra al soltarse.
    struct Owned(HANDLE);

    impl Owned {
        fn open(pid: u32, access: u32) -> Option<Self> {
            // SAFETY: OpenProcess no tiene precondiciones; un handle nulo indica fallo.
            let handle = unsafe { OpenProcess(access, 0, pid) };
            (!handle.is_null()).then_some(Self(handle))
        }
    }

    impl Drop for Owned {
        fn drop(&mut self) {
            // SAFETY: el handle es propio y válido hasta aquí.
            unsafe { CloseHandle(self.0) };
        }
    }

    pub fn exists(pid: u32) -> bool {
        let Some(process) = Owned::open(pid, PROCESS_QUERY_LIMITED_INFORMATION) else {
            // Sin permiso para abrirlo el proceso existe; sin pid válido no.
            return std::io::Error::last_os_error().raw_os_error() == Some(5);
        };
        let mut code = 0u32;
        // SAFETY: handle válido y puntero a una variable local.
        unsafe { GetExitCodeProcess(process.0, &mut code) != 0 && code == STILL_ACTIVE }
    }

    /// Windows no deja zombis: un proceso terminado deja de existir para `exists`.
    pub fn is_zombie(_pid: u32) -> bool {
        false
    }

    pub fn start_time(pid: u32) -> Option<u64> {
        let process = Owned::open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?;
        let zero = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
        let (mut created, mut exited, mut kernel, mut user) = (zero, zero, zero, zero);
        // SAFETY: handle válido y punteros a variables locales.
        let ok = unsafe { GetProcessTimes(process.0, &mut created, &mut exited, &mut kernel, &mut user) } != 0;
        ok.then(|| (u64::from(created.dwHighDateTime) << 32) | u64::from(created.dwLowDateTime))
    }

    pub fn parent_pid(pid: u32) -> Option<u32> {
        // SAFETY: la instantánea se cierra siempre; la estructura se inicializa con su tamaño.
        unsafe {
            let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snapshot == INVALID_HANDLE_VALUE {
                return None;
            }
            let mut entry: PROCESSENTRY32W = std::mem::zeroed();
            entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
            let mut found = None;
            let mut more = Process32FirstW(snapshot, &mut entry) != 0;
            while more {
                if entry.th32ProcessID == pid {
                    found = Some(entry.th32ParentProcessID);
                    break;
                }
                more = Process32NextW(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
            found
        }
    }

    pub fn resident_bytes() -> Option<u64> {
        // SAFETY: el pseudo-handle del proceso actual es siempre válido; `cb` es el tamaño real.
        unsafe {
            let mut counters: PROCESS_MEMORY_COUNTERS = std::mem::zeroed();
            counters.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
            (GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, counters.cb) != 0).then_some(counters.WorkingSetSize as u64)
        }
    }

    /// Ruta de la imagen ejecutable de `pid`.
    fn image_path(pid: u32) -> Option<std::path::PathBuf> {
        let process = Owned::open(pid, PROCESS_QUERY_LIMITED_INFORMATION)?;
        let mut buffer = vec![0u16; 32768];
        let mut len = buffer.len() as u32;
        // SAFETY: el búfer tiene `len` unidades y la API actualiza `len` con lo escrito.
        let ok = unsafe { QueryFullProcessImageNameW(process.0, 0, buffer.as_mut_ptr(), &mut len) } != 0;
        ok.then(|| std::ffi::OsString::from_wide(&buffer[..len as usize]).into())
    }

    pub fn is_command(pid: u32, _matches: impl Fn(&[u8]) -> bool) -> bool {
        let own = std::env::current_exe().ok().and_then(|p| p.file_name().map(|n| n.to_ascii_lowercase()));
        let other = image_path(pid).and_then(|p| p.file_name().map(|n| n.to_ascii_lowercase()));
        own.is_some() && own == other
    }

    /// Eventos de consola que cierran el servicio: Ctrl+C, Ctrl+Break, cierre, cierre de sesión y apagado.
    unsafe extern "system" fn on_console_event(event: u32) -> i32 {
        const STOP_EVENTS: [u32; 5] = [0, 1, 2, 5, 6];
        if STOP_EVENTS.contains(&event) {
            super::mark_stop();
            1
        } else {
            0
        }
    }

    pub fn install_stop_handler() {
        // SAFETY: el manejador es una función estática que solo marca una bandera atómica.
        unsafe { SetConsoleCtrlHandler(Some(on_console_event), 1) };
    }

    pub fn terminate(pid: u32, _force: bool) {
        if let Some(process) = Owned::open(pid, PROCESS_TERMINATE) {
            // SAFETY: handle válido con permiso de terminación.
            unsafe { TerminateProcess(process.0, 1) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_proceso_actual_existe_y_tiene_arranque_y_padre() {
        let me = std::process::id();
        assert!(exists(me) && is_alive(me));
        assert!(start_time(me).is_some());
        assert!(parent_pid(me).is_some());
        assert!(resident_bytes().is_some_and(|bytes| bytes > 0));
    }

    #[test]
    fn un_pid_inexistente_no_esta_vivo() {
        assert!(!is_alive(i32::MAX as u32));
    }

    #[test]
    fn terminate_mata_un_hijo_y_deja_de_existir() {
        #[cfg(unix)]
        let mut child = std::process::Command::new("sleep").arg("30").spawn().unwrap();
        #[cfg(windows)]
        let mut child = std::process::Command::new("ping").args(["-n", "30", "127.0.0.1"]).spawn().unwrap();
        let pid = child.id();
        assert!(is_alive(pid));
        terminate(pid, true);
        child.wait().unwrap();
        assert!(!exists(pid));
    }
}
