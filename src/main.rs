mod app;
use agent_team_platform::attach;
mod backend;
mod bridge;
mod bridge_pids;
use agent_team_platform::clipboard;
mod cli_resolve;
mod codex;
mod cursor;
mod complete;
mod config;
mod docs;
mod export;
mod fuzzy;
mod grouping;
mod github;
mod history;
mod host;
mod input;
mod keys;
mod lifecycle;
mod markdown;
mod mcp;
mod missions;
mod missions_view;
mod mission_actions;
mod mission_flow;
mod mission_runtime;
mod service;
mod service_guard;
mod shared_sessions;
mod session_trim;
mod session_queue;
mod session_archive;
mod tool_detail_store;
mod remote_session;
mod desktop_settings;
mod desktop_projects;
mod permission_rules;
mod pathpick;
mod panel_items;
mod plans;
mod robots;
mod session;
mod orchestration;
mod settings;
mod startup;
mod store;
mod sync;
mod task;
mod team;
mod team_app;
mod theme;
mod tui_rpc;
mod ui;
mod usage;
mod workflows;
mod worktrees;

use agent_team_core::{ask, diff, event, insights, model};

use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use crossterm::event::{self as term, DisableBracketedPaste, DisableMouseCapture, EnableBracketedPaste, EnableMouseCapture, Event as TermEvent, MouseEventKind};
use crossterm::execute;

use app::App;
use config::{CliOverrides, Config, Theme};

const IDLE_POLL: Duration = Duration::from_millis(250);
const USAGE: &str = "agent-team-claude: front-end propio para Claude Code, con varios proyectos y sesiones\n\nUso: agent-team-claude [--model M] [--config RUTA] [--no-motion] [--no-restore]\n     agent-team-claude sync [--dry-run]   (copia reglas, skills, agentes y hooks de ~/.claude a Codex y Cursor)\n     agent-team-claude mcp                (servidor MCP agent-team por stdio)\nConfig: ~/.config/agent-team-claude/config.toml (ver config.example.toml)\nEstado: ~/.local/state/agent-team-claude (proyectos y sesiones guardadas)\nTeclas (configurables en [keys], sin chocar con Zellij): F2 nueva sesión · Ctrl+W cierra · F5/F6 pestañas · F10 sale";

/// Opciones de la línea de comandos.
#[derive(Debug, Default, PartialEq)]
struct Args {
    model: Option<String>,
    config: Option<PathBuf>,
    no_motion: bool,
    no_restore: bool,
    help: bool,
}

/// Interpreta los argumentos; un flag desconocido o sin valor es un error legible.
fn parse_args(args: &[String]) -> Result<Args, String> {
    let mut out = Args::default();
    let mut it = args.iter();
    while let Some(arg) = it.next() {
        let mut value = |name: &str| it.next().cloned().ok_or_else(|| format!("{name} necesita un valor"));
        match arg.as_str() {
            "--model" => out.model = Some(value("--model")?),
            "--config" => out.config = Some(PathBuf::from(value("--config")?)),
            "--no-motion" => out.no_motion = true,
            "--no-restore" => out.no_restore = true,
            "-h" | "--help" => out.help = true,
            other => return Err(format!("opción desconocida: {other}")),
        }
    }
    Ok(out)
}

/// Procesa un evento de terminal; los movimientos de ratón no piden redibujado.
fn handle_term_event(app: &mut App, event: TermEvent) -> bool {
    match event {
        TermEvent::Key(key) => app.on_key(key),
        TermEvent::Mouse(m) if m.kind == MouseEventKind::Moved => false,
        TermEvent::Mouse(m) => app.on_mouse(m),
        TermEvent::Paste(text) => app.on_paste(&text),
        TermEvent::Resize(_, _) => true,
        _ => false,
    }
}

/// Lee eventos tras `poll`: descarta ráfagas de `MouseMove` sin acelerar la animación.
fn read_interactive(app: &mut App) -> Result<bool, String> {
    let mut dirty = false;
    loop {
        let event = term::read().map_err(|e| e.to_string())?;
        if matches!(&event, TermEvent::Mouse(m) if m.kind == MouseEventKind::Moved) {
            if !term::poll(Duration::ZERO).map_err(|e| e.to_string())? {
                return Ok(dirty);
            }
            continue;
        }
        dirty |= handle_term_event(app, event);
        for _ in 0..128 {
            if !term::poll(Duration::ZERO).map_err(|e| e.to_string())? {
                break;
            }
            match term::read().map_err(|e| e.to_string())? {
                TermEvent::Mouse(m) if m.kind == MouseEventKind::Moved => {}
                other => {
                    dirty |= handle_term_event(app, other);
                    break;
                }
            }
        }
        return Ok(dirty);
    }
}

/// Bucle principal: redibuja solo si algo cambió o hay animación en curso.
fn run(app: &mut App) -> Result<(), String> {
    let mut terminal = ratatui::init();
    let _ = execute!(std::io::stdout(), EnableMouseCapture, EnableBracketedPaste);
    let mut dirty = true;
    let mut capturing = true;
    let result = loop {
        let now = Instant::now();
        let period = if app.wants_motion() { Duration::from_millis(app.cfg.ui.busy_tick_ms) } else { IDLE_POLL };
        dirty |= app.tick(now);
        dirty |= app.advance_motion_if_due(now, period);
        if app.mouse_capture != capturing {
            capturing = app.mouse_capture;
            let _ = if capturing { execute!(std::io::stdout(), EnableMouseCapture) } else { execute!(std::io::stdout(), DisableMouseCapture) };
        }
        if let Some(text) = app.osc52.take() {
            let mut out = std::io::stdout();
            let _ = out.write_all(clipboard::osc52(&text).as_bytes()).and_then(|()| out.flush());
        }
        if let Some(seq) = app.alert.take() {
            let mut out = std::io::stdout();
            let _ = out.write_all(seq.as_bytes()).and_then(|()| out.flush());
        }
        if dirty {
            if let Err(e) = terminal.draw(|f| app.draw(f)) {
                break Err(e.to_string());
            }
            dirty = false;
        }
        if app.quit {
            break Ok(());
        }
        match term::poll(period) {
            Ok(true) => dirty |= read_interactive(app)?,
            Ok(false) => {}
            Err(e) => break Err(e.to_string()),
        }
    };
    let _ = execute!(std::io::stdout(), DisableMouseCapture, DisableBracketedPaste);
    ratatui::restore();
    result
}

fn main() -> ExitCode {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    match argv.first().map(String::as_str) {
        Some("sync") => return sync::run_cli(&argv[1..]),
        Some("bridge") => return bridge::run_cli(&argv[1..]),
        Some("mcp") => return mcp::serve(),
        Some("service" | "mission") => return service::run_cli(&argv),
        _ => {}
    }
    let args = match parse_args(&argv) {
        Ok(a) => a,
        Err(e) => {
            eprintln!("{e}\n\n{USAGE}");
            return ExitCode::from(2);
        }
    };
    if args.help {
        println!("{USAGE}");
        println!("\nMisiones: Alt+M o /mision\n  agent-claude service start|status|stop\n  agent-claude mission teams|list|get ID|approve ID\n  agent-claude mission start EQUIPO PROVEEDOR MODELO OBJETIVO\n  Documentación: docs/misiones.md");
        return ExitCode::SUCCESS;
    }
    let mut cfg = match Config::load(args.config.clone()) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("config inválida: {e}");
            return ExitCode::from(2);
        }
    };
    let overrides = CliOverrides { model: args.model.clone(), no_motion: args.no_motion };
    overrides.apply(&mut cfg);
    let theme = Theme::for_env(&cfg.theme);
    let keys = match cfg.keymap() {
        Ok(k) => k,
        Err(e) => {
            eprintln!("config inválida: {e}");
            return ExitCode::from(2);
        }
    };
    let mut app = App::new(cfg, theme, keys, store::state_dir());
    // El panel CONFIG guarda en el mismo archivo que se cargó y respeta los flags de esta ejecución.
    app.set_config_path(args.config.clone().or_else(config::default_path));
    app.overrides = overrides;
    app.start_sync();
    // Los adjuntos de sesiones anteriores ya se leyeron: se borran en segundo plano.
    std::thread::spawn(backend::clean_attachments);
    if args.no_restore {
        app.modal = Some(app::Modal::start());
        app.start_rpc();
    } else {
        app.restore();
    }
    let result = run(&mut app);
    app.save();
    if let Some(rpc) = app.rpc.take() {
        rpc.shutdown();
    }
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("error: {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn parsea_flags_validos() {
        let a = parse_args(&v(&["--model", "haiku", "--no-motion", "--no-restore"])).expect("args");
        assert_eq!(a.model.as_deref(), Some("haiku"));
        assert!(a.no_motion && a.no_restore);
    }

    #[test]
    fn rechaza_flags_desconocidos_o_sin_valor() {
        assert!(parse_args(&v(&["--nada"])).is_err());
        assert!(parse_args(&v(&["--model"])).is_err());
    }
}
