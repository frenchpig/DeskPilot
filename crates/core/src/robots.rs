//! Estados semánticos del agente; cada interfaz decide cómo representarlos.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RobotStatus {
    Running,
    Waiting,
    Completed,
    Failed,
    Killed,
}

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
