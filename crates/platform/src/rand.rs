//! Entropía del sistema operativo: `/dev/urandom` en Unix y `BCryptGenRandom` en Windows.
use std::io;

/// Llena `buffer` con bytes aleatorios criptográficamente seguros.
///
/// @throws error de E/S si el sistema no entrega entropía.
pub fn fill(buffer: &mut [u8]) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::io::Read;
        std::fs::File::open("/dev/urandom")?.read_exact(buffer)
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
        let length = u32::try_from(buffer.len()).map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "búfer demasiado grande"))?;
        // SAFETY: `buffer` es una región válida y mutable de `length` bytes; con el RNG del sistema el
        // handle del algoritmo debe ser nulo.
        let status = unsafe { BCryptGenRandom(std::ptr::null_mut(), buffer.as_mut_ptr(), length, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
        if status == 0 { Ok(()) } else { Err(io::Error::other(format!("BCryptGenRandom falló: {status:#x}"))) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_draws_differ_and_fill_the_buffer() {
        let (mut a, mut b) = ([0u8; 16], [0u8; 16]);
        fill(&mut a).unwrap();
        fill(&mut b).unwrap();
        assert_ne!(a, b);
        assert_ne!(a, [0u8; 16]);
    }
}
