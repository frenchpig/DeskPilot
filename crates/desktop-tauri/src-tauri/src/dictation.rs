//! Dictado por voz con el de Windows (Win+H). WebView2 no implementa la API de voz del navegador,
//! así que la UI enfoca el compositor y pide aquí que se abra el dictado del sistema: el texto
//! llega al campo enfocado como si se tecleara. En otras plataformas no está disponible.

use crate::error::CallError;

/// Tecla virtual de la `H` (Win+H abre el dictado de Windows).
#[cfg(windows)]
const VK_H: u16 = 0x48;

/// Abre el dictado de Windows simulando Win+H sobre la ventana con el foco.
///
/// @throws `Unavailable` fuera de Windows o si el sistema rechaza las pulsaciones simuladas
///   (p. ej. una ventana con más privilegios tiene el foco).
pub fn open() -> Result<(), CallError> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{VK_LWIN, KEYEVENTF_KEYUP};
        let keys = [(VK_LWIN, 0), (VK_H, 0), (VK_H, KEYEVENTF_KEYUP), (VK_LWIN, KEYEVENTF_KEYUP)];
        send_keys(&keys)
    }
    #[cfg(not(windows))]
    {
        Err(CallError::unavailable("el dictado solo está disponible en Windows"))
    }
}

/// Envía una secuencia de pulsaciones `(tecla virtual, flags)` con `SendInput`.
///
/// @throws `Unavailable` si el sistema no insertó todas las pulsaciones.
#[cfg(windows)]
fn send_keys(keys: &[(u16, u32)]) -> Result<(), CallError> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, SendInput};
    let inputs: Vec<INPUT> = keys
        .iter()
        .map(|&(vk, flags)| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } },
        })
        .collect();
    // SAFETY: `inputs` vive durante la llamada y el tamaño declarado es el de `INPUT`.
    let sent = unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
    if sent as usize == inputs.len() {
        Ok(())
    } else {
        Err(CallError::unavailable("Windows no permitió abrir el dictado"))
    }
}

/// Abre el dictado de Windows sobre el campo enfocado.
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn dictation_open() -> Result<(), CallError> {
    open()
}

#[cfg(all(test, not(windows)))]
mod tests {
    #[test]
    fn fuera_de_windows_no_hay_dictado() {
        assert!(super::open().is_err());
    }
}
