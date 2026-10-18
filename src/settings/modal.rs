//! Estado, teclas y vista del panel CONFIG abierto.

use std::path::PathBuf;

use crossterm::event::{KeyCode, KeyEvent};
use toml::Value;

use super::{Field, KEY_FORMAT, Kind, catalog, fields, parse_value, section_label, show, step};
use crate::app::PAGE_STEP;
use crate::config::{CliOverrides, Config};
use crate::fuzzy;
use crate::input::{Editor, edit_query};
use crate::ui::picker::{ModalView, Tone};

/// Resultado de la última acción, en la línea de estado del panel.
#[derive(Debug, Clone, PartialEq)]
pub enum Status {
    Ok(String),
    Warn(String),
    Info(String),
}

/// Edición en curso de la opción seleccionada.
pub enum Editing {
    /// Texto libre (números, listas, atajos…).
    Text(Editor),
    /// Conjunto de valores (los modos disponibles).
    Set(SetEditor),
}

/// Lista de casillas: ←→ elige, Espacio activa o desactiva.
pub struct SetEditor {
    options: Vec<String>,
    on: Vec<bool>,
    cursor: usize,
}

impl SetEditor {
    /// Casillas con las opciones del catálogo (más las que ya tenga el valor y el catálogo no conozca).
    fn new(choices: &[&str], value: &Value) -> SetEditor {
        let current = catalog::strings(value);
        let mut options: Vec<String> = choices.iter().map(|c| c.to_string()).collect();
        options.extend(current.iter().filter(|c| !choices.contains(c)).map(|c| c.to_string()));
        let on = options.iter().map(|o| current.contains(&o.as_str())).collect();
        SetEditor { options, on, cursor: 0 }
    }

    fn move_by(&mut self, delta: isize) {
        let last = self.options.len().saturating_sub(1) as isize;
        self.cursor = (self.cursor as isize + delta).clamp(0, last) as usize;
    }

    fn toggle(&mut self) {
        if let Some(on) = self.on.get_mut(self.cursor) {
            *on = !*on;
        }
    }

    fn is_empty(&self) -> bool {
        !self.on.iter().any(|on| *on)
    }

    /// Los activos, en el orden del catálogo.
    fn value(&self) -> Value {
        Value::Array(self.options.iter().zip(&self.on).filter(|(_, on)| **on).map(|(o, _)| Value::String(o.clone())).collect())
    }

    /// `[x] auto  [ ] plan …` y la columna del cursor (dentro de la casilla elegida).
    fn line(&self) -> (String, usize) {
        let mut text = String::new();
        let mut cursor = 0;
        for (i, (option, on)) in self.options.iter().zip(&self.on).enumerate() {
            if i > 0 {
                text.push_str("  ");
            }
            if i == self.cursor {
                cursor = text.chars().count() + 1;
            }
            text.push_str(&format!("[{}] {option}", if *on { "x" } else { " " }));
        }
        (text, cursor)
    }
}

/// Qué tiene que hacer la app tras una tecla del panel.
#[derive(Debug, Clone, PartialEq)]
pub enum SettingsAction {
    None,
    Close,
    /// Guardar la opción seleccionada con este valor (`None` = volver al de por defecto).
    Apply(Option<Value>),
}

/// Estado del panel abierto.
pub struct SettingsModal {
    pub path: PathBuf,
    pub fields: Vec<Field>,
    pub query: String,
    /// Fila seleccionada entre las que coinciden con la búsqueda.
    pub sel: usize,
    pub editing: Option<Editing>,
    pub error: Option<String>,
    pub status: Option<Status>,
    /// Cambio peligroso a la espera de un segundo Enter: opción (`seccion.clave`) y valor (`None` = por defecto).
    pub confirm: Option<(String, Option<Value>)>,
    /// Índices de `fields` que coinciden con `query`, recalculados solo al cambiar la búsqueda o la lista.
    matches: Vec<usize>,
}

impl SettingsModal {
    pub fn new(path: PathBuf, cfg: &Config, overrides: &CliOverrides) -> SettingsModal {
        let mut m = SettingsModal { path, fields: fields(cfg, overrides), query: String::new(), sel: 0, editing: None, error: None, status: None, confirm: None, matches: Vec::new() };
        m.refilter();
        m
    }

    /// Recalcula las coincidencias con la búsqueda (por sección, nombre o valor) y ajusta la selección.
    fn refilter(&mut self) {
        let labels: Vec<String> = self.fields.iter().map(|f| format!("{} {} {}", section_label(f.section), f.label(), f.shown())).collect();
        self.matches = fuzzy::filter(&self.query, &labels);
        self.sel = self.sel.min(self.matches.len().saturating_sub(1));
    }

    pub fn selected(&self) -> Option<&Field> {
        self.matches.get(self.sel).map(|&i| &self.fields[i])
    }

    /// Mueve la selección; al cambiar de opción se olvidan el error y el estado anteriores.
    pub fn move_by(&mut self, delta: isize) {
        let n = self.matches.len();
        if n > 0 {
            self.sel = (self.sel as isize + delta).clamp(0, n as isize - 1) as usize;
            self.error = None;
            self.status = None;
        }
    }

    /// Recarga la lista tras guardar o recargar el archivo, manteniendo la fila seleccionada.
    pub fn refresh(&mut self, cfg: &Config, overrides: &CliOverrides) {
        self.fields = fields(cfg, overrides);
        self.editing = None;
        self.error = None;
        self.confirm = None;
        self.refilter();
    }

    /// Actualiza los valores tras un cambio externo del archivo sin perder la edición en curso ni la fila elegida.
    pub fn reload(&mut self, cfg: &Config, overrides: &CliOverrides) {
        let label = self.selected().map(Field::label);
        self.fields = fields(cfg, overrides);
        self.confirm = None;
        self.refilter();
        if let Some(pos) = label.and_then(|l| self.matches.iter().position(|&i| self.fields[i].label() == l)) {
            self.sel = pos;
        }
        if self.editing.is_some() {
            self.status = Some(Status::Info("el archivo cambió fuera del panel: los valores se actualizaron y tu edición sigue".into()));
        }
    }

    /// Procesa una tecla.
    ///
    /// @param key tecla pulsada.
    /// @param cfg configuración vigente (modos disponibles para rotar).
    /// @returns lo que la app tiene que hacer (guardar, cerrar o nada).
    pub fn handle_key(&mut self, key: &KeyEvent, cfg: &Config) -> SettingsAction {
        match self.editing.take() {
            Some(Editing::Text(editor)) => self.text_key(key, editor),
            Some(Editing::Set(set)) => self.set_key(key, set),
            None => self.list_key(key, cfg),
        }
    }

    fn cancel_edit(&mut self) {
        self.editing = None;
        self.error = None;
        self.confirm = None;
        self.status = Some(Status::Info("edición cancelada".into()));
    }

    /// Teclas del editor de texto: Enter valida y pide guardar (el editor sigue abierto hasta que se guarde).
    fn text_key(&mut self, key: &KeyEvent, mut editor: Editor) -> SettingsAction {
        match key.code {
            KeyCode::Esc => {
                self.cancel_edit();
                return SettingsAction::None;
            }
            KeyCode::Enter => {
                let parsed = self.selected().map(|f| parse_value(&f.kind, &editor.text()).map_err(|e| format!("{}: {e} (actual: {})", f.label(), f.shown())));
                self.editing = Some(Editing::Text(editor));
                return match parsed {
                    Some(Ok(value)) => SettingsAction::Apply(Some(value)),
                    Some(Err(e)) => {
                        self.error = Some(e);
                        SettingsAction::None
                    }
                    None => SettingsAction::None,
                };
            }
            _ => {
                editor.handle_key(*key);
                self.error = None;
                self.confirm = None;
            }
        }
        self.editing = Some(Editing::Text(editor));
        SettingsAction::None
    }

    /// Teclas del editor de casillas.
    fn set_key(&mut self, key: &KeyEvent, mut set: SetEditor) -> SettingsAction {
        let action = match key.code {
            KeyCode::Esc => {
                self.cancel_edit();
                return SettingsAction::None;
            }
            KeyCode::Left => {
                set.move_by(-1);
                SettingsAction::None
            }
            KeyCode::Right | KeyCode::Tab => {
                set.move_by(1);
                SettingsAction::None
            }
            KeyCode::Char(' ') => {
                set.toggle();
                self.error = None;
                self.confirm = None;
                SettingsAction::None
            }
            KeyCode::Enter if set.is_empty() => {
                self.error = Some("elige al menos uno (Espacio activa la casilla)".into());
                SettingsAction::None
            }
            KeyCode::Enter => SettingsAction::Apply(Some(set.value())),
            _ => SettingsAction::None,
        };
        self.editing = Some(Editing::Set(set));
        action
    }

    /// Teclas de la lista: buscar, moverse, rotar, editar, restaurar y confirmar.
    fn list_key(&mut self, key: &KeyEvent, cfg: &Config) -> SettingsAction {
        let pending = self.confirm.clone().filter(|(label, _)| self.selected().is_some_and(|f| f.label() == *label));
        if key.code == KeyCode::Enter
            && let Some((_, value)) = pending
        {
            return SettingsAction::Apply(value);
        }
        self.confirm = None;
        match key.code {
            KeyCode::Esc if !self.query.is_empty() => {
                self.query.clear();
                self.refilter();
            }
            KeyCode::Esc => return SettingsAction::Close,
            KeyCode::Up => self.move_by(-1),
            KeyCode::Down | KeyCode::Tab => self.move_by(1),
            KeyCode::PageUp => self.move_by(-(PAGE_STEP as isize)),
            KeyCode::PageDown => self.move_by(PAGE_STEP as isize),
            KeyCode::Left | KeyCode::Right => return self.rotate(key.code == KeyCode::Right, cfg),
            KeyCode::Enter => return self.activate(cfg),
            KeyCode::Delete => return SettingsAction::Apply(None),
            _ => {
                if edit_query(&mut self.query, key) {
                    self.sel = 0;
                    self.refilter();
                }
            }
        }
        SettingsAction::None
    }

    /// ←/→: valor anterior o siguiente de las opciones cerradas.
    fn rotate(&mut self, forward: bool, cfg: &Config) -> SettingsAction {
        let Some(field) = self.selected().cloned() else { return SettingsAction::None };
        if let Some(value) = step(&field, forward, cfg) {
            return SettingsAction::Apply(Some(value));
        }
        let why = if matches!(field.kind, Kind::Bool | Kind::Choice(_)) { format!("{}: no hay otra opción disponible hacia ese lado", field.label()) } else { "Enter para editar esta opción".to_string() };
        self.status = Some(Status::Info(why));
        SettingsAction::None
    }

    /// Enter: rota las cerradas, abre las casillas de un conjunto o el editor de texto.
    fn activate(&mut self, cfg: &Config) -> SettingsAction {
        let Some(field) = self.selected().cloned() else { return SettingsAction::None };
        self.error = None;
        self.status = None;
        match field.kind {
            Kind::Bool | Kind::Choice(_) => return self.rotate(true, cfg),
            Kind::Set(choices) => self.editing = Some(Editing::Set(SetEditor::new(choices, &field.value))),
            _ => {
                let mut editor = Editor::new();
                editor.set_text(&field.editable());
                self.editing = Some(Editing::Text(editor));
            }
        }
        SettingsAction::None
    }

    /// Filas visibles como texto plano: `Sección  clave  valor`.
    pub fn rows(&self) -> Vec<String> {
        self.cells().iter().map(|cells| cells.iter().map(|(text, _)| text.as_str()).collect()).collect()
    }

    /// Filas con estilo: la sección solo cuando cambia, el valor destacado, `●` si difiere del de por defecto.
    fn cells(&self) -> Vec<Vec<(String, Tone)>> {
        let mut previous = "";
        self.matches
            .iter()
            .map(|&i| {
                let f = &self.fields[i];
                let section = if f.section == previous { "" } else { section_label(f.section) };
                previous = f.section;
                let mut cells = vec![(format!("{section:<9} "), Tone::Info), (format!("{:<22} ", f.key), Tone::Normal), (value_text(f), Tone::Accent)];
                if f.modified() {
                    cells.push((" ●".into(), Tone::Warn));
                }
                if let Some(flag) = f.forced {
                    cells.push((format!(" ({flag})"), Tone::Muted));
                }
                cells
            })
            .collect()
    }

    /// Ayuda de la opción seleccionada: qué hace, formato, cuándo tiene efecto y valor por defecto.
    fn help_text(&self) -> String {
        let Some(f) = self.selected() else { return format!("sin coincidencias para «{}» · Esc limpia la búsqueda", self.query) };
        let mut parts: Vec<String> = Vec::new();
        if !f.help().is_empty() {
            parts.push(f.help().into());
        }
        if f.section == "keys" {
            parts.push(KEY_FORMAT.into());
        }
        parts.push(f.apply().label().into());
        if let Some(flag) = f.forced {
            parts.push(format!("{flag} lo fuerza en esta ejecución"));
        }
        if let Some(d) = f.default.as_ref().filter(|_| self.editing.is_some() || f.modified()) {
            parts.push(format!("por defecto: {}", show(d)));
        }
        parts.join(" · ")
    }

    /// Atajos del pie según lo que se esté haciendo.
    fn hints(&self) -> Vec<(String, String)> {
        let pairs: &[(&str, &str)] = match (&self.editing, self.confirm.is_some()) {
            (_, true) => &[("Enter", "confirmar"), ("otra tecla", "cancelar")],
            (Some(Editing::Set(_)), _) => &[("←→", "mover"), ("Espacio", "activa/desactiva"), ("Enter", "guarda"), ("Esc", "cancela")],
            (Some(Editing::Text(_)), _) if matches!(self.selected().map(|f| &f.kind), Some(Kind::List)) => &[("Enter", "guarda"), ("Esc", "cancela"), (",", "separa valores")],
            (Some(Editing::Text(_)), _) => &[("Enter", "guarda"), ("Esc", "cancela")],
            (None, _) => &[("↑↓", "elegir"), ("Enter", "editar"), ("←→", "cambiar"), ("Supr", "por defecto"), ("Esc", "cerrar"), ("escribe", "busca")],
        };
        pairs.iter().map(|(k, a)| (k.to_string(), a.to_string())).collect()
    }

    /// Vista del panel: buscador o editor, filas, ayuda, error, estado y atajos.
    pub fn view(&self) -> ModalView {
        let field = self.selected();
        let (input_label, input) = match (&self.editing, field) {
            (Some(Editing::Text(editor)), Some(f)) => (format!("{} = ", f.label()), (editor.text(), editor.cursor().1)),
            (Some(Editing::Set(set)), Some(f)) => (format!("{}: ", f.label()), set.line()),
            _ => ("buscar: ".to_string(), (self.query.clone(), self.query.chars().count())),
        };
        let status = self.status.as_ref().map(|s| match s {
            Status::Ok(t) => (Tone::Ok, t.clone()),
            Status::Warn(t) => (Tone::Warn, t.clone()),
            Status::Info(t) => (Tone::Info, t.clone()),
        });
        ModalView {
            title: format!("CONFIG {}/{} · {}", self.matches.len(), self.fields.len(), self.path.display()),
            rows: self.rows(),
            cells: self.cells(),
            selected: Some(self.sel),
            input_label,
            input: Some(input),
            error: self.error.clone(),
            help: Some(self.help_text()),
            status,
            hints: self.hints(),
            ..ModalView::default()
        }
    }
}

/// Valor de la fila: `‹ valor ›` en las cerradas, los activos en un conjunto.
fn value_text(f: &Field) -> String {
    match f.kind {
        Kind::Choice(_) => format!("‹ {} ›", f.shown()),
        Kind::Set(_) => catalog::strings(&f.value).join(" · "),
        _ => f.shown(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crossterm::event::KeyModifiers;

    fn key(code: KeyCode) -> KeyEvent {
        KeyEvent::new(code, KeyModifiers::NONE)
    }

    fn modal() -> SettingsModal {
        SettingsModal::new(PathBuf::from("/x"), &Config::default(), &CliOverrides::default())
    }

    fn search(m: &mut SettingsModal, text: &str) {
        for c in text.chars() {
            m.handle_key(&key(KeyCode::Char(c)), &Config::default());
        }
    }

    #[test]
    fn busca_por_seccion_y_valor() {
        let mut m = modal();
        search(&mut m, "cursor permission");
        assert_eq!(m.selected().map(|f| (f.section, f.key.as_str())), Some(("cursor", "permission_mode")));
        search(&mut m, "zzzz");
        assert!(m.view().help.is_some_and(|h| h.contains("sin coincidencias")));
    }

    #[test]
    fn el_editor_de_modos_activa_y_desactiva() {
        let cfg = Config::default();
        let mut m = modal();
        search(&mut m, "claude mode_cycle");
        m.handle_key(&key(KeyCode::Enter), &cfg);
        assert!(matches!(m.editing, Some(Editing::Set(_))));
        let (line, _) = m.view().input.expect("casillas");
        assert!(line.starts_with("[x] plan  [x] default") && line.contains("[ ] bypassPermissions"), "{line}");
        m.handle_key(&key(KeyCode::Char(' ')), &cfg);
        let action = m.handle_key(&key(KeyCode::Enter), &cfg);
        let SettingsAction::Apply(Some(Value::Array(items))) = action else { panic!("{action:?}") };
        let items: Vec<&str> = items.iter().filter_map(Value::as_str).collect();
        assert_eq!(items, ["default", "acceptEdits", "auto"], "plan desactivado, orden del catálogo");
        assert!(matches!(m.editing, Some(Editing::Set(_))), "sigue abierto hasta que se guarde");
    }

    #[test]
    fn no_acepta_un_conjunto_vacio() {
        let cfg = Config::default();
        let mut m = modal();
        search(&mut m, "cursor mode_cycle");
        m.handle_key(&key(KeyCode::Enter), &cfg);
        for _ in 0..4 {
            m.handle_key(&key(KeyCode::Char(' ')), &cfg);
            m.handle_key(&key(KeyCode::Right), &cfg);
        }
        assert_eq!(m.handle_key(&key(KeyCode::Enter), &cfg), SettingsAction::None);
        assert!(m.error.is_some());
    }

    #[test]
    fn el_error_de_formato_dice_el_campo_y_conserva_el_texto() {
        let cfg = Config::default();
        let mut m = modal();
        search(&mut m, "max_sessions");
        m.handle_key(&key(KeyCode::Enter), &cfg);
        m.handle_key(&key(KeyCode::Char('x')), &cfg);
        assert_eq!(m.handle_key(&key(KeyCode::Enter), &cfg), SettingsAction::None);
        assert!(m.error.as_deref().is_some_and(|e| e.contains("claude.max_sessions") && e.contains("actual: 12")), "{:?}", m.error);
        assert!(matches!(&m.editing, Some(Editing::Text(e)) if e.text() == "12x"));
        m.handle_key(&key(KeyCode::Esc), &cfg);
        assert_eq!(m.status, Some(Status::Info("edición cancelada".into())));
    }

    #[test]
    fn la_vista_marca_lo_modificado_y_avisa_del_formato_de_atajos() {
        let mut cfg = Config::default();
        cfg.keys.quit = "f11".into();
        let mut m = SettingsModal::new(PathBuf::from("/x"), &cfg, &CliOverrides::default());
        search(&mut m, "keys quit");
        let view = m.view();
        assert!(view.rows[m.sel].contains("f11 ●"), "{:?}", view.rows);
        let help = view.help.expect("ayuda");
        assert!(help.contains("sale de la app") && help.contains("formato: ctrl+w") && help.contains("por defecto: f10"), "{help}");
    }
}
