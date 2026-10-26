//! El origen de desarrollo (Vite en WSL) solo se permite en el perfil dev: el CSP de producción y las capacidades no
//! lo mencionan. Si alguien lo cuela en `csp` o abre una capacidad remota, estas pruebas fallan.

use std::path::Path;

use serde_json::Value;

fn read_json(relative: &str) -> Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(relative);
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn directives(csp: &str) -> Vec<(&str, &str)> {
    csp.split(';').filter_map(|d| d.trim().split_once(' ')).collect()
}

#[test]
fn el_csp_de_produccion_no_menciona_el_servidor_de_desarrollo() {
    let conf = read_json("tauri.conf.json");
    let csp = conf["app"]["security"]["csp"].as_str().expect("falta app.security.csp");
    let host = csp.replace("http://ipc.localhost", "");
    assert!(!host.contains("localhost") && !host.contains("127.0.0.1"), "el CSP de producción permite un origen local: {csp}");
    assert!(!csp.contains("ws:") && !csp.contains("wss:"), "el CSP de producción permite websockets: {csp}");
    let script = directives(csp).into_iter().find(|(name, _)| *name == "script-src").map(|(_, v)| v).expect("falta script-src");
    assert!(!script.contains("'unsafe-inline'") && !script.contains("'unsafe-eval'"), "script-src de producción demasiado permisivo: {script}");
}

#[test]
fn el_origen_de_desarrollo_vive_solo_en_dev_url_y_dev_csp() {
    let conf = read_json("tauri.conf.json");
    let dev_url = conf["build"]["devUrl"].as_str().expect("falta build.devUrl");
    assert!(dev_url.starts_with("http://localhost:") || dev_url.starts_with("http://127.0.0.1:"), "devUrl inesperada: {dev_url}");
    let dev_csp = conf["app"]["security"]["devCsp"].as_str().expect("falta app.security.devCsp");
    assert_ne!(dev_csp, conf["app"]["security"]["csp"].as_str().unwrap(), "devCsp y csp deben ser distintos");
}

#[test]
fn las_capacidades_no_abren_origenes_remotos() {
    for file in ["capabilities/default.json", "capabilities/shell.json"] {
        let capability = read_json(file);
        assert!(capability.get("remote").is_none(), "{file} declara `remote`: el origen de desarrollo no necesita permisos remotos");
        assert_eq!(capability["windows"], serde_json::json!(["main"]), "{file} debe limitarse a la ventana principal");
    }
}
