//! Configuración en TOML: cómo se lanza claude, colores, layout y módulos.

use std::collections::BTreeMap;
use std::path::PathBuf;

use ratatui::style::Color;
use serde::{Deserialize, Serialize};

/// Ventana de contexto con la que arranca una sesión hasta que Claude informa la real.
pub use agent_team_core::DEFAULT_CONTEXT_WINDOW;

/// Cajas del panel lateral que existen, en su orden por defecto.
pub const MODULES: [&str; 14] = ["header", "plan", "team", "worktrees", "diff", "code", "origin", "asked", "said", "flows", "swarm", "activity", "recap", "log"];
/// Cajas del ejemplo antiguo, que fijaba la disposición en todos los temas.
const LEGACY_MODULES: [&str; 13] = ["header", "plan", "team", "diff", "code", "origin", "asked", "said", "flows", "swarm", "activity", "recap", "log"];

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct ClaudeCfg {
    pub bin: String,
    pub model: String,
    pub permission_mode: String,
    /// Modos por los que rota el atajo `keys.perm_mode`, en orden.
    pub mode_cycle: Vec<String>,
    /// Modelos por los que rota el atajo `keys.model`, en orden.
    pub model_cycle: Vec<String>,
    /// Modo al que pasa la sesión al aprobar un plan con `y`/Enter.
    pub plan_approve_mode: String,
    pub extra_args: Vec<String>,
    /// Plugins/mods que cargan los `claude` hijos (rutas). Vacío = ninguno; así no corre el panel v1.0.
    pub plugin_dirs: Vec<String>,
    /// Pide a Claude que publique su plan por fases en un bloque ```plan``` para la caja PLAN.
    pub plan_prompt: bool,
    /// Texto que envía el botón "ship it".
    pub ship_text: String,
    /// Máximo de sesiones abiertas a la vez.
    pub max_sessions: usize,
    /// Ventana de contexto inicial si aún no se ha visto ninguna real.
    pub context_window: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct ThemeCfg {
    /// Tema de toda la app: v1.0, nordico, ambar, papel, synthwave o contraste.
    pub preset: String,
    /// Colores básicos; vacío = el del tema.
    pub accent: String,
    pub dim: String,
    pub warn: String,
    pub error: String,
    pub info: String,
    pub magenta: String,
    /// Bordes de las cajas; vacío = `dim`.
    pub border: String,
    /// Borde del panel que recibe teclado y rueda; vacío = `accent`.
    pub focus: String,
    /// Texto secundario legible (rutas, cuerpo del log); vacío = `dim` aclarado.
    pub muted: String,
    /// Fondo de los bloques de código; vacío = `accent` casi negro.
    pub code_bg: String,
    /// Fondo de las líneas añadidas en un diff; vacío = `accent` oscurecido.
    pub add_bg: String,
    /// Fondo de las líneas quitadas en un diff; vacío = `error` oscurecido.
    pub del_bg: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct LayoutCfg {
    /// Ancho del panel lateral en % de la pantalla (10-70); 0 = el del tema.
    pub side_width_pct: u16,
    /// Módulos del panel lateral, de arriba abajo; vacío = los del tema.
    pub modules: Vec<String>,
    /// Lado del panel del agente (info y respuestas): right o left; no depende del tema.
    pub side: String,
    /// Barra de pestañas: auto, top o bottom.
    pub tabs: String,
    /// Contorno de cajas y chat: auto, box, rule o bare.
    pub frames: String,
    /// Árbol lateral de proyectos y sesiones: auto (si hay varias sesiones y cabe), show o hide.
    pub tree: String,
    /// Ancho del árbol lateral en columnas.
    pub tree_width: u16,
}

/// Cuándo se muestra el árbol lateral de proyectos y sesiones.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TreeMode {
    /// Visible con dos o más sesiones si la pantalla es lo bastante ancha.
    Auto,
    Show,
    Hide,
}

/// Ancho del árbol lateral por defecto, en columnas.
pub const DEFAULT_TREE_WIDTH: u16 = 28;
/// Límites del ancho del árbol lateral.
pub const TREE_WIDTH_MIN: u16 = 18;
pub const TREE_WIDTH_MAX: u16 = 50;

/// Disposición efectiva: lo escrito en `[layout]` y, donde está en `auto`/vacío, lo del tema.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Layout<'a> {
    pub side: crate::theme::Side,
    pub tabs: crate::theme::Edge,
    pub side_pct: u16,
    pub modules: Vec<&'a str>,
    pub panel_frame: crate::theme::Outline,
    pub pane_frame: crate::theme::Outline,
    pub tree: TreeMode,
    pub tree_width: u16,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct UiCfg {
    /// Milisegundos entre cuadros mientras Claude trabaja.
    pub busy_tick_ms: u64,
    pub motion: bool,
    /// Porcentaje de contexto desde el que la barra pasa a ámbar.
    pub context_warn_pct: f64,
    /// Porcentaje de contexto desde el que la barra pasa a rojo.
    pub context_hot_pct: f64,
    /// Modo inicial del chat: auto (el del tema), zen, marcos u original.
    pub chat_mode: String,
    /// Cabecera compacta (sin robot): `auto` con poca altura, `on` siempre, `off` nunca.
    pub compact: String,
    /// Aviso cuando una pestaña de fondo termina o pide permiso: `bell` (campana de la terminal), `osc9` (notificación) u `off`.
    pub notify: String,
    /// Segundos entre lecturas de los worktrees del proyecto activo; 0 desactiva la vigilancia.
    pub worktrees_secs: u64,
}

/// Atajos de teclado; los valores por defecto evitan los de Zellij.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct KeysCfg {
    pub new_session: String,
    pub close_tab: String,
    pub next_tab: String,
    pub prev_tab: String,
    /// Salta a la primera sesión del proyecto siguiente / anterior.
    pub next_project: String,
    pub prev_project: String,
    /// Muestra u oculta el árbol lateral de proyectos y lo guarda.
    pub toggle_tree: String,
    pub chat_mode: String,
    /// Pasa al siguiente tema y lo guarda.
    pub theme: String,
    pub quit: String,
    pub interrupt: String,
    pub perm_allow: String,
    pub perm_deny: String,
    /// Pasa al siguiente modo de permisos de `claude.mode_cycle`.
    pub perm_mode: String,
    /// Relanza `claude` en una pestaña cuyo proceso terminó (retoma la conversación).
    pub restart: String,
    /// Pasa al siguiente modelo de `claude.model_cycle`.
    pub model: String,
    /// Abre los planes guardados (`~/.claude/plans` y `~/.cursor/plans`).
    pub plans: String,
    /// Abre la documentación del proyecto de la pestaña activa (`README.md` + `docs/`).
    pub docs: String,
    /// Abre el historial de todas las rondas del swarm de la sesión.
    pub swarm: String,
    /// Abre el detalle de los worktrees del proyecto activo.
    pub worktrees: String,
    /// Adjunta la imagen del portapapeles (captura o archivo copiado).
    pub paste_image: String,
    /// Copia la última respuesta al portapapeles.
    pub copy_last: String,
    /// Abre y cierra la búsqueda en el chat.
    pub search: String,
    /// Suelta el ratón para seleccionar y copiar texto con la terminal (y lo recupera).
    pub select_mode: String,
    pub chat_up: String,
    pub chat_down: String,
    pub panel_up: String,
    pub panel_down: String,
    /// Abre el panel CONFIG con todas las opciones.
    pub settings: String,
    /// Lista de equipos multi-proyecto.
    pub team_menu: String,
    pub missions: String,
    /// Envía el mensaje a todas las pestañas del equipo activo.
    pub team_send: String,
    /// Modificador que, junto a un dígito 1-9, salta a esa pestaña.
    pub goto_tab_modifier: String,
    /// Renombra la pestaña activa.
    pub rename_session: String,
}

impl Default for KeysCfg {
    fn default() -> Self {
        let s = |v: &str| v.to_string();
        KeysCfg {
            new_session: s("f2"),
            close_tab: s("ctrl+w"),
            next_tab: s("f6"),
            prev_tab: s("f5"),
            next_project: s("shift+f6"),
            prev_project: s("shift+f5"),
            toggle_tree: s("alt+p"),
            chat_mode: s("f3"),
            theme: s("alt+t"),
            quit: s("f10"),
            interrupt: s("ctrl+c"),
            perm_allow: s("alt+y"),
            perm_deny: s("alt+d"),
            perm_mode: s("shift+tab"),
            restart: s("f4"),
            model: s("f7"),
            plans: s("f8"),
            docs: s("f1"),
            swarm: s("f12"),
            worktrees: s("alt+w"),
            paste_image: s("alt+v"),
            copy_last: s("alt+c"),
            search: s("ctrl+f"),
            select_mode: s("f9"),
            chat_up: s("pageup"),
            chat_down: s("pagedown"),
            panel_up: s("alt+pageup"),
            panel_down: s("alt+pagedown"),
            settings: s("alt+s"),
            team_menu: s("shift+f2"),
            missions: s("alt+m"),
            team_send: s("ctrl+shift+enter"),
            goto_tab_modifier: s("alt"),
            rename_session: s("ctrl+r"),
        }
    }
}

fn default_max_delegate() -> u32 {
    5
}

/// Límites de coordinación entre pestañas (`[teams]`).
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct TeamsCfg {
    /// Máximo de `send_to_session` por `mission_id` en una misión de equipo.
    #[serde(default = "default_max_delegate")]
    pub max_delegate_per_turn: u32,
    pub max_concurrent_tasks: usize,
    pub max_plan_rounds: usize,
    /// Columnas por debajo de las cuales la vista de misiones apila carriles y panel (Tab alterna).
    pub narrow_cols: u16,
}

impl Default for TeamsCfg {
    fn default() -> Self {
        TeamsCfg { max_delegate_per_turn: default_max_delegate(), max_concurrent_tasks: 4, max_plan_rounds: 5, narrow_cols: 100 }
    }
}

/// Cómo se lanza otro agente principal (Codex o Cursor Agent). Un campo vacío toma el valor por defecto de ese agente.
pub use agent_team_core::agent::AgentCfg;

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Config {
    pub sessions: SessionsCfg,
    pub claude: ClaudeCfg,
    /// `[codex]` tal como se escribió; usar `Config::codex()`.
    codex: AgentCfg,
    /// `[cursor]` tal como se escribió; usar `Config::cursor()`.
    cursor: AgentCfg,
    pub theme: ThemeCfg,
    pub layout: LayoutCfg,
    pub ui: UiCfg,
    pub keys: KeysCfg,
    pub teams: TeamsCfg,
    pub sync: SyncCfg,
    pub obsidian: ObsidianCfg,
    /// Avisos de la carga (valores que se corrigieron o ignoraron); no se guardan.
    #[serde(skip)]
    pub warnings: Vec<String>,
}

/// Comportamiento común de las pestañas normales; Misiones usa su propio coordinador.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct SessionsCfg {
    pub orchestrator: bool,
    /// Segundos sin señales de un agente `Busy` tras los que el servicio avisa «sin respuesta»; 0 lo desactiva.
    /// Solo informa: nunca mata la sesión (una herramienta larga es legítima).
    pub silent_after_secs: u64,
    /// Minutos de inactividad total tras los que el servicio duerme una sesión (termina el proceso del agente y
    /// la reanuda al escribirle); 0 lo desactiva.
    pub hibernate_after_mins: u64,
    /// Segundos entre el aviso de relevo automático y el traspaso, para poder cancelarlo; 0 = sin gracia.
    pub relay_grace_secs: u64,
    /// Archivo con el texto que pide el traspaso al relevar una sesión; vacío = la plantilla incluida.
    pub relay_template: String,
    /// Al terminar un relevo, la sesión vieja se duerme (reversible) en vez de quedar viva e inactiva.
    pub relay_close_old: bool,
    /// Segundos máximos para que el agente redacte el traspaso.
    pub relay_handoff_timeout_secs: u64,
    /// Segundos máximos para que la sesión nueva quede lista para recibir el traspaso.
    pub relay_boot_timeout_secs: u64,
    /// Segundos máximos reintentando pedir el traspaso a un agente que aún no acepta mensajes.
    pub relay_send_retry_secs: u64,
}

/// Carpeta de la vault que gestiona la skill `obsidian-docs`, por defecto.
pub const DEFAULT_OBSIDIAN_FOLDER: &str = "Agent Team";
/// Vault de Obsidian donde la skill `obsidian-docs` documenta los sistemas y la operación.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct ObsidianCfg {
    /// Ruta absoluta de la vault; vacío = sin vault configurada.
    pub vault: String,
    /// Subcarpeta de la vault donde se escribe; el resto de la vault no se toca.
    pub carpeta: String,
}
impl Default for ObsidianCfg {
    fn default() -> Self {
        Self { vault: String::new(), carpeta: DEFAULT_OBSIDIAN_FOLDER.into() }
    }
}
/// Gracia del relevo automático antes de pedir el traspaso, por defecto.
pub const DEFAULT_RELAY_GRACE_SECS: u64 = 10;

/// Tiempo por defecto para que el agente redacte el traspaso.
pub const DEFAULT_RELAY_HANDOFF_TIMEOUT_SECS: u64 = 600;

/// Tiempo por defecto para que la sesión nueva quede lista para recibir el traspaso.
pub const DEFAULT_RELAY_BOOT_TIMEOUT_SECS: u64 = 30;

/// Tiempo por defecto reintentando pedir el traspaso a un agente que aún no acepta mensajes.
pub const DEFAULT_RELAY_SEND_RETRY_SECS: u64 = 30;

/// Silencio tras el que se avisa de un agente que no da señales, por defecto (holgado: hay herramientas largas).
pub const DEFAULT_SILENT_AFTER_SECS: u64 = 300;

/// Minutos ociosa tras los que una sesión se duerme, por defecto.
pub const DEFAULT_HIBERNATE_AFTER_MINS: u64 = 20;

impl Default for SessionsCfg {
    fn default() -> Self {
        Self {
            orchestrator: true,
            silent_after_secs: DEFAULT_SILENT_AFTER_SECS,
            hibernate_after_mins: DEFAULT_HIBERNATE_AFTER_MINS,
            relay_grace_secs: DEFAULT_RELAY_GRACE_SECS,
            relay_template: String::new(),
            relay_close_old: true,
            relay_handoff_timeout_secs: DEFAULT_RELAY_HANDOFF_TIMEOUT_SECS,
            relay_boot_timeout_secs: DEFAULT_RELAY_BOOT_TIMEOUT_SECS,
            relay_send_retry_secs: DEFAULT_RELAY_SEND_RETRY_SECS,
        }
    }
}

/// Opciones de la línea de comandos que mandan sobre el archivo durante esta ejecución.
#[derive(Debug, Clone, Default)]
pub struct CliOverrides {
    pub model: Option<String>,
    pub no_motion: bool,
}

impl CliOverrides {
    /// Aplica los overrides sobre una configuración recién leída.
    pub fn apply(&self, cfg: &mut Config) {
        if self.no_motion {
            cfg.ui.motion = false;
        }
        if let Some(model) = &self.model {
            cfg.claude.model = model.clone();
        }
    }

    /// Flag que fuerza la opción `section.key`, si alguno lo hace.
    pub fn forcing(&self, section: &str, key: &str) -> Option<&'static str> {
        match (section, key) {
            ("claude", "model") if self.model.is_some() => Some("--model"),
            ("ui", "motion") if self.no_motion => Some("--no-motion"),
            _ => None,
        }
    }
}

/// Modos en los que se puede aprobar un plan, del más seguro al más permisivo.
pub const APPROVE_MODES: &[&str] = &["default", "acceptEdits", "auto"];

/// Si `mode` está entre los modos disponibles (`mode_cycle`).
pub fn mode_allowed(cycle: &[String], mode: &str) -> bool {
    cycle.iter().any(|m| m == mode)
}

/// Si se ofrece pasar a `mode` (p. ej. al aprobar un plan): solo si está disponible; lista vacía = todos.
pub fn mode_offered(cycle: &[String], mode: &str) -> bool {
    cycle.is_empty() || mode_allowed(cycle, mode)
}

/// Modo con que arranca una sesión: `wanted` si está disponible, si no el primero disponible.
///
/// @param wanted modo configurado (`permission_mode`).
/// @param cycle modos disponibles; vacío = cualquier modo vale.
pub fn start_mode(wanted: &str, cycle: &[String]) -> String {
    if mode_offered(cycle, wanted) { wanted.to_string() } else { cycle[0].clone() }
}

/// Lee `sync.on_start` como texto o como el booleano de versiones anteriores.
fn on_start_compat<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Raw {
        Flag(bool),
        Mode(String),
    }
    Ok(match Raw::deserialize(d)? {
        Raw::Flag(true) => "verify".into(),
        Raw::Flag(false) => "off".into(),
        Raw::Mode(m) => m,
    })
}

/// `[sync]`: copia de reglas, skills, agentes y hooks de `~/.claude` a Codex y Cursor.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct SyncCfg {
    /// Al arrancar: `verify` (pantalla de verificación; sincroniza solo lo que difiere), `background` (sin pantalla) u `off`.
    /// Por compatibilidad, `true` equivale a `verify` y `false` a `off`.
    #[serde(deserialize_with = "on_start_compat")]
    pub on_start: String,
    /// Modelo de Codex para cada familia de Claude (`haiku`, `sonnet`, `opus`) al traducir agentes.
    pub codex_models: BTreeMap<String, String>,
    /// Skills de `~/.claude/skills` que no se comparten.
    pub exclude_skills: Vec<String>,
    /// Agentes de `~/.claude/agents` que no se traducen (los puentes los sustituye el MCP).
    pub exclude_agents: Vec<String>,
    /// Comando del servidor MCP `agent-team`; vacío = `~/.local/bin/agent-claude` o este ejecutable.
    pub mcp_command: String,
    /// Skills elegidas de ECC que se enlazan en `~/.claude/skills` y `~/.agents/skills`.
    pub ecc: EccCfg,
}

/// `[sync.ecc]`: qué skills de ECC se instalan y de qué versión.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct EccCfg {
    /// Repositorio git de ECC.
    pub repo: String,
    /// Tag o rama que se clona; cambiarlo clona otra carpeta y reapunta los enlaces.
    #[serde(rename = "ref")]
    pub git_ref: String,
    /// Nombres de carpeta en `skills/` del repositorio; vacío = ECC desactivado.
    pub skills: Vec<String>,
}

impl Default for EccCfg {
    fn default() -> Self {
        EccCfg { repo: "https://github.com/affaan-m/ecc".into(), git_ref: "v2.2.3".into(), skills: Vec::new() }
    }
}

impl Default for SyncCfg {
    fn default() -> Self {
        let codex_models = [("haiku", "gpt-6-luna"), ("sonnet", "gpt-6-sol"), ("opus", "gpt-6-astra")];
        SyncCfg {
            on_start: "verify".into(),
            codex_models: codex_models.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
            exclude_skills: Vec::new(),
            exclude_agents: vec!["codex".into(), "cursor".into()],
            mcp_command: String::new(),
            ecc: EccCfg::default(),
        }
    }
}

impl Default for ClaudeCfg {
    fn default() -> Self {
        ClaudeCfg {
            bin: "claude".into(),
            model: String::new(),
            permission_mode: "default".into(),
            mode_cycle: ["default", "acceptEdits", "plan", "auto"].map(String::from).to_vec(),
            model_cycle: ["opus", "sonnet", "haiku"].map(String::from).to_vec(),
            plan_approve_mode: "auto".into(),
            extra_args: Vec::new(),
            plugin_dirs: Vec::new(),
            plan_prompt: true,
            ship_text: "ship it".into(),
            max_sessions: 12,
            context_window: DEFAULT_CONTEXT_WINDOW,
        }
    }
}

impl ClaudeCfg {
    /// Modo al aprobar un plan: `plan_approve_mode` si está disponible; si no, el primer modo disponible de
    /// `APPROVE_MODES`.
    ///
    /// @returns `None` si ninguno de esos modos está disponible (no se puede aprobar sin salir de los disponibles).
    pub fn approve_mode(&self) -> Option<String> {
        if mode_offered(&self.mode_cycle, &self.plan_approve_mode) {
            return Some(self.plan_approve_mode.clone());
        }
        self.mode_cycle.iter().find(|m| APPROVE_MODES.contains(&m.as_str())).cloned()
    }
}

impl Default for ThemeCfg {
    fn default() -> Self {
        ThemeCfg {
            preset: crate::theme::DEFAULT.into(),
            accent: String::new(),
            dim: String::new(),
            warn: String::new(),
            error: String::new(),
            info: String::new(),
            magenta: String::new(),
            border: String::new(),
            focus: String::new(),
            muted: String::new(),
            code_bg: String::new(),
            add_bg: String::new(),
            del_bg: String::new(),
        }
    }
}

impl Default for LayoutCfg {
    fn default() -> Self {
        let auto = || "auto".to_string();
        LayoutCfg { side_width_pct: 0, modules: Vec::new(), side: "right".into(), tabs: auto(), frames: auto(), tree: auto(), tree_width: DEFAULT_TREE_WIDTH }
    }
}

/// Ancho del panel que traía el ejemplo antiguo; junto con los 12 módulos congela la disposición en todos los temas.
const LEGACY_SIDE_PCT: u16 = 38;

impl LayoutCfg {
    /// Disposición efectiva para la estructura de un tema.
    ///
    /// @param s estructura del tema activo.
    /// @returns lado, pestañas, ancho, cajas y contornos ya resueltos.
    pub fn resolve(&self, s: &crate::theme::Structure) -> Layout<'_> {
        use crate::theme::{Edge, Outline, Side};
        // El lado lo elige el usuario; un valor antiguo (`auto`) o desconocido deja el panel a la derecha.
        let side = if self.side == "left" { Side::Left } else { Side::Right };
        let tabs = match self.tabs.as_str() {
            "top" => Edge::Top,
            "bottom" => Edge::Bottom,
            _ => s.tabs,
        };
        let (panel_frame, pane_frame) = match self.frames.as_str() {
            "box" => (Outline::Box, Outline::Box),
            "rule" => (Outline::Rule, Outline::Rule),
            "bare" => (Outline::Bare, Outline::Rule),
            _ => (s.panel_frame, s.pane_frame),
        };
        let side_pct = if self.side_width_pct == 0 { s.side_pct } else { self.side_width_pct };
        let modules = if self.modules.is_empty() { s.modules.to_vec() } else { self.modules.iter().map(String::as_str).collect() };
        let tree = match self.tree.as_str() {
            "show" => TreeMode::Show,
            "hide" => TreeMode::Hide,
            _ => TreeMode::Auto,
        };
        Layout { side, tabs, side_pct, modules, panel_frame, pane_frame, tree, tree_width: self.tree_width.clamp(TREE_WIDTH_MIN, TREE_WIDTH_MAX) }
    }

    /// Aviso si la disposición quedó fijada con los valores del ejemplo antiguo (no sigue al tema).
    fn legacy_warning(&self) -> Option<String> {
        let legacy = self.side_width_pct == LEGACY_SIDE_PCT && self.modules.iter().map(String::as_str).eq(LEGACY_MODULES);
        legacy.then(|| "layout.side_width_pct y layout.modules fijan ancho y cajas en todos los temas; bórralos (o pon 0 y []) para que sigan al tema".to_string())
    }
}

impl Default for UiCfg {
    fn default() -> Self {
        UiCfg { busy_tick_ms: 120, motion: true, context_warn_pct: 70.0, context_hot_pct: 85.0, chat_mode: "auto".into(), compact: "auto".into(), notify: "bell".into(), worktrees_secs: 5 }
    }
}

/// Colores ya resueltos para pintar.
///
/// Los seis básicos dan identidad; los roles (`border`, `focus`, `muted` y fondos) se derivan de ellos si el TOML no los fija.
#[derive(Debug, Clone, Copy)]
pub struct Theme {
    pub accent: Color,
    pub dim: Color,
    pub warn: Color,
    pub error: Color,
    pub info: Color,
    pub magenta: Color,
    pub border: Color,
    pub focus: Color,
    pub muted: Color,
    pub code_bg: Color,
    pub add_bg: Color,
    pub del_bg: Color,
    /// Fondo y texto de toda la app; `Reset` respeta los de la terminal.
    pub bg: Color,
    pub fg: Color,
    /// Marcos, títulos, voz y estilo del chat del tema.
    pub look: &'static crate::theme::Look,
}

/// Mezcla dos colores RGB: `amount` 0 = `a`, 1 = `b`. Si alguno no es RGB devuelve `a`.
pub(crate) fn mix(a: Color, b: Color, amount: f32) -> Color {
    let (Color::Rgb(r1, g1, b1), Color::Rgb(r2, g2, b2)) = (a, b) else { return a };
    let blend = |x: u8, y: u8| (f32::from(x) + (f32::from(y) - f32::from(x)) * amount).round() as u8;
    Color::Rgb(blend(r1, r2), blend(g1, g2), blend(b1, b2))
}

/// Color de un campo opcional del tema: el escrito si es válido, si no el derivado.
fn role(value: &str, derived: Color) -> Color {
    if value.trim().is_empty() { derived } else { hex(value, derived) }
}

pub(crate) const BLACK: Color = Color::Rgb(0, 0, 0);
pub(crate) const WHITE: Color = Color::Rgb(255, 255, 255);

/// Convierte `#rrggbb` en color; un valor inválido cae al color de respaldo.
pub(crate) fn hex(value: &str, fallback: Color) -> Color {
    let v = value.trim_start_matches('#');
    // Solo ASCII: con caracteres multibyte el corte por bytes caería en mitad de uno.
    if v.len() != 6 || !v.is_ascii() {
        return fallback;
    }
    let part = |i: usize| u8::from_str_radix(&v[i..i + 2], 16).ok();
    match (part(0), part(2), part(4)) {
        (Some(r), Some(g), Some(b)) => Color::Rgb(r, g, b),
        _ => fallback,
    }
}

impl Theme {
    /// Tema sin colores con los marcos del tema por defecto.
    #[cfg(test)]
    pub fn mono() -> Theme {
        Theme::mono_with(&crate::theme::default_preset().look)
    }

    /// Tema sin colores (`NO_COLOR`) que conserva marcos, títulos y voz de `look`.
    fn mono_with(look: &'static crate::theme::Look) -> Theme {
        let r = Color::Reset;
        Theme { accent: r, dim: r, warn: r, error: r, info: r, magenta: r, border: r, focus: r, muted: r, code_bg: r, add_bg: r, del_bg: r, bg: r, fg: r, look }
    }

    /// Tema según el entorno: sin colores si existe `NO_COLOR`, si no los del TOML.
    pub fn for_env(cfg: &ThemeCfg) -> Theme {
        if std::env::var_os("NO_COLOR").is_some() { Theme::mono_with(&cfg.resolved().look) } else { Theme::from_cfg(cfg) }
    }

    /// Resuelve el tema: parte del preset, aplica los colores escritos en el TOML y deriva los roles vacíos.
    ///
    /// Los fondos derivados se mezclan hacia el fondo del tema (negro si respeta la terminal), así un tema claro da fondos claros.
    pub fn from_cfg(cfg: &ThemeCfg) -> Theme {
        let p = cfg.resolved();
        let base = |i: usize, value: &str| role(value, hex(p.colors[i], Color::Reset));
        let accent = base(0, &cfg.accent);
        let dim = base(1, &cfg.dim);
        let error = base(3, &cfg.error);
        let bg = p.bg.map_or(Color::Reset, |c| hex(c, Color::Reset));
        let fg = p.fg.map_or(Color::Reset, |c| hex(c, Color::Reset));
        let ground = if bg == Color::Reset { BLACK } else { bg };
        let ink = if fg == Color::Reset { WHITE } else { fg };
        Theme {
            accent,
            dim,
            warn: base(2, &cfg.warn),
            error,
            info: base(4, &cfg.info),
            magenta: base(5, &cfg.magenta),
            border: role(&cfg.border, dim),
            focus: role(&cfg.focus, accent),
            muted: role(&cfg.muted, mix(dim, ink, 0.35)),
            code_bg: role(&cfg.code_bg, mix(accent, ground, 0.93)),
            add_bg: role(&cfg.add_bg, mix(accent, ground, 0.82)),
            del_bg: role(&cfg.del_bg, mix(error, ground, 0.8)),
            bg,
            fg,
            look: &p.look,
        }
    }
}

impl ThemeCfg {
    /// Preset elegido; uno desconocido cae al tema por defecto.
    pub fn resolved(&self) -> &'static crate::theme::Preset {
        crate::theme::find(&self.preset).unwrap_or_else(crate::theme::default_preset)
    }
}

/// Ruta por defecto: `$XDG_CONFIG_HOME` o `~/.config/agent-team-claude/config.toml`; en Windows,
/// `%APPDATA%\agent-team-claude\config.toml`.
pub fn default_path() -> Option<PathBuf> {
    #[cfg(unix)]
    let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| crate::store::home_dir().map(|h| h.join(".config")))?;
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").filter(|v| !v.is_empty()).map(PathBuf::from).or_else(|| crate::store::home_dir().map(|h| h.join("AppData").join("Roaming")))?;
    Some(base.join("agent-team-claude").join("config.toml"))
}

impl Config {
    /// Configuración efectiva de un agente con la misma forma para los tres (lo propio de Claude queda en `claude`).
    ///
    /// @param kind agente.
    /// @returns binario, modelo, modo, ciclos, sandbox y argumentos extra.
    pub fn agent(&self, kind: crate::backend::BackendKind) -> AgentCfg {
        use crate::backend::BackendKind;
        match kind {
            BackendKind::Claude => {
                let c = &self.claude;
                AgentCfg {
                    bin: c.bin.clone(),
                    model: c.model.clone(),
                    permission_mode: c.permission_mode.clone(),
                    mode_cycle: c.mode_cycle.clone(),
                    model_cycle: c.model_cycle.clone(),
                    sandbox: String::new(),
                    collaboration_mode: String::new(),
                    reasoning_effort: String::new(),
                    plan_prompt: false,
                    extra_args: c.extra_args.clone(),
                    relay_at_tokens: Some(0),
                    relay_max_chain: None,
                }
            }
            BackendKind::Codex => self.codex(),
            BackendKind::Cursor => self.cursor(),
        }
    }

    /// Configuración efectiva de Codex.
    pub fn codex(&self) -> AgentCfg {
        self.codex.or(AgentCfg::codex())
    }

    /// Configuración efectiva de Cursor Agent.
    pub fn cursor(&self) -> AgentCfg {
        self.cursor.or(AgentCfg::cursor())
    }

    /// Interpreta un TOML y corrige valores fuera de rango.
    ///
    /// @param text contenido del archivo.
    /// @returns configuración con huecos rellenados por defecto.
    /// @throws `toml::de::Error` si el TOML es inválido.
    pub fn parse(text: &str) -> Result<Config, toml::de::Error> {
        let mut cfg: Config = toml::from_str(text)?;
        // 0 significa "el del tema": solo se acota un ancho escrito.
        if cfg.layout.side_width_pct != 0 {
            cfg.layout.side_width_pct = cfg.layout.side_width_pct.clamp(10, 70);
        }
        cfg.ui.busy_tick_ms = cfg.ui.busy_tick_ms.clamp(50, 1000);
        cfg.warnings = cfg.mode_warnings();
        cfg.warnings.extend(cfg.layout.legacy_warning());
        if crate::theme::find(&cfg.theme.preset).is_none() {
            cfg.warnings.push(format!("theme.preset = {} no existe: se usa {}; disponibles: {}", cfg.theme.preset, crate::theme::DEFAULT, crate::theme::names().join(", ")));
        }
        Ok(cfg)
    }

    /// Modo del chat ya resuelto: `auto` (o el antiguo `hacker`) toma el del tema.
    pub fn chat_mode_name(&self) -> &str {
        match self.ui.chat_mode.trim() {
            "" | "auto" | "hacker" => self.theme.resolved().look.chat,
            name => name,
        }
    }

    /// Avisos de modos de arranque o de aprobación que no están entre los disponibles.
    fn mode_warnings(&self) -> Vec<String> {
        use crate::backend::BackendKind;
        let mut out = Vec::new();
        for kind in BackendKind::ALL {
            let a = self.agent(kind);
            if !a.mode_cycle.is_empty() && !mode_allowed(&a.mode_cycle, &a.permission_mode) {
                out.push(format!("{}.permission_mode = {} no está entre los modos disponibles: arranca en {}", kind.as_str(), a.permission_mode, a.mode_cycle[0]));
            }
        }
        let c = &self.claude;
        if !mode_offered(&c.mode_cycle, &c.plan_approve_mode) {
            out.push(match c.approve_mode() {
                Some(mode) => format!("claude.plan_approve_mode = {} no está entre los modos disponibles: se aprueba en {mode}", c.plan_approve_mode),
                None => format!("ningún modo para aprobar planes ({}) está disponible: los planes no se pueden aprobar", APPROVE_MODES.join(", ")),
            });
        }
        out
    }

    /// Valida los atajos y devuelve el mapa ya listo.
    ///
    /// @returns el mapa de atajos, o el error legible con el nombre del campo.
    pub fn keymap(&self) -> Result<crate::keys::Keymap, String> {
        crate::keys::Keymap::from_cfg(&self.keys)
    }

    /// Carga el archivo si existe; si no existe usa los valores por defecto.
    ///
    /// @param path ruta explícita o la de por defecto.
    /// @returns configuración o el motivo legible del fallo.
    pub fn load(path: Option<PathBuf>) -> Result<Config, String> {
        let Some(path) = path.or_else(default_path) else { return Ok(Config::default()) };
        match std::fs::read_to_string(&path) {
            Ok(text) => Config::parse(&text).map_err(|e| format!("{}: {e}", path.display())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Config::default()),
            Err(e) => Err(format!("{}: {e}", path.display())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn otros_agentes_completan_lo_que_falta_con_sus_propios_valores() {
        let cfg = Config::parse("[cursor]\nmodel = \"composer-2.5\"\n").expect("parse");
        let cursor = cfg.cursor();
        assert_eq!((cursor.bin.as_str(), cursor.model.as_str(), cursor.permission_mode.as_str()), ("cursor-agent", "composer-2.5", "plan"));
        let codex = cfg.codex();
        assert_eq!((codex.bin.as_str(), codex.sandbox.as_str(), codex.permission_mode.as_str()), ("codex", "workspace-write", "on-request"));
    }

    #[test]
    fn vacio_da_valores_por_defecto() {
        let cfg = Config::parse("").expect("parse");
        assert_eq!(cfg.claude.bin, "claude");
        assert!(cfg.layout.modules.is_empty(), "vacío = las cajas del tema");
        assert_eq!(cfg.layout.resolve(cfg.theme.resolved().look.structure).modules.len(), 14, "v1.0 muestra las 14 cajas");
        assert_eq!(cfg.claude.max_sessions, 12);
        assert_eq!(cfg.claude.context_window, 1_000_000);
        assert!(cfg.claude.plugin_dirs.is_empty());
    }

    #[test]
    fn el_ejemplo_del_repositorio_es_valido_y_coincide_con_los_valores_por_defecto() {
        let example = Config::parse(include_str!("../config.example.toml")).expect("ejemplo");
        let default = Config::default();
        assert_eq!(example.layout.modules, default.layout.modules);
        assert_eq!(example.layout.side_width_pct, default.layout.side_width_pct);
        assert_eq!((example.layout.side.as_str(), example.layout.tabs.as_str(), example.layout.frames.as_str()), ("right", "auto", "auto"));
        assert!(example.warnings.is_empty(), "{:?}", example.warnings);
        assert_eq!(example.claude.max_sessions, default.claude.max_sessions);
        assert_eq!(example.ui.chat_mode, default.ui.chat_mode);
        assert_eq!(example.theme.accent, default.theme.accent);
        assert_eq!(example.theme.preset, default.theme.preset);
        assert_eq!(example.keys.new_session, default.keys.new_session);
        assert!(example.keymap().is_ok(), "los atajos del ejemplo son válidos y no se repiten");
    }

    #[test]
    fn sobrescribe_y_acota() {
        let cfg = Config::parse("[layout]\nside_width_pct = 99\nmodules = [\"log\"]\n[theme]\naccent = \"#112233\"\n").expect("parse");
        assert_eq!(cfg.layout.side_width_pct, 70);
        assert_eq!(cfg.layout.modules, vec!["log"]);
        assert_eq!(Theme::from_cfg(&cfg.theme).accent, Color::Rgb(0x11, 0x22, 0x33));
    }

    #[test]
    fn la_disposicion_sigue_al_tema_salvo_lo_escrito() {
        use crate::theme::{Edge, Outline, Side};
        let ambar = crate::theme::find("ambar").expect("ambar").look.structure;
        let auto = Config::default();
        let l = auto.layout.resolve(ambar);
        assert_eq!((l.side, l.tabs, l.side_pct), (Side::Right, Edge::Bottom, 34), "en auto manda el tema, salvo el lado (derecha por defecto)");
        let cfg = Config::parse("[layout]\nside = \"left\"\ntabs = \"top\"\nframes = \"rule\"\nside_width_pct = 50\nmodules = [\"log\"]\n").expect("parse");
        let l = cfg.layout.resolve(ambar);
        assert_eq!((l.side, l.tabs, l.side_pct, l.modules.clone()), (Side::Left, Edge::Top, 50, vec!["log"]), "lo escrito manda");
        assert_eq!((l.panel_frame, l.pane_frame), (Outline::Rule, Outline::Rule));
        assert_eq!(Config::parse("[layout]\nside_width_pct = 0\n").expect("parse").layout.side_width_pct, 0, "0 no se acota: es el del tema");
    }

    #[test]
    fn ningun_tema_mueve_el_panel_de_lado() {
        use crate::theme::Side;
        let right = Config::default();
        let left = Config::parse("[layout]\nside = \"left\"\n").expect("parse");
        let legacy = Config::parse("[layout]\nside = \"auto\"\n").expect("parse");
        for p in &crate::theme::PRESETS {
            let s = p.look.structure;
            assert_eq!(right.layout.resolve(s).side, Side::Right, "{}", p.look.name);
            assert_eq!(left.layout.resolve(s).side, Side::Left, "{}", p.look.name);
            assert_eq!(legacy.layout.resolve(s).side, Side::Right, "{}: el antiguo auto queda a la derecha", p.look.name);
        }
    }

    #[test]
    fn avisa_si_la_disposicion_antigua_congela_los_temas() {
        let modules = LEGACY_MODULES.map(|m| format!("\"{m}\"")).join(", ");
        let cfg = Config::parse(&format!("[layout]\nside_width_pct = 38\nmodules = [{modules}]\n")).expect("parse");
        assert!(cfg.warnings.iter().any(|w| w.contains("sigan al tema")), "{:?}", cfg.warnings);
        assert!(Config::parse("[layout]\nside_width_pct = 40\n").expect("parse").warnings.is_empty());
    }

    #[test]
    fn el_tema_por_defecto_es_v1_0_con_la_paleta_de_siempre() {
        let t = Theme::from_cfg(&ThemeCfg::default());
        assert_eq!(t.look.name, "v1.0");
        assert_eq!((t.accent, t.dim, t.error), (Color::Rgb(0x00, 0xff, 0x9c), Color::Rgb(0x1f, 0x8f, 0x63), Color::Rgb(0xff, 0x38, 0x60)));
        assert_eq!((t.bg, t.fg), (Color::Reset, Color::Reset), "v1.0 respeta el fondo de la terminal");
        assert_eq!(t.code_bg, mix(t.accent, BLACK, 0.93), "los derivados no cambian respecto a antes");
    }

    #[test]
    fn el_preset_pone_la_base_y_el_toml_lo_anula_campo_a_campo() {
        let cfg = Config::parse("[theme]\npreset = \"papel\"\naccent = \"#112233\"\n").expect("parse");
        let t = Theme::from_cfg(&cfg.theme);
        assert_eq!(t.look.name, "papel");
        assert_eq!(t.accent, Color::Rgb(0x11, 0x22, 0x33), "el color escrito gana");
        assert_eq!(t.error, Color::Rgb(0xb3, 0x12, 0x2e), "el resto sale del tema");
        assert_eq!(t.bg, Color::Rgb(0xfa, 0xf6, 0xee));
        assert_eq!(t.focus, t.accent, "los derivados usan el color ya anulado");
        let Color::Rgb(r, g, b) = t.code_bg else { panic!("rgb") };
        assert!(u16::from(r) + u16::from(g) + u16::from(b) > 600, "en un tema claro los fondos derivados son claros: {:?}", t.code_bg);
    }

    #[test]
    fn un_tema_desconocido_avisa_y_usa_v1_0() {
        let cfg = Config::parse("[theme]\npreset = \"hacker\"\n").expect("parse");
        assert!(cfg.warnings.iter().any(|w| w.contains("theme.preset = hacker") && w.contains("nordico")), "{:?}", cfg.warnings);
        assert_eq!(Theme::from_cfg(&cfg.theme).look.name, "v1.0");
        assert!(Config::parse("[theme]\npreset = \"Ambar\"\n").expect("parse").warnings.is_empty(), "sin distinguir mayúsculas");
    }

    #[test]
    fn el_modo_auto_y_el_antiguo_hacker_toman_el_chat_del_tema() {
        let mut cfg = Config::default();
        assert_eq!(cfg.chat_mode_name(), "marcos");
        cfg.ui.chat_mode = "hacker".into();
        assert_eq!(cfg.chat_mode_name(), "marcos");
        cfg.theme.preset = "nordico".into();
        assert_eq!(cfg.chat_mode_name(), "original", "el antiguo hacker sigue al tema");
        cfg.ui.chat_mode = "zen".into();
        assert_eq!(cfg.chat_mode_name(), "zen", "un modo explícito manda");
    }

    /// Contraste WCAG entre dos colores RGB.
    fn contrast(a: Color, b: Color) -> f64 {
        let lum = |c: Color| {
            let Color::Rgb(r, g, b) = c else { panic!("rgb") };
            let ch = |v: u8| {
                let v = f64::from(v) / 255.0;
                if v <= 0.03928 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) }
            };
            0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
        };
        let (x, y) = (lum(a), lum(b));
        (x.max(y) + 0.05) / (x.min(y) + 0.05)
    }

    #[test]
    fn los_temas_con_fondo_propio_se_leen() {
        for p in &crate::theme::PRESETS {
            let t = Theme::from_cfg(&ThemeCfg { preset: p.look.name.into(), ..ThemeCfg::default() });
            let bg = if t.bg == Color::Reset { Color::Rgb(0x0c, 0x0c, 0x0c) } else { t.bg };
            if t.fg != Color::Reset {
                assert!(contrast(t.fg, bg) >= 7.0, "{}: texto {:.1}", p.look.name, contrast(t.fg, bg));
            }
            for (role, c) in [("accent", t.accent), ("muted", t.muted), ("warn", t.warn), ("error", t.error), ("info", t.info)] {
                assert!(contrast(c, bg) >= 4.5, "{} · {role}: {:.2}", p.look.name, contrast(c, bg));
            }
            assert!(contrast(t.border, bg) >= 3.0, "{} · border: {:.2}", p.look.name, contrast(t.border, bg));
        }
    }

    #[test]
    fn on_start_acepta_el_booleano_antiguo() {
        assert_eq!(Config::parse("[sync]\non_start = true\n").expect("v").sync.on_start, "verify");
        assert_eq!(Config::parse("[sync]\non_start = false\n").expect("v").sync.on_start, "off");
        assert_eq!(Config::parse("[sync]\non_start = \"background\"\n").expect("v").sync.on_start, "background");
        assert_eq!(Config::parse("").expect("v").sync.on_start, "verify");
    }

    #[test]
    fn los_roles_del_tema_se_derivan_salvo_que_se_fijen() {
        let t = Theme::from_cfg(&ThemeCfg::default());
        assert_eq!(t.border, t.dim);
        assert_eq!(t.focus, t.accent);
        assert!(matches!(t.code_bg, Color::Rgb(r, g, b) if r < 20 && g < 30 && b < 20), "fondo casi negro: {:?}", t.code_bg);
        assert!(matches!(t.muted, Color::Rgb(_, g, _) if g > 0x8f), "muted es más legible que dim");
        let cfg = Config::parse("[theme]\nfocus = \"#ff0000\"\nborder = \"no-es-color\"\n").expect("parse");
        let t = Theme::from_cfg(&cfg.theme);
        assert_eq!(t.focus, Color::Rgb(255, 0, 0));
        assert_eq!(t.border, t.dim, "un rol inválido cae al derivado");
    }

    #[test]
    fn color_invalido_usa_respaldo_y_toml_roto_da_error() {
        assert_eq!(hex("verde", Color::Red), Color::Red);
        assert!(Config::parse("[layout\n").is_err());
    }
}
