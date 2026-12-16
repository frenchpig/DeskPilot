//! Canal local entre cliente y servicio: socket Unix en Unix, named pipe en Windows.
//!
//! El resto del código habla con `Stream`/`Listener` y una ruta de "socket"; en Windows esa
//! ruta solo identifica al servicio (de ella sale el nombre del pipe) y no se crea ningún archivo.
use std::io::{self, Read, Write};
use std::path::Path;
use std::time::Duration;

#[cfg(unix)]
mod imp {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::os::unix::net::{UnixListener, UnixStream};

    pub struct Stream(UnixStream);
    pub struct Listener(UnixListener);

    impl Stream {
        pub fn connect(socket: &Path) -> io::Result<Self> {
            UnixStream::connect(socket).map(Self)
        }
        pub fn set_timeouts(&mut self, timeout: Option<Duration>) -> io::Result<()> {
            self.0.set_read_timeout(timeout)?;
            self.0.set_write_timeout(timeout)
        }
    }
    impl Read for Stream {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.0.read(buf)
        }
    }
    impl Read for &Stream {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            (&self.0).read(buf)
        }
    }
    impl Write for Stream {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            self.0.write(buf)
        }
        fn flush(&mut self) -> io::Result<()> {
            self.0.flush()
        }
    }
    impl Write for &Stream {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            (&self.0).write(buf)
        }
        fn flush(&mut self) -> io::Result<()> {
            (&self.0).flush()
        }
    }
    impl Listener {
        /// Reemplaza un socket viejo, lo crea y lo deja accesible solo al dueño (0600).
        pub fn bind(socket: &Path) -> io::Result<Self> {
            if socket.exists() {
                std::fs::remove_file(socket)?;
            }
            let listener = UnixListener::bind(socket)?;
            std::fs::set_permissions(socket, std::fs::Permissions::from_mode(0o600))?;
            Ok(Self(listener))
        }
        pub fn accept(&self) -> io::Result<Stream> {
            self.0.accept().map(|(stream, _)| Stream(stream))
        }
        pub fn cleanup(socket: &Path) -> io::Result<()> {
            std::fs::remove_file(socket)
        }
    }
}

#[cfg(windows)]
mod imp {
    use super::*;
    use interprocess::os::windows::named_pipe::{
        DuplexPipeStream, PipeListener, PipeListenerOptions, PipeMode, pipe_mode,
    };
    use interprocess::os::windows::security_descriptor::SecurityDescriptor;
    use std::os::windows::io::AsRawHandle;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, mpsc};
    use widestring::U16CString;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LocalFree};
    use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
    use windows_sys::Win32::Security::{GetTokenInformation, TOKEN_QUERY, TOKEN_USER, TokenUser};
    use windows_sys::Win32::System::IO::CancelIoEx;
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    type Pipe = DuplexPipeStream<pipe_mode::Bytes>;

    pub struct Stream {
        pipe: Pipe,
        timeout: Option<Duration>,
    }
    pub struct Listener(PipeListener<pipe_mode::Bytes, pipe_mode::Bytes>);

    /// Nombre del pipe del servicio cuyo "socket" es `socket` (FNV-1a de la ruta, estable entre procesos).
    fn pipe_name(socket: &Path) -> String {
        let mut hash: u64 = 0xcbf29ce484222325;
        for byte in socket.to_string_lossy().to_lowercase().bytes() {
            hash = (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3);
        }
        format!(r"\\.\pipe\agent-team-{hash:016x}")
    }

    /// SID del usuario actual en texto (`S-1-5-21-...`).
    ///
    /// @throws si no se puede abrir el token del proceso o convertir el SID.
    fn current_user_sid() -> io::Result<String> {
        // SAFETY: llamadas Win32 con buffers propios; el token y el SID convertido se liberan siempre.
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return Err(io::Error::last_os_error());
            }
            let result = (|| {
                let mut needed = 0u32;
                GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut needed);
                let mut buffer = vec![0u8; needed as usize];
                if GetTokenInformation(token, TokenUser, buffer.as_mut_ptr().cast(), needed, &mut needed) == 0 {
                    return Err(io::Error::last_os_error());
                }
                let user = &*(buffer.as_ptr().cast::<TOKEN_USER>());
                let mut wide: *mut u16 = std::ptr::null_mut();
                if ConvertSidToStringSidW(user.User.Sid, &mut wide) == 0 {
                    return Err(io::Error::last_os_error());
                }
                let mut len = 0;
                while *wide.add(len) != 0 {
                    len += 1;
                }
                let text = String::from_utf16_lossy(std::slice::from_raw_parts(wide, len));
                LocalFree(wide.cast());
                Ok(text)
            })();
            CloseHandle(token);
            result
        }
    }

    /// Descriptor de seguridad que da acceso total solo al usuario actual y a SYSTEM.
    fn private_descriptor() -> io::Result<SecurityDescriptor> {
        let sddl = format!("D:P(A;;GA;;;{})(A;;GA;;;SY)", current_user_sid()?);
        let wide = U16CString::from_str(sddl).map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
        SecurityDescriptor::deserialize(&wide)
    }

    /// Ejecuta `op` y, si `timeout` vence antes de que termine, cancela su E/S pendiente en `handle`.
    ///
    /// Los pipes síncronos no tienen `set_read_timeout`: un vigilante cierra la espera con `CancelIoEx`.
    fn guarded<T>(handle: HANDLE, timeout: Option<Duration>, op: impl FnOnce() -> io::Result<T>) -> io::Result<T> {
        let Some(limit) = timeout else { return op() };
        let (done, wait) = mpsc::channel::<()>();
        let expired = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&expired);
        let raw = handle as usize;
        let watchdog = std::thread::spawn(move || {
            if wait.recv_timeout(limit) == Err(mpsc::RecvTimeoutError::Timeout) {
                flag.store(true, Ordering::SeqCst);
                // SAFETY: el vigilante se une antes de que el llamador libere el handle.
                unsafe { CancelIoEx(raw as HANDLE, std::ptr::null()) };
            }
        });
        let result = op();
        drop(done);
        let _ = watchdog.join();
        match result {
            Err(_) if expired.load(Ordering::SeqCst) => Err(io::ErrorKind::TimedOut.into()),
            other => other,
        }
    }

    impl Stream {
        pub fn connect(socket: &Path) -> io::Result<Self> {
            Pipe::connect_by_path(pipe_name(socket)).map(|pipe| Self { pipe, timeout: None })
        }
        pub fn set_timeouts(&mut self, timeout: Option<Duration>) -> io::Result<()> {
            self.timeout = timeout;
            Ok(())
        }
        fn handle(&self) -> HANDLE {
            self.pipe.as_raw_handle() as HANDLE
        }
    }
    impl Read for Stream {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            (&*self).read(buf)
        }
    }
    impl Read for &Stream {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            guarded(self.handle(), self.timeout, || (&self.pipe).read(buf))
        }
    }
    impl Write for Stream {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            (&*self).write(buf)
        }
        fn flush(&mut self) -> io::Result<()> {
            (&*self).flush()
        }
    }
    impl Write for &Stream {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            guarded(self.handle(), self.timeout, || (&self.pipe).write(buf))
        }
        fn flush(&mut self) -> io::Result<()> {
            guarded(self.handle(), self.timeout, || (&self.pipe).flush())
        }
    }
    impl Listener {
        /// Crea el pipe del servicio: solo el usuario actual y SYSTEM, sin clientes remotos.
        pub fn bind(socket: &Path) -> io::Result<Self> {
            let mut options = PipeListenerOptions::new();
            options.path = U16CString::from_str(pipe_name(socket))
                .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?
                .into();
            options.mode = PipeMode::Bytes;
            options.accept_remote = false;
            options.security_descriptor = Some(private_descriptor()?);
            options.create_duplex().map(Self)
        }
        pub fn accept(&self) -> io::Result<Stream> {
            self.0.accept().map(|pipe| Stream { pipe, timeout: None })
        }
        /// El pipe desaparece al soltar el `Listener`; no hay archivo que borrar.
        pub fn cleanup(_socket: &Path) -> io::Result<()> {
            Ok(())
        }
    }
}

pub use imp::{Listener, Stream};

impl Stream {
    /// Configura el mismo plazo de lectura y escritura y devuelve el canal.
    pub fn with_timeouts(mut self, timeout: Option<Duration>) -> io::Result<Self> {
        self.set_timeouts(timeout)?;
        Ok(self)
    }
}

/// Conecta con el servicio cuyo canal es `socket`.
pub fn connect(socket: &Path) -> io::Result<Stream> {
    Stream::connect(socket)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{BufRead, BufReader};

    fn socket(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("atc-ipc-{name}-{}.sock", std::process::id()))
    }

    #[test]
    fn eco_por_el_canal_local() {
        let path = socket("eco");
        let listener = Listener::bind(&path).unwrap();
        let server = std::thread::spawn(move || {
            let stream = listener.accept().unwrap();
            let mut line = String::new();
            BufReader::new(&stream).read_line(&mut line).unwrap();
            (&stream).write_all(format!("eco:{line}").as_bytes()).unwrap();
        });
        let stream = connect(&path).unwrap().with_timeouts(Some(Duration::from_secs(5))).unwrap();
        (&stream).write_all(b"hola\n").unwrap();
        let mut reply = String::new();
        BufReader::new(&stream).read_line(&mut reply).unwrap();
        assert_eq!(reply, "eco:hola\n");
        server.join().unwrap();
        Listener::cleanup(&path).ok();
    }

    #[test]
    fn sin_servicio_la_conexion_falla() {
        assert!(connect(&socket("nadie")).is_err());
    }

    #[test]
    fn el_plazo_corta_una_lectura_sin_respuesta() {
        let path = socket("plazo");
        let listener = Listener::bind(&path).unwrap();
        let server = std::thread::spawn(move || {
            let stream = listener.accept().unwrap();
            std::thread::sleep(Duration::from_millis(900));
            drop(stream);
        });
        let stream = connect(&path).unwrap().with_timeouts(Some(Duration::from_millis(150))).unwrap();
        let mut byte = [0u8; 1];
        let error = (&stream).read(&mut byte).unwrap_err();
        assert!(matches!(error.kind(), io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock), "{error:?}");
        server.join().unwrap();
        Listener::cleanup(&path).ok();
    }
}
