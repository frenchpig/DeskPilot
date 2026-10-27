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
}

impl AgentCfg {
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
        }
    }

    pub fn codex() -> Self {
        Self {
            bin: "codex".into(),
            permission_mode: "on-request".into(),
            mode_cycle: ["untrusted", "on-request", "never"].map(String::from).to_vec(),
            sandbox: "workspace-write".into(),
            collaboration_mode: "default".into(),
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
            ..Self::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::BackendKind;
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
}
