//! Biblioteca del servicio (`library_v1`): planes, documentación, uso, carpetas, GitHub y
//! verificación de la instalación para clientes que no leen el disco del usuario.
//!
//! Toda ruta que llega del cliente se trata como no confiable: se rechazan `..`, NUL y rutas
//! relativas, y lo que se lee debe quedar, ya canonicalizado (symlinks resueltos), dentro de una raíz
//! permitida, ser `.md` y pesar a lo sumo `docs::MAX_OPEN_BYTES` (o ser el `graph.html` de graphify,
//! de hasta `MAX_GRAPH_BYTES`).
use agent_team_protocol::{ErrorCode, ProtocolError};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

use crate::github::{CloneJob, repository_url};
use crate::startup::{Startup, Step};
use crate::sync::{COMPONENTS, Progress};
use crate::usage::AccountUsage;
use crate::{docs, pathpick, plans, store};

type Result<T> = std::result::Result<T, ProtocolError>;

/// Métodos que atiende `Library::dispatch` en el bucle único del servicio (estado propio o procesos).
pub const METHODS: &[&str] = &["usage_get", "github_clone", "startup_check"];
/// Lecturas sin estado: se atienden en el hilo de la conexión (`read`) para no bloquear el bucle
/// del servicio con disco lento.
pub const OFFLOADED: &[&str] = &["plans_list", "plans_read", "docs_list", "docs_read", "graph_html", "fs_dirs", "github_repos"];
/// Grafo interactivo que deja graphify dentro de `docs::GRAPH_DIR`.
const GRAPH_HTML: &str = "graph.html";
/// Tamaño máximo del grafo interactivo que se entrega al cliente.
const MAX_GRAPH_BYTES: u64 = 32 * 1024 * 1024;
/// Tiempo tras el que una verificación sin consultar se descarta y se relanza.
const STARTUP_STALE: Duration = Duration::from_secs(10);
/// Longitud máxima de una ruta recibida.
const MAX_PATH: usize = 4096;
/// Clonados simultáneos y entradas retenidas (en curso o terminadas sin recoger).
const MAX_RUNNING_CLONES: usize = 2;
const MAX_CLONE_ENTRIES: usize = 16;
/// Tiempo que se conserva un clonado terminado que nadie recogió.
const CLONE_RESULT_TTL: Duration = Duration::from_secs(10 * 60);

fn invalid(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::InvalidRequest, e.to_string()) }
fn unavailable(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::Unavailable, e.to_string()) }
fn conflict(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::Conflict, e.to_string()) }
fn not_found(e: impl std::fmt::Display) -> ProtocolError { ProtocolError::new(ErrorCode::NotFound, e.to_string()) }

/// Clonado de GitHub en segundo plano: en curso (`job`) o terminado (`result`).
struct CloneEntry {
    job: Option<CloneJob>,
    result: Option<std::result::Result<PathBuf, String>>,
    at: Instant,
}

/// Verificación de la instalación en curso o terminada y sin recoger.
struct StartupRun {
    startup: Startup,
    apply: bool,
    /// Última consulta del cliente; una verificación abandonada caduca.
    touched: Instant,
}

/// Estado del servicio para las operaciones largas de la biblioteca.
#[derive(Default)]
pub struct Library {
    clones: BTreeMap<String, CloneEntry>,
    startup: Option<StartupRun>,
}

/// Envuelve un resultado como `{"ok":valor}` o `{"error":ProtocolError}`, como las sesiones compartidas.
fn envelope(result: Result<Value>) -> Value {
    match result {
        Ok(value) => json!({"ok":value}),
        Err(error) => json!({"error":error}),
    }
}

/// Atiende una lectura sin estado (`OFFLOADED`); pensada para el hilo de la conexión.
///
/// @param method uno de `OFFLOADED`.
/// @param params parámetros de la petición.
/// @returns `{"ok":valor}` o `{"error":ProtocolError}`.
pub fn read(method: &str, params: &Value) -> Value {
    envelope(match method {
        "plans_list" => plans_list(params),
        "plans_read" => plans_read(params),
        "docs_list" => docs_list(params),
        "docs_read" => docs_read(params),
        "graph_html" => graph_html(params),
        "fs_dirs" => fs_dirs(params),
        "github_repos" => github_repos(params),
        _ => Err(invalid("operación de biblioteca desconocida")),
    })
}

impl Library {
    /// Atiende un método de biblioteca con estado (`METHODS`) en el bucle del servicio.
    ///
    /// @param method uno de `METHODS`.
    /// @param params parámetros de la petición.
    /// @param usage uso de cuentas conocido por las sesiones.
    /// @returns `{"ok":valor}` o `{"error":ProtocolError}`.
    pub fn dispatch(&mut self, method: &str, params: &Value, usage: &AccountUsage) -> Value {
        envelope(match method {
            "usage_get" => serde_json::to_value(usage).map_err(unavailable),
            "github_clone" => self.github_clone(params),
            "startup_check" => startup_mode(params).and_then(|apply| self.startup_check(apply, spawn_verification)),
            _ => Err(invalid("operación de biblioteca desconocida")),
        })
    }

    /// Avanza los clonados en curso y descarta resultados que nadie recogió.
    pub fn tick(&mut self) {
        for entry in self.clones.values_mut() {
            if let Some(job) = entry.job.as_mut()
                && let Some(result) = job.poll() {
                entry.result = Some(result);
                entry.job = None;
                entry.at = Instant::now();
            }
        }
        self.clones.retain(|_, entry| entry.job.is_some() || entry.at.elapsed() < CLONE_RESULT_TTL);
    }

    /// Inicia un clonado (`repository` + `destination`) o consulta uno (`job`).
    ///
    /// @returns `{job, ready:false}` al iniciar o mientras trabaja; `{ready:true, path}` al terminar (se recoge una vez).
    /// @throws `InvalidRequest` por referencia o destino inválidos; `NotFound` si el trabajo no existe;
    ///   `Conflict` si hay demasiados clonados; `Unavailable` si Git falló.
    fn github_clone(&mut self, params: &Value) -> Result<Value> {
        if let Some(job) = params.get("job") {
            return self.clone_status(job.as_str().ok_or_else(|| invalid("job inválido"))?);
        }
        let (url, _) = repository_url(string_arg(params, "repository")?).map_err(invalid)?;
        let destination = absolute_path(string_arg(params, "destination")?)?;
        self.start_clone(&url, &destination)
    }

    /// Lanza `git clone` de `url` en `destination` (carpeta nueva) y registra el trabajo.
    fn start_clone(&mut self, url: &str, destination: &Path) -> Result<Value> {
        self.tick();
        let running = self.clones.values().filter(|entry| entry.job.is_some()).count();
        if running >= MAX_RUNNING_CLONES || self.clones.len() >= MAX_CLONE_ENTRIES {
            return Err(conflict("hay demasiados clonados en curso o sin recoger"));
        }
        let job = CloneJob::start(url, destination).map_err(invalid)?;
        let id = crate::missions::id().map_err(unavailable)?;
        self.clones.insert(id.clone(), CloneEntry { job: Some(job), result: None, at: Instant::now() });
        Ok(json!({"job":id,"ready":false}))
    }

    fn clone_status(&mut self, id: &str) -> Result<Value> {
        let entry = self.clones.get(id).ok_or_else(|| not_found("clonado desconocido"))?;
        if entry.result.is_none() {
            return Ok(json!({"job":id,"ready":false}));
        }
        let result = self.clones.remove(id).and_then(|entry| entry.result).expect("resultado presente");
        match result {
            Ok(path) => Ok(json!({"job":id,"ready":true,"path":path})),
            Err(error) => Err(unavailable(error)),
        }
    }

    /// Verifica la instalación en segundo plano (como la pantalla de inicio de la TUI).
    ///
    /// La primera llamada lanza la verificación con `spawn`; las siguientes devuelven el avance con
    /// `ready:false` hasta que termina. El resultado final se entrega una vez y libera el estado.
    /// Una verificación que nadie consulta durante `STARTUP_STALE` se descarta y la siguiente llamada
    /// la relanza, para no entregar un resultado viejo.
    ///
    /// @param apply si es `false` solo planifica (`dry_run`); `true` aplica los cambios en `~/.claude`, `~/.codex` y `~/.cursor`.
    /// @param spawn crea el canal de avance con el modo pedido; solo se invoca si no hay verificación vigente.
    /// @throws `Conflict` si hay una verificación vigente con otro modo; `Unavailable` si no se puede preparar.
    fn startup_check(&mut self, apply: bool, spawn: impl FnOnce(bool) -> std::result::Result<Receiver<Progress>, String>) -> Result<Value> {
        if self.startup.as_ref().is_some_and(|run| run.touched.elapsed() > STARTUP_STALE) {
            self.startup = None;
        }
        if self.startup.as_ref().is_some_and(|run| run.apply != apply) {
            return Err(conflict("hay una verificación en curso con otro modo; espera a que termine"));
        }
        if self.startup.is_none() {
            let startup = Startup::new(spawn(apply).map_err(unavailable)?);
            self.startup = Some(StartupRun { startup, apply, touched: Instant::now() });
        }
        let run = self.startup.as_mut().expect("verificación creada");
        run.touched = Instant::now();
        run.startup.poll();
        let view = startup_view(&run.startup, apply);
        if run.startup.finished {
            self.startup = None;
        }
        Ok(view)
    }
}

/// Modo de `startup_check`: solo aplica cambios con `apply:true` explícito; `dry_run` (por defecto `true`)
/// no puede contradecirlo.
///
/// @returns `true` si debe aplicar.
/// @throws `InvalidRequest` si `apply`/`dry_run` no son booleanos o piden `apply:true` con `dry_run:true`.
fn startup_mode(params: &Value) -> Result<bool> {
    let flag = |key: &str, default: bool| match params.get(key).filter(|v| !v.is_null()) {
        None => Ok(default),
        Some(value) => value.as_bool().ok_or_else(|| invalid(format!("{key} inválido"))),
    };
    let apply = flag("apply", false)?;
    let dry_run = flag("dry_run", true)?;
    if apply && dry_run && params.get("dry_run").is_some_and(|v| !v.is_null()) {
        return Err(invalid("apply:true contradice dry_run:true"));
    }
    Ok(apply)
}

/// Lanza la verificación de `sync` con la configuración `[sync]` del usuario.
fn spawn_verification(apply: bool) -> std::result::Result<Receiver<Progress>, String> {
    Ok(crate::sync::spawn_verify_mode(crate::config::Config::load(None)?.sync, apply))
}

/// Proyecta el estado de la verificación a JSON, parte por parte.
fn startup_view(startup: &Startup, apply: bool) -> Value {
    let steps: Vec<Value> = startup.steps.iter().zip(COMPONENTS).map(|(step, name)| match step {
        Step::Pending => json!({"name":name,"state":"pending"}),
        Step::Checking => json!({"name":name,"state":"checking"}),
        Step::Ok(applied) => json!({"name":name,"state":"ok","applied":applied}),
        Step::Issues { applied, foreign, errors } => json!({"name":name,"state":"issues","applied":applied,"foreign":foreign,"errors":errors}),
    }).collect();
    json!({"ready":startup.finished,"dry_run":!apply,"steps":steps,"notes":startup.notes,"failed":startup.failed,"summary":startup.summary()})
}

/// Lee un parámetro de texto obligatorio, no vacío, de a lo sumo `MAX_PATH` bytes y sin NUL.
fn string_arg<'a>(params: &'a Value, key: &str) -> Result<&'a str> {
    params.get(key).and_then(Value::as_str)
        .filter(|text| !text.is_empty() && text.len() <= MAX_PATH && !text.contains('\0'))
        .ok_or_else(|| invalid(format!("{key} inválido")))
}

/// Ruta absoluta (con `~` expandido) sin componentes `..`.
fn absolute_path(raw: &str) -> Result<PathBuf> {
    let path = store::expand_tilde_with(raw, store::home_dir().as_deref());
    if !path.is_absolute() {
        return Err(invalid("la ruta debe ser absoluta"));
    }
    reject_parent(&path)?;
    Ok(path)
}

/// Ruta canónica de `path` sin el prefijo `\\?\` de Windows, que es la que ve y guarda el cliente.
fn canonical_dir(path: &Path) -> std::io::Result<PathBuf> {
    agent_team_platform::fsx::canonicalize(path)
}

/// Rechaza cualquier componente `..`.
fn reject_parent(path: &Path) -> Result<()> {
    if path.components().any(|part| part == Component::ParentDir) {
        return Err(invalid("la ruta no puede contener «..»"));
    }
    Ok(())
}

/// Carpeta existente (canónica) recibida en `key`.
fn directory_arg(params: &Value, key: &str) -> Result<PathBuf> {
    let path = canonical_dir(&absolute_path(string_arg(params, key)?)?).map_err(|e| not_found(format!("carpeta no disponible: {e}")))?;
    if !path.is_dir() {
        return Err(invalid("la ruta no es una carpeta"));
    }
    Ok(path)
}

/// Si `path`, con enlaces simbólicos resueltos, queda dentro de alguna de las `roots` canónicas.
fn is_within(roots: &[PathBuf], path: &Path) -> bool {
    path.canonicalize().is_ok_and(|real| roots.iter().filter_map(|root| root.canonicalize().ok()).any(|root| real.starts_with(root)))
}

/// Lee un `.md` de a lo sumo `docs::MAX_OPEN_BYTES` que, ya canonicalizado, queda dentro de `roots`.
///
/// @param roots raíces permitidas.
/// @param path ruta pedida por el cliente.
/// @returns el texto UTF-8 del archivo.
/// @throws `InvalidRequest` por `..`, extensión, tamaño, tipo o codificación; `NotFound` si no existe o escapa de las raíces.
fn read_text_within(roots: &[PathBuf], path: &Path) -> Result<String> {
    read_within(roots, path, "md", docs::MAX_OPEN_BYTES)
}

/// Lee un archivo de texto con extensión `ext` y a lo sumo `max` bytes que, ya canonicalizado, queda dentro de `roots`.
///
/// @param roots raíces permitidas.
/// @param path ruta pedida por el cliente.
/// @param ext extensión exigida (sin punto), tanto a la ruta pedida como a la real.
/// @param max tamaño máximo en bytes.
/// @returns el texto UTF-8 del archivo.
/// @throws `InvalidRequest` por `..`, extensión, tamaño, tipo o codificación; `NotFound` si no existe o escapa de las raíces.
fn read_within(roots: &[PathBuf], path: &Path, ext: &str, max: u64) -> Result<String> {
    reject_parent(path)?;
    let real = path.canonicalize().map_err(|_| not_found("archivo no encontrado"))?;
    let has_ext = |p: &Path| p.extension().is_some_and(|e| e == ext);
    if !has_ext(path) || !has_ext(&real) {
        return Err(invalid(format!("solo se leen archivos .{ext}")));
    }
    if !is_within(roots, &real) {
        return Err(not_found("archivo fuera de las carpetas permitidas"));
    }
    if !std::fs::symlink_metadata(&real).is_ok_and(|meta| meta.is_file()) {
        return Err(invalid("solo se leen archivos regulares"));
    }
    // Se abre sin bloquear ni seguir enlaces, y la ruta abierta debe seguir siendo la validada y estar
    // dentro de las raíces (cierra la carrera entre canonicalizar y abrir).
    let (file, opened) = agent_team_platform::fsx::open_read_nofollow(&real).map_err(unavailable)?;
    if opened != real || !is_within(roots, &opened) {
        return Err(not_found("el archivo cambió mientras se abría"));
    }
    let meta = file.metadata().map_err(unavailable)?;
    if !meta.is_file() || meta.len() > max {
        return Err(invalid(format!("el archivo debe ser regular y de hasta {} KiB", max / 1024)));
    }
    let mut text = String::new();
    file.take(max + 1).read_to_string(&mut text).map_err(|_| invalid("el archivo no es UTF-8 legible"))?;
    Ok(text)
}

/// Carpetas de planes legibles: las del cwd (global y de proyecto, Cursor) o solo la global, más la de Claude.
fn plan_roots(cwd: Option<&Path>) -> Vec<PathBuf> {
    let mut roots: Vec<PathBuf> = match cwd {
        Some(cwd) => plans::plan_dirs_for_cwd(cwd).into_iter().map(|(dir, _)| dir).collect(),
        None => store::home_dir().map(|home| vec![plans::cursor_plans_dir(&home)]).unwrap_or_default(),
    };
    roots.extend(store::claude_home().map(|home| plans::plans_dir(&home)));
    roots
}

/// `plans_list{cwd}`: planes del proyecto (Cursor global y del cwd, y los de Claude que lo mencionan).
fn plans_list(params: &Value) -> Result<Value> {
    let cwd = directory_arg(params, "cwd")?;
    let roots = plan_roots(Some(&cwd));
    let rows: Vec<Value> = plans::list_plans_for_cwd(&cwd).into_iter().filter(|plan| is_within(&roots, &plan.path))
        .map(|plan| json!({"path":plan.path,"title":plan.title,"modified":plan.modified,"source":plan.source.label()})).collect();
    Ok(json!({"plans":rows}))
}

/// `plans_read{path, cwd?}`: markdown de un plan dentro de las carpetas de planes.
fn plans_read(params: &Value) -> Result<Value> {
    let cwd = params.get("cwd").filter(|v| !v.is_null()).map(|_| directory_arg(params, "cwd")).transpose()?;
    let path = absolute_path(string_arg(params, "path")?)?;
    let markdown = read_text_within(&plan_roots(cwd.as_deref()), &path)?;
    Ok(json!({"path":path,"markdown":markdown}))
}

/// `docs_list{cwd}`: README y `docs/**/*.md` del proyecto, sin los que escapan de la raíz por enlaces.
fn docs_list(params: &Value) -> Result<Value> {
    let root = directory_arg(params, "cwd")?;
    let rows: Vec<Value> = docs::list_docs(&root).into_iter().filter(|doc| is_within(std::slice::from_ref(&root), &doc.path)).map(|doc| json!({
        "rel":doc.rel,"group":doc.group,"title":doc.title,"description":doc.description,
        "order":(doc.order != u32::MAX).then_some(doc.order),
    })).collect();
    Ok(json!({"docs":rows}))
}

/// `docs_read{cwd, rel}`: documento relativo a la raíz, sin su frontmatter.
fn docs_read(params: &Value) -> Result<Value> {
    let root = directory_arg(params, "cwd")?;
    let rel = string_arg(params, "rel")?;
    if Path::new(rel).is_absolute() {
        return Err(invalid("rel debe ser relativa a la raíz"));
    }
    let text = read_text_within(std::slice::from_ref(&root), &root.join(rel))?;
    let (meta, body) = docs::parse_frontmatter(&text);
    Ok(json!({"rel":rel,"title":meta.title,"description":meta.description,"markdown":body}))
}

/// `graph_html{cwd}`: grafo interactivo de graphify (`graphify-out/graph.html`) del proyecto.
fn graph_html(params: &Value) -> Result<Value> {
    let root = directory_arg(params, "cwd")?;
    let path = root.join(docs::GRAPH_DIR).join(GRAPH_HTML);
    let html = read_within(std::slice::from_ref(&root), &path, "html", MAX_GRAPH_BYTES)?;
    Ok(json!({"html":html}))
}

/// `fs_dirs{path?}`: subcarpetas de una carpeta (por defecto `~/`), para el selector de proyectos.
fn fs_dirs(params: &Value) -> Result<Value> {
    let raw = match params.get("path").filter(|v| !v.is_null()) {
        Some(_) => string_arg(params, "path")?,
        None => "~/",
    };
    let dir = canonical_dir(&absolute_path(raw)?).map_err(|e| not_found(format!("carpeta no disponible: {e}")))?;
    if !dir.is_dir() {
        return Err(invalid("la ruta no es una carpeta"));
    }
    Ok(json!({"path":dir,"parent":dir.parent(),"dirs":pathpick::subdirs(&dir)}))
}

/// `github_repos{repository}`: valida una referencia GitHub y propone URL, nombre y destino local.
fn github_repos(params: &Value) -> Result<Value> {
    let (url, name) = repository_url(string_arg(params, "repository")?).map_err(invalid)?;
    let destination = store::home_dir().map(|home| home.join(&name));
    Ok(json!({"repository":{"url":url,"name":name,"suggested_destination":destination}}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(unix)]
    use std::os::unix::fs::symlink;

    struct Temp(PathBuf);
    impl Temp {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("atc-library-{name}-{}", crate::missions::id().unwrap()));
            std::fs::create_dir_all(&dir).unwrap();
            Self(canonical_dir(&dir).unwrap())
        }
        fn write(&self, rel: &str, text: &str) -> PathBuf {
            let path = self.0.join(rel);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, text).unwrap();
            path
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); }
    }

    fn ok(value: Value) -> Value {
        assert!(value.get("error").is_none(), "{value}");
        value["ok"].clone()
    }
    fn error_code(value: &Value) -> String {
        value["error"]["code"].as_str().unwrap_or_else(|| panic!("se esperaba error: {value}")).to_owned()
    }
    fn call(method: &str, params: Value) -> Value {
        if OFFLOADED.contains(&method) {
            return read(method, &params);
        }
        Library::default().dispatch(method, &params, &AccountUsage::default())
    }

    #[cfg(unix)]
    #[test]
    fn una_tuberia_o_un_enlace_sustituido_no_cuelga_ni_se_lee() {
        let project = Temp::new("fifo");
        project.write("README.md", "# Proyecto\n");
        let fifo = project.0.join("docs/tuberia.md");
        std::fs::create_dir_all(fifo.parent().unwrap()).unwrap();
        let name = std::ffi::CString::new(fifo.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        let cwd = project.0.to_str().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        let params = json!({"cwd":cwd,"rel":"docs/tuberia.md"});
        std::thread::spawn(move || { let _ = tx.send(call("docs_read", params)); });
        let reply = rx.recv_timeout(Duration::from_secs(5)).expect("la lectura de una tubería no debe colgar");
        assert_eq!(error_code(&reply), "invalid_request");
        let listed = ok(call("docs_list", json!({"cwd":cwd})));
        assert!(listed["docs"].as_array().unwrap().iter().all(|row| row["rel"] != "docs/tuberia.md"));
    }

    #[cfg(unix)]
    #[test]
    fn plans_list_y_read_respetan_las_carpetas_de_planes() {
        let project = Temp::new("plans");
        let outside = Temp::new("outside");
        let plan = project.write(".cursor/plans/uno.plan.md", "# Plan uno\n- [ ] fase\n");
        outside.write("secreto.md", "# secreto\n");
        symlink(outside.0.join("secreto.md"), project.0.join(".cursor/plans/fuga.md")).unwrap();
        let cwd = project.0.to_str().unwrap();
        let listed = ok(call("plans_list", json!({"cwd":cwd})));
        let paths: Vec<_> = listed["plans"].as_array().unwrap().iter().map(|row| row["path"].as_str().unwrap().to_owned()).collect();
        assert!(paths.contains(&plan.to_string_lossy().into_owned()), "{paths:?}");
        assert!(paths.iter().all(|path| !path.ends_with("fuga.md")), "el enlace que escapa no se lista");
        let read = ok(call("plans_read", json!({"cwd":cwd,"path":plan})));
        assert!(read["markdown"].as_str().unwrap().contains("Plan uno"));
        for path in [
            project.0.join(".cursor/plans/fuga.md").to_string_lossy().into_owned(),
            format!("{cwd}/.cursor/plans/../../{}", plan.file_name().unwrap().to_string_lossy()),
            format!("{cwd}/.cursor/plans/../plans/uno.plan.md"),
            outside.0.join("secreto.md").to_string_lossy().into_owned(),
            "/etc/passwd".into(),
            "relativo.md".into(),
        ] {
            let reply = call("plans_read", json!({"cwd":cwd,"path":path}));
            assert!(reply.get("error").is_some(), "{path}: {reply}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn docs_read_rechaza_traversal_enlaces_tamano_y_extension() {
        let project = Temp::new("docs");
        let outside = Temp::new("docs-outside");
        project.write("README.md", "# Proyecto\n");
        project.write("docs/guia.md", "---\ntitle: Guía\norder: 2\n---\n# Cuerpo\n");
        project.write("docs/nota.txt", "texto");
        project.write("docs/grande.md", &"x".repeat(docs::MAX_OPEN_BYTES as usize + 1));
        outside.write("fuga.md", "# fuera\n");
        symlink(outside.0.join("fuga.md"), project.0.join("docs/enlace.md")).unwrap();
        symlink(&outside.0, project.0.join("docs/carpeta")).unwrap();
        let cwd = project.0.to_str().unwrap();
        let listed = ok(call("docs_list", json!({"cwd":cwd})));
        let rels: Vec<_> = listed["docs"].as_array().unwrap().iter().map(|row| row["rel"].as_str().unwrap()).collect();
        assert!(rels.contains(&"README.md") && rels.contains(&"docs/guia.md"), "{rels:?}");
        assert!(!rels.contains(&"docs/enlace.md"));
        let read = ok(call("docs_read", json!({"cwd":cwd,"rel":"docs/guia.md"})));
        assert_eq!((read["title"].as_str(), read["markdown"].as_str()), (Some("Guía"), Some("# Cuerpo\n")));
        for (rel, code) in [
            ("../afuera.md", "invalid_request"),
            ("docs/../../afuera.md", "invalid_request"),
            ("/etc/hostname.md", "invalid_request"),
            ("docs/nota.txt", "invalid_request"),
            ("docs/grande.md", "invalid_request"),
            ("docs/enlace.md", "not_found"),
            ("docs/carpeta/fuga.md", "not_found"),
            ("docs/falta.md", "not_found"),
            ("", "invalid_request"),
        ] {
            assert_eq!(error_code(&call("docs_read", json!({"cwd":cwd,"rel":rel}))), code, "{rel}");
        }
        assert_eq!(error_code(&call("docs_read", json!({"cwd":"relativa","rel":"README.md"}))), "invalid_request");
        assert_eq!(error_code(&call("docs_read", json!({"cwd":"/tmp/../etc","rel":"hosts.md"}))), "invalid_request");
        assert_eq!(error_code(&call("docs_read", json!({"cwd":"/tmp\0x","rel":"a.md"}))), "invalid_request");
    }

    #[cfg(unix)]
    #[test]
    fn graph_html_lee_el_grafo_del_proyecto_y_rechaza_enlaces() {
        let project = Temp::new("grafo");
        let cwd = project.0.to_str().unwrap();
        assert_eq!(error_code(&call("graph_html", json!({"cwd":cwd}))), "not_found");
        project.write("graphify-out/GRAPH_REPORT.md", "# Graph Report\n");
        project.write("graphify-out/graph.html", "<html>grafo</html>");
        let listed = ok(call("docs_list", json!({"cwd":cwd})));
        assert_eq!(listed["docs"][0]["group"], "graphify-out");
        let report = ok(call("docs_read", json!({"cwd":cwd,"rel":"graphify-out/GRAPH_REPORT.md"})));
        assert_eq!(report["markdown"], "# Graph Report\n");
        assert_eq!(ok(call("graph_html", json!({"cwd":cwd})))["html"], "<html>grafo</html>");
        let enlazado = Temp::new("grafo-enlace");
        let outside = Temp::new("grafo-fuera");
        outside.write("graph.html", "<html>fuera</html>");
        symlink(&outside.0, enlazado.0.join("graphify-out")).unwrap();
        assert_eq!(error_code(&call("graph_html", json!({"cwd":enlazado.0.to_str().unwrap()}))), "not_found");
        assert_eq!(error_code(&call("graph_html", json!({"cwd":"relativa"}))), "invalid_request");
    }

    #[test]
    fn fs_dirs_lista_subcarpetas_y_valida_la_ruta() {
        let tree = Temp::new("dirs");
        std::fs::create_dir_all(tree.0.join("b/hija")).unwrap();
        std::fs::create_dir_all(tree.0.join("A")).unwrap();
        tree.write("archivo.txt", "x");
        let listed = ok(call("fs_dirs", json!({"path":tree.0})));
        assert_eq!(listed["path"], json!(tree.0));
        assert_eq!(listed["dirs"], json!(["A", "b"]));
        assert_eq!(listed["parent"], json!(tree.0.parent()));
        for path in [json!(format!("{}/b/..", tree.0.display())), json!("relativa"), json!(tree.0.join("archivo.txt")), json!(tree.0.join("falta")), json!(7)] {
            assert!(call("fs_dirs", json!({"path":path})).get("error").is_some(), "{path}");
        }
    }

    #[test]
    fn github_repos_valida_la_referencia() {
        let repo = ok(call("github_repos", json!({"repository":"owner/repo"})));
        assert_eq!(repo["repository"]["url"], "https://github.com/owner/repo.git");
        assert_eq!(repo["repository"]["name"], "repo");
        for input in ["--upload-pack=x", "https://evil.com/a/b", "a/b/c"] {
            assert_eq!(error_code(&call("github_repos", json!({"repository":input}))), "invalid_request", "{input}");
        }
        assert_eq!(error_code(&call("github_clone", json!({"repository":"a/b","destination":"/tmp/../x"}))), "invalid_request");
        assert_eq!(error_code(&call("github_clone", json!({"job":"nada"}))), "not_found");
    }

    #[test]
    fn clonado_en_segundo_plano_se_recoge_una_vez() {
        let root = Temp::new("clone");
        let source = root.0.join("origen");
        assert!(std::process::Command::new("git").args(["init", "--bare", "--quiet"]).arg(&source).status().unwrap().success());
        let mut library = Library::default();
        let started = library.start_clone(source.to_str().unwrap(), &root.0.join("copia")).unwrap();
        assert_eq!(started["ready"], false);
        let job = started["job"].as_str().unwrap().to_owned();
        let deadline = Instant::now() + Duration::from_secs(10);
        let done = loop {
            library.tick();
            let status = library.github_clone(&json!({"job":job})).unwrap();
            if status["ready"] == true { break status; }
            assert!(Instant::now() < deadline);
            std::thread::sleep(Duration::from_millis(10));
        };
        assert_eq!(done["path"], json!(root.0.join("copia")));
        assert!(root.0.join("copia/.git").is_dir());
        assert_eq!(library.github_clone(&json!({"job":job})).unwrap_err().code, ErrorCode::NotFound);
        assert!(library.start_clone(source.to_str().unwrap(), &root.0.join("copia")).is_err(), "no sobrescribe destinos");
    }

    #[test]
    fn startup_check_avanza_en_segundo_plano_y_se_recoge_al_terminar() {
        let mut library = Library::default();
        let (tx, rx) = std::sync::mpsc::channel();
        let first = library.startup_check(false, |_| Ok(rx)).unwrap();
        assert_eq!((first["ready"].clone(), first["steps"][0]["state"].clone()), (json!(false), json!("pending")));
        assert_eq!(first["dry_run"], true);
        tx.send(Progress::Checking(0)).unwrap();
        tx.send(Progress::Done { index: 0, applied: 2, foreign: vec![], errors: vec![], notes: vec!["nota".into()] }).unwrap();
        let running = library.startup_check(false, |_| unreachable!("no relanza")).unwrap();
        assert_eq!(running["ready"], false);
        assert_eq!((running["steps"][0]["state"].clone(), running["steps"][0]["applied"].clone()), (json!("ok"), json!(2)));
        assert_eq!(library.startup_check(true, |_| unreachable!()).unwrap_err().code, ErrorCode::Conflict, "otro modo no se mezcla");
        tx.send(Progress::Finished).unwrap();
        let finished = library.startup_check(false, |_| unreachable!()).unwrap();
        assert_eq!((finished["ready"].clone(), finished["notes"].clone()), (json!(true), json!(["nota"])));
        assert!(library.startup.is_none(), "el resultado se entrega una vez");
        let failed = library.startup_check(false, |_| Err("sin HOME".into()));
        assert_eq!(failed.unwrap_err().code, ErrorCode::Unavailable);
    }

    #[test]
    fn startup_check_relanza_una_verificacion_abandonada_y_no_aplica_por_defecto() {
        let mut library = Library::default();
        let (_tx, rx) = std::sync::mpsc::channel();
        library.startup_check(false, |_| Ok(rx)).unwrap();
        library.startup.as_mut().unwrap().touched -= STARTUP_STALE + Duration::from_secs(1);
        let (_tx2, rx2) = std::sync::mpsc::channel();
        let mut modes = Vec::new();
        library.startup_check(true, |apply| { modes.push(apply); Ok(rx2) }).unwrap();
        assert_eq!(modes, [true], "la verificación caducada se relanza con el modo pedido");
        for (params, expected) in [(json!({}), Some(false)), (json!({"dry_run":true}), Some(false)), (json!({"apply":true}), Some(true)),
            (json!({"apply":true,"dry_run":false}), Some(true)), (json!({"apply":true,"dry_run":true}), None),
            (json!({"apply":"si"}), None), (json!({"dry_run":1}), None)] {
            assert_eq!(startup_mode(&params).ok(), expected, "{params}");
        }
    }

    #[test]
    fn usage_get_devuelve_las_cuentas_y_los_metodos_desconocidos_fallan() {
        let usage = ok(call("usage_get", json!({})));
        assert!(usage["claude"].is_object() && usage["cursor_window"].is_number());
        assert_eq!(error_code(&call("nada", json!({}))), "invalid_request");
    }
}
