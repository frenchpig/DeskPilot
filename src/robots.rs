//! Arte ASCII de robots y animaciones, portado del mod v1.0 (`robots.ts`).

/// Estado de un agente, para elegir la figura.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RobotStatus {
    Running,
    Waiting,
    Completed,
    Failed,
    Killed,
}

/// Lo que el robot está haciendo, una animación por tipo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pose {
    Search,
    Edit,
    Shell,
    Spawn,
    Web,
    Think,
    Ready,
}

/// Tres líneas de arte.
pub type Art = [String; 3];

fn art(a: &str, b: &str, c: &str) -> Art {
    [a.to_string(), b.to_string(), c.to_string()]
}

/// Robot según estado y fotograma.
///
/// @param status estado del agente.
/// @param frame fotograma de animación (alterna cada tick).
/// @returns las tres líneas de la figura.
pub fn robot_art(status: RobotStatus, frame: u64) -> Art {
    let tick = frame.is_multiple_of(2);
    match status {
        RobotStatus::Running => art(" [◉_◉] ", if tick { " /|▓|\\ " } else { " \\|▓|/ " }, if tick { "_⌨____ " } else { "__⌨___ " }),
        RobotStatus::Waiting => art(" [o_o]?", " /|▓|\\ ", "_⏳_____"),
        RobotStatus::Completed => art(" [^_^] ", if tick { " \\|▓|/ " } else { " _|▓|_ " }, "_✓_____"),
        RobotStatus::Failed => art(" [x_x] ", " /|▓|\\ ", "_✗_____"),
        RobotStatus::Killed => art(" [;_;] ", " /|▓|\\ ", "_■_____"),
    }
}

/// Robot según lo que hace ahora.
///
/// @param pose acción en curso.
/// @param frame fotograma de animación (ciclo de 4).
/// @returns las tres líneas de la figura.
pub fn action_art(pose: Pose, frame: u64) -> Art {
    let f = (frame % 4) as usize;
    match pose {
        Pose::Search => {
            let eyes = ["[◉_ ]", "[ _◉]", "[◉_ ]", "[ _◉]"][f];
            art(&format!(" {eyes} "), " /|▓|\\=", if f.is_multiple_of(2) { "_____ Q " } else { "____ Q  " })
        }
        Pose::Edit => robot_art(RobotStatus::Running, frame),
        Pose::Shell => art(" [◉_◉] ", " /|▓|\\ ", if f < 2 { "[>_ ]___" } else { "[>  ]___" }),
        Pose::Spawn => {
            let baby = ["", ".", "[o]", "[o_o]"][f];
            art(" [◉_◉] ", " \\|▓|/ ", &format!("{:_<8}", format!("_+{baby}")))
        }
        Pose::Web => art(" [◉_◉] ", " /|▓|\\ ", ["(⊕)   ", "(⊗)   ", "(⊕)   ", "(⊙)   "][f]),
        Pose::Think => art(" [◉_◉]", " /|▓|\\ ", ["_.     ", "_..    ", "_...   ", "_      "][f]),
        Pose::Ready => art(" [^_^] ", " _|▓|_ ", "_______"),
    }
}

/// Robot de una línea para el spinner, con ojos que miran a los lados.
pub fn mini_robot(frame: u64, using_tool: bool) -> String {
    let eyes = ["[◉_◉]", "[◉_◎]", "[◎_◉]", "[◉_◉]"][(frame % 4) as usize];
    if using_tool { format!("{eyes}⌨") } else { eyes.to_string() }
}

const HEX: &[u8; 16] = b"0123456789abcdef";

/// Línea de "datos corriendo": dígitos hex deterministas por fotograma.
pub fn noise(frame: u64, length: usize) -> String {
    (0..length as u64)
        .map(|i| {
            let n = frame.wrapping_mul(7919).wrapping_add(i.wrapping_mul(104_729)).wrapping_add((i * i) ^ frame);
            HEX[(n % 16) as usize] as char
        })
        .collect()
}

/// Barra de carga: un bloque brillante recorre la barra mientras hay actividad.
///
/// @param frame fotograma actual.
/// @param width ancho en celdas (mínimo 4).
/// @param active false dibuja la barra en reposo.
pub fn activity_bar(frame: u64, width: usize, active: bool) -> String {
    let w = width.max(4);
    if !active {
        return "░".repeat(w);
    }
    let head = (frame as usize) % w;
    (0..w)
        .map(|i| {
            if i == head {
                '█'
            } else if i == (head + w - 1) % w {
                '▓'
            } else if i == (head + w - 2) % w {
                '▒'
            } else {
                '░'
            }
        })
        .collect()
}

/// Etiqueta en español de un estado.
pub fn status_label(status: RobotStatus) -> &'static str {
    match status {
        RobotStatus::Running => "trabajando",
        RobotStatus::Waiting => "esperando",
        RobotStatus::Completed => "terminó",
        RobotStatus::Failed => "falló",
        RobotStatus::Killed => "detenido",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn las_figuras_tienen_tres_lineas_y_alternan() {
        assert_ne!(robot_art(RobotStatus::Running, 0), robot_art(RobotStatus::Running, 1));
        assert_eq!(robot_art(RobotStatus::Failed, 0)[0], " [x_x] ");
        for pose in [Pose::Search, Pose::Edit, Pose::Shell, Pose::Spawn, Pose::Web, Pose::Think, Pose::Ready] {
            for frame in 0..8 {
                assert_eq!(action_art(pose, frame).len(), 3);
            }
        }
    }

    #[test]
    fn spawn_rellena_a_ocho_celdas() {
        assert_eq!(action_art(Pose::Spawn, 0)[2], "_+______");
        assert_eq!(action_art(Pose::Spawn, 3)[2], "_+[o_o]_");
    }

    #[test]
    fn la_barra_y_el_hex_son_deterministas() {
        assert_eq!(activity_bar(0, 6, false), "░░░░░░");
        assert_eq!(activity_bar(2, 6, true), "▒▓█░░░");
        assert_eq!(activity_bar(0, 6, true), "█░░░▒▓");
        assert_eq!(noise(3, 12), noise(3, 12));
        assert_eq!(noise(3, 12).len(), 12);
        assert_ne!(noise(3, 12), noise(4, 12));
    }
}
