//! Preferencias de escritorio versionadas y separadas de perfiles de agentes.
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, os::unix::fs::OpenOptionsExt, path::{Path, PathBuf}};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Appearance {
    pub version: u32,
    pub theme: String,
    pub background: String,
    pub foreground: String,
    pub accent: String,
    pub muted: String,
    pub font_family: String,
    pub font_size: u16,
    pub tree_width: u16,
    pub panel_width: u16,
    pub spacing: u16,
    pub motion_ms: u16,
    pub reduced_motion: bool,
}

impl Default for Appearance {
    fn default() -> Self { Self::preset("v1.0") }
}

impl Appearance {
    pub fn preset(name: &str) -> Self {
        let (theme, background, foreground, accent, muted) = match name {
            "nordico" => (name, "#2e3440", "#e5e9f0", "#88c0d0", "#b7c3d7"),
            "ambar" => (name, "#0d0900", "#ffcc66", "#ffb000", "#c9a265"),
            "papel" => (name, "#faf6ee", "#2b2b2b", "#0b6e4f", "#6f6a5d"),
            "synthwave" => (name, "#1a1033", "#f2e9ff", "#ff5fd2", "#bda4e2"),
            "contraste" => (name, "#000000", "#ffffff", "#ffff00", "#c0c0c0"),
            _ => ("v1.0", "#101711", "#e5f3e9", "#00ff9c", "#9eb4a7"),
        };
        Self {
            version: 1, theme: theme.into(), background: background.into(), foreground: foreground.into(),
            accent: accent.into(), muted: muted.into(), font_family: String::new(), font_size: 15,
            tree_width: 236, panel_width: 270, spacing: 12, motion_ms: 160, reduced_motion: false,
        }
    }

    /// Rechaza versiones, colores y dimensiones que impidan operar la ventana.
    pub fn validate(&self) -> Result<(), String> {
        if self.version != 1 { return Err("versión de apariencia incompatible".into()); }
        if !["v1.0", "nordico", "ambar", "papel", "synthwave", "contraste"].contains(&self.theme.as_str()) {
            return Err("tema desconocido".into());
        }
        for color in [&self.background, &self.foreground, &self.accent, &self.muted] { parse_color(color)?; }
        if !(11..=24).contains(&self.font_size) || !(160..=360).contains(&self.tree_width)
            || !(180..=400).contains(&self.panel_width) || !(4..=24).contains(&self.spacing)
            || self.motion_ms > 1000 || self.font_family.len() > 128 || self.font_family.contains('\0') {
            return Err("tamaño, espaciado, fuente o velocidad fuera de rango".into());
        }
        Ok(())
    }

    /// Importa un archivo acotado; no modifica el archivo de preferencias.
    pub fn load(path: &Path) -> Result<Self, String> {
        let size = fs::metadata(path).map_err(|e| e.to_string())?.len();
        if size > 16_384 { return Err("archivo de apariencia demasiado grande".into()); }
        let value: Self = serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        value.validate()?;
        Ok(value)
    }

    /// Guarda atómicamente, conserva copia de la versión anterior y sincroniza el directorio.
    pub fn save(&self, path: &Path) -> Result<(), String> {
        self.validate()?;
        let parent = path.parent().ok_or("ruta de apariencia inválida")?;
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        if path.exists() { fs::copy(path, path.with_extension("json.bak")).map_err(|e| e.to_string())?; }
        let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
        let result = (|| -> Result<(), String> {
            let mut file = fs::OpenOptions::new().create_new(true).write(true).mode(0o600)
                .open(&temporary).map_err(|e| e.to_string())?;
            file.write_all(&serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
            file.sync_all().map_err(|e| e.to_string())?;
            fs::rename(&temporary, path).map_err(|e| e.to_string())?;
            fs::File::open(parent).and_then(|f| f.sync_all()).map_err(|e| e.to_string())
        })();
        if result.is_err() { let _ = fs::remove_file(&temporary); }
        result
    }
}

pub fn path() -> Result<PathBuf, String> {
    let directory = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|p| PathBuf::from(p).join(".config")))
        .ok_or("falta directorio de configuración")?;
    Ok(directory.join("agent-team-claude/desktop.json"))
}

pub fn parse_color(color: &str) -> Result<slint::Color, String> {
    if color.len() != 7 || !color.starts_with('#') || !color[1..].bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("usa colores #rrggbb".into());
    }
    let value = u32::from_str_radix(&color[1..], 16).map_err(|e| e.to_string())?;
    Ok(slint::Color::from_rgb_u8((value >> 16) as u8, (value >> 8) as u8, value as u8))
}

/// Conecta edición transaccional: guardar confirma, cancelar repone lo persistido.
pub fn bind(ui: &crate::DesktopWindow, software: bool) -> Result<(), String> {
    use std::{cell::RefCell, rc::Rc};
    let path = path()?;
    let initial = if path.exists() { Appearance::load(&path)? } else { Appearance::default() };
    apply(ui, &initial, software)?;
    let saved = Rc::new(RefCell::new(initial.clone()));
    let preview = Rc::new(RefCell::new(initial));
    {
        let weak = ui.as_weak();
        let preview = preview.clone();
        ui.on_choose_theme(move |name| {
            if let Some(ui) = weak.upgrade() {
                let theme = Appearance::preset(name.as_str());
                if let Err(e) = apply(&ui, &theme, software) { ui.set_error(e.into()); }
                *preview.borrow_mut() = theme;
            }
        });
    }
    {
        let weak = ui.as_weak();
        let preview = preview.clone();
        ui.on_set_reduced_motion(move |value| {
            preview.borrow_mut().reduced_motion = value;
            if let Some(ui) = weak.upgrade() { ui.set_reduced_motion(value || software); }
        });
    }
    let weak = ui.as_weak();
    ui.on_appearance_action(move |action| {
        let Some(ui) = weak.upgrade() else { return };
        let result = (|| -> Result<(), String> {
            let mut candidate = preview.borrow().clone();
            candidate.background = ui.get_background_input().to_string();
            candidate.foreground = ui.get_foreground_input().to_string();
            candidate.accent = ui.get_accent_input().to_string();
            candidate.font_family = ui.get_text_family().to_string();
            candidate.font_size = u16::try_from(ui.get_text_size()).map_err(|e| e.to_string())?;
            candidate.tree_width = u16::try_from(ui.get_tree_size()).map_err(|e| e.to_string())?;
            candidate.panel_width = u16::try_from(ui.get_panel_size()).map_err(|e| e.to_string())?;
            candidate.spacing = u16::try_from(ui.get_gap()).map_err(|e| e.to_string())?;
            candidate.motion_ms = u16::try_from(ui.get_motion_ms()).map_err(|e| e.to_string())?;
            match action.as_str() {
                "cancel" => {
                    candidate = saved.borrow().clone();
                    ui.set_appearance_open(false);
                }
                "reset" => candidate = Appearance::default(),
                "import" => candidate = Appearance::load(Path::new(ui.get_appearance_path().as_str()))?,
                "export" => candidate.save(Path::new(ui.get_appearance_path().as_str()))?,
                "save" => {
                    candidate.save(&path)?;
                    *saved.borrow_mut() = candidate.clone();
                    ui.set_appearance_open(false);
                }
                "preview" => {}
                _ => return Err("acción de apariencia desconocida".into()),
            }
            apply(&ui, &candidate, software)?;
            *preview.borrow_mut() = candidate;
            Ok(())
        })();
        if let Err(error) = result { ui.set_error(error.into()); }
    });
    Ok(())
}

fn apply(ui: &crate::DesktopWindow, value: &Appearance, software: bool) -> Result<(), String> {
    value.validate()?;
    ui.set_surface(parse_color(&value.background)?);
    let background = parse_color(&value.background)?;
    ui.set_dark_controls((u32::from(background.red()) * 299 + u32::from(background.green()) * 587 + u32::from(background.blue()) * 114) < 128_000);
    ui.set_foreground(parse_color(&value.foreground)?);
    ui.set_accent(parse_color(&value.accent)?);
    ui.set_muted(parse_color(&value.muted)?);
    ui.set_background_input(value.background.as_str().into());
    ui.set_foreground_input(value.foreground.as_str().into());
    ui.set_accent_input(value.accent.as_str().into());
    ui.set_text_family(value.font_family.as_str().into());
    ui.set_text_size(value.font_size.into());
    ui.set_tree_size(value.tree_width.into());
    ui.set_panel_size(value.panel_width.into());
    ui.set_gap(value.spacing.into());
    ui.set_motion_ms(value.motion_ms.into());
    ui.set_reduced_motion(value.reduced_motion || software);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn presets_are_valid_and_import_rejects_unknown_fields() {
        for name in ["v1.0", "nordico", "ambar", "papel", "synthwave", "contraste"] {
            let preset = Appearance::preset(name);
            preset.validate().unwrap();
            let bytes = serde_json::to_vec(&preset).unwrap();
            assert_eq!(serde_json::from_slice::<Appearance>(&bytes).unwrap(), preset);
        }
        assert!(serde_json::from_str::<Appearance>(r#"{"execute":"bad"}"#).is_err());
        assert!(parse_color("#12345g").is_err());
        assert!(parse_color("éabcde").is_err());
        let invalid = Appearance { panel_width: 5000, ..Default::default() };
        assert!(invalid.validate().is_err());
    }
}
