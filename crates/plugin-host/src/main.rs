//! Proceso auxiliar sin WASI: solo importa almacenamiento privado y acciones mediadas.
use agent_team_plugin_api::{Capability, Manifest, View, contained_file, safe_id};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::{BTreeMap, BTreeSet}, fs, io::{BufRead, Read, Write}, os::unix::fs::{OpenOptionsExt, PermissionsExt}, path::{Path, PathBuf}};
use wasmtime::{Config, Engine, Store, StoreLimits, StoreLimitsBuilder};
use wasmtime::component::{Component, Linker};

wasmtime::component::bindgen!({
    path: "../plugin-api/wit",
    world: "plugin",
    imports: { default: trappable },
});

struct Host {
    limits: StoreLimits,
    grants: BTreeSet<Capability>,
    storage: BTreeMap<String, String>,
    actions: Vec<Value>,
    max_storage: usize,
    max_message: usize,
    storage_changed: bool,
}

impl agent_team::plugin::host::Host for Host {
    fn read_storage(&mut self, key: String) -> wasmtime::Result<Result<Option<String>, String>> {
        Ok(if !self.grants.contains(&Capability::Storage) {
            Err("capacidad storage no concedida".into())
        } else if !safe_id(&key) { Err("clave inválida".into()) }
        else { Ok(self.storage.get(&key).cloned()) })
    }

    fn write_storage(&mut self, key: String, value: String) -> wasmtime::Result<Result<(), String>> {
        if !self.grants.contains(&Capability::Storage) { return Ok(Err("capacidad storage no concedida".into())); }
        if !safe_id(&key) || value.len() > self.max_message { return Ok(Err("clave o valor fuera de límites".into())); }
        let current: usize = self.storage.iter().map(|(k, v)| k.len() + v.len()).sum();
        let previous = self.storage.get(&key).map_or(0, |v| key.len() + v.len());
        if current - previous + key.len() + value.len() > self.max_storage {
            return Ok(Err("cuota de almacenamiento agotada".into()));
        }
        self.storage.insert(key, value);
        self.storage_changed = true;
        Ok(Ok(()))
    }

    fn request_action(&mut self, action: String) -> wasmtime::Result<Result<(), String>> {
        Ok(self.action(&action))
    }
}

impl Host {
    /// Solo permite proponer mensajes; permisos, procesos y configuración no son acciones de plugins.
    fn action(&mut self, text: &str) -> Result<(), String> {
        if !self.grants.contains(&Capability::SendMessage) { return Err("capacidad send_message no concedida".into()); }
        if text.len() > self.max_message || self.actions.len() >= 8 { return Err("acciones fuera de límites".into()); }
        let value: Value = serde_json::from_str(text).map_err(|e| e.to_string())?;
        let fields = value.as_object().ok_or("acción inválida")?;
        if fields.len() != 2 || value["type"] != "send_message"
            || value["text"].as_str().is_none_or(|s| s.trim().is_empty() || s.contains('\0')) {
            return Err("solo se admite {type: send_message, text: ...}".into());
        }
        let bytes: usize = self.actions.iter().map(|v| v.to_string().len()).sum();
        if bytes + text.len() > self.max_message { return Err("acciones superan el límite del mensaje".into()); }
        self.actions.push(value);
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Input { method: String, #[serde(default)] payload: Value }

/// Cada instancia atiende un plugin. Cualquier trap termina el proceso sin reintento.
fn run() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let directory = PathBuf::from(args.next().ok_or("falta directorio del plugin")?);
    let storage_path = PathBuf::from(args.next().ok_or("falta directorio de almacenamiento privado")?);
    let manifest = Manifest::load(&directory)?;
    let mut grants = BTreeSet::new();
    for grant in args {
        let capability: Capability = serde_json::from_value(json!(grant))?;
        if !manifest.capabilities.contains(&capability) { return Err("capacidad no declarada".into()); }
        grants.insert(capability);
    }
    fs::create_dir_all(&storage_path)?;
    fs::set_permissions(&storage_path, fs::Permissions::from_mode(0o700))?;
    let path = storage_path.join(format!("{}.json", manifest.id));
    let storage = load_storage(&path, manifest.limits.storage_bytes)?;
    let mut config = Config::new();
    config.consume_fuel(true).epoch_interruption(true).wasm_component_model(true);
    let engine = Engine::new(&config)?;
    let clock = engine.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(10));
        clock.increment_epoch();
    });
    let component = Component::from_file(&engine, contained_file(&directory, &manifest.wasm)?)?;
    let host = Host {
        limits: StoreLimitsBuilder::new().memory_size(manifest.limits.memory_mib * 1024 * 1024)
            .memories(1).tables(4).instances(8).trap_on_grow_failure(true).build(),
        grants, storage, actions: vec![], max_storage: manifest.limits.storage_bytes, max_message: manifest.limits.message_bytes,
        storage_changed: false,
    };
    let mut store = Store::new(&engine, host);
    store.limiter(|host| &mut host.limits);
    store.set_fuel(5_000_000)?;
    store.set_epoch_deadline(manifest.limits.callback_ms.div_ceil(10));
    let mut linker = Linker::<Host>::new(&engine);
    Plugin::add_to_linker::<_, wasmtime::component::HasSelf<_>>(&mut linker, |host| host)?;
    let plugin = Plugin::instantiate(&mut store, &component, &linker)?;
    let stdin = std::io::stdin();
    let mut reader = stdin.lock();
    loop {
        let mut frame = Vec::new();
        let read = reader.by_ref().take(manifest.limits.message_bytes as u64 + 1).read_until(b'\n', &mut frame)?;
        if read == 0 { return Ok(()); }
        if frame.len() > manifest.limits.message_bytes || frame.last() != Some(&b'\n') {
            return Err("mensaje de plugin fuera de límites o incompleto".into());
        }
        let input: Input = serde_json::from_slice(&frame)?;
        store.set_fuel(5_000_000)?;
        store.set_epoch_deadline(manifest.limits.callback_ms.div_ceil(10));
        let payload = input.payload.to_string();
        let result = match input.method.as_str() {
            "initialize" => plugin.call_initialize(&mut store)?,
            "event" => {
                if input.payload["type"] != "tick" && !store.data().grants.contains(&Capability::ReadSession) {
                    return Err("read_session no concedido".into());
                }
                plugin.call_on_event(&mut store, &payload)?
            }
            "action" => plugin.call_on_action(&mut store, &payload)?,
            _ => return Err("método de plugin desconocido".into()),
        };
        let view = View::decode(&result.map_err(|e| format!("plugin: {e}"))?, manifest.limits.message_bytes)?;
        if store.data().storage_changed {
            save_storage(&path, &store.data().storage)?;
            store.data_mut().storage_changed = false;
        }
        let actions = std::mem::take(&mut store.data_mut().actions);
        let response = serde_json::to_vec(&json!({"view":view,"actions":actions}))?;
        if response.len() + 1 > manifest.limits.message_bytes { return Err("respuesta de plugin demasiado grande".into()); }
        let mut stdout = std::io::stdout().lock();
        stdout.write_all(&response)?;
        stdout.write_all(b"\n")?;
        stdout.flush()?;
    }
}

fn load_storage(path: &Path, quota: usize) -> Result<BTreeMap<String, String>, Box<dyn std::error::Error>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() || !metadata.is_file() => Err("almacén privado inválido".into()),
        Ok(metadata) if metadata.len() > (quota * 6 + 1024) as u64 => Err("almacén supera cuota".into()),
        Ok(_) => {
            let storage: BTreeMap<String, String> = serde_json::from_slice(&fs::read(path)?)?;
            if storage.keys().any(|key| !safe_id(key)) || storage.iter().map(|(key, value)| key.len() + value.len()).sum::<usize>() > quota {
                return Err("almacén privado fuera de cuota o con claves inválidas".into());
            }
            Ok(storage)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(BTreeMap::new()),
        Err(e) => Err(e.into()),
    }
}

fn save_storage(path: &Path, storage: &BTreeMap<String, String>) -> Result<(), Box<dyn std::error::Error>> {
    let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
    let mut file = fs::OpenOptions::new().create_new(true).write(true).mode(0o600).open(&temporary)?;
    let result = (|| -> Result<(), Box<dyn std::error::Error>> {
        serde_json::to_writer(&mut file, storage)?;
        file.sync_all()?;
        fs::rename(&temporary, path)?;
        fs::File::open(path.parent().ok_or("almacén sin directorio")?)?.sync_all()?;
        Ok(())
    })();
    if result.is_err() { let _ = fs::remove_file(&temporary); }
    result
}

fn main() {
    if let Err(error) = run() {
        // Un único error explícito permite al padre deshabilitar la instancia.
        println!("{}", json!({"disabled":true,"error":error.to_string()}));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn permissions_cannot_be_resolved_by_plugins() {
        let mut host = Host {
            limits: StoreLimitsBuilder::new().build(), grants: BTreeSet::new(), storage: BTreeMap::new(),
            actions: vec![], max_storage: 1024, max_message: 1024,
            storage_changed: false,
        };
        assert!(host.action(r#"{"type":"send_message","text":"hola"}"#).is_err());
        host.grants.insert(Capability::SendMessage);
        assert!(host.action(r#"{"type":"resolve","text":"allow"}"#).is_err());
        assert!(host.action(r#"{"type":"send_message","text":"hola","session":"ajena"}"#).is_err());
        host.action(r#"{"type":"send_message","text":"hola"}"#).unwrap();
        assert_eq!(host.actions.len(), 1);
    }

    #[test]
    fn storage_checks_capabilities_quota_keys_and_revocation() {
        use agent_team::plugin::host::Host as _;
        let mut host = Host {
            limits: StoreLimitsBuilder::new().build(), grants: BTreeSet::new(), storage: BTreeMap::new(),
            actions: vec![], max_storage: 8, max_message: 1024, storage_changed: false,
        };
        assert!(host.write_storage("key".into(), "value".into()).unwrap().is_err());
        host.grants.insert(Capability::Storage);
        assert!(host.write_storage("../key".into(), "x".into()).unwrap().is_err());
        host.write_storage("key".into(), "value".into()).unwrap().unwrap();
        assert!(host.write_storage("more".into(), "x".into()).unwrap().is_err());
        host.write_storage("key".into(), "v".into()).unwrap().unwrap();
        host.write_storage("next".into(), "".into()).unwrap().unwrap();
        assert_eq!(host.read_storage("key".into()).unwrap().unwrap(), Some("v".into()));
        host.grants.clear();
        assert!(host.read_storage("key".into()).unwrap().is_err());
        assert!(host.write_storage("key".into(), "x".into()).unwrap().is_err());
    }

    #[test]
    fn infinite_guest_exhausts_fuel() {
        let mut config = Config::new();
        config.consume_fuel(true);
        let engine = Engine::new(&config).unwrap();
        let module = wasmtime::Module::new(&engine, r#"(module (func (export "spin") (loop $forever br $forever)))"#).unwrap();
        let mut store = Store::new(&engine, ());
        store.set_fuel(1000).unwrap();
        let instance = wasmtime::Instance::new(&mut store, &module, &[]).unwrap();
        let spin = instance.get_typed_func::<(), ()>(&mut store, "spin").unwrap();
        assert!(spin.call(&mut store, ()).is_err());
    }

    #[test]
    fn memory_growth_above_quota_traps() {
        let engine = Engine::default();
        let module = wasmtime::Module::new(&engine, r#"(module
            (memory 1)
            (func (export "grow") (result i32) i32.const 1024 memory.grow)
        )"#).unwrap();
        let mut store = Store::new(&engine, StoreLimitsBuilder::new().memory_size(64 * 1024).trap_on_grow_failure(true).build());
        store.limiter(|limits| limits);
        let instance = wasmtime::Instance::new(&mut store, &module, &[]).unwrap();
        let grow = instance.get_typed_func::<(), i32>(&mut store, "grow").unwrap();
        assert!(grow.call(&mut store, ()).is_err());
    }
}
