//! Lectura de los JSON de workflows de una sesión de Claude Code.
//!
//! Cada ejecución de la herramienta Workflow se guarda como
//! `<claude_home>/projects/<cwd mangled>/<session_id>/workflows/wf_*.json`.
//! [`parse_run`] interpreta un archivo de forma tolerante y
//! [`WorkflowWatcher`] vigila el directorio releyendo solo lo que cambió.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde_json::Value;

/// Subdirectorio de la sesión donde Claude Code guarda los `wf_*.json`.
pub const WORKFLOWS_SUBDIR: &str = "workflows";

/// Máximo de ejecuciones recientes que mantiene el vigilante.
const MAX_RUNS: usize = 5;

/// Prefijo y sufijo de los archivos de ejecución.
const FILE_PREFIX: &str = "wf_";
const FILE_SUFFIX: &str = ".json";

/// Error al leer o interpretar un archivo de workflow.
#[derive(Debug, Clone, PartialEq)]
pub enum WfError {
    /// El contenido está vacío o solo tiene espacios.
    Vacio,
    /// El contenido no es JSON válido (mensaje original de serde_json).
    JsonInvalido(String),
    /// El JSON es válido pero la raíz no es un objeto.
    NoEsObjeto,
    /// No se pudo leer el archivo (mensaje del sistema).
    Io(String),
}

impl fmt::Display for WfError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            WfError::Vacio => write!(f, "el archivo de workflow está vacío"),
            WfError::JsonInvalido(msg) => write!(f, "JSON de workflow inválido: {msg}"),
            WfError::NoEsObjeto => write!(f, "el JSON de workflow no es un objeto"),
            WfError::Io(msg) => write!(f, "no se pudo leer el archivo de workflow: {msg}"),
        }
    }
}

impl std::error::Error for WfError {}

/// Estado de un agente dentro de una ejecución, según el último evento recibido.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct WfAgent {
    /// Índice del agente (empieza en 1 en los archivos de Claude Code).
    pub index: usize,
    /// Etiqueta legible del agente.
    pub label: String,
    /// Índice de su fase (mismo origen que `index` de los eventos de fase), si consta.
    pub phase_index: Option<usize>,
    /// Título de su fase.
    pub phase_title: String,
    /// Identificador del agente.
    pub agent_id: String,
    /// Modelo que usa.
    pub model: String,
    /// Estado crudo (`progress`, `done`, etc.).
    pub state: String,
    /// Nombre de la última herramienta usada.
    pub last_tool: String,
    /// Resumen de la última herramienta usada.
    pub last_summary: String,
    /// Marca de inicio en milisegundos desde epoch.
    pub started_ms: u64,
}

/// Una ejecución de la herramienta Workflow.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct WorkflowRun {
    /// Identificador de la ejecución (`wf_...`).
    pub run_id: String,
    /// Nombre del workflow.
    pub name: String,
    /// Estado crudo (`running`, `completed`, `killed`, etc.).
    pub status: String,
    /// Inicio en milisegundos desde epoch.
    pub started_ms: u64,
    /// Duración total en milisegundos.
    pub duration_ms: u64,
    /// Títulos de las fases, en orden.
    pub phases: Vec<String>,
    /// Agentes ordenados por índice.
    pub agents: Vec<WfAgent>,
    /// Tokens totales consumidos.
    pub total_tokens: u64,
    /// Llamadas a herramientas totales.
    pub total_tool_calls: u64,
    /// Mensaje de error de la ejecución, si lo hay.
    pub error: Option<String>,
}

/// Lee un campo de texto de un objeto JSON; ausente o de otro tipo da cadena vacía.
fn text(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_owned()
}

/// Lee un campo numérico no negativo; ausente, negativo o de otro tipo da 0.
fn number(value: &Value, key: &str) -> u64 {
    let Some(field) = value.get(key) else {
        return 0;
    };
    field
        .as_u64()
        .or_else(|| field.as_f64().filter(|n| *n >= 0.0).map(|n| n as u64))
        .unwrap_or(0)
}

/// Lee un campo como índice; `None` si falta o no es un entero no negativo.
fn index(value: &Value, key: &str) -> Option<usize> {
    value
        .get(key)
        .and_then(Value::as_u64)
        .and_then(|n| usize::try_from(n).ok())
}

/// Devuelve los elementos del arreglo `key`, o una lista vacía si no es arreglo.
fn array<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value
        .get(key)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

/// Títulos de fase: los declarados en `phases` o, si faltan, los eventos `workflow_phase`.
fn parse_phases(root: &Value, events: &[Value]) -> Vec<String> {
    let declared: Vec<String> = array(root, "phases")
        .iter()
        .map(|phase| text(phase, "title"))
        .collect();
    if !declared.is_empty() {
        return declared;
    }
    let by_index: BTreeMap<usize, String> = events
        .iter()
        .filter(|event| text(event, "type") == "workflow_phase")
        .filter_map(|event| Some((index(event, "index")?, text(event, "title"))))
        .collect();
    by_index.into_values().collect()
}

/// Agentes a partir de los eventos `workflow_agent`; el último evento por índice gana.
fn parse_agents(events: &[Value]) -> Vec<WfAgent> {
    let mut by_index: BTreeMap<usize, WfAgent> = BTreeMap::new();
    for event in events {
        if text(event, "type") != "workflow_agent" {
            continue;
        }
        let Some(idx) = index(event, "index") else {
            continue;
        };
        by_index.insert(
            idx,
            WfAgent {
                index: idx,
                label: text(event, "label"),
                phase_index: index(event, "phaseIndex"),
                phase_title: text(event, "phaseTitle"),
                agent_id: text(event, "agentId"),
                model: text(event, "model"),
                state: text(event, "state"),
                last_tool: text(event, "lastToolName"),
                last_summary: text(event, "lastToolSummary"),
                started_ms: number(event, "startedAt"),
            },
        );
    }
    by_index.into_values().collect()
}

/// Interpreta el JSON de una ejecución de workflow de forma tolerante.
///
/// Los campos ausentes o de tipo inesperado toman su valor por defecto. Con varios
/// eventos para el mismo agente gana el último; los agentes salen ordenados por
/// índice. Si falta `phases` se usan los eventos `workflow_phase`.
///
/// # Parámetros
/// - `json`: contenido completo del archivo `wf_*.json`.
///
/// # Retorno
/// La ejecución interpretada.
///
/// # Errores
/// [`WfError::Vacio`] si no hay contenido, [`WfError::JsonInvalido`] si no se puede
/// parsear y [`WfError::NoEsObjeto`] si la raíz no es un objeto.
pub fn parse_run(json: &str) -> Result<WorkflowRun, WfError> {
    if json.trim().is_empty() {
        return Err(WfError::Vacio);
    }
    let root: Value =
        serde_json::from_str(json).map_err(|e| WfError::JsonInvalido(e.to_string()))?;
    if !root.is_object() {
        return Err(WfError::NoEsObjeto);
    }
    let events = array(&root, "workflowProgress");
    let error = Some(text(&root, "error")).filter(|msg| !msg.is_empty());
    Ok(WorkflowRun {
        run_id: text(&root, "runId"),
        name: text(&root, "workflowName"),
        status: text(&root, "status"),
        started_ms: number(&root, "startTime"),
        duration_ms: number(&root, "durationMs"),
        phases: parse_phases(&root, events),
        agents: parse_agents(events),
        total_tokens: number(&root, "totalTokens"),
        total_tool_calls: number(&root, "totalToolCalls"),
        error,
    })
}

/// Calcula el directorio de una sesión de Claude Code.
///
/// El directorio de proyecto se obtiene del `cwd` cambiando `/` y `.` por `-`.
/// Los `wf_*.json` viven en el subdirectorio [`WORKFLOWS_SUBDIR`] de este resultado.
///
/// # Parámetros
/// - `claude_home`: raíz de datos de Claude Code (normalmente `~/.claude`).
/// - `cwd`: directorio de trabajo de la sesión.
/// - `session_id`: identificador de la sesión.
///
/// # Retorno
/// `<claude_home>/projects/<cwd mangled>/<session_id>`.
pub fn session_dir(claude_home: &Path, cwd: &str, session_id: &str) -> PathBuf {
    let mangled: String = cwd
        .chars()
        .map(|c| if c == '/' || c == '.' { '-' } else { c })
        .collect();
    claude_home.join("projects").join(mangled).join(session_id)
}

/// Huella de un archivo para detectar cambios: mtime y tamaño.
type Stamp = (Option<SystemTime>, u64);

/// Último resultado de lectura de un archivo junto con la huella que lo originó.
struct FileState {
    stamp: Stamp,
    outcome: Result<WorkflowRun, WfError>,
}

/// Lee y parsea un archivo de ejecución.
fn read_run(path: &Path) -> Result<WorkflowRun, WfError> {
    let content = fs::read_to_string(path).map_err(|e| WfError::Io(e.to_string()))?;
    parse_run(&content)
}

/// Vigila un directorio de workflows y mantiene las ejecuciones recientes.
pub struct WorkflowWatcher {
    dir: PathBuf,
    files: HashMap<PathBuf, FileState>,
}

impl WorkflowWatcher {
    /// Crea un vigilante sin leer nada todavía.
    ///
    /// # Parámetros
    /// - `dir`: directorio que contiene los `wf_*.json` (puede no existir aún).
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            files: HashMap::new(),
        }
    }

    /// Los `wf_*.json` más recientes por mtime (hasta el tope), con su huella.
    ///
    /// Un directorio inexistente o ilegible equivale a una lista vacía.
    fn recent_files(&self) -> Vec<(PathBuf, Stamp)> {
        let Ok(entries) = fs::read_dir(&self.dir) else {
            return Vec::new();
        };
        let mut found: Vec<(PathBuf, Stamp)> = entries
            .flatten()
            .filter(|entry| {
                let name = entry.file_name();
                let name = name.to_string_lossy();
                name.starts_with(FILE_PREFIX) && name.ends_with(FILE_SUFFIX)
            })
            .filter_map(|entry| {
                let meta = entry.metadata().ok().filter(|m| m.is_file())?;
                Some((entry.path(), (meta.modified().ok(), meta.len())))
            })
            .collect();
        found.sort_by(|a, b| b.1.0.cmp(&a.1.0).then_with(|| b.0.cmp(&a.0)));
        found.truncate(MAX_RUNS);
        found
    }

    /// Sincroniza el estado con el disco.
    ///
    /// Relee solo los archivos nuevos o cuyo mtime/tamaño cambió, olvida los que
    /// desaparecieron (o quedaron fuera del tope) y registra el error de los que no
    /// se pudieron interpretar sin interrumpir el resto.
    ///
    /// # Retorno
    /// `true` si algo cambió desde el sondeo anterior.
    pub fn poll(&mut self) -> bool {
        let current = self.recent_files();
        let before = self.files.len();
        self.files
            .retain(|path, _| current.iter().any(|(p, _)| p == path));
        let mut changed = self.files.len() != before;
        for (path, stamp) in current {
            if self.files.get(&path).is_some_and(|s| s.stamp == stamp) {
                continue;
            }
            let outcome = read_run(&path);
            self.files.insert(path, FileState { stamp, outcome });
            changed = true;
        }
        changed
    }

    /// Ejecuciones válidas conocidas, de la más antigua a la más reciente por inicio.
    pub fn runs(&self) -> Vec<&WorkflowRun> {
        let mut runs: Vec<&WorkflowRun> = self
            .files
            .values()
            .filter_map(|state| state.outcome.as_ref().ok())
            .collect();
        runs.sort_by(|a, b| {
            a.started_ms
                .cmp(&b.started_ms)
                .then_with(|| a.run_id.cmp(&b.run_id))
        });
        runs
    }

    /// Archivos que no se pudieron leer o interpretar, con su último error.
    #[cfg(test)]
    pub fn errors(&self) -> Vec<(&Path, &WfError)> {
        self.files
            .iter()
            .filter_map(|(path, state)| Some((path.as_path(), state.outcome.as_ref().err()?)))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    const KILLED: &str = include_str!("../tests/fixtures/wf_ejemplo_killed.json");
    const COMPLETED: &str = include_str!("../tests/fixtures/wf_ejemplo_completed.json");

    /// Directorio temporal único que se borra al salir de ámbito.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new() -> Self {
            static COUNTER: AtomicU32 = AtomicU32::new(0);
            let n = COUNTER.fetch_add(1, Ordering::Relaxed);
            let nanos = SystemTime::now()
                .duration_since(SystemTime::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let dir =
                std::env::temp_dir().join(format!("atc_wf_{}_{nanos}_{n}", std::process::id()));
            fs::create_dir_all(&dir).expect("crear directorio temporal");
            Self(dir)
        }

        fn write(&self, name: &str, content: &str) {
            fs::write(self.0.join(name), content).expect("escribir archivo");
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn parsea_fixture_killed() {
        let run = parse_run(KILLED).expect("fixture válido");
        assert_eq!(run.run_id, "wf_ejemplo_killed");
        assert_eq!(run.name, "flujo-ejemplo");
        assert_eq!(run.status, "killed");
        assert_eq!(run.started_ms, 1_767_261_600_000);
        assert_eq!(run.duration_ms, 120_000);
        assert_eq!(run.phases, ["Construcción", "Revisión", "Corrección"]);
        assert_eq!(run.total_tokens, 3000);
        assert_eq!(run.total_tool_calls, 12);
        assert_eq!(run.error.as_deref(), Some("Error: Workflow aborted"));
        assert_eq!(run.agents.len(), 2);
        let a = &run.agents[0];
        assert_eq!(a.label, "agente-1");
        assert_eq!(a.state, "progress");
        assert_eq!(a.phase_index, Some(1));
        assert_eq!(a.phase_title, "Construcción");
        assert_eq!(a.last_tool, "Bash");
        assert_eq!(a.last_summary, "ejecuta pruebas");
        assert_eq!(a.started_ms, 1_767_261_600_100);
    }

    #[test]
    fn parsea_fixture_completed_con_fase_por_agente() {
        let run = parse_run(COMPLETED).expect("fixture válido");
        assert_eq!(run.status, "completed");
        assert_eq!(run.error, None);
        assert_eq!(run.total_tokens, 15_000);
        let fases: Vec<(&str, Option<usize>, &str)> = run
            .agents
            .iter()
            .map(|a| (a.label.as_str(), a.phase_index, a.phase_title.as_str()))
            .collect();
        assert_eq!(
            fases,
            [
                ("agente-1", Some(1), "Diseño"),
                ("agente-2", Some(1), "Diseño"),
                ("agente-3", Some(2), "Síntesis"),
            ]
        );
        assert!(run.agents.iter().all(|a| a.state == "done"));
        assert_eq!(run.agents[2].last_summary, "");
    }

    #[test]
    fn json_vacio_roto_o_no_objeto_da_error() {
        assert_eq!(parse_run(""), Err(WfError::Vacio));
        assert_eq!(parse_run("  \n"), Err(WfError::Vacio));
        assert!(matches!(
            parse_run("{\"runId\":"),
            Err(WfError::JsonInvalido(_))
        ));
        assert_eq!(parse_run("[1,2]"), Err(WfError::NoEsObjeto));
        assert_eq!(parse_run("null"), Err(WfError::NoEsObjeto));
    }

    #[test]
    fn objeto_vacio_usa_valores_por_defecto() {
        let run = parse_run("{}").expect("objeto vacío válido");
        assert_eq!(run, WorkflowRun::default());
    }

    #[test]
    fn campos_con_tipos_raros_toman_defecto() {
        let json = r#"{
            "runId": 5, "workflowName": null, "status": ["x"],
            "startTime": "ayer", "durationMs": -3, "totalTokens": 12.7,
            "totalToolCalls": {}, "error": "",
            "phases": [{"title": 1}, "suelta", {"title": "Real"}],
            "workflowProgress": [
                1, null, {"type": "workflow_agent"},
                {"type": "workflow_agent", "index": "dos"},
                {"type": "workflow_agent", "index": 1, "label": 9, "phaseIndex": -1,
                 "startedAt": "x", "state": {"a": 1}}
            ]
        }"#;
        let run = parse_run(json).expect("tolerante");
        assert_eq!(run.run_id, "");
        assert_eq!(run.started_ms, 0);
        assert_eq!(run.duration_ms, 0);
        assert_eq!(run.total_tokens, 12);
        assert_eq!(run.total_tool_calls, 0);
        assert_eq!(run.error, None);
        assert_eq!(run.phases, ["", "", "Real"]);
        assert_eq!(run.agents.len(), 1);
        let a = &run.agents[0];
        assert_eq!((a.index, a.label.as_str(), a.state.as_str()), (1, "", ""));
        assert_eq!((a.phase_index, a.started_ms), (None, 0));
    }

    #[test]
    fn ultimo_evento_gana_y_agentes_salen_ordenados() {
        let json = r#"{"workflowProgress": [
            {"type": "workflow_agent", "index": 2, "label": "b", "state": "progress"},
            {"type": "workflow_agent", "index": 1, "label": "a", "state": "progress"},
            {"type": "workflow_agent", "index": 2, "label": "b", "state": "done"}
        ]}"#;
        let run = parse_run(json).expect("válido");
        let estados: Vec<(usize, &str)> = run
            .agents
            .iter()
            .map(|a| (a.index, a.state.as_str()))
            .collect();
        assert_eq!(estados, [(1, "progress"), (2, "done")]);
    }

    #[test]
    fn sin_phases_usa_eventos_de_fase() {
        let json = r#"{"workflowProgress": [
            {"type": "workflow_phase", "index": 2, "title": "Segunda"},
            {"type": "workflow_phase", "index": 1, "title": "Primera"}
        ]}"#;
        let run = parse_run(json).expect("válido");
        assert_eq!(run.phases, ["Primera", "Segunda"]);
    }

    #[test]
    fn session_dir_aplica_mangling() {
        let dir = session_dir(Path::new("/h/.claude"), "/home/u/.config/app", "sid");
        assert_eq!(
            dir,
            PathBuf::from("/h/.claude/projects/-home-u--config-app/sid")
        );
    }

    #[test]
    fn watcher_directorio_inexistente_esta_vacio() {
        let tmp = TempDir::new();
        let mut watcher = WorkflowWatcher::new(tmp.0.join("no-existe"));
        assert!(!watcher.poll());
        assert!(watcher.runs().is_empty());
    }

    #[test]
    fn watcher_detecta_nuevo_cambio_y_borrado() {
        let tmp = TempDir::new();
        let mut watcher = WorkflowWatcher::new(tmp.0.clone());
        assert!(!watcher.poll());

        tmp.write("wf_ejemplo_completed.json", COMPLETED);
        tmp.write("otro.json", KILLED);
        assert!(watcher.poll());
        assert_eq!(watcher.runs().len(), 1);
        assert!(!watcher.poll(), "sin cambios no debe reportar");

        tmp.write("wf_ejemplo_killed.json", KILLED);
        assert!(watcher.poll());
        let ids: Vec<&str> = watcher.runs().iter().map(|r| r.run_id.as_str()).collect();
        assert_eq!(ids, ["wf_ejemplo_killed", "wf_ejemplo_completed"]);

        let modificado = KILLED.replace("\"killed\"", "\"completed\" ");
        tmp.write("wf_ejemplo_killed.json", &modificado);
        assert!(watcher.poll());
        assert_eq!(watcher.runs()[0].status, "completed");

        fs::remove_file(tmp.0.join("wf_ejemplo_killed.json")).expect("borrar");
        assert!(watcher.poll());
        assert_eq!(watcher.runs().len(), 1);
    }

    #[test]
    fn watcher_ignora_invalidos_y_guarda_error() {
        let tmp = TempDir::new();
        tmp.write("wf_ok.json", COMPLETED);
        tmp.write("wf_roto.json", "{\"runId\":");
        tmp.write("wf_vacio.json", "");
        let mut watcher = WorkflowWatcher::new(tmp.0.clone());
        assert!(watcher.poll());
        assert_eq!(watcher.runs().len(), 1);
        assert_eq!(watcher.errors().len(), 2);

        tmp.write("wf_roto.json", KILLED);
        assert!(watcher.poll());
        assert_eq!(watcher.runs().len(), 2);
        assert_eq!(watcher.errors().len(), 1);
    }

    #[test]
    fn watcher_limita_a_cinco_runs() {
        let tmp = TempDir::new();
        for n in 0..8 {
            let json = COMPLETED.replace("1767265200000", &format!("{}", 1_767_265_200_000u64 + n));
            tmp.write(&format!("wf_{n}.json"), &json);
        }
        let mut watcher = WorkflowWatcher::new(tmp.0.clone());
        watcher.poll();
        assert_eq!(watcher.runs().len(), MAX_RUNS);
    }

    #[test]
    fn errores_se_muestran_en_espanol() {
        assert!(WfError::Vacio.to_string().contains("vacío"));
        assert!(WfError::NoEsObjeto.to_string().contains("objeto"));
        assert!(
            WfError::JsonInvalido("x".into())
                .to_string()
                .contains("inválido")
        );
        assert!(WfError::Io("x".into()).to_string().contains("leer"));
    }
}
