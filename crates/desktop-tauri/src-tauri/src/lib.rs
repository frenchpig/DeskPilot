//! Núcleo del escritorio de agent-team-claude.
//!
//! La lógica (transporte, sincronización, markdown, comandos) no depende de la ventana y se
//! prueba sin WebView. Con `--features webview` se añade `app`, que arma la ventana de Tauri,
//! registra los comandos y los plugins.

pub mod attachments;
pub mod commands;
pub mod config;
pub mod core;
pub mod diag;
pub mod dictation;
pub mod error;
pub mod markdown;
pub mod perf;
pub mod service_control;
pub mod speech;
pub mod service_notice;
pub mod sync;
pub mod sync_types;
pub mod transport;
pub mod updater;
pub mod window_fx;

#[cfg(feature = "webview")]
pub mod app;
