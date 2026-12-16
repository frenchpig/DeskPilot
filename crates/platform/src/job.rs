//! Job Objects de Windows: equivalen a `PR_SET_PDEATHSIG` y a matar un grupo de procesos.
//!
//! Un job con `KILL_ON_JOB_CLOSE` mata a todos sus procesos cuando se cierra su último handle:
//! el job del servicio hace que los agentes mueran con él; el job de una sesión permite matar el
//! árbol de esa sesión sin tocar las demás (los jobs anidados existen desde Windows 8). Los jobs
//! permiten `CREATE_BREAKAWAY_FROM_JOB`, para que un servicio relanzado por un agente se separe.
use std::io;
use std::os::windows::io::AsRawHandle;
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_BREAKAWAY_OK, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
    JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
};
use windows_sys::Win32::System::Threading::GetCurrentProcess;

/// Job Object con `KILL_ON_JOB_CLOSE`; al soltarlo mueren sus procesos.
pub struct Job(HANDLE);

// SAFETY: el handle de un job se puede usar y cerrar desde cualquier hilo.
unsafe impl Send for Job {}
// SAFETY: las operaciones usadas (asignar, terminar) son atómicas en el kernel.
unsafe impl Sync for Job {}

impl Job {
    /// Crea un job anónimo que mata a sus procesos al cerrarse y deja separarse a quien lo pida.
    ///
    /// @throws si Windows no puede crear el job o fijar su límite.
    pub fn new_kill_on_close() -> io::Result<Self> {
        // SAFETY: sin atributos ni nombre; la estructura de límites se inicializa a cero y su tamaño es el real.
        unsafe {
            let handle = CreateJobObjectW(std::ptr::null(), std::ptr::null());
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let job = Self(handle);
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_BREAKAWAY_OK;
            let ok = SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&info).cast(),
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            );
            if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(job) }
        }
    }

    /// Mete a un hijo (y desde ahora a sus descendientes) en el job.
    ///
    /// @throws si el proceso ya terminó o pertenece a un job incompatible.
    pub fn assign(&self, child: &std::process::Child) -> io::Result<()> {
        // SAFETY: ambos handles son válidos durante la llamada.
        let ok = unsafe { AssignProcessToJobObject(self.0, child.as_raw_handle() as HANDLE) };
        if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    }

    /// Mete al proceso actual en el job: sus hijos futuros lo heredan.
    ///
    /// @throws si el proceso actual no puede cambiar de job.
    pub fn assign_current_process(&self) -> io::Result<()> {
        // SAFETY: el pseudo-handle del proceso actual es siempre válido.
        let ok = unsafe { AssignProcessToJobObject(self.0, GetCurrentProcess()) };
        if ok == 0 { Err(io::Error::last_os_error()) } else { Ok(()) }
    }

    /// Termina de inmediato todos los procesos del job.
    pub fn terminate(&self) {
        // SAFETY: handle válido del job.
        unsafe { TerminateJobObject(self.0, 1) };
    }
}

impl Drop for Job {
    fn drop(&mut self) {
        // SAFETY: el handle es propio; cerrar el último handle mata a los procesos del job.
        unsafe { CloseHandle(self.0) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminar_el_job_mata_al_hijo() {
        let job = Job::new_kill_on_close().unwrap();
        let mut child = std::process::Command::new("ping").args(["-n", "30", "127.0.0.1"]).spawn().unwrap();
        job.assign(&child).unwrap();
        job.terminate();
        assert!(child.wait().is_ok());
    }

    #[test]
    fn soltar_el_job_mata_al_hijo() {
        let job = Job::new_kill_on_close().unwrap();
        let mut child = std::process::Command::new("ping").args(["-n", "30", "127.0.0.1"]).spawn().unwrap();
        job.assign(&child).unwrap();
        drop(job);
        let status = child.wait().unwrap();
        assert!(!status.success());
    }
}
