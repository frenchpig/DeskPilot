//! Configuración en TOML: cómo se lanza claude, colores, layout y módulos.

use std::collections::BTreeMap;
use std::path::PathBuf;

use ratatui::style::Color;
use serde::{Deserialize, Serialize};

/// Ventana de contexto con la que arranca una sesión hasta que Claude informa la real.
pub const DEFAULT_CONTEXT_WINDOW: u64 = 1_000_000;

const DEFAULT_MODULES: [&str; 12] = ["header", "plan", "diff", "code", "origin", "asked", "said", "flows", "swarm", "activity", "recap", "log"];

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
    pub accent: String,
    pub dim: String,
    pub warn: String,
    pub error: String,
    pub info: String,
    pub magenta: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct LayoutCfg {
    /// Ancho del panel lateral en % de la pantalla (10-70).
    pub side_width_pct: u16,
    /// Módulos del panel lateral, de arriba abajo.
    pub modules: Vec<String>,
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
    /// Modo inicial del chat: zen, hacker u original.
    pub chat_mode: String,
}

/// Atajos de teclado; los valores por defecto evitan los de Zellij.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct KeysCfg {
    pub new_session: String,
    pub close_tab: String,
    pub next_tab: String,
    pub prev_tab: String,
    pub chat_mode: String,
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
    /// Abre los planes guardados (`~/.claude/plans`).
    pub plans: String,
    /// Abre el historial de todas las rondas del swarm de la sesión.
    pub swarm: String,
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
    /// Modificador que, junto a un dígito 1-9, salta a esa pestaña.
    pub goto_tab_modifier: String,
}

impl Default for KeysCfg {
    fn default() -> Self {
        let s = |v: &str| v.to_string();
        KeysCfg {
            new_session: s("f2"),
            close_tab: s("ctrl+w"),
            next_tab: s("f6"),
            prev_tab: s("f5"),
            chat_mode: s("f3"),
            quit: s("f10"),
            interrupt: s("ctrl+c"),
            perm_allow: s("alt+y"),
            perm_deny: s("alt+d"),
            perm_mode: s("shift+tab"),
            restart: s("f4"),
            model: s("f7"),
            plans: s("f8"),
            swarm: s("f12"),
            paste_image: s("alt+v"),
            copy_last: s("alt+c"),
            search: s("ctrl+f"),
            select_mode: s("f9"),
            chat_up: s("pageup"),
            chat_down: s("pagedown"),
            panel_up: s("alt+pageup"),
            panel_down: s("alt+pagedown"),
            settings: s("alt+s"),
            goto_tab_modifier: s("alt"),
        }
    }
}

/// Cómo se lanza otro agente principal (Codex o Cursor Agent). Un campo vacío toma el valor por defecto de ese agente.
#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct AgentCfg {
    pub bin: String,
    /// Vacío = el predeterminado del CLI.
    pub model: String,
    /// Codex: política de aprobación (`untrusted`, `on-request`, `never`). Cursor: `ask`, `plan`, `default` o `force`.
    pub permission_mode: String,
    pub mode_cycle: Vec<String>,
    pub model_cycle: Vec<String>,
    /// Solo Codex: `read-only`, `workspace-write` o `danger-full-access`.
    pub sandbox: String,
    pub extra_args: Vec<String>,
}

impl AgentCfg {
    /// Completa los campos vacíos con los de `base`.
    fn or(&self, base: AgentCfg) -> AgentCfg {
        let s = |own: &String, def: String| if own.is_empty() { def } else { own.clone() };
        let v = |own: &Vec<String>, def: Vec<String>| if own.is_empty() { def } else { own.clone() };
        AgentCfg {
            bin: s(&self.bin, base.bin),
            model: s(&self.model, base.model),
            permission_mode: s(&self.permission_mode, base.permission_mode),
            mode_cycle: v(&self.mode_cycle, base.mode_cycle),
            model_cycle: v(&self.model_cycle, base.model_cycle),
            sandbox: s(&self.sandbox, base.sandbox),
            extra_args: v(&self.extra_args, base.extra_args),
        }
    }

    fn codex() -> AgentCfg {
        AgentCfg {
            bin: "codex".into(),
            model: String::new(),
            permission_mode: "on-request".into(),
            mode_cycle: ["untrusted", "on-request", "never"].map(String::from).to_vec(),
            model_cycle: ["gpt-6-astra", "gpt-6-sol", "gpt-6-luna"].map(String::from).to_vec(),
            sandbox: "workspace-write".into(),
            extra_args: Vec::new(),
        }
    }

    fn cursor() -> AgentCfg {
        AgentCfg {
            bin: "cursor-agent".into(),
            model: String::new(),
            permission_mode: "ask".into(),
            mode_cycle: ["ask", "plan", "default", "force"].map(String::from).to_vec(),
            model_cycle: ["auto", "composer-2.5"].map(String::from).to_vec(),
            sandbox: String::new(),
            extra_args: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(default)]
pub struct Config {
    pub claude: ClaudeCfg,
    /// `[codex]` tal como se escribió; usar `Config::codex()`.
    codex: AgentCfg,
    /// `[cursor]` tal como se escribió; usar `Config::cursor()`.
    cursor: AgentCfg,
    pub theme: ThemeCfg,
    pub layout: LayoutCfg,
    pub ui: UiCfg,
    pub keys: KeysCfg,
    pub sync: SyncCfg,
}

/// `[sync]`: copia de reglas, skills, agentes y hooks de `~/.claude` a Codex y Cursor.
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(default)]
pub struct SyncCfg {
    /// Sincroniza al arrancar la app (en segundo plano).
    pub on_start: bool,
    /// Modelo de Codex para cada familia de Claude (`haiku`, `sonnet`, `opus`) al traducir agentes.
    pub codex_models: BTreeMap<String, String>,
    /// Skills de `~/.claude/skills` que no se comparten.
    pub exclude_skills: Vec<String>,
    /// Agentes de `~/.claude/agents` que no se traducen (los puentes los sustituye el MCP).
    pub exclude_agents: Vec<String>,
    /// Comando del servidor MCP `agent-team`; vacío = `~/.local/bin/agent-claude` o este ejecutable.
    pub mcp_command: String,
}

impl Default for SyncCfg {
    fn default() -> Self {
        let codex_models = [("haiku", "gpt-6-luna"), ("sonnet", "gpt-6-sol"), ("opus", "gpt-6-astra")];
        SyncCfg {
            on_start: true,
            codex_models: codex_models.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect(),
            exclude_skills: Vec::new(),
            exclude_agents: vec!["codex".into(), "cursor".into()],
            mcp_command: String::new(),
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

impl Default for ThemeCfg {
    fn default() -> Self {
        ThemeCfg { accent: "#00ff9c".into(), dim: "#1f8f63".into(), warn: "#ffb000".into(), error: "#ff3860".into(), info: "#00d4ff".into(), magenta: "#ff4fd8".into() }
    }
}

impl Default for LayoutCfg {
    fn default() -> Self {
        LayoutCfg { side_width_pct: 38, modules: DEFAULT_MODULES.iter().map(|s| s.to_string()).collect() }
    }
}

impl Default for UiCfg {
    fn default() -> Self {
        UiCfg { busy_tick_ms: 120, motion: true, context_warn_pct: 70.0, context_hot_pct: 85.0, chat_mode: "hacker".into() }
    }
}

/// Colores ya resueltos para pintar.
#[derive(Debug, Clone, Copy)]
pub struct Theme {
    pub accent: Color,
    pub dim: Color,
    pub warn: Color,
    pub error: Color,
    pub info: Color,
    pub magenta: Color,
}

/// Convierte `#rrggbb` en color; un valor inválido cae al color de respaldo.
fn hex(value: &str, fallback: Color) -> Color {
    let v = value.trim_start_matches('#');
    if v.len() != 6 {
        return fallback;
    }
    let part = |i: usize| u8::from_str_radix(&v[i..i + 2], 16).ok();
    match (part(0), part(2), part(4)) {
        (Some(r), Some(g), Some(b)) => Color::Rgb(r, g, b),
        _ => fallback,
    }
}

impl Theme {
    /// Tema sin colores, para `NO_COLOR`.
    pub fn mono() -> Theme {
        Theme { accent: Color::Reset, dim: Color::Reset, warn: Color::Reset, error: Color::Reset, info: Color::Reset, magenta: Color::Reset }
    }

    /// Resuelve los colores del TOML.
    pub fn from_cfg(cfg: &ThemeCfg) -> Theme {
        Theme {
            accent: hex(&cfg.accent, Color::Green),
            dim: hex(&cfg.dim, Color::DarkGray),
            warn: hex(&cfg.warn, Color::Yellow),
            error: hex(&cfg.error, Color::Red),
            info: hex(&cfg.info, Color::Cyan),
            magenta: hex(&cfg.magenta, Color::Magenta),
        }
    }
}

/// Ruta por defecto: `$XDG_CONFIG_HOME` o `~/.config/agent-team-claude/config.toml`.
pub fn default_path() -> Option<PathBuf> {
    let base = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(base.join("agent-team-claude").join("config.toml"))
}

impl Config {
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
        cfg.layout.side_width_pct = cfg.layout.side_width_pct.clamp(10, 70);
        cfg.ui.busy_tick_ms = cfg.ui.busy_tick_ms.clamp(50, 1000);
        Ok(cfg)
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
        assert_eq!((cursor.bin.as_str(), cursor.model.as_str(), cursor.permission_mode.as_str()), ("cursor-agent", "composer-2.5", "ask"));
        let codex = cfg.codex();
        assert_eq!((codex.bin.as_str(), codex.sandbox.as_str(), codex.permission_mode.as_str()), ("codex", "workspace-write", "on-request"));
    }

    #[test]
    fn vacio_da_valores_por_defecto() {
        let cfg = Config::parse("").expect("parse");
        assert_eq!(cfg.claude.bin, "claude");
        assert_eq!(cfg.layout.modules.len(), 12);
        assert_eq!(cfg.claude.max_sessions, 12);
        assert_eq!(cfg.claude.context_window, 1_000_000);
        assert!(cfg.claude.plugin_dirs.is_empty());
    }

    #[test]
    fn el_ejemplo_del_repositorio_es_valido_y_coincide_con_los_valores_por_defecto() {
        let example = Config::parse(include_str!("../config.example.toml")).expect("ejemplo");
        let default = Config::default();
        assert_eq!(example.layout.modules, default.layout.modules);
        assert_eq!(example.claude.max_sessions, default.claude.max_sessions);
        assert_eq!(example.ui.chat_mode, default.ui.chat_mode);
        assert_eq!(example.theme.accent, default.theme.accent);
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
    fn color_invalido_usa_respaldo_y_toml_roto_da_error() {
        assert_eq!(hex("verde", Color::Red), Color::Red);
        assert!(Config::parse("[layout\n").is_err());
    }
}
