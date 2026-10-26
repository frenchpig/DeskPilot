//! Efecto de fondo de la ventana: Mica o Acrylic en Windows 11 (el tema Glass lo pide), opaco
//! en el resto. En otras plataformas el efecto no hace nada y la UI pinta su propio fondo.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Tipo de ventana que declara el manifiesto de cada piel.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum WindowEffect {
    Opaque,
    Mica,
    Acrylic,
}

/// Color de teñido del Acrylic (RGBA); semitransparente para que se note el desenfoque.
pub const ACRYLIC_TINT: (u8, u8, u8, u8) = (18, 18, 22, 160);

/// Aplica `effect` a la ventana, quitando antes el efecto anterior.
///
/// @returns `Ok(true)` si el sistema aplicó el efecto, `Ok(false)` si no lo soporta (Windows 10,
///   Linux): en ese caso la UI debe pintar un fondo opaco.
#[cfg(feature = "webview")]
pub fn apply(window: &tauri::WebviewWindow, effect: WindowEffect) -> Result<bool, String> {
    #[cfg(windows)]
    {
        use window_vibrancy::{apply_acrylic, apply_mica, clear_acrylic, clear_mica};
        let _ = clear_mica(window);
        let _ = clear_acrylic(window);
        return match effect {
            WindowEffect::Opaque => Ok(false),
            WindowEffect::Mica => apply_mica(window, None).map(|()| true).or(Ok(false)),
            WindowEffect::Acrylic => apply_acrylic(window, Some(ACRYLIC_TINT)).map(|()| true).or(Ok(false)),
        };
    }
    #[cfg(not(windows))]
    {
        let _ = (window, effect);
        Ok(false)
    }
}

/// Desactiva los atajos de navegador de WebView2 (F5, F7, F12, Ctrl+F, Ctrl+P...) para que lleguen
/// a la UI y sus comandos. Equivale a `browser_accelerator_keys=false`, que Tauri aún no expone.
///
/// El cambio se aplica en el hilo de la ventana, así que no se espera su resultado (esperarlo desde
/// ese mismo hilo, p. ej. en `setup`, bloquearía). Con un runtime anterior a 92.0.902.0 no tiene efecto.
///
/// @throws mensaje de error si no se pudo encolar el cambio.
#[cfg(all(feature = "webview", windows))]
pub fn disable_browser_accelerators(window: &tauri::WebviewWindow) -> Result<(), String> {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
    use windows_core::Interface;
    window
        .with_webview(|webview| {
            // SAFETY: llamadas COM sobre el controlador vivo que entrega Tauri, en el hilo de la ventana.
            let _ = unsafe {
                webview
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.Settings())
                    .and_then(|settings| settings.cast::<ICoreWebView2Settings3>())
                    .and_then(|settings| settings.SetAreBrowserAcceleratorKeysEnabled(false))
            };
        })
        .map_err(|e| e.to_string())
}

/// Sin WebView2 no hay atajos de navegador que desactivar.
#[cfg(all(feature = "webview", not(windows)))]
pub fn disable_browser_accelerators(_window: &tauri::WebviewWindow) -> Result<(), String> {
    Ok(())
}

/// Cambia el efecto de la ventana principal. Devuelve si el sistema lo aplicó.
#[cfg(feature = "webview")]
#[tauri::command(rename_all = "snake_case")]
pub async fn window_effect_set(window: tauri::WebviewWindow, effect: WindowEffect) -> Result<bool, crate::error::CallError> {
    apply(&window, effect).map_err(crate::error::CallError::unavailable)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_efecto_viaja_en_minusculas() {
        assert_eq!(serde_json::to_string(&WindowEffect::Mica).unwrap(), "\"mica\"");
        assert_eq!(serde_json::from_str::<WindowEffect>("\"acrylic\"").unwrap(), WindowEffect::Acrylic);
        assert!(serde_json::from_str::<WindowEffect>("\"vidrio\"").is_err());
    }
}
