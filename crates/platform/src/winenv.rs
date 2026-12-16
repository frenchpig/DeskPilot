//! Entorno persistente de Windows: el PATH que el usuario y el sistema tienen en el registro.
//!
//! Un proceso lanzado antes de instalar un CLI (por ejemplo la app abierta antes de `npm i -g`)
//! conserva el PATH viejo; leerlo del registro encuentra también los CLIs recién instalados.
use windows_sys::Win32::System::Registry::{
    HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_EXPAND_SZ, RRF_RT_REG_SZ, RegGetValueW,
};

/// Subclave de las variables de entorno del usuario.
const USER_ENV_KEY: &str = "Environment";
/// Subclave de las variables de entorno del sistema.
const MACHINE_ENV_KEY: &str = r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment";

/// Texto terminado en cero en UTF-16, como lo pide la API.
fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Lee `Path` de una rama del registro con las variables `%X%` ya expandidas.
///
/// @param root `HKEY_CURRENT_USER` o `HKEY_LOCAL_MACHINE`.
/// @param subkey clave que contiene el valor.
/// @returns el valor, o `None` si no existe o no se puede leer.
fn read_path(root: HKEY, subkey: &str) -> Option<String> {
    let (key, name) = (wide(subkey), wide("Path"));
    let flags = RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ;
    let mut bytes = 0u32;
    // SAFETY: las cadenas terminan en cero y viven toda la llamada; con datos nulos solo se pide el tamaño.
    let status = unsafe { RegGetValueW(root, key.as_ptr(), name.as_ptr(), flags, std::ptr::null_mut(), std::ptr::null_mut(), &mut bytes) };
    if status != 0 || bytes == 0 {
        return None;
    }
    let mut buffer = vec![0u16; (bytes as usize).div_ceil(2)];
    // SAFETY: `buffer` tiene al menos `bytes` bytes y `bytes` indica su capacidad real.
    let status = unsafe { RegGetValueW(root, key.as_ptr(), name.as_ptr(), flags, std::ptr::null_mut(), buffer.as_mut_ptr().cast(), &mut bytes) };
    if status != 0 {
        return None;
    }
    let length = buffer.iter().position(|&unit| unit == 0).unwrap_or(buffer.len());
    Some(String::from_utf16_lossy(&buffer[..length]))
}

/// PATH del registro: el del sistema seguido del del usuario, separados por `;`.
///
/// @returns `None` si ninguno de los dos se puede leer.
pub fn registry_path() -> Option<String> {
    let parts: Vec<String> = [read_path(HKEY_LOCAL_MACHINE, MACHINE_ENV_KEY), read_path(HKEY_CURRENT_USER, USER_ENV_KEY)]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect();
    (!parts.is_empty()).then(|| parts.join(";"))
}
