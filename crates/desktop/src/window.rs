//! Fachada tipada sobre las APIs públicas del intérprete Slint.
//! Permite componer imports visuales al arrancar sin APIs internas de incrustación.
use slint::{ComponentHandle, MapModel, Model, ModelRc, SharedString};
use slint_interpreter::{Compiler, ComponentInstance, Struct, Value};
use crate::{ChatRow, SessionRow, PluginRow, QuestionRow};

pub struct DesktopWindow(ComponentInstance);
pub struct WeakWindow(slint::Weak<ComponentInstance>);
impl WeakWindow {
    pub fn upgrade(&self) -> Option<DesktopWindow> { self.0.upgrade().map(DesktopWindow) }
}

macro_rules! string {
    ($setter:ident, -, $name:literal) => {
        pub fn $setter(&self, value: SharedString) { self.set($name, Value::String(value)); }
    };
    (-, $getter:ident, $name:literal) => {
        pub fn $getter(&self) -> SharedString {
            match self.0.get_property($name).expect("propiedad declarada") {
                Value::String(value) => value, _ => unreachable!("tipo comprobado al compilar"),
            }
        }
    };
    ($setter:ident, $getter:ident, $name:literal) => {
        pub fn $setter(&self, value: SharedString) { self.set($name, Value::String(value)); }
        pub fn $getter(&self) -> SharedString {
            match self.0.get_property($name).expect("propiedad declarada") {
                Value::String(value) => value, _ => unreachable!("tipo comprobado al compilar"),
            }
        }
    };
}

fn test_value(value: &serde_json::Value) -> Result<Value, String> {
    match value {
        serde_json::Value::Bool(value) => Ok(Value::Bool(*value)),
        serde_json::Value::String(value) => Ok(Value::String(value.as_str().into())),
        serde_json::Value::Number(value) => value.as_f64().map(Value::Number).ok_or("número inválido".into()),
        _ => Err("las pruebas aceptan propiedades y argumentos primitivos".into()),
    }
}
macro_rules! boolean {
    ($setter:ident, $name:literal) => {
        pub fn $setter(&self, value: bool) { self.set($name, Value::Bool(value)); }
    };
}
macro_rules! integer {
    ($setter:ident, $getter:ident, $name:literal) => {
        pub fn $setter(&self, value: i32) { self.set($name, Value::Number(value.into())); }
        pub fn $getter(&self) -> i32 {
            match self.0.get_property($name).expect("propiedad declarada") {
                Value::Number(value) => value as i32, _ => unreachable!("tipo comprobado al compilar"),
            }
        }
    };
}
macro_rules! color {
    ($setter:ident, $name:literal) => {
        pub fn $setter(&self, value: slint::Color) { self.set($name, Value::Brush(value.into())); }
    };
}
macro_rules! action {
    ($method:ident, $name:literal) => {
        pub fn $method(&self, callback: impl Fn() + 'static) {
            self.0.set_callback($name, move |_| { callback(); Value::Void }).expect("callback declarada");
        }
    };
}
macro_rules! text_action {
    ($method:ident, $name:literal) => {
        pub fn $method(&self, callback: impl Fn(SharedString) + 'static) {
            self.0.set_callback($name, move |args| {
                if let Some(Value::String(value)) = args.first() { callback(value.clone()); }
                Value::Void
            }).expect("callback declarada");
        }
    };
}

impl DesktopWindow {
    /// Compila la composición con el intérprete público; los diagnósticos impiden arrancar una UI inválida.
    pub fn new() -> Result<Self, Box<dyn std::error::Error>> {
        let plugins = if std::env::args().any(|arg| arg == "--safe-mode") { vec![] } else { crate::plugins::installed()? };
        let source = crate::plugins::compose(include_str!("../ui/main.slint"), &plugins)?;
        let mut compiler = Compiler::new();
        compiler.set_style("fluent".into());
        let mut sources = crate::plugins::sources(&plugins)?;
        sources.insert("/agent-team-embedded/composer.slint".into(), include_str!("../ui/composer.slint").into());
        sources.insert("/agent-team-embedded/types.slint".into(), include_str!("../ui/types.slint").into());
        compiler.set_file_loader(move |path| {
            let result = sources.get(path).cloned().ok_or_else(|| std::io::Error::new(std::io::ErrorKind::PermissionDenied, "import no declarado"));
            Box::pin(async move { Some(result) })
        });
        let result = pollster::block_on(compiler.build_from_source(source, "/agent-team-embedded/desktop.slint".into()));
        let definition = result.component("DesktopWindow").ok_or_else(|| {
            result.diagnostics().map(|d| d.to_string()).collect::<Vec<_>>().join("\n")
        })?;
        Ok(Self(definition.create()?))
    }
    pub fn as_weak(&self) -> WeakWindow { WeakWindow(self.0.as_weak()) }
    /// Adaptadores de pruebas explícitas: solo tipos primitivos y APIs públicas.
    pub fn test_set(&self, property: &str, value: &serde_json::Value) -> Result<(), String> {
        self.0.set_property(property, test_value(value)?).map_err(|error| error.to_string())
    }
    pub fn test_get(&self, property: &str) -> Result<serde_json::Value, String> {
        match self.0.get_property(property).map_err(|error| error.to_string())? {
            Value::Bool(value) => Ok(serde_json::json!(value)),
            Value::String(value) => Ok(serde_json::json!(value.as_str())),
            Value::Number(value) if value.fract() == 0.0 => Ok(serde_json::json!(value as i64)),
            Value::Number(value) => Ok(serde_json::json!(value)),
            Value::Model(value) => Ok(serde_json::json!({"rows":value.row_count()})),
            _ => Err(format!("propiedad no primitiva: {property}")),
        }
    }
    pub fn test_invoke(&self, callback: &str, args: &[serde_json::Value]) -> Result<(), String> {
        let args = args.iter().map(test_value).collect::<Result<Vec<_>, _>>()?;
        self.0.invoke(callback, &args).map(|_| ()).map_err(|error| error.to_string())
    }
    pub fn run(&self) -> Result<(), slint::PlatformError> { self.0.run() }
    pub fn native(&self) -> &slint::Window { self.0.window() }
    pub fn focus_composer(&self) {
        let next = match self.0.get_property("composer-focus") { Ok(Value::Number(value)) => value + 1.0, _ => 1.0 };
        self.set("composer-focus", Value::Number(next));
    }
    pub fn screenshot(&self, path: &std::path::Path) -> Result<(), String> {
        let buffer = self.0.window().take_snapshot().map_err(|e| e.to_string())?;
        image::save_buffer(path, buffer.as_bytes(), buffer.width(), buffer.height(), image::ColorType::Rgba8)
            .map_err(|e| e.to_string())
    }
    /// Abre una vista para la captura automatizada sin enviar entrada al escritorio del usuario.
    pub fn screenshot_view(&self, view: &str) -> Result<(), String> {
        if view == "chat" { return Ok(()); }
        self.set(&format!("{view}-open"), Value::Bool(true));
        let callback = match view {
            "settings" => Some(("settings-action", vec![Value::String("load".into())])),
            "missions" => Some(("mission-action", vec![Value::String("refresh".into()), Value::String("".into())])),
            _ => None,
        };
        if let Some((name, arguments)) = callback {
            self.0.invoke(name, &arguments).map_err(|error| format!("{error:?}"))?;
        }
        Ok(())
    }
    fn set(&self, property: &str, value: Value) {
        self.0.set_property(property, value).expect("propiedad y tipo declarados");
    }

    string!(set_directory, get_directory, "directory");
    string!(-, get_project_name, "project-name");
    string!(-, get_project_path, "project-path");
    text_action!(on_project_action, "project-action");
    text_action!(on_project_search, "project-search");
    pub fn set_projects(&self, rows: Vec<SessionRow>) {
        self.set("projects", Value::Model(ModelRc::new(slint::VecModel::from(rows.into_iter().map(|row| {
            Value::Struct(Struct::from_iter([
                ("id".into(), Value::String(row.id)), ("label".into(), Value::String(row.label)),
                ("detail".into(), Value::String(row.detail)),
            ]))
        }).collect::<Vec<_>>()))));
    }
    string!(set_profile_path, get_profile_path, "profile-path");
    string!(-, get_setting_section, "setting-section");
    string!(-, get_setting_key, "setting-key");
    string!(-, get_setting_value, "setting-value");
    string!(set_setting_preview, -, "setting-preview");
    boolean!(set_setting_save_ready, "setting-save-ready");
    text_action!(on_settings_action, "settings-action");
    text_action!(on_settings_search, "settings-search");
    pub fn get_setting_confirm(&self) -> bool {
        matches!(self.0.get_property("setting-confirm"), Ok(Value::Bool(true)))
    }
    string!(set_mission_detail, -, "mission-detail");
    string!(-, get_mission_team, "mission-team");
    string!(-, get_mission_provider, "mission-provider");
    string!(-, get_mission_model, "mission-model");
    string!(-, get_mission_text, "mission-text");
    string!(-, get_mission_task, "mission-task");
    string!(-, get_retry_provider, "retry-provider");
    string!(-, get_retry_model, "retry-model");
    pub fn get_retry_fresh(&self) -> bool {
        matches!(self.0.get_property("retry-fresh"), Ok(Value::Bool(true)))
    }
    pub fn set_mission_tasks(&self, rows: Vec<crate::MissionTaskRow>) {
        self.set("mission-tasks", Value::Model(ModelRc::new(slint::VecModel::from(rows.into_iter().map(|row| Value::Struct(Struct::from_iter([
            ("id".into(), Value::String(row.id)), ("label".into(), Value::String(row.label)),
            ("detail".into(), Value::String(row.detail)), ("offset".into(), Value::Number(row.offset as f64)),
            ("span".into(), Value::Number(row.span as f64)),
        ]))).collect::<Vec<_>>()))));
    }
    string!(set_team_name, get_team_name, "team-name");
    string!(set_team_detail, -, "team-detail");
    string!(set_mission_pending, -, "mission-pending");
    boolean!(set_mission_is_question, "mission-is-question");
    pub fn on_mission_question(&self, callback: impl Fn(SharedString, SharedString) + 'static) {
        self.0.set_callback("mission-question", move |args| {
            if let [Value::String(key), Value::String(value)] = args { callback(key.clone(), value.clone()); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn set_mission_questions(&self, model: ModelRc<QuestionRow>) {
        self.set("mission-questions", Value::Model(ModelRc::new(MapModel::new(model, |row| {
            Value::Struct(Struct::from_iter([
                ("id".into(), Value::String(row.id)), ("prompt".into(), Value::String(row.prompt)),
                ("multi".into(), Value::Bool(row.multi)), ("secret".into(), Value::Bool(row.secret)),
                ("options".into(), Value::Model(ModelRc::new(MapModel::new(row.options, Value::String)))),
            ]))
        }))));
    }
    string!(-, get_member_id, "member-id");
    string!(-, get_member_name, "member-name");
    string!(-, get_member_path, "member-path");
    string!(-, get_member_model, "member-model");
    string!(-, get_member_provider, "member-provider");
    pub fn get_mission_reconciled(&self) -> bool {
        matches!(self.0.get_property("mission-reconciled"), Ok(Value::Bool(true)))
    }
    boolean!(set_mission_starting, "mission-starting");
    boolean!(set_mission_active, "mission-active");
    boolean!(set_mission_paused, "mission-paused");
    boolean!(set_mission_approval, "mission-approval");
    pub fn on_mission_action(&self, callback: impl Fn(SharedString, SharedString) + 'static) {
        self.0.set_callback("mission-action", move |args| {
            if let [Value::String(action), Value::String(value)] = args { callback(action.clone(), value.clone()); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn set_missions(&self, rows: Vec<crate::MissionRow>) {
        self.set("missions", Value::Model(ModelRc::new(slint::VecModel::from(rows.into_iter().map(|row| Value::Struct(Struct::from_iter([
            ("id".into(), Value::String(row.id)), ("label".into(), Value::String(row.label)),
        ]))).collect::<Vec<_>>()))));
    }
    pub fn set_settings(&self, rows: Vec<crate::SettingRow>) {
        let rows = rows.into_iter().map(|row| Value::Struct(Struct::from_iter([
            ("id".into(), Value::String(row.id)), ("section".into(), Value::String(row.section)),
            ("key".into(), Value::String(row.key)), ("value".into(), Value::String(row.value)),
            ("help".into(), Value::String(row.help)), ("apply".into(), Value::String(row.apply)),
        ]))).collect::<Vec<_>>();
        self.set("settings", Value::Model(ModelRc::new(slint::VecModel::from(rows))));
    }
    string!(set_draft, get_draft, "draft");
    pub fn get_draft_cursor(&self) -> i32 {
        match self.0.get_property("draft-cursor") {
            Ok(Value::Number(value)) => value as i32, _ => 0,
        }
    }
    pub fn place_cursor(&self, offset: usize) {
        self.set("cursor-target", Value::Number(offset as f64));
        let Value::Number(previous) = self.0.get_property("cursor-request").expect("contador declarado") else { return };
        self.set("cursor-request", Value::Number(previous + 1.0));
    }
    pub fn on_input_history(&self, callback: impl Fn(i32) + 'static) {
        self.0.set_callback("input-history", move |args| {
            if let [Value::Number(direction)] = args { callback(*direction as i32); }
            Value::Void
        }).expect("callback declarada");
    }
    boolean!(set_follow_conversation, "follow-conversation");
    pub fn reading_position(&self) -> (f64, bool) {
        let offset = match self.0.get_property("conversation-y") {
            Ok(Value::Number(value)) => value, _ => 0.0,
        };
        (offset, matches!(self.0.get_property("follow-conversation"), Ok(Value::Bool(true))))
    }
    pub fn restore_reading_position(&self, (offset, follow): (f64, bool)) {
        let generation = self.reading_length("reading-generation") + 1.0;
        self.set("reading-generation", Value::Number(generation));
        self.set("restore-conversation", Value::Bool(true));
        self.set_follow_conversation(follow);
        let weak = self.as_weak();
        slint::Timer::single_shot(std::time::Duration::from_millis(100), move || {
            let Some(ui) = weak.upgrade() else { return };
            if ui.reading_length("reading-generation") != generation { return; }
            // Dos conversaciones pueden tener exactamente la misma altura.
            if matches!(ui.0.get_property("restore-conversation"), Ok(Value::Bool(true))) {
                ui.set("restore-conversation", Value::Bool(false));
                let bottom = (ui.reading_length("conversation-visible-height") - ui.reading_length("conversation-height")).min(0.0);
                // ListView normaliza el rango tras medir las filas; su altura puede seguir
                // siendo la de la conversación anterior durante este cambio de modelo.
                ui.set("conversation-y", Value::Number(if follow { bottom } else { offset }));
            }
        });
    }
    pub fn preserve_reading_anchor(&self) {
        let height = self.reading_length("conversation-height");
        let offset = self.reading_position().0;
        let generation = self.reading_length("reading-generation");
        self.set("preserve-anchor", Value::Bool(true));
        let weak = self.as_weak();
        slint::Timer::single_shot(std::time::Duration::from_millis(16), move || {
            let Some(ui) = weak.upgrade() else { return };
            if ui.reading_length("reading-generation") != generation { return; }
            ui.set("preserve-anchor", Value::Bool(false));
            let offset = offset - (ui.reading_length("conversation-height") - height);
            ui.set("conversation-y", Value::Number(offset.min(0.0)));
        });
    }
    fn reading_length(&self, property: &str) -> f64 {
        match self.0.get_property(property) { Ok(Value::Number(value)) => value, _ => 0.0 }
    }
    string!(-, get_launch_model, "launch-model");
    string!(-, get_launch_resume, "launch-resume");
    action!(on_previous_sessions, "previous-sessions");
    boolean!(set_previous_busy, "previous-busy");
    pub fn set_previous_sessions(&self, rows: Vec<crate::SessionRow>) {
        self.set("previous-rows", Value::Model(ModelRc::new(slint::VecModel::from(rows.into_iter().map(|row| Value::Struct(Struct::from_iter([
            ("id".into(), Value::String(row.id)), ("label".into(), Value::String(row.label)),
            ("detail".into(), Value::String(row.detail)),
        ]))).collect::<Vec<_>>()))));
    }
    string!(-, get_launch_reasoning, "launch-reasoning");
    string!(-, get_launch_sandbox, "launch-sandbox");
    string!(set_session_title, -, "session-title");
    string!(set_session_detail, -, "session-detail");
    string!(set_error, -, "error");
    string!(set_connection, -, "connection");
    string!(set_panel_content, -, "panel-content");
    string!(set_interaction_text, -, "interaction-text");
    string!(set_text_family, get_text_family, "text-family");
    string!(-, get_appearance_path, "appearance-path");
    string!(set_background_input, get_background_input, "background-input");
    string!(set_foreground_input, get_foreground_input, "foreground-input");
    string!(set_accent_input, get_accent_input, "accent-input");
    integer!(set_text_size, get_text_size, "text-size");
    integer!(set_tree_size, get_tree_size, "tree-size");
    integer!(set_panel_size, get_panel_size, "panel-size");
    integer!(set_gap, get_gap, "gap");
    integer!(set_motion_ms, get_motion_ms, "motion-ms");
    boolean!(set_has_permission, "has-permission");
    boolean!(set_can_approve, "can-approve");
    string!(set_permission_label, -, "permission-label");
    string!(-, get_permission_reason, "permission-reason");
    boolean!(set_questions_complete, "questions-complete");
    string!(set_question_id, get_question_id, "question-id");
    boolean!(set_has_session, "has-session");
    boolean!(set_can_send, "can-send");
    boolean!(set_busy, "busy");
    boolean!(set_queue_paused, "queue-paused");
    string!(set_queue_first, -, "queue-first");
    string!(set_queue_text, -, "queue-text");
    boolean!(set_sending, "sending");
    boolean!(set_creating, "creating");
    boolean!(set_reduced_motion, "reduced-motion");
    boolean!(set_appearance_open, "appearance-open");
    color!(set_surface, "surface");
    color!(set_foreground, "foreground");
    color!(set_accent, "accent");
    color!(set_muted, "muted");
    action!(on_interrupt_session, "interrupt-session");
    action!(on_recover_session, "recover-session");
    action!(on_finish_session, "finish-session");
    action!(on_restore_sessions, "restore-sessions");
    string!(set_selected_session, -, "selected-session");
    text_action!(on_select_session, "select-session");
    text_action!(on_send_message, "send-message");
    text_action!(on_complete_input, "complete-input");
    pub fn set_completions(&self, items: Vec<String>) {
        self.set("completions", Value::Model(ModelRc::new(slint::VecModel::from(
            items.into_iter().map(|item| Value::String(item.into())).collect::<Vec<_>>()
        ))));
    }
    text_action!(on_copy_text, "copy-text");
    text_action!(on_open_link, "open-link");
    text_action!(on_search_messages, "search-messages");
    action!(on_selection_changed, "selection-changed");
    string!(set_selection_text, -, "selection-text");
    pub fn get_selection_view(&self) -> bool {
        matches!(self.0.get_property("selection-view"), Ok(Value::Bool(true)))
    }
    text_action!(on_export_history, "export-history");
    text_action!(on_integration_action, "integration-action");
    string!(set_integration_report, -, "integration-report");
    boolean!(set_integration_busy, "integration-busy");
    action!(on_older_messages, "older-messages");
    boolean!(set_has_older, "has-older");
    boolean!(set_dark_controls, "dark-controls");
    boolean!(set_can_compact, "can-compact");
    boolean!(set_can_model, "can-model");
    boolean!(set_can_collaboration, "can-collaboration");
    boolean!(set_can_permissions, "can-permissions");
    boolean!(set_can_images, "can-images");
    pub fn set_available_models(&self, models: Vec<String>) {
        self.set("available-models", Value::Model(ModelRc::new(slint::VecModel::from(models.into_iter().map(|model| Value::String(model.into())).collect::<Vec<_>>()))));
    }
    pub fn set_permission_modes(&self, modes: Vec<String>) {
        self.set("permission-modes", Value::Model(ModelRc::new(slint::VecModel::from(modes.into_iter().map(|mode| Value::String(mode.into())).collect::<Vec<_>>()))));
    }
    pub fn set_metrics(&self, snapshot: &agent_team_protocol::SessionSnapshot) {
        let used = snapshot.panels["context_tokens"].as_f64().unwrap_or(0.0);
        let total = snapshot.panels["context_window"].as_f64().unwrap_or(0.0);
        self.set("context-ratio", Value::Number(if total > 0.0 { (used / total).clamp(0.0, 1.0) } else { -1.0 }));
        let window = if total > 0.0 { format!("{total:.0}") } else { "ventana desconocida".into() };
        self.set("context-label", Value::String(format!("Contexto: {used:.0} / {window} · ${:.4}", snapshot.panels["cost_usd"].as_f64().unwrap_or(0.0)).into()));
        let phases = snapshot.panels["phases"].as_array().cloned().unwrap_or_default();
        let origin = phases.iter().filter_map(|phase| phase["started"].as_f64()).fold(1.0_f64, f64::max);
        let rows = phases.iter().map(|phase| {
            let start = phase["started"].as_f64().unwrap_or(0.0);
            let duration = (start - phase["ended"].as_f64().unwrap_or(0.0)).max(0.0);
            Value::Struct(Struct::from_iter([
                ("title".into(), Value::String(phase["title"].as_str().unwrap_or("").into())),
                ("detail".into(), Value::String(format!("{:.1}s · {} herramientas", duration / 1000.0, phase["tools"].as_u64().unwrap_or(0)).into())),
                ("offset".into(), Value::Number(if start > 0.0 { ((origin - start) / origin).clamp(0.0, 1.0) } else { 0.0 })),
                ("span".into(), Value::Number((duration / origin).clamp(0.0, 1.0))),
            ]))
        }).collect::<Vec<_>>();
        self.set("phase-rows", Value::Model(ModelRc::new(slint::VecModel::from(rows))));
    }
    text_action!(on_choose_panel, "choose-panel");
    text_action!(on_choose_theme, "choose-theme");
    text_action!(on_appearance_action, "appearance-action");
    text_action!(on_install_plugin, "install-plugin");
    text_action!(on_remove_plugin, "remove-plugin");
    text_action!(on_attach_path, "attach-path");
    action!(on_remove_attachment, "remove-attachment");
    action!(on_paste_attachment, "paste-attachment");
    string!(set_attachment_names, -, "attachment-names");
    pub fn on_drop_files(&self, callback: impl Fn(Vec<std::path::PathBuf>) + 'static) {
        self.0.set_callback("can-drop-files", |args| {
            Value::Bool(matches!(args, [Value::DataTransfer(data)] if data.has_file_paths()))
        }).expect("callback declarada");
        self.0.set_callback("drop-files", move |args| {
            if let [Value::DataTransfer(data)] = args
                && let Ok(paths) = data.file_paths() { callback(paths.map(std::path::Path::to_path_buf).collect()); }
            Value::Void
        }).expect("callback declarada");
    }

    pub fn on_plugin_action(&self, callback: impl Fn(SharedString, SharedString) + 'static) {
        self.0.set_callback("plugin-action", move |args| {
            if let [Value::String(id), Value::String(action)] = args { callback(id.clone(), action.clone()); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_manage_plugin(&self, callback: impl Fn(SharedString, bool) + 'static) {
        self.0.set_callback("manage-plugin", move |args| {
            if let [Value::String(id), Value::Bool(enabled)] = args { callback(id.clone(), *enabled); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_question_input(&self, callback: impl Fn(SharedString, SharedString) + 'static) {
        self.0.set_callback("question-input", move |args| {
            if let [Value::String(id), Value::String(text)] = args { callback(id.clone(), text.clone()); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_question_option(&self, callback: impl Fn(SharedString, SharedString, bool) + 'static) {
        self.0.set_callback("question-option", move |args| {
            if let [Value::String(id), Value::String(option), Value::Bool(selected)] = args { callback(id.clone(), option.clone(), *selected); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_submit_questions(&self, callback: impl Fn(bool) + 'static) {
        self.0.set_callback("submit-questions", move |args| {
            if let [Value::Bool(send)] = args { callback(*send); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn set_questions(&self, model: ModelRc<QuestionRow>) {
        self.set("questions", Value::Model(ModelRc::new(MapModel::new(model, |row| {
            Value::Struct(Struct::from_iter([
                ("id".into(), Value::String(row.id)), ("prompt".into(), Value::String(row.prompt)),
                ("multi".into(), Value::Bool(row.multi)), ("secret".into(), Value::Bool(row.secret)),
                ("options".into(), Value::Model(ModelRc::new(MapModel::new(row.options, Value::String)))),
            ]))
        }))));
    }
    pub fn set_plugins(&self, model: ModelRc<PluginRow>) {
        self.set("plugins", Value::Model(ModelRc::new(MapModel::new(model, |row| {
            Value::Struct(Struct::from_iter([
                ("id".into(), Value::String(row.id)), ("name".into(), Value::String(row.name)),
                ("capabilities".into(), Value::String(row.capabilities)), ("enabled".into(), Value::Bool(row.enabled)),
            ]))
        }))));
    }
    pub fn update_plugin(&self, index: usize, view: &agent_team_plugin_api::View) {
        self.set(&format!("plugin-{index}-title"), Value::String(view.title.as_str().into()));
        self.set(&format!("plugin-{index}-text"), Value::String(view.text.as_str().into()));
        self.set(&format!("plugin-{index}-progress"), Value::Number(view.progress.into()));
    }

    pub fn on_create_session(&self, callback: impl Fn(SharedString, SharedString) + 'static) {
        self.0.set_callback("create-session", move |args| {
            if let [Value::String(agent), Value::String(cwd)] = args { callback(agent.clone(), cwd.clone()); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_session_action(&self, callback: impl Fn(SharedString, SharedString) + 'static) {
        self.0.set_callback("session-action", move |args| {
            if let [Value::String(action), Value::String(value)] = args { callback(action.clone(), value.clone()); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_answer_permission(&self, callback: impl Fn(bool) + 'static) {
        self.0.set_callback("answer-permission", move |args| {
            if let [Value::Bool(value)] = args { callback(*value); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn on_set_reduced_motion(&self, callback: impl Fn(bool) + 'static) {
        self.0.set_callback("set-reduced-motion", move |args| {
            if let [Value::Bool(value)] = args { callback(*value); }
            Value::Void
        }).expect("callback declarada");
    }
    pub fn set_sessions(&self, model: ModelRc<SessionRow>) {
        self.set("sessions", Value::Model(ModelRc::new(MapModel::new(model, |row| {
            Value::Struct(Struct::from_iter([
                ("id".into(), Value::String(row.id)), ("label".into(), Value::String(row.label)),
                ("detail".into(), Value::String(row.detail)),
            ]))
        }))));
    }
    pub fn reset_messages(&self) {
        self.set("messages", Value::Model(ModelRc::default()));
    }
    pub fn set_messages(&self, model: ModelRc<ChatRow>) {
        let rows = model.iter().map(|row| {
            Value::Struct(Struct::from_iter([
                ("role".into(), Value::String(row.role)), ("body".into(), Value::String(row.body)),
                ("rich".into(), Value::StyledText(row.rich)), ("code".into(), Value::Bool(row.code)),
                ("heading".into(), Value::Bool(row.heading)),
            ]))
        }).collect::<Vec<_>>();
        if let Ok(Value::Model(current)) = self.0.get_property("messages")
            && let Some(current) = current.as_any().downcast_ref::<slint::VecModel<Value>>() {
            while current.row_count() > rows.len() { current.remove(current.row_count() - 1); }
            for (index, row) in rows.into_iter().enumerate() {
                if index == current.row_count() { current.push(row); }
                else if current.row_data(index).as_ref() != Some(&row) { current.set_row_data(index, row); }
            }
            return;
        }
        self.set("messages", Value::Model(ModelRc::new(slint::VecModel::from(rows))));
    }
}
