//! Genera el contexto de Tauri solo cuando se compila con la ventana (`--features webview`).
//! Sin esa característica el crate se compila y prueba sin WebKit/WebView2.

fn main() {
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=tauri.windows.conf.json");
    println!("cargo:rerun-if-changed=capabilities");
    if std::env::var_os("CARGO_FEATURE_WEBVIEW").is_some() {
        tauri_build::build();
    }
}
