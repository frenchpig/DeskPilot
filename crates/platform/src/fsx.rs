//! Permisos privados de archivos y carpetas: modos Unix y, en Windows, la ACL heredada de
//! `%LOCALAPPDATA%` (que ya es privada del usuario), donde no hay nada que ajustar.
use std::fs::OpenOptions;
use std::io;
use std::path::Path;

/// Modo de los archivos privados (solo el dueño).
#[cfg(unix)]
const FILE_MODE: u32 = 0o600;
/// Modo de las carpetas privadas (solo el dueño).
#[cfg(unix)]
const DIR_MODE: u32 = 0o700;

/// Extensión de `OpenOptions` para crear archivos legibles solo por su dueño.
pub trait PrivateOpen {
    /// Crea el archivo con modo 0600 en Unix; en Windows no cambia nada.
    fn private(&mut self) -> &mut Self;
}

impl PrivateOpen for OpenOptions {
    fn private(&mut self) -> &mut Self {
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            self.mode(FILE_MODE);
        }
        self
    }
}

/// Sincroniza a disco la entrada de una carpeta (altas y renombres). Windows no permite abrir una
/// carpeta como archivo: ahí NTFS ya registra los renombres en su diario y no hay nada que hacer.
///
/// @throws si no se puede abrir o sincronizar la carpeta (solo Unix).
pub fn sync_dir(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        std::fs::File::open(path)?.sync_all()
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Ok(())
    }
}

/// Crea `path` (y sus padres) con modo 0700 en Unix.
///
/// @throws si no se puede crear la carpeta.
pub fn create_private_dir_all(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        std::fs::DirBuilder::new().recursive(true).mode(DIR_MODE).create(path)
    }
    #[cfg(not(unix))]
    {
        std::fs::create_dir_all(path)
    }
}

/// Crea una carpeta nueva (sin padres) con modo 0700 en Unix; falla si ya existe.
///
/// @throws si la carpeta existe o no se puede crear.
pub fn create_private_dir(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        std::fs::DirBuilder::new().mode(DIR_MODE).create(path)
    }
    #[cfg(not(unix))]
    {
        std::fs::create_dir(path)
    }
}

/// Deja una carpeta existente accesible solo al dueño (0700); en Windows no hace nada.
///
/// @throws si no se pueden cambiar los permisos.
pub fn restrict_dir(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(DIR_MODE))
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Ok(())
    }
}

/// Deja un archivo existente accesible solo al dueño (0600); en Windows no hace nada.
///
/// @throws si no se pueden cambiar los permisos.
pub fn restrict_file(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(FILE_MODE))
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        Ok(())
    }
}

/// Quita el prefijo de ruta extendida de Windows que deja `canonicalize` (`\\?\C:\x` pasa a `C:\x`
/// y `\\?\UNC\srv\share` a `\\srv\share`). Las demás rutas (incluidas las `\\?\Volume{..}`, que no
/// tienen forma corta) y todas las de Unix se devuelven tal cual. Opera sobre el texto, así que se
/// comporta igual en cualquier plataforma.
///
/// @param path ruta posiblemente con prefijo extendido.
/// @returns la ruta en su forma corta si existe, o la misma.
pub fn strip_verbatim(path: &Path) -> std::path::PathBuf {
    let Some(text) = path.to_str() else { return path.to_path_buf() };
    if let Some(unc) = text.strip_prefix(r"\\?\UNC\") {
        return std::path::PathBuf::from(format!(r"\\{unc}"));
    }
    match text.strip_prefix(r"\\?\") {
        Some(rest) if is_drive_path(rest) => std::path::PathBuf::from(rest),
        _ => path.to_path_buf(),
    }
}

/// Ruta que empieza por una unidad (`C:` o `C:\...`).
fn is_drive_path(text: &str) -> bool {
    let mut chars = text.chars();
    matches!((chars.next(), chars.next()), (Some(letter), Some(':')) if letter.is_ascii_alphabetic())
        && matches!(chars.next(), None | Some('\\'))
}

/// `Path::canonicalize` sin el prefijo `\\?\` en Windows: las rutas que se guardan, se muestran o se
/// pasan como directorio de trabajo a otros programas (`cmd.exe` no las acepta) deben ser las cortas.
///
/// @throws si la ruta no existe o no se puede resolver.
pub fn canonicalize(path: &Path) -> io::Result<std::path::PathBuf> {
    path.canonicalize().map(|real| strip_verbatim(&real))
}

/// Abre `path` para leer sin bloquearse ni seguir un enlace final, y devuelve la ruta real del
/// archivo abierto (para comprobar que sigue siendo el validado: cierra la carrera entre
/// canonicalizar y abrir).
///
/// En Unix usa `O_NONBLOCK | O_NOFOLLOW` y `/proc/self/fd`; en Windows `FILE_FLAG_OPEN_REPARSE_POINT`
/// y `GetFinalPathNameByHandleW` (misma forma `\\?\` que devuelve `canonicalize`).
///
/// @throws si no se puede abrir o resolver la ruta del archivo abierto.
pub fn open_read_nofollow(path: &Path) -> io::Result<(std::fs::File, std::path::PathBuf)> {
    #[cfg(unix)]
    {
        use std::os::fd::AsRawFd;
        use std::os::unix::fs::OpenOptionsExt;
        let file = OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK | libc::O_NOFOLLOW).open(path)?;
        let opened = std::fs::read_link(format!("/proc/self/fd/{}", file.as_raw_fd()))?;
        Ok((file, opened))
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        use std::os::windows::io::AsRawHandle;
        use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT, GetFinalPathNameByHandleW};
        let file = OpenOptions::new().read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT).open(path)?;
        let handle = file.as_raw_handle();
        let mut buffer = vec![0u16; 1024];
        loop {
            // SAFETY: el handle pertenece a `file`, vivo durante la llamada, y el búfer tiene la longitud indicada.
            let len = unsafe { GetFinalPathNameByHandleW(handle as _, buffer.as_mut_ptr(), buffer.len() as u32, 0) } as usize;
            if len == 0 {
                return Err(io::Error::last_os_error());
            }
            if len < buffer.len() {
                use std::os::windows::ffi::OsStringExt;
                return Ok((file, std::ffi::OsString::from_wide(&buffer[..len]).into()));
            }
            buffer.resize(len + 1, 0);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn stripped(text: &str) -> PathBuf {
        strip_verbatim(Path::new(text))
    }

    #[test]
    fn strip_verbatim_acorta_unidades_y_unc() {
        assert_eq!(stripped(r"\\?\C:\Users\auspo"), PathBuf::from(r"C:\Users\auspo"));
        assert_eq!(stripped(r"\\?\C:\"), PathBuf::from(r"C:\"));
        assert_eq!(stripped(r"\\?\c:"), PathBuf::from("c:"));
        assert_eq!(stripped(r"\\?\UNC\srv\share\dir"), PathBuf::from(r"\\srv\share\dir"));
    }

    #[test]
    fn strip_verbatim_deja_el_resto_igual() {
        for text in [r"C:\Users\auspo", "/home/wiwo", r"\\?\Volume{1234}\dir", r"\\?\", r"\\srv\share", "", r"\\?\1:\x"] {
            assert_eq!(stripped(text), PathBuf::from(text), "{text}");
        }
    }

    #[test]
    fn canonicalize_devuelve_la_ruta_existente_sin_prefijo() {
        let real = canonicalize(&std::env::temp_dir()).unwrap();
        assert!(!real.to_string_lossy().starts_with(r"\\?\"));
        assert!(canonicalize(Path::new("/no/existe/atc-fsx")).is_err());
    }
}
