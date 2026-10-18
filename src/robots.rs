//! Personajes animados y efectos de la cabecera; el arte de cada tema vive en `theme::mascot`.

use crate::theme::{Bar, Mascot};

/// Estado de un agente, para elegir la figura.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RobotStatus {
    Running,
    Waiting,
    Completed,
    Failed,
    Killed,
}

/// Lo que el personaje está haciendo, una animación por tipo.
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

fn art(lines: &[&str; 3]) -> Art {
    lines.map(str::to_string)
}

fn status_index(status: RobotStatus) -> usize {
    match status {
        RobotStatus::Running => 0,
        RobotStatus::Waiting => 1,
        RobotStatus::Completed => 2,
        RobotStatus::Failed => 3,
        RobotStatus::Killed => 4,
    }
}

fn pose_index(pose: Pose) -> usize {
    match pose {
        Pose::Search => 0,
        Pose::Edit => 1,
        Pose::Shell => 2,
        Pose::Spawn => 3,
        Pose::Web => 4,
        Pose::Think => 5,
        Pose::Ready => 6,
    }
}

/// Figura según estado y paso de animación (alterna cada paso).
///
/// @param m personaje del tema.
/// @param status estado del agente.
/// @param step paso de animación.
/// @returns las tres líneas de la figura.
pub fn robot_art(m: &Mascot, status: RobotStatus, step: u64) -> Art {
    art(&m.status[status_index(status)][(step % 2) as usize])
}

/// Figura según lo que hace ahora (ciclo de cuatro pasos).
///
/// @param m personaje del tema.
/// @param pose acción en curso.
/// @param step paso de animación.
/// @returns las tres líneas de la figura.
pub fn action_art(m: &Mascot, pose: Pose, step: u64) -> Art {
    art(&m.poses[pose_index(pose)][(step % 4) as usize])
}

/// Personaje de una línea para el indicador de trabajo.
pub fn mini_robot(m: &Mascot, step: u64, using_tool: bool) -> String {
    let face = m.mini[(step % 4) as usize];
    if using_tool { format!("{face}{}", m.mini_tool) } else { face.to_string() }
}

/// Alfabeto de referencia del ruido: con 16 símbolos se usan los bits bajos tal cual.
const NOISE_SPAN: u64 = 16;

/// Línea de "datos corriendo": símbolos deterministas del alfabeto por paso.
///
/// Los alfabetos cortos toman bits más altos del valor: los bajos alternan con la paridad del paso.
pub fn noise(alphabet: &[u8], step: u64, length: usize) -> String {
    let base = alphabet.len().max(1) as u64;
    let spread = (NOISE_SPAN / base).max(1);
    (0..length as u64)
        .map(|i| {
            let n = step.wrapping_mul(7919).wrapping_add(i.wrapping_mul(104_729)).wrapping_add((i * i) ^ step);
            alphabet.get(((n / spread) % base) as usize).copied().unwrap_or(b' ') as char
        })
        .collect()
}

/// Barra de actividad del tema: barrido, ecualizador o nada.
///
/// @param bar estilo de barra.
/// @param step paso de animación.
/// @param width ancho en celdas (mínimo 4).
/// @param active false dibuja la barra en reposo.
/// @returns la barra, o vacío si el tema no tiene.
pub fn activity_bar(bar: &Bar, step: u64, width: usize, active: bool) -> String {
    let w = width.max(4);
    match *bar {
        Bar::Sweep { head, empty } => sweep(head, empty, step, w, active),
        Bar::Wave { levels } => wave(levels, step, w, active),
        Bar::Off => String::new(),
    }
}

/// Un bloque con estela recorre la barra.
fn sweep(head: [char; 3], empty: char, step: u64, w: usize, active: bool) -> String {
    if !active {
        return empty.to_string().repeat(w);
    }
    let at = (step as usize) % w;
    (0..w)
        .map(|i| match (i + w - at) % w {
            0 => head[0],
            n if n == w - 1 => head[1],
            n if n == w - 2 => head[2],
            _ => empty,
        })
        .collect()
}

/// Ecualizador: cada celda sube y baja desfasada de la anterior.
fn wave(levels: &[char], step: u64, w: usize, active: bool) -> String {
    let Some(&low) = levels.first() else { return String::new() };
    if !active {
        return low.to_string().repeat(w);
    }
    let span = (levels.len() * 2).saturating_sub(2).max(1);
    (0..w)
        .map(|i| {
            let phase = (step as usize + i * 3) % span;
            levels[if phase < levels.len() { phase } else { span - phase }]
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

    fn robot() -> &'static Mascot {
        crate::theme::default_preset().look.motion.mascot.expect("v1.0 tiene robot")
    }

    #[test]
    fn las_figuras_tienen_tres_lineas_y_alternan() {
        let m = robot();
        assert_ne!(robot_art(m, RobotStatus::Running, 0), robot_art(m, RobotStatus::Running, 1));
        assert_eq!(robot_art(m, RobotStatus::Failed, 0)[0], " [x_x] ");
        for pose in [Pose::Search, Pose::Edit, Pose::Shell, Pose::Spawn, Pose::Web, Pose::Think, Pose::Ready] {
            for frame in 0..8 {
                assert_eq!(action_art(m, pose, frame).len(), 3);
            }
        }
    }

    #[test]
    fn spawn_rellena_a_ocho_celdas() {
        assert_eq!(action_art(robot(), Pose::Spawn, 0)[2], "_+______");
        assert_eq!(action_art(robot(), Pose::Spawn, 3)[2], "_+[o_o]_");
    }

    #[test]
    fn la_barra_y_el_hex_son_deterministas() {
        let bar = Bar::Sweep { head: ['█', '▓', '▒'], empty: '░' };
        assert_eq!(activity_bar(&bar, 0, 6, false), "░░░░░░");
        assert_eq!(activity_bar(&bar, 2, 6, true), "▒▓█░░░");
        assert_eq!(activity_bar(&bar, 0, 6, true), "█░░░▒▓");
        let hex = b"0123456789abcdef";
        assert_eq!(noise(hex, 3, 12), noise(hex, 3, 12));
        assert_eq!(noise(hex, 3, 12).len(), 12);
        assert_ne!(noise(hex, 3, 12), noise(hex, 4, 12));
        for step in 0..4 {
            let bits = noise(b"01", step, 16);
            assert!(bits.contains('0') && bits.contains('1'), "paso {step}: {bits}");
        }
    }

    #[test]
    fn el_ecualizador_se_mueve_y_queda_quieto_en_reposo() {
        let bar = Bar::Wave { levels: &['▁', '▃', '▅', '▇'] };
        assert_ne!(activity_bar(&bar, 0, 8, true), activity_bar(&bar, 1, 8, true));
        assert_eq!(activity_bar(&bar, 3, 8, false), "▁".repeat(8));
        assert_eq!(activity_bar(&Bar::Off, 3, 8, true), "");
    }
}
