//! Ventana de Tauri: plugins, estado compartido, comandos y ciclo de vida. Solo se compila con
//! `--features webview`; la lógica vive en el resto de módulos.

use std::sync::Arc;

use tauri::Manager;
use tauri::webview::PageLoadEvent;

use crate::commands;
use crate::config::LocalConfig;
use crate::core::{Core, default_transport};
use crate::dictation;
use crate::transport::wsl;
use crate::updater::{self, host::PendingUpdate};
use crate::window_fx;

/// Arranca la aplicación. No retorna hasta que se cierra la última ventana.
pub fn run() {
    let context = tauri::generate_context!();
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| focus_main_window(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let core = build_core(app)?;
            app.manage(core);
            enable_updater_if_configured(app)?;
            if let Some(window) = app.get_webview_window("main") {
                // Si WebView2 es antiguo y no lo permite, la UI igualmente cancela esos atajos con preventDefault.
                let _ = window_fx::disable_browser_accelerators(&window);
            }
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Started {
                stop_sync_on_navigation(webview.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::sessions::sessions_list,
            commands::sessions::sessions_previous,
            commands::sessions::sessions_snapshot,
            commands::sessions::session_state,
            commands::sessions::sessions_history,
            commands::sessions::session_search,
            commands::sessions::session_tool_detail,
            commands::sessions::session_command,
            commands::sessions::session_panel,
            commands::sessions::worktrees_cleanup,
            commands::sessions::models_list,
            commands::sessions::attachment_add_path,
            commands::sessions::attachment_add_bytes,
            commands::sessions::attachment_remove,
            commands::sessions::export_save,
            commands::missions::team_list,
            commands::missions::team_put,
            commands::missions::mission_start,
            commands::missions::mission_list,
            commands::missions::mission_get,
            commands::missions::mission_board,
            commands::missions::mission_artifact,
            commands::missions::mission_message,
            commands::missions::mission_accept,
            commands::missions::mission_followup,
            commands::missions::mission_pause,
            commands::missions::mission_resume,
            commands::missions::mission_cancel,
            commands::missions::mission_approve,
            commands::missions::mission_retry,
            commands::missions::mission_resolve,
            commands::missions::mission_answer,
            commands::library::plans_list,
            commands::library::plans_read,
            commands::library::docs_list,
            commands::library::docs_read,
            commands::library::graph_open,
            commands::library::usage_get,
            commands::library::fs_dirs,
            commands::library::github_repos,
            commands::library::github_clone,
            commands::library::github_clone_status,
            commands::library::startup_check,
            commands::library::projects_get,
            commands::library::projects_add,
            commands::library::projects_rename,
            commands::library::projects_remove,
            commands::library::markdown_render,
            commands::settings::settings_get,
            commands::settings::settings_preview,
            commands::settings::settings_save,
            commands::settings::permissions_get,
            commands::settings::permissions_update,
            commands::settings::local_config_get,
            commands::settings::local_config_set,
            commands::settings::wsl_detect,
            commands::settings::link_reconnect,
            commands::system::link_status,
            commands::system::perf_dump,
            commands::system::service_restart,
            commands::system::bridge_wslpath,
            commands::system::set_visible_session,
            commands::system::sync_select_mission,
            commands::system::sync_set_paused,
            commands::system::sync_kick,
            commands::system::sync_reset_follow,
            commands::system::sync_stop,
            commands::system::sync_start,
            commands::system::app_version,
            commands::system::diag_dialogs_enabled,
            commands::system::diag_dialogs_log,
            updater::host::update_check,
            updater::host::update_install,
            window_fx::window_effect_set,
            dictation::dictation_open,
            dictation::dictation_status,
            dictation::dictation_install,
            dictation::dictation_transcribe,
            commands::shell::shell_run,
            commands::shell::shell_cancel,
            commands::prompt::prompt_generate,
        ])
        .build(context)
        .expect("no se pudo construir la aplicación de Tauri");
    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(core) = handle.try_state::<Arc<Core>>() {
                core.sync.stop();
                core.link.shutdown();
            }
        }
    });
}

/// Una página nueva (recarga de la interfaz, recarga completa de Vite en desarrollo) deja huérfano el
/// `Channel` de la anterior: se detiene la sincronización y la página nueva la reanuda con `sync_start`,
/// que vuelve a empujar el estado completo. El enlace con el servicio no se toca.
fn stop_sync_on_navigation(app: &tauri::AppHandle) {
    if let Some(core) = app.try_state::<Arc<Core>>() {
        core.sync.stop();
    }
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Crea el núcleo con la configuración local y, en Windows con modo WSL, detecta WSL la primera vez.
fn build_core(app: &tauri::App) -> Result<Arc<Core>, Box<dyn std::error::Error>> {
    let config_dir = app.path().app_config_dir()?;
    let config = LocalConfig::load(&config_dir);
    let runtime = tauri::async_runtime::handle().inner().clone();
    let core = Core::new(default_transport(&config), config_dir, config.clone(), runtime);
    if let Ok(log_dir) = app.path().app_log_dir() {
        crate::diag::spawn_link_log(&core.link, log_dir.join("desktop.log"), &core.runtime);
    }
    if cfg!(windows) && config.wsl_mode && config.wsl.binary.is_none() {
        let core = core.clone();
        tauri::async_runtime::spawn(async move { detect_wsl(core, config).await });
    }
    Ok(core)
}

/// Primera ejecución: busca la distro y el binario, los guarda y reconecta. Si falla, el estado
/// del enlace queda en `Down` con el motivo y el asistente de la UI permite corregirlo.
async fn detect_wsl(core: Arc<Core>, mut config: LocalConfig) {
    let Ok(found) = wsl::detect(config.wsl.distro.as_deref()).await else { return };
    if found.binary.is_none() {
        return;
    }
    config.wsl = found;
    if config.save(&core.config_dir).is_ok() {
        core.link.set_transport(default_transport(&config));
        *core.config.lock().unwrap_or_else(|e| e.into_inner()) = config;
    }
}

/// El updater solo se registra en Windows y cuando `plugins.updater.pubkey` tiene valor. El estado
/// `PendingUpdate` se gestiona siempre: así `update_check` responde `null` donde el plugin no está.
fn enable_updater_if_configured(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let pubkey = app.config().plugins.0.get("updater").and_then(|c| c.get("pubkey")).and_then(|v| v.as_str()).unwrap_or("");
    let enabled = updater::plugin_enabled(cfg!(windows), pubkey);
    if enabled {
        app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
    }
    app.manage(PendingUpdate::new(enabled));
    Ok(())
}
