//! Edición de perfiles con el mismo catálogo, validación y conservación de comentarios que la TUI.
use crate::{config::{Config, CliOverrides}, settings};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::path::PathBuf;

fn path(params: &Value) -> Result<PathBuf, String> {
    let path = params["path"].as_str().filter(|p| !p.trim().is_empty()).map(PathBuf::from)
        .or_else(crate::config::default_path).ok_or("falta ruta del perfil")?;
    if !path.is_absolute() { return Err("el perfil debe usar una ruta absoluta".into()); }
    Ok(path)
}

fn fingerprint(path: &std::path::Path) -> Result<String, String> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => vec![],
        Err(e) => return Err(e.to_string()),
    };
    Ok(format!("{:x}", Sha256::digest(bytes)))
}

/// Lectura, vista previa y guardado condicionado a la revisión exacta del archivo.
pub fn dispatch(method: &str, params: &Value) -> Result<Value, String> {
    let path = path(params)?;
    let cfg = Config::load(Some(path.clone()))?;
    let revision = fingerprint(&path)?;
    let fields = settings::fields(&cfg, &CliOverrides::default());
    if method == "settings_get" {
        return Ok(json!({"path":path,"revision":revision,"fields":fields.iter().map(|field| json!({
            "id":field.label(),"section":field.section,"key":field.key,"value":field.editable(),
            "help":field.help(),"apply":field.apply().label(),"modified":field.modified()
        })).collect::<Vec<_>>()}));
    }
    let section = params["section"].as_str().ok_or("falta sección")?;
    let key = params["key"].as_str().ok_or("falta clave")?;
    let field = fields.iter().find(|f| f.section == section && f.key == key).ok_or("opción desconocida")?;
    let value = if params["reset"] == true { None } else {
        let text = params["text"].as_str().ok_or("falta valor")?;
        let value = settings::parse_value(&field.kind, text)?;
        if let Some(meta) = field.meta { settings::catalog::check_value(meta, &value)?; }
        Some(value)
    };
    let risk = settings::risk(field, value.as_ref(), &cfg);
    match method {
        "settings_preview" => Ok(json!({"revision":revision,"risk":risk,"apply":field.apply().label(),"path":path})),
        "settings_save" => {
            if params["revision"] != revision { return Err("el perfil cambió; recarga antes de guardar".into()); }
            if risk.is_some() && params["confirm_risk"] != true { return Err("el cambio requiere confirmar el riesgo mostrado".into()); }
            settings::save(&path, section, key, value)?;
            Ok(json!({"saved":true,"path":path,"revision":fingerprint(&path)?}))
        }
        _ => Err("operación de configuración desconocida".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_stale_preview_and_preserves_comments() {
        let dir = std::env::temp_dir().join(format!("desktop-settings-{}", crate::missions::id().unwrap()));
        std::fs::create_dir(&dir).unwrap();
        let file = dir.join("profile.toml");
        std::fs::write(&file, "# configuración personal\n[claude]\nmodel = \"before\" # conservar\n").unwrap();
        let mut request = json!({"path":file,"section":"claude","key":"model","text":"after"});
        let preview = dispatch("settings_preview", &request).unwrap();
        request["revision"] = preview["revision"].clone();
        std::fs::write(&file, "# edición externa\n[claude]\nmodel = \"external\"\n").unwrap();
        assert!(dispatch("settings_save", &request).unwrap_err().contains("cambió"));
        request["revision"] = dispatch("settings_preview", &request).unwrap()["revision"].clone();
        dispatch("settings_save", &request).unwrap();
        let result = std::fs::read_to_string(&file).unwrap();
        assert!(result.contains("# edición externa"));
        assert!(result.contains("after"));
        assert!(dispatch("settings_preview", &json!({"path":file,"section":"unknown","key":"model","text":"x"})).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
