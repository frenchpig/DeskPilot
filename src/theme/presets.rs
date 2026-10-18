//! Los seis temas como datos: paleta, marcos, voz, estructura, animación y glifos.

use ratatui::style::Modifier;
use ratatui::widgets::BorderType;

use super::Look;
use super::look::{Bar, Edge, Fx, Glyphs, MdGlyphs, Motion, Noise, Outline, Structure};
use super::mascot::{CASSETTE, OWL, ROBOT, TERMINAL};
use crate::config::MODULES;

/// Un tema completo tal como se declara: colores en `#rrggbb`.
pub struct Preset {
    /// Colores básicos: accent, dim, warn, error, info, magenta.
    pub colors: [&'static str; 6],
    /// Fondo y texto; `None` respeta los de la terminal.
    pub bg: Option<&'static str>,
    pub fg: Option<&'static str>,
    pub look: Look,
}

const SPARK: [char; 8] = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];
const ASCII_LEVELS: [char; 8] = [' ', '.', ':', '-', '=', '+', '*', '#'];

// ── v1.0 ─────────────────────────────────────────────────────────────────

static V1_STRUCTURE: Structure = Structure {
    tabs: Edge::Top,
    side_pct: 38,
    modules: &MODULES,
    panel_frame: Outline::Box,
    pane_frame: Outline::Box,
    box_gap: 1,
    box_pad: 1,
    msg_gap: 1,
    tool_indent: 2,
    tab_sep: " ",
    tab_active: Modifier::BOLD.union(Modifier::REVERSED),
    hint_sep: " · ",
    compact_rows: 36,
};

static V1_MOTION: Motion = Motion {
    mascot: Some(&ROBOT),
    spinner: &["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
    cursor: ["█", " "],
    blink: true,
    bar: Bar::Sweep { head: ['█', '▓', '▒'], empty: '░' },
    noise: Some(Noise { prefix: "0x", alphabet: b"0123456789abcdef" }),
    typing_cps: 10,
    stride: 1,
};

static V1_GLYPHS: Glyphs = Glyphs {
    kinds: ["✎", "▶", "⚡", "◎", "⌕", "⚙"],
    ok: "✔",
    fail: "✗",
    todo: "○",
    check: "✓",
    idle: "◇",
    model: "◆",
    branch: "↳",
    tab_marks: ["◉", "◎", "⚠", "✗", "✔", "●"],
    levels: SPARK,
    empty: '░',
    meter: ('▓', '░'),
    folder: "📁",
    thought: "💭",
    ship: "🚀",
    mode: "⇄",
    config: "⚙",
    attach: "📎",
    zen: "◀",
};

static V1_MD: MdGlyphs = MdGlyphs { bullet: "•", quote_bar: "│ ", code_gutter: "▎ ", rule: '─' };

// ── nórdico ──────────────────────────────────────────────────────────────

static NORD_STRUCTURE: Structure = Structure {
    tabs: Edge::Top,
    side_pct: 32,
    modules: &["header", "plan", "diff", "said", "activity", "log"],
    panel_frame: Outline::Rule,
    pane_frame: Outline::Rule,
    box_gap: 1,
    box_pad: 1,
    msg_gap: 1,
    tool_indent: 2,
    tab_sep: "  ",
    tab_active: Modifier::BOLD,
    hint_sep: "  ",
    compact_rows: 36,
};

static NORD_MOTION: Motion = Motion {
    mascot: Some(&OWL),
    spinner: &["◜", "◠", "◝", "◞", "◡", "◟"],
    cursor: ["▏", " "],
    blink: true,
    bar: Bar::Sweep { head: ['━', '━', '─'], empty: '─' },
    noise: None,
    typing_cps: 6,
    stride: 2,
};

static NORD_GLYPHS: Glyphs = Glyphs {
    kinds: ["✎", "›", "✦", "◎", "⌕", "·"],
    ok: "✓",
    fail: "✕",
    todo: "◦",
    check: "✓",
    idle: "◇",
    model: "◆",
    branch: "└",
    tab_marks: ["◜", "◝", "!", "✕", "✓", "·"],
    levels: SPARK,
    empty: '─',
    meter: ('━', '─'),
    folder: "⌂",
    thought: "…",
    ship: "↑",
    mode: "⇄",
    config: "⚙",
    attach: "+",
    zen: "›",
};

static NORD_MD: MdGlyphs = MdGlyphs { bullet: "◦", quote_bar: "┃ ", code_gutter: "│ ", rule: '─' };

// ── ámbar ────────────────────────────────────────────────────────────────

static AMBER_STRUCTURE: Structure = Structure {
    tabs: Edge::Bottom,
    side_pct: 34,
    modules: &MODULES,
    panel_frame: Outline::Box,
    pane_frame: Outline::Box,
    box_gap: 0,
    box_pad: 1,
    msg_gap: 0,
    tool_indent: 1,
    tab_sep: " | ",
    tab_active: Modifier::BOLD.union(Modifier::REVERSED),
    hint_sep: " | ",
    compact_rows: 30,
};

static AMBER_MOTION: Motion = Motion {
    mascot: Some(&TERMINAL),
    spinner: &["|", "/", "-", "\\"],
    cursor: ["_", " "],
    blink: true,
    bar: Bar::Sweep { head: ['#', '=', '-'], empty: '.' },
    noise: Some(Noise { prefix: "0b", alphabet: b"01" }),
    typing_cps: 3,
    stride: 1,
};

static AMBER_GLYPHS: Glyphs = Glyphs {
    kinds: ["E", ">", "+", "@", "?", "*"],
    ok: "+",
    fail: "x",
    todo: "-",
    check: "+",
    idle: "o",
    model: "*",
    branch: "\\",
    tab_marks: ["*", "+", "!", "x", "+", "o"],
    levels: ASCII_LEVELS,
    empty: '.',
    meter: ('#', '.'),
    folder: "DIR",
    thought: "...",
    ship: "^",
    mode: "<>",
    config: "CFG",
    attach: "+",
    zen: ">",
};

static AMBER_MD: MdGlyphs = MdGlyphs { bullet: "*", quote_bar: "| ", code_gutter: "| ", rule: '=' };

// ── papel ────────────────────────────────────────────────────────────────

static PAPER_STRUCTURE: Structure = Structure {
    tabs: Edge::Top,
    side_pct: 30,
    modules: &["header", "plan", "diff", "code", "said", "recap"],
    panel_frame: Outline::Bare,
    pane_frame: Outline::Rule,
    box_gap: 1,
    box_pad: 1,
    msg_gap: 1,
    tool_indent: 4,
    tab_sep: " · ",
    tab_active: Modifier::BOLD.union(Modifier::UNDERLINED),
    hint_sep: " · ",
    compact_rows: 36,
};

static PAPER_MOTION: Motion = Motion {
    mascot: None,
    spinner: &["·", "∙", "•", "∙"],
    cursor: ["▏", "▏"],
    blink: false,
    bar: Bar::Off,
    noise: None,
    typing_cps: 0,
    stride: 2,
};

static PAPER_GLYPHS: Glyphs = Glyphs {
    kinds: ["✎", "$", "+", "@", "⌕", "·"],
    ok: "✓",
    fail: "×",
    todo: "–",
    check: "✓",
    idle: "·",
    model: "◆",
    branch: "↳",
    tab_marks: ["•", "•", "!", "×", "✓", "·"],
    levels: SPARK,
    empty: '·',
    meter: ('■', '□'),
    folder: "~",
    thought: "…",
    ship: "↗",
    mode: "⇄",
    config: "⚙",
    attach: "+",
    zen: "›",
};

static PAPER_MD: MdGlyphs = MdGlyphs { bullet: "–", quote_bar: "  ", code_gutter: "  ", rule: '─' };

// ── synthwave ────────────────────────────────────────────────────────────

static SYNTH_STRUCTURE: Structure = Structure {
    tabs: Edge::Top,
    side_pct: 40,
    modules: &["header", "plan", "code", "diff", "swarm", "flows", "activity", "recap", "log"],
    panel_frame: Outline::Box,
    pane_frame: Outline::Box,
    box_gap: 1,
    box_pad: 1,
    msg_gap: 1,
    tool_indent: 2,
    tab_sep: " ▸ ",
    tab_active: Modifier::BOLD.union(Modifier::REVERSED),
    hint_sep: " ✦ ",
    compact_rows: 30,
};

static SYNTH_MOTION: Motion = Motion {
    mascot: Some(&CASSETTE),
    spinner: &["▁", "▃", "▅", "▇", "▅", "▃"],
    cursor: ["▌", " "],
    blink: true,
    bar: Bar::Wave { levels: &['▁', '▂', '▃', '▅', '▇'] },
    noise: None,
    typing_cps: 14,
    stride: 1,
};

static SYNTH_GLYPHS: Glyphs = Glyphs {
    kinds: ["✎", "▸", "✦", "◈", "⌕", "✧"],
    ok: "★",
    fail: "✕",
    todo: "☆",
    check: "★",
    idle: "◇",
    model: "♦",
    branch: "↳",
    tab_marks: ["▶", "▷", "!", "✕", "★", "◇"],
    levels: SPARK,
    empty: '░',
    meter: ('▰', '▱'),
    folder: "▸",
    thought: "♪",
    ship: "✦",
    mode: "⇄",
    config: "⚙",
    attach: "+",
    zen: "▸",
};

static SYNTH_MD: MdGlyphs = MdGlyphs { bullet: "▸", quote_bar: "▌ ", code_gutter: "▌ ", rule: '━' };

// ── contraste ────────────────────────────────────────────────────────────

static CONTRAST_STRUCTURE: Structure = Structure {
    tabs: Edge::Top,
    side_pct: 40,
    modules: &MODULES,
    panel_frame: Outline::Box,
    pane_frame: Outline::Box,
    box_gap: 1,
    box_pad: 2,
    msg_gap: 1,
    tool_indent: 2,
    tab_sep: " | ",
    tab_active: Modifier::BOLD.union(Modifier::REVERSED).union(Modifier::UNDERLINED),
    hint_sep: " | ",
    compact_rows: 36,
};

static CONTRAST_MOTION: Motion = Motion {
    mascot: None,
    spinner: &["…"],
    cursor: ["█", "█"],
    blink: false,
    bar: Bar::Off,
    noise: None,
    typing_cps: 0,
    stride: 1,
};

static CONTRAST_GLYPHS: Glyphs = Glyphs {
    kinds: ["E", ">", "+", "W", "?", "*"],
    ok: "✓",
    fail: "X",
    todo: "-",
    check: "✓",
    idle: "o",
    model: "*",
    branch: ">",
    tab_marks: ["*", "*", "!", "X", "✓", "o"],
    levels: SPARK,
    empty: '-',
    meter: ('#', '-'),
    folder: "DIR",
    thought: "...",
    ship: "^",
    mode: "<>",
    config: "CFG",
    attach: "+",
    zen: ">",
};

static CONTRAST_MD: MdGlyphs = MdGlyphs { bullet: "-", quote_bar: "| ", code_gutter: "| ", rule: '-' };

/// Temas disponibles, en el orden en que se ciclan.
pub static PRESETS: [Preset; 6] = [
    Preset {
        colors: ["#00ff9c", "#1f8f63", "#ffb000", "#ff3860", "#00d4ff", "#ff4fd8"],
        bg: None,
        fg: None,
        look: Look {
            name: "v1.0",
            panel: BorderType::Plain,
            header: BorderType::Double,
            pane: BorderType::Rounded,
            modal: BorderType::Double,
            title: ("┤ ", " ├"),
            upper: false,
            brand: "▓▒░ AGENT://TEAM ░▒▓",
            prompt: "root@orquestador:~$ ",
            assistant: "◀ orquestador ::",
            user: "❯",
            live: "[ACTIVE]",
            idle: "[STANDBY]",
            chat: "marcos",
            structure: &V1_STRUCTURE,
            motion: &V1_MOTION,
            glyphs: &V1_GLYPHS,
            md: &V1_MD,
            fx: Fx::Phosphor { every: 40, glitch: ["#ff4fd8", "#00d4ff"] },
        },
    },
    Preset {
        colors: ["#88c0d0", "#7b88a1", "#ebcb8b", "#f28b94", "#81a1c1", "#b48ead"],
        bg: Some("#2e3440"),
        fg: Some("#e5e9f0"),
        look: Look {
            name: "nordico",
            panel: BorderType::Rounded,
            header: BorderType::Rounded,
            pane: BorderType::Rounded,
            modal: BorderType::Rounded,
            title: (" ", " "),
            upper: false,
            brand: "◆ agent team",
            prompt: "› ",
            assistant: "◆ orquestador",
            user: "›",
            live: "● trabajando",
            idle: "○ en espera",
            chat: "original",
            structure: &NORD_STRUCTURE,
            motion: &NORD_MOTION,
            glyphs: &NORD_GLYPHS,
            md: &NORD_MD,
            fx: Fx::Aurora { sky: ["#323a48", "#262b35"], band: ["#5fb3a1", "#9a7fd6"], strength: 22 },
        },
    },
    Preset {
        colors: ["#ffb000", "#a87400", "#ffd24a", "#ff5a36", "#ffcf6b", "#ff8c42"],
        bg: Some("#0d0900"),
        fg: Some("#ffcc66"),
        look: Look {
            name: "ambar",
            panel: BorderType::Plain,
            header: BorderType::Thick,
            pane: BorderType::Thick,
            modal: BorderType::Thick,
            title: ("▐ ", " ▌"),
            upper: true,
            brand: "[ AGENT-TEAM ]",
            prompt: "> ",
            assistant: "> AGENT",
            user: ">",
            live: "[RUN]",
            idle: "[IDLE]",
            chat: "marcos",
            structure: &AMBER_STRUCTURE,
            motion: &AMBER_MOTION,
            glyphs: &AMBER_GLYPHS,
            md: &AMBER_MD,
            fx: Fx::Crt { scanline: 28, bloom: 14, vignette: 45, flicker: 4, sweep_rows: 3 },
        },
    },
    Preset {
        colors: ["#0b6e4f", "#6f6a5d", "#9a5b00", "#b3122e", "#1f5fa8", "#8e3b8e"],
        bg: Some("#faf6ee"),
        fg: Some("#2b2b2b"),
        look: Look {
            name: "papel",
            panel: BorderType::Plain,
            header: BorderType::Plain,
            pane: BorderType::Rounded,
            modal: BorderType::Rounded,
            title: (" ", " "),
            upper: false,
            brand: "agent team",
            prompt: "$ ",
            assistant: "orquestador ·",
            user: "›",
            live: "● trabajando",
            idle: "○ en espera",
            chat: "original",
            structure: &PAPER_STRUCTURE,
            motion: &PAPER_MOTION,
            glyphs: &PAPER_GLYPHS,
            md: &PAPER_MD,
            fx: Fx::Paper { grain: 3, shadow: 10 },
        },
    },
    Preset {
        colors: ["#ff5fd2", "#9a7fd6", "#ffd166", "#ff4d6d", "#4cc9f0", "#b388ff"],
        bg: Some("#1a1033"),
        fg: Some("#f2e9ff"),
        look: Look {
            name: "synthwave",
            panel: BorderType::Rounded,
            header: BorderType::Thick,
            pane: BorderType::Rounded,
            modal: BorderType::Thick,
            title: ("◢ ", " ◣"),
            upper: true,
            brand: "▀▄▀ AGENT TEAM ▀▄▀",
            prompt: "λ ",
            assistant: "◢ orquestador",
            user: "λ",
            live: "▶ ON AIR",
            idle: "■ OFF",
            chat: "marcos",
            structure: &SYNTH_STRUCTURE,
            motion: &SYNTH_MOTION,
            glyphs: &SYNTH_GLYPHS,
            md: &SYNTH_MD,
            fx: Fx::Neon { sky: ["#1a1033", "#3a1048"], edge: ["#ff5fd2", "#4cc9f0"], glow: 18, pulse: 12 },
        },
    },
    Preset {
        colors: ["#ffff00", "#c0c0c0", "#ffa500", "#ff6b6b", "#55ffff", "#ff77ff"],
        bg: Some("#000000"),
        fg: Some("#ffffff"),
        look: Look {
            name: "contraste",
            panel: BorderType::Double,
            header: BorderType::Double,
            pane: BorderType::Double,
            modal: BorderType::Double,
            title: ("[ ", " ]"),
            upper: true,
            brand: "AGENT TEAM",
            prompt: "> ",
            assistant: "[ORQUESTADOR]",
            user: ">",
            live: "[ACTIVO]",
            idle: "[EN ESPERA]",
            chat: "marcos",
            structure: &CONTRAST_STRUCTURE,
            motion: &CONTRAST_MOTION,
            glyphs: &CONTRAST_GLYPHS,
            md: &CONTRAST_MD,
            fx: Fx::Signage,
        },
    },
];
