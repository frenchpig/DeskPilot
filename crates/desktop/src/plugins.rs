//! Instalación local y composición de plugins; activar requiere confianza visual y capacidades explícitas.
use agent_team_plugin_api::{Capability, Manifest, Slot, contained_file};
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, BTreeSet}, fs, io::Write, os::unix::fs::OpenOptionsExt, path::{Path, PathBuf}};

#[derive(Clone)]
pub struct Installed {
    pub directory: PathBuf,
    pub manifest: Manifest,
    pub grants: BTreeSet<Capability>,
    pub enabled: bool,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Grant { enabled: bool, visual_trusted: bool, capabilities: BTreeSet<Capability> }

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Settings { version: u32, plugins: BTreeMap<String, Grant> }
impl Default for Settings {
    fn default() -> Self { Self { version: 1, plugins: BTreeMap::new() } }
}

fn directory() -> Result<PathBuf, String> {
    Ok(crate::appearance::path()?.parent().ok_or("falta directorio de plugins")?.join("plugins"))
}

fn settings() -> Result<Settings, String> {
    let path = directory()?.join("enabled.json");
    let config: Settings = match fs::read(path) {
        Ok(bytes) if bytes.len() > 64 * 1024 => return Err("configuración de plugins demasiado grande".into()),
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| e.to_string())?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Settings::default(),
        Err(e) => return Err(e.to_string()),
    };
    if config.version != 1 { return Err("versión de configuración de plugins incompatible".into()); }
    Ok(config)
}

/// Enumera paquetes válidos sin ejecutar sus componentes ni módulos.
pub fn installed() -> Result<Vec<Installed>, String> {
    let config = settings()?;
    let root = directory()?;
    if !root.exists() { return Ok(vec![]); }
    let mut plugins = Vec::new();
    for entry in fs::read_dir(root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        if entry.file_name().to_string_lossy().starts_with('.') { continue; }
        if !entry.file_type().map_err(|e| e.to_string())?.is_dir() { continue; }
        let directory = entry.path();
        let manifest = Manifest::load(&directory)?;
        if entry.file_name().to_string_lossy() != manifest.id { return Err("identidad del paquete no coincide con su carpeta".into()); }
        let grant = config.plugins.get(&manifest.id);
        let enabled = grant.is_some_and(|g| g.enabled && g.visual_trusted);
        let grants = grant.map(|g| g.capabilities.clone()).unwrap_or_default();
        if enabled && grants.iter().any(|c| !manifest.capabilities.contains(c)) { return Err("el manifiesto cambió; revisa las capacidades del plugin".into()); }
        plugins.push(Installed { directory, manifest, grants, enabled });
        if plugins.len() > 16 { return Err("máximo 16 plugins instalados".into()); }
    }
    plugins.sort_by(|a, b| a.manifest.id.cmp(&b.manifest.id));
    Ok(plugins)
}

/// Copia solo archivos declarados a un paquete nuevo, inicialmente deshabilitado.
pub fn install(source: &Path) -> Result<String, String> {
    let manifest = Manifest::load(source)?;
    let root = directory()?;
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let destination = root.join(&manifest.id);
    if destination.exists() && settings()?.plugins.get(&manifest.id).is_some_and(|grant| grant.enabled) {
        return Err("desactiva el plugin antes de actualizarlo".into());
    }
    let temporary = root.join(format!(".install-{}-{}", manifest.id, std::process::id()));
    fs::create_dir(&temporary).map_err(|e| e.to_string())?;
    let result = (|| {
        for resource in ["plugin.json"].into_iter().chain([manifest.wasm.as_str(), manifest.visual.as_str()]).chain(manifest.resources.iter().map(String::as_str)) {
            let from = contained_file(source, resource)?;
            let to = temporary.join(resource);
            fs::create_dir_all(to.parent().ok_or("recurso sin directorio")?).map_err(|e| e.to_string())?;
            fs::copy(from, to).map_err(|e| e.to_string())?;
        }
        validate_visuals(&temporary, &manifest)?;
        let previous = root.join(format!(".previous-{}-{}", manifest.id, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()));
        let replacing = destination.exists();
        if replacing { fs::rename(&destination, &previous).map_err(|e| e.to_string())?; }
        if let Err(error) = fs::rename(&temporary, &destination) {
            if replacing {
                fs::rename(&previous, &destination).map_err(|restore| format!("falló actualización: {error}; recuperación: {restore}; copia anterior: {}", previous.display()))?;
            }
            return Err(error.to_string());
        }
        Ok(manifest.id)
    })();
    if result.is_err() { let _ = fs::remove_dir_all(temporary); }
    result
}

/// Retira un paquete deshabilitado conservando su copia y almacenamiento para recuperación.
pub fn remove(id: &str) -> Result<(), String> {
    if !agent_team_plugin_api::safe_id(id) { return Err("identificador inválido".into()); }
    if settings()?.plugins.get(id).is_some_and(|grant| grant.enabled) {
        return Err("desactiva el plugin antes de retirarlo".into());
    }
    let root = directory()?;
    let destination = root.join(format!(".removed-{id}-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos()));
    fs::rename(root.join(id), destination).map_err(|e| e.to_string())
}

/// Confirma todas las capacidades mostradas por la UI; nunca habilita plugins durante la instalación.
pub fn enable(id: &str, enabled: bool) -> Result<(), String> {
    let plugin = installed()?.into_iter().find(|p| p.manifest.id == id).ok_or("plugin desconocido")?;
    let mut config = settings()?;
    config.plugins.insert(id.into(), Grant {
        enabled, visual_trusted: enabled, capabilities: plugin.manifest.capabilities.into_iter().collect(),
    });
    let root = directory()?;
    let temp = root.join(format!("enabled-{}.tmp", std::process::id()));
    let mut file = fs::OpenOptions::new().create_new(true).write(true).mode(0o600).open(&temp).map_err(|e| e.to_string())?;
    let result = (|| {
        file.write_all(&serde_json::to_vec_pretty(&config).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        file.sync_all().map_err(|e| e.to_string())?;
        fs::rename(&temp, root.join("enabled.json")).map_err(|e| e.to_string())?;
        fs::File::open(root).and_then(|f| f.sync_all()).map_err(|e| e.to_string())
    })();
    if result.is_err() { let _ = fs::remove_file(temp); }
    result
}

/// Comprueba referencias literales de recursos. Slint sigue siendo código visual de confianza.
fn validate_visuals(directory: &Path, manifest: &Manifest) -> Result<(), String> {
    let resources: BTreeSet<_> = [manifest.visual.clone()].into_iter().chain(manifest.resources.iter().cloned()).collect();
    for resource in resources.iter().filter(|p| p.ends_with(".slint")) {
        let path = contained_file(directory, resource)?;
        let source = fs::read_to_string(&path).map_err(|e| e.to_string())?;
        if source.len() > 1024 * 1024 { return Err("componente Slint demasiado grande".into()); }
        // Los imports también se controlan con el cargador del compilador.
        for reference in source.split("@image-url").skip(1) {
            let quoted = reference.trim_start().strip_prefix('(').ok_or("@image-url inválida")?.trim_start();
            let literal = quoted.strip_prefix('"').ok_or("las imágenes necesitan rutas literales")?
                .split('"').next().ok_or("imagen sin ruta")?;
            if literal.contains('\\') || literal.contains("://") { return Err("recurso visual externo o escapado".into()); }
            let base = path.parent().ok_or("componente sin directorio")?;
            let image = contained_file(base, literal)?;
            let root = directory.canonicalize().map_err(|e| e.to_string())?;
            let relative = image.strip_prefix(root).map_err(|_| "imagen fuera del paquete")?.to_string_lossy().into_owned();
            if !resources.contains(&relative) { return Err("imagen no declarada en recursos".into()); }
        }
    }
    Ok(())
}

/// Inserta componentes por slots antes de compilar la ventana; no usa APIs privadas de Slint.
pub fn compose(base: &str, plugins: &[Installed]) -> Result<String, String> {
    let mut imports = String::new();
    let mut properties = String::new();
    let mut slots = BTreeMap::<&str, String>::new();
    for (index, plugin) in plugins.iter().filter(|p| p.enabled).enumerate() {
        validate_visuals(&plugin.directory, &plugin.manifest)?;
        let path = contained_file(&plugin.directory, &plugin.manifest.visual)?;
        let path = serde_json::to_string(&path.to_string_lossy()).map_err(|e| e.to_string())?;
        imports.push_str(&format!("import {{ {} as Plugin{index} }} from {path};\n", plugin.manifest.component));
        properties.push_str(&format!("in property <string> plugin-{index}-title; in property <string> plugin-{index}-text; in property <float> plugin-{index}-progress;\n"));
        let id = &plugin.manifest.id;
        let component = format!("Plugin{index} {{ plugin-title: root.plugin-{index}-title; plugin-text: root.plugin-{index}-text; progress: root.plugin-{index}-progress; foreground: root.foreground; accent: root.accent; reduced-motion: root.reduced-motion; action(value) => {{ root.plugin-action(\"{id}\", value); }} }}\n");
        let slot = match plugin.manifest.slot {
            Slot::SidePanel => "// PLUGIN_SIDE_PANEL", Slot::MainView => "// PLUGIN_MAIN_VIEW",
            Slot::Settings => "// PLUGIN_SETTINGS", Slot::Menu => "// PLUGIN_MENU",
        };
        slots.entry(slot).or_default().push_str(&component);
    }
    let mut source = format!("{imports}{base}").replace("// PLUGIN_PROPERTIES", &properties);
    for (marker, content) in slots { source = source.replace(marker, &content); }
    Ok(source)
}

/// Limita imports a los archivos declarados de los paquetes habilitados.
pub fn sources(plugins: &[Installed]) -> Result<BTreeMap<PathBuf, String>, String> {
    let mut sources = BTreeMap::new();
    for plugin in plugins.iter().filter(|p| p.enabled) {
        for resource in [&plugin.manifest.visual].into_iter().chain(plugin.manifest.resources.iter())
            .filter(|p| p.ends_with(".slint")) {
            let path = contained_file(&plugin.directory, resource)?;
            let text = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            sources.insert(path, text);
        }
    }
    Ok(sources)
}
