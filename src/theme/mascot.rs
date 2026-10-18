//! Personajes animados de los temas, como tablas de fotogramas.
//!
//! Orden de `status`: Running, Waiting, Completed, Failed, Killed.
//! Orden de `poses`: Search, Edit, Shell, Spawn, Web, Think, Ready.

use super::look::{Art3, Mascot};

const R_RUN: [Art3; 2] = [[" [◉_◉] ", " /|▓|\\ ", "_⌨____ "], [" [◉_◉] ", " \\|▓|/ ", "__⌨___ "]];
const R_SEARCH_A: Art3 = [" [◉_ ] ", " /|▓|\\=", "_____ Q "];
const R_SEARCH_B: Art3 = [" [ _◉] ", " /|▓|\\=", "____ Q  "];
const R_SHELL_A: Art3 = [" [◉_◉] ", " /|▓|\\ ", "[>_ ]___"];
const R_SHELL_B: Art3 = [" [◉_◉] ", " /|▓|\\ ", "[>  ]___"];
const R_READY: Art3 = [" [^_^] ", " _|▓|_ ", "_______"];

/// El robot de siempre (v1.0, portado del mod `robots.ts`).
pub static ROBOT: Mascot = Mascot {
    status: [
        R_RUN,
        [[" [o_o]?", " /|▓|\\ ", "_⏳_____"]; 2],
        [[" [^_^] ", " \\|▓|/ ", "_✓_____"], [" [^_^] ", " _|▓|_ ", "_✓_____"]],
        [[" [x_x] ", " /|▓|\\ ", "_✗_____"]; 2],
        [[" [;_;] ", " /|▓|\\ ", "_■_____"]; 2],
    ],
    poses: [
        [R_SEARCH_A, R_SEARCH_B, R_SEARCH_A, R_SEARCH_B],
        [R_RUN[0], R_RUN[1], R_RUN[0], R_RUN[1]],
        [R_SHELL_A, R_SHELL_A, R_SHELL_B, R_SHELL_B],
        [
            [" [◉_◉] ", " \\|▓|/ ", "_+______"],
            [" [◉_◉] ", " \\|▓|/ ", "_+._____"],
            [" [◉_◉] ", " \\|▓|/ ", "_+[o]___"],
            [" [◉_◉] ", " \\|▓|/ ", "_+[o_o]_"],
        ],
        [
            [" [◉_◉] ", " /|▓|\\ ", "(⊕)   "],
            [" [◉_◉] ", " /|▓|\\ ", "(⊗)   "],
            [" [◉_◉] ", " /|▓|\\ ", "(⊕)   "],
            [" [◉_◉] ", " /|▓|\\ ", "(⊙)   "],
        ],
        [
            [" [◉_◉]", " /|▓|\\ ", "_.     "],
            [" [◉_◉]", " /|▓|\\ ", "_..    "],
            [" [◉_◉]", " /|▓|\\ ", "_...   "],
            [" [◉_◉]", " /|▓|\\ ", "_      "],
        ],
        [R_READY; 4],
    ],
    mini: ["[◉_◉]", "[◉_◎]", "[◎_◉]", "[◉_◉]"],
    mini_tool: "⌨",
};

const O_BODY: &str = " /)__) ";
const O_WING: &str = " (__(\\ ";
const O_FEET: &str = "  \" \"  ";

/// Búho nórdico: tranquilo, parpadea y gira la cabeza.
pub static OWL: Mascot = Mascot {
    status: [
        [[" {o,o} ", O_BODY, O_FEET], [" {o,o} ", O_WING, O_FEET]],
        [[" {o,o}?", O_BODY, O_FEET]; 2],
        [[" {^,^} ", O_BODY, O_FEET], [" {^,^} ", O_WING, O_FEET]],
        [[" {x,x} ", O_BODY, O_FEET]; 2],
        [[" {-,-} ", O_BODY, O_FEET]; 2],
    ],
    poses: [
        [[" {o, } ", O_BODY, O_FEET], [" { ,o} ", O_BODY, O_FEET], [" {o, } ", O_BODY, O_FEET], [" { ,o} ", O_BODY, O_FEET]],
        [[" {o,o} ", O_BODY, O_FEET], [" {o,o} ", O_WING, O_FEET], [" {o,o} ", O_BODY, O_FEET], [" {o,o} ", O_WING, O_FEET]],
        [[" {o,o} ", O_BODY, "  >_   "], [" {o,o} ", O_BODY, "  >_   "], [" {o,o} ", O_BODY, "  >    "], [" {o,o} ", O_BODY, "  >    "]],
        [[" {o,o} ", O_WING, O_FEET], [" {o,o} ", O_WING, " .\" \"  "], [" {o,o} ", O_WING, " o\" \"  "], [" {o,o} ", O_WING, "{o}\" \" "]],
        [[" {o,o} ", O_BODY, "  \" \" ~"], [" {o,o} ", O_BODY, "  \" \"~ "], [" {o,o} ", O_BODY, "  \" \" ~"], [" {o,o} ", O_BODY, "  \" \"≈ "]],
        [[" {-,o} ", O_BODY, O_FEET], [" {o,-} ", O_BODY, O_FEET], [" {-,-} ", O_BODY, O_FEET], [" {o,o} ", O_BODY, O_FEET]],
        [[" {^,^} ", O_BODY, O_FEET]; 4],
    ],
    mini: ["{o,o}", "{o, }", "{ ,o}", "{-,-}"],
    mini_tool: "·",
};

const T_TOP: &str = " ┌───┐  ";
const T_BASE: &str = " └┬─┬┘  ";

/// Terminal VT100 del tema ámbar: la pantalla teclea comandos.
pub static TERMINAL: Mascot = Mascot {
    status: [
        [[T_TOP, " │>_ │  ", T_BASE], [T_TOP, " │>█ │  ", T_BASE]],
        [[T_TOP, " │?_ │  ", T_BASE]; 2],
        [[T_TOP, " │OK │  ", T_BASE]; 2],
        [[T_TOP, " │ERR│  ", T_BASE]; 2],
        [[T_TOP, " │---│  ", T_BASE]; 2],
    ],
    poses: [
        [[T_TOP, " │?  │  ", T_BASE], [T_TOP, " │ ? │  ", T_BASE], [T_TOP, " │  ?│  ", T_BASE], [T_TOP, " │ ? │  ", T_BASE]],
        [[T_TOP, " │>_ │  ", T_BASE], [T_TOP, " │>█ │  ", T_BASE], [T_TOP, " │>_ │  ", T_BASE], [T_TOP, " │>█ │  ", T_BASE]],
        [[T_TOP, " │$_ │  ", T_BASE], [T_TOP, " │$_ │  ", T_BASE], [T_TOP, " │$  │  ", T_BASE], [T_TOP, " │$  │  ", T_BASE]],
        [[T_TOP, " │>_ │  ", T_BASE], [T_TOP, " │>_ │  ", " └┬─┬┘. "], [T_TOP, " │>_ │  ", " └┬─┬┘+ "], [T_TOP, " │>_ │  ", " └┬─┬┘++"]],
        [[T_TOP, " │www│  ", T_BASE], [T_TOP, " │ww.│  ", T_BASE], [T_TOP, " │w..│  ", T_BASE], [T_TOP, " │...│  ", T_BASE]],
        [[T_TOP, " │.  │  ", T_BASE], [T_TOP, " │.. │  ", T_BASE], [T_TOP, " │...│  ", T_BASE], [T_TOP, " │   │  ", T_BASE]],
        [[T_TOP, " │_  │  ", T_BASE]; 4],
    ],
    mini: ["[>_]", "[> ]", "[>_]", "[> ]"],
    mini_tool: "#",
};

const C_TOP: &str = " ╭──────╮ ";
const C_BASE: &str = " ╰─┴──┴─╯ ";

/// Reels de casete por fotograma: las bobinas giran.
const fn reels(mid: [&'static str; 4]) -> [Art3; 4] {
    [[C_TOP, mid[0], C_BASE], [C_TOP, mid[1], C_BASE], [C_TOP, mid[2], C_BASE], [C_TOP, mid[3], C_BASE]]
}

/// Casete synthwave: las bobinas giran mientras trabaja.
pub static CASSETTE: Mascot = Mascot {
    status: [
        [[C_TOP, " │◐ ▬▬ ◐│ ", C_BASE], [C_TOP, " │◓ ▬▬ ◓│ ", C_BASE]],
        [[C_TOP, " │◐ ?? ◐│ ", C_BASE]; 2],
        [[C_TOP, " │★ ▬▬ ★│ ", C_BASE]; 2],
        [[C_TOP, " │✕ ▬▬ ✕│ ", C_BASE]; 2],
        [[C_TOP, " │■ ▬▬ ■│ ", C_BASE]; 2],
    ],
    poses: [
        reels([" │◐ ?▬ ◐│ ", " │◓ ▬? ◓│ ", " │◑ ?▬ ◑│ ", " │◒ ▬? ◒│ "]),
        reels([" │◐ ▬▬ ◐│ ", " │◓ ▬▬ ◓│ ", " │◑ ▬▬ ◑│ ", " │◒ ▬▬ ◒│ "]),
        reels([" │◐ >_ ◐│ ", " │◓ >_ ◓│ ", " │◑ >  ◑│ ", " │◒ >  ◒│ "]),
        reels([" │◐ +  ◐│ ", " │◓ ++ ◓│ ", " │◑ +++◑│ ", " │◒ ++ ◒│ "]),
        reels([" │◐ ≈≈ ◐│ ", " │◓ ≈~ ◓│ ", " │◑ ~~ ◑│ ", " │◒ ~≈ ◒│ "]),
        reels([" │◐ .  ◐│ ", " │◓ .. ◓│ ", " │◑ ...◑│ ", " │◒    ◒│ "]),
        [[C_TOP, " │◐ ▬▬ ◐│ ", C_BASE]; 4],
    ],
    mini: ["◐▬◐", "◓▬◓", "◑▬◑", "◒▬◒"],
    mini_tool: "♪",
};
