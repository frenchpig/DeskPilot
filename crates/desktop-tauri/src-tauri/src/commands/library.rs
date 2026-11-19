//! Biblioteca (`library_v1`): planes, documentación, uso, selector de carpetas, GitHub,
//! verificación de inicio y proyectos; más el renderizado de markdown a AST.
//!
//! Planes y documentos toman la carpeta de la sesión visible cuando no se indica `cwd` (así los
//! llama la UI). Con un servicio sin `library_v1` los métodos fallan con el rechazo del servicio y la
//! UI oculta la función a partir de `ConnectionStatus.features`.

use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use super::{CmdResult, CoreState, inner, require, shared, typed};
use crate::core::Core;
use crate::error::CallError;
use crate::markdown::{CacheKey, MD_AST_VERSION, MarkdownDoc};

const PATH_MAX: usize = 4096;

/// Fila de plan o documento. `path` identifica el archivo (ruta de un plan, ruta relativa de un documento).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct LibraryEntry {
    pub path: String,
    pub title: String,
    /// Última modificación (epoch en segundos); 0 si el servicio no la informa (documentos).
    pub modified: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub group: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub order: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct UsageWindow {
    /// Fracción de 0 a 1 del límite consumido.
    pub utilization: f64,
    /// Epoch en segundos en que se reinicia la ventana.
    pub resets_at: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct UsageContext {
    pub used: u64,
    pub window: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct UsageAgent {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub five_hour: Option<UsageWindow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub seven_day: Option<UsageWindow>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub context: Option<UsageContext>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
pub struct UsageSnapshot {
    /// Reloj de esta máquina (epoch en segundos) para calcular los reinicios de ventana.
    pub now: u64,
    pub agents: Vec<UsageAgent>,
}

/// Proyecta `usage_get` del servicio al contrato de la UI.
///
/// La ventana de contexto sale de `<agente>_window`; sin valor (0) no se informa, para no inventar porcentajes.
pub fn usage_from_service(value: &Value, now: u64) -> UsageSnapshot {
    let window = |v: &Value| serde_json::from_value::<UsageWindow>(v.clone()).ok();
    let agents = [("claude", "Claude"), ("codex", "Codex"), ("cursor", "Cursor")]
        .into_iter()
        .map(|(id, name)| UsageAgent {
            id: id.to_owned(),
            name: name.to_owned(),
            five_hour: window(&value[id]["five_hour"]),
            seven_day: window(&value[id]["seven_day"]),
            context: value[format!("{id}_window")].as_u64().filter(|w| *w > 0).map(|window| UsageContext { used: 0, window }),
        })
        .collect();
    UsageSnapshot { now, agents }
}

/// Filas de planes (`{plans:[...]}`) o documentos (`{docs:[...]}`) del servicio.
pub fn entries_from_service(value: &Value, key: &str) -> Vec<LibraryEntry> {
    let text = |row: &Value, field: &str| row[field].as_str().map(str::to_owned);
    value[key]
        .as_array()
        .into_iter()
        .flatten()
        .map(|row| LibraryEntry {
            path: text(row, "path").or_else(|| text(row, "rel")).unwrap_or_default(),
            title: text(row, "title").unwrap_or_default(),
            modified: row["modified"].as_u64().unwrap_or(0),
            source: text(row, "source"),
            group: text(row, "group"),
            description: text(row, "description").filter(|d| !d.is_empty()),
            order: row["order"].as_u64(),
        })
        .collect()
}

/// Carpeta del proyecto: la indicada o la de la sesión visible.
///
/// @throws `InvalidRequest` si no hay ninguna.
fn project_cwd(core: &Core, cwd: Option<String>) -> CmdResult<String> {
    let cwd = cwd.or_else(|| core.sync.visible_cwd()).ok_or_else(|| CallError::invalid("no hay sesión visible: indica cwd"))?;
    require(&cwd, "cwd", PATH_MAX)?;
    Ok(cwd)
}

/// Planes del proyecto (Cursor global y del proyecto, y los de Claude que lo mencionan).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn plans_list(core: CoreState<'_>, cwd: Option<String>) -> CmdResult<Vec<LibraryEntry>> {
    let cwd = project_cwd(inner(&core), cwd)?;
    Ok(entries_from_service(&core.session_rpc("plans_list", json!({"cwd": cwd})).await?, "plans"))
}

/// Markdown de un plan.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn plans_read(core: CoreState<'_>, path: String, cwd: Option<String>) -> CmdResult<String> {
    require(&path, "path", PATH_MAX)?;
    let mut params = json!({"path": path});
    if let Some(cwd) = cwd.or_else(|| core.sync.visible_cwd()) {
        require(&cwd, "cwd", PATH_MAX)?;
        params["cwd"] = json!(cwd);
    }
    let reply = core.session_rpc("plans_read", params).await?;
    reply["markdown"].as_str().map(str::to_owned).ok_or_else(|| CallError::InvalidResponse { message: "falta el markdown del plan".into() })
}

/// README y `docs/**/*.md` del proyecto; `path` es la ruta relativa a la raíz.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn docs_list(core: CoreState<'_>, cwd: Option<String>) -> CmdResult<Vec<LibraryEntry>> {
    let cwd = project_cwd(inner(&core), cwd)?;
    Ok(entries_from_service(&core.session_rpc("docs_list", json!({"cwd": cwd})).await?, "docs"))
}

/// Un documento (`path` relativo a la raíz del proyecto), sin su frontmatter.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn docs_read(core: CoreState<'_>, path: String, cwd: Option<String>) -> CmdResult<String> {
    require(&path, "path", PATH_MAX)?;
    let cwd = project_cwd(inner(&core), cwd)?;
    let reply = core.session_rpc("docs_read", json!({"cwd": cwd, "rel": path})).await?;
    reply["markdown"].as_str().map(str::to_owned).ok_or_else(|| CallError::InvalidResponse { message: "falta el markdown del documento".into() })
}

/// Nombre del archivo temporal del grafo: la última carpeta del proyecto, solo con caracteres seguros.
///
/// @param cwd carpeta del proyecto (ruta del servicio, con `/`).
/// @returns por ejemplo `agent-team-claude-graph.html`; `proyecto-graph.html` si no queda nada.
pub fn graph_file_name(cwd: &str) -> String {
    let last = cwd.trim_end_matches('/').rsplit('/').next().unwrap_or_default();
    let safe: String = last.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')).collect();
    let stem = safe.trim_matches('.');
    format!("{}-graph.html", if stem.is_empty() { "proyecto" } else { stem })
}

/// Abre en el navegador del sistema el grafo interactivo de graphify (`graphify-out/graph.html`) del proyecto.
///
/// El servicio entrega el HTML (puede vivir en WSL); se guarda en la carpeta temporal de esta máquina y se abre
/// desde ahí. Solo se llama por un clic explícito.
///
/// @returns la ruta del archivo abierto.
/// @throws el rechazo del servicio si el proyecto no tiene grafo; `Unavailable` si no se puede escribir o abrir.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn graph_open(core: CoreState<'_>, cwd: Option<String>) -> CmdResult<String> {
    let cwd = project_cwd(inner(&core), cwd)?;
    let reply = core.session_rpc("graph_html", json!({"cwd": cwd})).await?;
    let html = reply["html"].as_str().ok_or_else(|| CallError::InvalidResponse { message: "falta el HTML del grafo".into() })?;
    let dir = std::env::temp_dir().join("deskpilot-graphify");
    let path = dir.join(graph_file_name(&cwd));
    std::fs::create_dir_all(&dir).and_then(|()| std::fs::write(&path, html)).map_err(|e| CallError::unavailable(format!("no se pudo guardar el grafo: {e}")))?;
    open_in_browser(&path)?;
    Ok(path.to_string_lossy().into_owned())
}

/// Abre un archivo local con la aplicación predeterminada del sistema.
#[cfg(feature = "webview")]
fn open_in_browser(path: &std::path::Path) -> CmdResult<()> {
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| CallError::unavailable(format!("no se pudo abrir el grafo: {e}")))
}

/// Sin webview no hay navegador al que delegar: el archivo queda guardado y se informa la ruta.
#[cfg(not(feature = "webview"))]
fn open_in_browser(_path: &std::path::Path) -> CmdResult<()> {
    Ok(())
}

/// Uso y ventanas de límite de las cuentas.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn usage_get(core: CoreState<'_>) -> CmdResult<UsageSnapshot> {
    let value = core.session_rpc("usage_get", json!({})).await?;
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    Ok(usage_from_service(&value, now))
}

/// Subcarpetas de una carpeta del lado del servicio (`fs_dirs`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct DirListing {
    /// Ruta canónica de la carpeta listada.
    pub path: String,
    /// Carpeta superior; `null` en la raíz.
    pub parent: Option<String>,
    pub dirs: Vec<String>,
}

/// Repositorio de GitHub validado: URL, nombre y destino local propuesto.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct GithubRepository {
    pub url: String,
    pub name: String,
    pub suggested_destination: Option<String>,
}

/// Respuesta de `github_repos`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct GithubRepos {
    pub repository: GithubRepository,
}

/// Clonado de GitHub en segundo plano: al iniciar `{job, ready:false}`; al terminar `ready:true` y `path`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct CloneJob {
    pub job: String,
    pub ready: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub path: Option<String>,
}

/// Proyecto del catálogo compartido.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ProjectEntry {
    pub name: String,
    pub path: String,
    /// Último uso, en segundos desde la época Unix.
    pub last_used: u64,
}

/// Catálogo de proyectos con su revisión (las ediciones deben llevar la revisión leída).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct ProjectCatalog {
    pub revision: String,
    pub projects: Vec<ProjectEntry>,
}

/// Subcarpetas de `path` (por defecto `~/`) para el selector de proyectos.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn fs_dirs(core: CoreState<'_>, path: Option<String>) -> CmdResult<DirListing> {
    let params = match path {
        Some(path) => {
            require(&path, "path", PATH_MAX)?;
            json!({"path": path})
        }
        None => json!({}),
    };
    typed(core.session_rpc("fs_dirs", params).await?)
}

/// Valida una referencia de GitHub y propone URL, nombre y destino.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn github_repos(core: CoreState<'_>, repository: String) -> CmdResult<GithubRepos> {
    require(&repository, "repository", 512)?;
    typed(core.session_rpc("github_repos", json!({"repository": repository})).await?)
}

/// Inicia un clonado en segundo plano; devuelve `{job, ready: false}`.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn github_clone(core: CoreState<'_>, repository: String, destination: String) -> CmdResult<CloneJob> {
    require(&repository, "repository", 512)?;
    require(&destination, "destination", PATH_MAX)?;
    typed(core.session_rpc("github_clone", json!({"repository": repository, "destination": destination})).await?)
}

/// Estado de un clonado (`ready` y, al terminar, `path`; el resultado se entrega una sola vez).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn github_clone_status(core: CoreState<'_>, job: String) -> CmdResult<CloneJob> {
    require(&job, "job", 256)?;
    typed(core.session_rpc("github_clone", json!({"job": job})).await?)
}

/// Verificación de la instalación de la pantalla de inicio. `apply: false` solo planifica.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn startup_check(core: CoreState<'_>, apply: bool) -> CmdResult<Value> {
    core.session_rpc("startup_check", json!({"apply": apply})).await
}

/// Catálogo de proyectos con su revisión.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn projects_get(core: CoreState<'_>) -> CmdResult<ProjectCatalog> {
    typed(core.rpc("projects_get", json!({})).await?)
}

/// Añade un proyecto; el servicio rechaza la edición si `revision` quedó obsoleta.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn projects_add(core: CoreState<'_>, revision: String, path: String, name: Option<String>) -> CmdResult<ProjectCatalog> {
    require(&path, "path", PATH_MAX)?;
    typed(core.rpc("projects_add", json!({"revision": revision, "path": path, "name": name.unwrap_or_default()})).await?)
}

#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn projects_rename(core: CoreState<'_>, revision: String, path: String, name: String) -> CmdResult<ProjectCatalog> {
    require(&path, "path", PATH_MAX)?;
    require(&name, "name", 256)?;
    typed(core.rpc("projects_rename", json!({"revision": revision, "path": path, "name": name})).await?)
}

/// Quita un proyecto del catálogo (nunca borra archivos ni sesiones).
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn projects_remove(core: CoreState<'_>, revision: String, path: String) -> CmdResult<ProjectCatalog> {
    require(&path, "path", PATH_MAX)?;
    typed(core.rpc("projects_remove", json!({"revision": revision, "path": path, "name": ""})).await?)
}

/// Renderiza markdown a AST. Con `session`, `sequence` y `rev` el resultado se cachea (LRU);
/// planes y documentos se renderizan sin caché. Los documentos de más de 1 MiB se truncan.
#[cfg_attr(feature = "webview", tauri::command(rename_all = "snake_case"))]
pub async fn markdown_render(core: CoreState<'_>, text: String, session: Option<String>, sequence: Option<u64>, rev: Option<u64>) -> CmdResult<MarkdownDoc> {
    let key = match (session, sequence) {
        (Some(session), Some(sequence)) => Some(CacheKey::new(&session, sequence, rev.unwrap_or(0), &text)),
        _ => None,
    };
    let core: Arc<Core> = shared(&core);
    let blocks = tokio::task::spawn_blocking(move || core.markdown.render(key, &text)).await.map_err(|e| CallError::unknown(e.to_string()))?;
    Ok(MarkdownDoc { v: MD_AST_VERSION, blocks: blocks.as_ref().clone() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn el_grafo_temporal_usa_un_nombre_seguro() {
        assert_eq!(graph_file_name("/home/u/agent-team-claude"), "agent-team-claude-graph.html");
        assert_eq!(graph_file_name("/home/u/mi proyecto/"), "miproyecto-graph.html");
        assert_eq!(graph_file_name("/home/u/.."), "proyecto-graph.html");
        assert_eq!(graph_file_name("/"), "proyecto-graph.html");
    }

    #[test]
    fn el_uso_se_proyecta_sin_inventar_ventanas() {
        let value = json!({
            "claude": {"five_hour": {"utilization": 0.4, "resets_at": 100}, "seven_day": null, "updated_at": 1},
            "codex": {}, "cursor": {}, "claude_window": 1_000_000, "codex_window": 0, "cursor_window": 0,
        });
        let usage = usage_from_service(&value, 50);
        assert_eq!((usage.now, usage.agents.len()), (50, 3));
        let claude = &usage.agents[0];
        assert_eq!(claude.five_hour, Some(UsageWindow { utilization: 0.4, resets_at: 100 }));
        assert_eq!((claude.seven_day.clone(), claude.context.clone()), (None, Some(UsageContext { used: 0, window: 1_000_000 })));
        assert_eq!(usage.agents[1].context, None, "ventana 0 = desconocida");
        assert_eq!(usage.agents[2].name, "Cursor");
    }

    #[test]
    fn planes_y_documentos_comparten_la_fila_de_la_ui() {
        let plans = entries_from_service(&json!({"plans": [{"path": "/p/a.md", "title": "A", "modified": 9, "source": "claude"}]}), "plans");
        assert_eq!((plans[0].path.as_str(), plans[0].modified, plans[0].source.as_deref()), ("/p/a.md", 9, Some("claude")));
        let docs = entries_from_service(&json!({"docs": [{"rel": "docs/x.md", "group": "g", "title": "X", "description": "", "order": 2}]}), "docs");
        assert_eq!((docs[0].path.as_str(), docs[0].modified, docs[0].order, docs[0].description.clone()), ("docs/x.md", 0, Some(2), None));
        assert!(entries_from_service(&json!({}), "docs").is_empty());
    }
}
