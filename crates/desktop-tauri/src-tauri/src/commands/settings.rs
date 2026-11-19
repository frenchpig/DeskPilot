//! Ajustes del servicio (`settings_*`, con revisión del archivo) y configuración local del
//! escritorio (distro y ruta del binario en WSL).

use std::collections::BTreeMap;

use agent_team_protocol::ErrorCode;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use super::{CmdResult, CoreState, require, typed};
use crate::config::LocalConfig;
use crate::core::default_transport;
use crate::error::CallError;
use crate::transport::wsl::{self, WslConfig};

fn profile_params(path: Option<String>) -> CmdResult<Value> {
    match path {
        Some(path) => {
            require(&path, "path", 4096)?;
            Ok(json!({"path": path}))
        }
        None => Ok(json!({})),
    }
}

fn edit_params(path: Option<String>, section: &str, key: &str, text: Option<String>, reset: bool) -> CmdResult<Value> {
    require(section, "section", 128)?;
    require(key, "key", 128)?;
    let mut params = profile_params(path)?;
    params["section"] = json!(section);
    params["key"] = json!(key);
    params["reset"] = json!(reset);
    if !reset {
        params["text"] = json!(text.ok_or_else(|| CallError::invalid("falta el valor"))?);
    }
    Ok(params)
}

/// Textos con que el servicio rechaza un guardado cuyo `revision` ya no es la del archivo
/// (perfil y permisos).
const STALE_REVISION_MARKERS: [&str; 2] = ["el perfil cambió", "los permisos cambiaron"];

/// Convierte el rechazo textual por revisión obsoleta en un `Conflict` tipado, para que la UI
/// distinga «el archivo cambió fuera de la app» de un valor inválido. Otros errores pasan intactos.
pub fn stale_revision_as_conflict(error: CallError) -> CallError {
    match error {
        CallError::Remote { message } if STALE_REVISION_MARKERS.iter().any(|m| message.contains(m)) => {
            CallError::Protocol { code: ErrorCode::Conflict, message, retry_after_ms: None }
        }
        other => other,
    }
}

/// Ajustes del perfil tal como los usa la UI: `keys` (sección `[keys]`, nombre de comando a atajo)
/// más los campos editables del servicio y la revisión del archivo.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize, TS)]
pub struct SettingsDoc {
    pub keys: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub revision: Option<String>,
    pub fields: Vec<Value>,
}

/// Proyecta `settings_get` del servicio: `keys` sale de los campos de la sección `keys`.
pub fn settings_doc_from_service(value: &Value) -> SettingsDoc {
    let fields: Vec<Value> = value["fields"].as_array().cloned().unwrap_or_default();
    let keys = fields
        .iter()
        .filter(|f| f["section"] == "keys")
        .filter_map(|f| Some((f["key"].as_str()?.to_owned(), f["value"].as_str().map_or_else(|| f["value"].to_string(), str::to_owned))))
        .collect();
    SettingsDoc { keys, path: value["path"].as_str().map(str::to_owned), revision: value["revision"].as_str().map(str::to_owned), fields }
}

/// Campos editables del perfil con su revisión (huella del archivo).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn settings_get(core: CoreState<'_>, path: Option<String>) -> CmdResult<SettingsDoc> {
    Ok(settings_doc_from_service(&core.rpc("settings_get", profile_params(path)?).await?))
}

/// Vista previa de un cambio: devuelve el riesgo que hay que confirmar y cómo se aplica.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn settings_preview(core: CoreState<'_>, path: Option<String>, section: String, key: String, text: Option<String>, reset: bool) -> CmdResult<Value> {
    core.rpc("settings_preview", edit_params(path, &section, &key, text, reset)?).await
}

/// Guarda un cambio. Falla si `revision` ya no coincide o si hay riesgo sin `confirm_risk`.
#[allow(clippy::too_many_arguments)]
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn settings_save(
    core: CoreState<'_>,
    path: Option<String>,
    section: String,
    key: String,
    text: Option<String>,
    reset: bool,
    revision: String,
    confirm_risk: bool,
) -> CmdResult<Value> {
    let mut params = edit_params(path, &section, &key, text, reset)?;
    params["revision"] = json!(revision);
    params["confirm_risk"] = json!(confirm_risk);
    core.rpc("settings_save", params).await.map_err(stale_revision_as_conflict)
}

/// Archivo de ajustes de un agente con sus reglas de permisos (`allow`, `ask`, `deny`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PermissionScope {
    /// `user`, `project`, `local` (Claude) o `cursor`.
    pub id: String,
    pub label: String,
    pub path: String,
    pub exists: bool,
    /// Listas que admite el agente (Cursor no tiene `ask`).
    pub lists: Vec<String>,
    /// `false` si el archivo no se pudo leer o interpretar; entonces `error` explica por qué.
    pub editable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub revision: Option<String>,
    #[serde(default)]
    pub allow: Vec<String>,
    #[serde(default)]
    pub ask: Vec<String>,
    #[serde(default)]
    pub deny: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub default_mode: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub error: Option<String>,
}

/// Ámbitos de permisos: los de usuario y, con proyecto, los del proyecto.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct PermissionsDoc {
    pub scopes: Vec<PermissionScope>,
    /// Motivo por el que no se pudieron listar los ámbitos del proyecto (p. ej. su carpeta ya no existe).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub project_error: Option<String>,
}

/// Longitud máxima de una regla; el servicio aplica la misma.
const RULE_MAX: usize = 1024;

fn cwd_params(cwd: Option<String>) -> CmdResult<Value> {
    match cwd {
        Some(cwd) => {
            require(&cwd, "cwd", 4096)?;
            Ok(json!({"cwd": cwd}))
        }
        None => Ok(json!({})),
    }
}

/// Reglas de permisos de Claude y Cursor para el usuario y, con `cwd`, para ese proyecto.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn permissions_get(core: CoreState<'_>, cwd: Option<String>) -> CmdResult<PermissionsDoc> {
    typed(core.rpc("permissions_get", cwd_params(cwd)?).await?)
}

/// Añade (`add`) o quita (`remove`) una regla de una lista. Falla con `Conflict` si `revision` quedó obsoleta.
#[allow(clippy::too_many_arguments)]
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn permissions_update(
    core: CoreState<'_>,
    cwd: Option<String>,
    scope: String,
    list: String,
    revision: String,
    add: Option<String>,
    remove: Option<String>,
) -> CmdResult<PermissionScope> {
    require(&scope, "scope", 32)?;
    require(&list, "list", 32)?;
    require(&revision, "revision", 128)?;
    let mut params = cwd_params(cwd)?;
    for (key, rule) in [("add", add), ("remove", remove)] {
        if let Some(rule) = rule {
            require(&rule, key, RULE_MAX)?;
            params[key] = json!(rule);
        }
    }
    params["scope"] = json!(scope);
    params["list"] = json!(list);
    params["revision"] = json!(revision);
    typed(core.rpc("permissions_update", params).await.map_err(stale_revision_as_conflict)?)
}

/// Configuración local del escritorio.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn local_config_get(core: CoreState<'_>) -> CmdResult<LocalConfig> {
    Ok(core.config.lock().unwrap_or_else(|e| e.into_inner()).clone())
}

/// Guarda la configuración local y reconecta con el transporte que resulta de ella.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn local_config_set(core: CoreState<'_>, config: LocalConfig) -> CmdResult<()> {
    if let Some(distro) = config.wsl.distro.as_deref() {
        require(distro, "distro", 128)?;
    }
    if let Some(binary) = config.wsl.binary.as_deref() {
        require(binary, "binary", 4096)?;
    }
    config.save(&core.config_dir)?;
    core.link.set_transport(default_transport(&config));
    *core.config.lock().unwrap_or_else(|e| e.into_inner()) = config;
    Ok(())
}

/// Detecta distro y binario de WSL (Windows). No guarda nada: la UI confirma con `local_config_set`.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn wsl_detect(distro: Option<String>) -> CmdResult<WslConfig> {
    if let Some(distro) = distro.as_deref() {
        require(distro, "distro", 128)?;
        if distro.starts_with('-') {
            return Err(CallError::invalid("nombre de distro inválido"));
        }
    }
    wsl::detect(distro.as_deref()).await
}

/// Reintenta la conexión ahora, sin esperar el backoff.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn link_reconnect(core: CoreState<'_>) -> CmdResult<()> {
    core.link.reconnect_now();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn las_teclas_salen_de_la_seccion_keys() {
        let doc = settings_doc_from_service(&json!({
            "path": "/c.toml", "revision": "abc",
            "fields": [
                {"section": "keys", "key": "new_session", "value": "f2"},
                {"section": "claude", "key": "model", "value": "x"},
                {"section": "keys", "key": "quit", "value": "f10"},
            ],
        }));
        assert_eq!(doc.keys.len(), 2);
        assert_eq!((doc.keys["new_session"].as_str(), doc.keys["quit"].as_str()), ("f2", "f10"));
        assert_eq!((doc.path.as_deref(), doc.revision.as_deref(), doc.fields.len()), (Some("/c.toml"), Some("abc"), 3));
        assert!(settings_doc_from_service(&json!({})).keys.is_empty());
    }

    #[test]
    fn la_revision_obsoleta_es_un_conflicto_tipado_y_lo_demas_no_cambia() {
        let stale = CallError::Remote { message: "el perfil cambió; recarga antes de guardar".into() };
        assert_eq!(
            stale_revision_as_conflict(stale),
            CallError::Protocol { code: ErrorCode::Conflict, message: "el perfil cambió; recarga antes de guardar".into(), retry_after_ms: None }
        );
        let permissions = CallError::Remote { message: "los permisos cambiaron; recarga antes de guardar".into() };
        assert!(matches!(stale_revision_as_conflict(permissions), CallError::Protocol { code: ErrorCode::Conflict, .. }));
        let invalid = CallError::Remote { message: "opciones: plan, default".into() };
        assert_eq!(stale_revision_as_conflict(invalid.clone()), invalid);
        let down = CallError::unavailable("sin servicio");
        assert_eq!(stale_revision_as_conflict(down.clone()), down);
    }
}
