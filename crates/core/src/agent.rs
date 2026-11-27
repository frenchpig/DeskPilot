//! Identidad y opciones de lanzamiento compartidas por todos los clientes.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BackendKind {
    #[default]
    Claude,
    Codex,
    Cursor,
}

impl BackendKind {
    pub const ALL: [Self; 3] = [Self::Claude, Self::Codex, Self::Cursor];

    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|k| k.as_str() == name)
    }

    /// Compatibilidad con sesiones antiguas sin nombre de proveedor.
    pub fn parse(name: &str) -> Self {
        Self::from_name(name).unwrap_or_default()
    }

    pub fn readonly_mode(self) -> (&'static str, &'static str) {
        match self {
            Self::Claude => ("plan", ""),
            Self::Codex => ("never", "read-only"),
            Self::Cursor => ("ask", ""),
        }
    }

    pub fn accepts_while_busy(self) -> bool {
        self == Self::Claude
    }

    pub fn can_compact(self) -> bool {
        matches!(self, Self::Claude | Self::Codex)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Cursor => "cursor",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Claude => "Claude",
            Self::Codex => "Codex",
            Self::Cursor => "Cursor",
        }
    }

    /// Marca de una celda para distinguir backends en listas (TUI).
    pub fn glyph(self) -> &'static str {
        match self {
            Self::Claude => "✶",
            Self::Codex => "⌘",
            Self::Cursor => "▲",
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Deserialize, Serialize)]
#[serde(default)]
pub struct AgentCfg {
    pub bin: String,
    pub model: String,
    pub permission_mode: String,
    pub mode_cycle: Vec<String>,
    pub model_cycle: Vec<String>,
    pub sandbox: String,
    pub collaboration_mode: String,
    pub reasoning_effort: String,
    pub plan_prompt: bool,
    pub extra_args: Vec<String>,
    /// Tokens de contexto a partir de los cuales se releva la sesión sola; `Some(0)` lo desactiva y
    /// `None` hereda el valor de base.
    pub relay_at_tokens: Option<u64>,
    /// Relevos encadenados máximos desde la sesión original; `None` usa `DEFAULT_RELAY_MAX_CHAIN`.
    pub relay_max_chain: Option<u32>,
}

/// Umbral de relevo de Codex y Cursor, que no compactan solos.
pub const DEFAULT_RELAY_AT_TOKENS: u64 = 200_000;
/// Relevos encadenados que se permiten por defecto.
pub const DEFAULT_RELAY_MAX_CHAIN: u32 = 3;

impl AgentCfg {
    /// Umbral de relevo en tokens de contexto; 0 = desactivado.
    pub fn relay_at(&self) -> u64 {
        self.relay_at_tokens.unwrap_or(0)
    }

    /// Relevos encadenados máximos.
    pub fn relay_chain_max(&self) -> u32 {
        self.relay_max_chain.unwrap_or(DEFAULT_RELAY_MAX_CHAIN)
    }

    /// Completa campos vacíos con los valores de base, sin modificar ninguno.
    pub fn or(&self, base: Self) -> Self {
        let s = |own: &String, def: String| if own.is_empty() { def } else { own.clone() };
        let v = |own: &Vec<String>, def: Vec<String>| if own.is_empty() { def } else { own.clone() };
        Self {
            bin: s(&self.bin, base.bin),
            model: s(&self.model, base.model),
            permission_mode: s(&self.permission_mode, base.permission_mode),
            mode_cycle: v(&self.mode_cycle, base.mode_cycle),
            model_cycle: v(&self.model_cycle, base.model_cycle),
            sandbox: s(&self.sandbox, base.sandbox),
            collaboration_mode: s(&self.collaboration_mode, base.collaboration_mode),
            reasoning_effort: s(&self.reasoning_effort, base.reasoning_effort),
            plan_prompt: self.plan_prompt || base.plan_prompt,
            extra_args: v(&self.extra_args, base.extra_args),
            relay_at_tokens: self.relay_at_tokens.or(base.relay_at_tokens),
            relay_max_chain: self.relay_max_chain.or(base.relay_max_chain),
        }
    }

    pub fn codex() -> Self {
        Self {
            bin: "codex".into(),
            permission_mode: "on-request".into(),
            mode_cycle: ["untrusted", "on-request", "never"].map(String::from).to_vec(),
            sandbox: "workspace-write".into(),
            collaboration_mode: "default".into(),
            relay_at_tokens: Some(DEFAULT_RELAY_AT_TOKENS),
            relay_max_chain: Some(DEFAULT_RELAY_MAX_CHAIN),
            ..Self::default()
        }
    }

    pub fn cursor() -> Self {
        Self {
            bin: "cursor-agent".into(),
            permission_mode: "plan".into(),
            mode_cycle: ["ask", "plan", "default", "force"].map(String::from).to_vec(),
            model_cycle: ["auto", "composer-2.5"].map(String::from).to_vec(),
            plan_prompt: true,
            relay_at_tokens: Some(DEFAULT_RELAY_AT_TOKENS),
            relay_max_chain: Some(DEFAULT_RELAY_MAX_CHAIN),
            ..Self::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{AgentCfg, BackendKind, DEFAULT_RELAY_AT_TOKENS, DEFAULT_RELAY_MAX_CHAIN};
    use std::collections::HashSet;

    #[test]
    fn cada_backend_tiene_glifo_y_nombre_distintos() {
        let glyphs: HashSet<_> = BackendKind::ALL.iter().map(|k| k.glyph()).collect();
        let labels: HashSet<_> = BackendKind::ALL.iter().map(|k| k.label()).collect();
        assert_eq!(glyphs.len(), 3);
        assert_eq!(labels.len(), 3);
        assert_eq!(BackendKind::Claude.glyph(), "✶");
        assert_eq!(BackendKind::Codex.glyph(), "⌘");
        assert_eq!(BackendKind::Cursor.glyph(), "▲");
    }

    #[test]
    fn el_relevo_viene_activo_en_codex_y_cursor_y_el_cero_explicito_lo_apaga() {
        assert_eq!(AgentCfg::codex().relay_at(), DEFAULT_RELAY_AT_TOKENS);
        assert_eq!(AgentCfg::cursor().relay_at(), DEFAULT_RELAY_AT_TOKENS);
        assert_eq!(AgentCfg::default().relay_at(), 0, "sin valor propio ni de base el relevo está apagado");
        assert_eq!(AgentCfg::default().relay_chain_max(), DEFAULT_RELAY_MAX_CHAIN);
        let off = AgentCfg { relay_at_tokens: Some(0), ..AgentCfg::default() }.or(AgentCfg::codex());
        assert_eq!(off.relay_at(), 0, "el 0 del usuario gana al valor de base");
        let own = AgentCfg { relay_at_tokens: Some(120_000), relay_max_chain: Some(1), ..AgentCfg::default() }.or(AgentCfg::cursor());
        assert_eq!((own.relay_at(), own.relay_chain_max()), (120_000, 1));
        let inherited = AgentCfg::default().or(AgentCfg::codex());
        assert_eq!(inherited.relay_at(), DEFAULT_RELAY_AT_TOKENS);
    }
}
