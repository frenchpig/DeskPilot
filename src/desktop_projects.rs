//! Catálogo compartido de proyectos con rechazo de ediciones basadas en una vista obsoleta.
use crate::store::{Projects, state_dir};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

/// Lee o modifica el catálogo existente. Nunca elimina archivos ni sesiones de un proyecto.
pub fn dispatch(method: &str, params: &Value) -> Result<Value, String> {
    let directory = state_dir().ok_or("falta directorio de estado")?;
    let mut projects = Projects::load(&directory).map_err(|error| error.to_string())?;
    let base_revision = revision(&projects)?;
    if method != "projects_get" {
        if params["revision"] != base_revision { return Err("el catálogo cambió; recarga los proyectos".into()); }
        let path = params["path"].as_str().filter(|path| path.len() <= 4096 && !path.contains('\0')).ok_or("ruta inválida")?;
        let name = params["name"].as_str().unwrap_or("").trim();
        if name.len() > 256 || name.contains('\0') { return Err("nombre inválido".into()); }
        match method {
            "projects_add" => { projects.add(path, Some(name)).map_err(|error| error.to_string())?; }
            "projects_rename" => {
                let index = projects.projects.iter().position(|project| project.path == path).ok_or("proyecto desconocido")?;
                if !projects.rename(index, name) { return Err("el nombre no puede estar vacío".into()); }
            }
            "projects_remove" => {
                let index = projects.projects.iter().position(|project| project.path == path).ok_or("proyecto desconocido")?;
                projects.remove(index);
            }
            _ => return Err("operación de proyecto desconocida".into()),
        }
        projects.save(&directory).map_err(|error| error.to_string())?;
    }
    Ok(json!({"revision":revision(&projects)?,"projects":projects.projects}))
}

fn revision(projects: &Projects) -> Result<String, String> {
    Ok(format!("{:x}", Sha256::digest(serde_json::to_vec(projects).map_err(|error| error.to_string())?)))
}
