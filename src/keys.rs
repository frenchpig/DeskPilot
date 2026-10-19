//! Atajos configurables. Los valores por defecto evitan los de Zellij (Ctrl+p/t/n/h/s/o/g/q, Alt+n/f/i/o/flechas…).

use crossterm::event::{KeyCode, KeyEvent, KeyModifiers};

use crate::config::KeysCfg;

/// Comandos de la aplicación que tienen atajo propio.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cmd {
    NewSession,
    CloseTab,
    NextTab,
    PrevTab,
    /// Primera sesión del proyecto siguiente / anterior.
    NextProject,
    PrevProject,
    /// Muestra u oculta el árbol lateral de proyectos.
    ToggleTree,
    ChatMode,
    /// Pasa al siguiente tema de toda la app.
    Theme,
    Quit,
    Interrupt,
    PermAllow,
    PermDeny,
    PermMode,
    Restart,
    Model,
    Plans,
    Docs,
    Swarm,
    /// Worktrees del proyecto activo.
    Worktrees,
    PasteImage,
    CopyLast,
    Search,
    SelectMode,
    ChatUp,
    ChatDown,
    PanelUp,
    PanelDown,
    Settings,
    TeamMenu,
    Missions,
    TeamSend,
    /// Renombra la pestaña activa.
    RenameSession,
}

/// Una combinación de teclas.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeySpec {
    code: KeyCode,
    mods: KeyModifiers,
}

fn named_key(name: &str) -> Option<KeyCode> {
    let code = match name {
        "enter" => KeyCode::Enter,
        "esc" | "escape" => KeyCode::Esc,
        "tab" => KeyCode::Tab,
        "backspace" => KeyCode::Backspace,
        "delete" | "del" => KeyCode::Delete,
        "insert" => KeyCode::Insert,
        "home" => KeyCode::Home,
        "end" => KeyCode::End,
        "pageup" | "pgup" => KeyCode::PageUp,
        "pagedown" | "pgdn" | "pgdown" => KeyCode::PageDown,
        "left" => KeyCode::Left,
        "right" => KeyCode::Right,
        "up" => KeyCode::Up,
        "down" => KeyCode::Down,
        "space" => KeyCode::Char(' '),
        other => {
            if let Some(n) = other.strip_prefix('f').and_then(|n| n.parse::<u8>().ok()) {
                return (1..=12).contains(&n).then_some(KeyCode::F(n));
            }
            let mut chars = other.chars();
            return match (chars.next(), chars.next()) {
                (Some(c), None) => Some(KeyCode::Char(c)),
                _ => None,
            };
        }
    };
    Some(code)
}

fn modifier(name: &str) -> Option<KeyModifiers> {
    match name {
        "ctrl" | "control" => Some(KeyModifiers::CONTROL),
        "alt" | "meta" => Some(KeyModifiers::ALT),
        "shift" => Some(KeyModifiers::SHIFT),
        _ => None,
    }
}

impl KeySpec {
    /// Interpreta `"ctrl+w"`, `"alt+pageup"`, `"f2"`…
    ///
    /// @param text combinación escrita en el config.
    /// @returns la combinación, o el motivo legible si no es válida o taparía el tecleo normal.
    pub fn parse(text: &str) -> Result<KeySpec, String> {
        let lower = text.trim().to_lowercase();
        let parts: Vec<&str> = lower.split('+').map(str::trim).collect();
        let Some((key, mods)) = parts.split_last() else { return Err(format!("atajo vacío: '{text}'")) };
        let mut flags = KeyModifiers::NONE;
        for m in mods {
            flags |= modifier(m).ok_or_else(|| format!("modificador desconocido '{m}' en '{text}'"))?;
        }
        let mut code = named_key(key).ok_or_else(|| format!("tecla desconocida '{key}' en '{text}'"))?;
        // Los terminales mandan Shift+Tab como BackTab, con o sin el modificador Shift.
        if code == KeyCode::Tab && flags.contains(KeyModifiers::SHIFT) {
            code = KeyCode::BackTab;
            flags.remove(KeyModifiers::SHIFT);
        }
        let types_text = matches!(code, KeyCode::Char(_) | KeyCode::Enter | KeyCode::Backspace | KeyCode::Tab | KeyCode::Esc | KeyCode::Delete);
        if types_text && !flags.intersects(KeyModifiers::CONTROL | KeyModifiers::ALT) {
            return Err(format!("'{text}' taparía el tecleo normal: usa Ctrl o Alt, o una tecla F"));
        }
        Ok(KeySpec { code, mods: flags })
    }

    /// Si el evento es esta combinación (ignora `Shift` salvo que el atajo lo pida).
    pub fn matches(&self, key: &KeyEvent) -> bool {
        let mask = if self.mods.contains(KeyModifiers::SHIFT) { KeyModifiers::all() } else { KeyModifiers::all() - KeyModifiers::SHIFT };
        let code_ok = match (self.code, key.code) {
            (KeyCode::Char(a), KeyCode::Char(b)) => a.eq_ignore_ascii_case(&b),
            (a, b) => a == b,
        };
        code_ok && (key.modifiers & mask) == self.mods
    }

    /// Texto para el pie de pantalla: `Ctrl+W`, `F2`, `Alt+PgUp`.
    pub fn label(&self) -> String {
        let mut out = String::new();
        for (flag, name) in [(KeyModifiers::CONTROL, "Ctrl+"), (KeyModifiers::ALT, "Alt+"), (KeyModifiers::SHIFT, "Shift+")] {
            if self.mods.contains(flag) {
                out.push_str(name);
            }
        }
        out.push_str(&match self.code {
            KeyCode::F(n) => format!("F{n}"),
            KeyCode::BackTab => "Shift+Tab".into(),
            KeyCode::PageUp => "PgUp".into(),
            KeyCode::PageDown => "PgDn".into(),
            KeyCode::Char(' ') => "Espacio".into(),
            KeyCode::Char(c) => c.to_ascii_uppercase().to_string(),
            KeyCode::Left => "←".into(),
            KeyCode::Right => "→".into(),
            KeyCode::Up => "↑".into(),
            KeyCode::Down => "↓".into(),
            other => format!("{other:?}"),
        });
        out
    }
}

/// Nombre del atajo ya asignado que usa la misma combinación, si lo hay.
///
/// @param binds atajos asignados hasta ahora, en el mismo orden que `table`.
/// @param table tabla completa `(comando, nombre, texto)`.
/// @param spec combinación nueva.
fn taken_by(binds: &[(Cmd, KeySpec)], table: &[(Cmd, &'static str, &String)], spec: &KeySpec) -> Option<&'static str> {
    binds.iter().position(|(_, s)| s == spec).map(|i| table[i].1)
}

/// Todos los atajos de la app, ya validados.
#[derive(Debug, Clone)]
pub struct Keymap {
    binds: Vec<(Cmd, KeySpec)>,
    goto_mods: KeyModifiers,
}

impl Keymap {
    /// Arma el mapa desde el config y valida que no haya atajos repetidos.
    ///
    /// @param cfg sección `[keys]`.
    /// @returns el mapa, o el primer error legible.
    pub fn from_cfg(cfg: &KeysCfg) -> Result<Keymap, String> {
        let table = [
            (Cmd::NewSession, "new_session", &cfg.new_session),
            (Cmd::CloseTab, "close_tab", &cfg.close_tab),
            (Cmd::NextTab, "next_tab", &cfg.next_tab),
            (Cmd::PrevTab, "prev_tab", &cfg.prev_tab),
            (Cmd::NextProject, "next_project", &cfg.next_project),
            (Cmd::PrevProject, "prev_project", &cfg.prev_project),
            (Cmd::ToggleTree, "toggle_tree", &cfg.toggle_tree),
            (Cmd::ChatMode, "chat_mode", &cfg.chat_mode),
            (Cmd::Theme, "theme", &cfg.theme),
            (Cmd::Quit, "quit", &cfg.quit),
            (Cmd::Interrupt, "interrupt", &cfg.interrupt),
            (Cmd::PermAllow, "perm_allow", &cfg.perm_allow),
            (Cmd::PermDeny, "perm_deny", &cfg.perm_deny),
            (Cmd::PermMode, "perm_mode", &cfg.perm_mode),
            (Cmd::Restart, "restart", &cfg.restart),
            (Cmd::Model, "model", &cfg.model),
            (Cmd::Plans, "plans", &cfg.plans),
            (Cmd::Docs, "docs", &cfg.docs),
            (Cmd::Swarm, "swarm", &cfg.swarm),
            (Cmd::Worktrees, "worktrees", &cfg.worktrees),
            (Cmd::PasteImage, "paste_image", &cfg.paste_image),
            (Cmd::CopyLast, "copy_last", &cfg.copy_last),
            (Cmd::Search, "search", &cfg.search),
            (Cmd::SelectMode, "select_mode", &cfg.select_mode),
            (Cmd::ChatUp, "chat_up", &cfg.chat_up),
            (Cmd::ChatDown, "chat_down", &cfg.chat_down),
            (Cmd::PanelUp, "panel_up", &cfg.panel_up),
            (Cmd::PanelDown, "panel_down", &cfg.panel_down),
            (Cmd::Settings, "settings", &cfg.settings),
            (Cmd::TeamMenu, "team_menu", &cfg.team_menu),
            (Cmd::Missions, "missions", &cfg.missions),
            (Cmd::TeamSend, "team_send", &cfg.team_send),
            (Cmd::RenameSession, "rename_session", &cfg.rename_session),
        ];
        let mut binds: Vec<(Cmd, KeySpec)> = Vec::new();
        for (cmd, name, text) in table {
            let spec = KeySpec::parse(text).map_err(|e| format!("keys.{name}: {e}"))?;
            if let Some(other) = taken_by(&binds, &table, &spec) {
                return Err(format!("keys.{name} y keys.{other} usan el mismo atajo ({})", spec.label()));
            }
            binds.push((cmd, spec));
        }
        let goto = KeySpec::parse(&format!("{}+1", cfg.goto_tab_modifier)).map_err(|e| format!("keys.goto_tab_modifier: {e}"))?;
        Ok(Keymap { binds, goto_mods: goto.mods })
    }

    /// Comando asociado a la tecla, si lo hay. Gana el atajo con los mismos modificadores exactos,
    /// así `Shift+F5` no cae en el de `F5` cuando ambos están asignados.
    pub fn cmd(&self, key: &KeyEvent) -> Option<Cmd> {
        let exact = self.binds.iter().find(|(_, s)| s.matches(key) && s.mods == key.modifiers);
        exact.or_else(|| self.binds.iter().find(|(_, s)| s.matches(key))).map(|(c, _)| *c)
    }

    /// Pestaña (0-8) si la tecla es el modificador de ir-a-pestaña más un dígito.
    pub fn goto_tab(&self, key: &KeyEvent) -> Option<usize> {
        let mask = KeyModifiers::all() - KeyModifiers::SHIFT;
        match key.code {
            KeyCode::Char(d @ '1'..='9') if (key.modifiers & mask) == self.goto_mods => Some(d as usize - '1' as usize),
            _ => None,
        }
    }

    /// Texto del atajo de un comando.
    pub fn label(&self, cmd: Cmd) -> String {
        self.binds.iter().find(|(c, _)| *c == cmd).map(|(_, s)| s.label()).unwrap_or_default()
    }

    /// Texto del modificador de ir-a-pestaña, p. ej. `Alt+1..9`.
    pub fn goto_label(&self) -> String {
        KeySpec { code: KeyCode::Char('1'), mods: self.goto_mods }.label().replace('1', "1..9")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crossterm::event::{KeyEventKind, KeyEventState};

    fn press(code: KeyCode, mods: KeyModifiers) -> KeyEvent {
        KeyEvent { code, modifiers: mods, kind: KeyEventKind::Press, state: KeyEventState::NONE }
    }

    #[test]
    fn parsea_combinaciones_y_rechaza_las_que_tapan_el_tecleo() {
        assert_eq!(KeySpec::parse("Ctrl+W").expect("ctrl+w").label(), "Ctrl+W");
        assert_eq!(KeySpec::parse("alt+pageup").expect("alt+pgup").label(), "Alt+PgUp");
        assert_eq!(KeySpec::parse("f2").expect("f2").label(), "F2");
        assert!(KeySpec::parse("a").is_err(), "una letra sola taparía el tecleo");
        assert!(KeySpec::parse("enter").is_err());
        assert!(KeySpec::parse("ctrl+").is_err());
        assert!(KeySpec::parse("f13").is_err());
        assert!(KeySpec::parse("hyper+x").is_err());
        assert!(KeySpec::parse("pageup").is_ok(), "las teclas de navegación no escriben texto");
    }

    #[test]
    fn coincide_ignorando_mayusculas_y_shift() {
        let spec = KeySpec::parse("ctrl+w").expect("spec");
        assert!(spec.matches(&press(KeyCode::Char('w'), KeyModifiers::CONTROL)));
        assert!(spec.matches(&press(KeyCode::Char('W'), KeyModifiers::CONTROL | KeyModifiers::SHIFT)));
        assert!(!spec.matches(&press(KeyCode::Char('w'), KeyModifiers::NONE)));
        assert!(!spec.matches(&press(KeyCode::Char('w'), KeyModifiers::CONTROL | KeyModifiers::ALT)));
    }

    #[test]
    fn con_shift_asignado_gana_el_atajo_exacto() {
        let map = Keymap::from_cfg(&KeysCfg::default()).expect("mapa");
        assert_eq!(map.cmd(&press(KeyCode::F(5), KeyModifiers::NONE)), Some(Cmd::PrevTab));
        assert_eq!(map.cmd(&press(KeyCode::F(5), KeyModifiers::SHIFT)), Some(Cmd::PrevProject));
        assert_eq!(map.cmd(&press(KeyCode::F(6), KeyModifiers::SHIFT)), Some(Cmd::NextProject));
        assert_eq!(map.cmd(&press(KeyCode::Char('p'), KeyModifiers::ALT)), Some(Cmd::ToggleTree));
        assert_eq!(map.cmd(&press(KeyCode::F(2), KeyModifiers::SHIFT)), Some(Cmd::TeamMenu));
    }

    #[test]
    fn shift_tab_coincide_con_backtab() {
        let spec = KeySpec::parse("shift+tab").expect("shift+tab");
        assert_eq!(spec.label(), "Shift+Tab");
        assert!(spec.matches(&press(KeyCode::BackTab, KeyModifiers::SHIFT)));
        assert!(spec.matches(&press(KeyCode::BackTab, KeyModifiers::NONE)));
        assert!(!spec.matches(&press(KeyCode::Tab, KeyModifiers::NONE)));
    }

    #[test]
    fn el_mapa_por_defecto_evita_los_atajos_de_zellij() {
        let map = Keymap::from_cfg(&KeysCfg::default()).expect("mapa");
        let zellij = [
            ('p', KeyModifiers::CONTROL), ('t', KeyModifiers::CONTROL), ('n', KeyModifiers::CONTROL), ('h', KeyModifiers::CONTROL),
            ('s', KeyModifiers::CONTROL), ('o', KeyModifiers::CONTROL), ('g', KeyModifiers::CONTROL), ('q', KeyModifiers::CONTROL),
            ('n', KeyModifiers::ALT), ('f', KeyModifiers::ALT), ('i', KeyModifiers::ALT), ('o', KeyModifiers::ALT),
            ('h', KeyModifiers::ALT), ('j', KeyModifiers::ALT), ('k', KeyModifiers::ALT), ('l', KeyModifiers::ALT),
            ('[', KeyModifiers::ALT), (']', KeyModifiers::ALT), ('+', KeyModifiers::ALT), ('-', KeyModifiers::ALT), ('=', KeyModifiers::ALT),
        ];
        for (c, m) in zellij {
            assert_eq!(map.cmd(&press(KeyCode::Char(c), m)), None, "{m:?}+{c} es de Zellij");
        }
        for code in [KeyCode::Left, KeyCode::Right, KeyCode::Up, KeyCode::Down] {
            assert_eq!(map.cmd(&press(code, KeyModifiers::ALT)), None, "Alt+flecha es de Zellij");
        }
    }

    #[test]
    fn comandos_por_defecto_y_pestanas_por_numero() {
        let map = Keymap::from_cfg(&KeysCfg::default()).expect("mapa");
        assert_eq!(map.cmd(&press(KeyCode::F(2), KeyModifiers::NONE)), Some(Cmd::NewSession));
        assert_eq!(map.cmd(&press(KeyCode::Char('w'), KeyModifiers::CONTROL)), Some(Cmd::CloseTab));
        assert_eq!(map.cmd(&press(KeyCode::PageUp, KeyModifiers::ALT)), Some(Cmd::PanelUp));
        assert_eq!(map.cmd(&press(KeyCode::PageUp, KeyModifiers::NONE)), Some(Cmd::ChatUp));
        assert_eq!(map.goto_tab(&press(KeyCode::Char('3'), KeyModifiers::ALT)), Some(2));
        assert_eq!(map.goto_tab(&press(KeyCode::Char('3'), KeyModifiers::NONE)), None);
        assert_eq!(map.goto_label(), "Alt+1..9");
        assert_eq!(map.label(Cmd::Quit), "F10");
    }

    #[test]
    fn rechaza_atajos_repetidos_o_invalidos_con_el_nombre_del_campo() {
        let cfg = KeysCfg { quit: "f2".into(), ..KeysCfg::default() };
        let err = Keymap::from_cfg(&cfg).expect_err("repetido");
        assert!(err.contains("keys.quit") && err.contains("new_session"), "{err}");
        let bad = KeysCfg { close_tab: "x".into(), ..KeysCfg::default() };
        assert!(Keymap::from_cfg(&bad).expect_err("inválido").starts_with("keys.close_tab"));
    }
}
