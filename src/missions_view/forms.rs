//! Formularios de la vista de misiones: catálogo de proyectos y agentes, selector con búsqueda, equipos y misión nueva.

use crate::missions::{Agent, Member, Team};

/// Selector de un campo: título, ayuda y opciones (etiqueta, valor).
pub type FieldOptions = (&'static str, &'static str, Vec<(String, String)>);

/// Proyectos existentes y agentes instalados con sus modelos.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Catalog {
    /// (nombre, carpeta).
    pub projects: Vec<(String, String)>,
    /// (agente, modelos, si los modelos los anunció el agente en una sesión abierta).
    pub agents: Vec<(String, Vec<String>, bool)>,
}

impl Catalog {
    /// Reúne proyectos existentes y modelos anunciados por sesiones o configurados.
    /// No consulta la red ni inicia turnos; las listas vacías se explican en el selector.
    pub fn collect(cfg: &crate::config::Config, projects: &crate::store::Projects, sessions: &[crate::session::Session]) -> Self {
        let projects = projects.projects.iter().filter(|p| std::path::Path::new(&p.path).is_dir()).map(|p| (p.name.clone(), p.path.clone())).collect();
        let agents = crate::backend::BackendKind::ALL
            .into_iter()
            .filter_map(|kind| {
                let config = cfg.agent(kind);
                if !crate::clipboard::which(&config.bin) {
                    return None;
                }
                let mut models: Vec<String> = sessions.iter().filter(|s| s.backend == kind).flat_map(|s| s.state.available_models.iter().cloned()).collect();
                let detected = !models.is_empty();
                if !detected {
                    models.extend(config.model_cycle);
                    models.push(config.model);
                }
                models.retain(|m| !m.trim().is_empty());
                models.sort();
                models.dedup();
                Some((kind.as_str().into(), models, detected))
            })
            .collect();
        Self { projects, agents }
    }

    /// Comprueba una selección contra el catálogo actual.
    ///
    /// @throws el motivo legible si el agente no está instalado o el modelo no está disponible.
    pub fn validate_agent(&self, agent: &Agent) -> Result<(), String> {
        let Some((_, models, _)) = self.agents.iter().find(|(name, _, _)| name == &agent.backend) else {
            return Err("Selecciona un agente instalado.".into());
        };
        if !models.contains(&agent.model) {
            return Err(format!("Selecciona un modelo disponible para {}.", agent.backend));
        }
        Ok(())
    }

    /// Valida los miembros antes de guardar o iniciar.
    ///
    /// @throws la primera selección inválida.
    pub fn validate_team(&self, team: &Team) -> Result<(), String> {
        if team.members.is_empty() {
            return Err("Añade al menos un miembro.".into());
        }
        for member in &team.members {
            if !self.projects.iter().any(|(_, path)| path == &member.path) || !std::path::Path::new(&member.path).is_dir() {
                return Err(format!("{}: selecciona un proyecto existente (F2 permite registrar proyectos).", member.label));
            }
            self.validate_agent(&member.agent).map_err(|e| format!("{}: {e}", member.label))?;
        }
        Ok(())
    }

    /// Opciones del selector de un tipo de campo: título, ayuda y (etiqueta, valor).
    ///
    /// @param kind 1 proyecto, 2 agente, 3 modelo.
    /// @param backend agente elegido (para los modelos).
    pub fn options(&self, kind: usize, backend: &str) -> Option<FieldOptions> {
        match kind {
            1 => Some(("ELEGIR PROYECTO", "Proyectos registrados. Si falta uno, regístralo desde F2.", self.projects.iter().map(|(name, path)| (format!("{name} · {path}"), path.clone())).collect())),
            2 => Some(("ELEGIR AGENTE", "Agentes instalados según la configuración de la app.", self.agents.iter().map(|(name, _, _)| (name.clone(), name.clone())).collect())),
            3 => {
                let entry = self.agents.iter().find(|(name, _, _)| name == backend);
                let hint = match entry {
                    Some((_, models, true)) if !models.is_empty() => "Modelos anunciados por el agente en las sesiones abiertas.",
                    Some((_, models, false)) if !models.is_empty() => "Modelos de la configuración local; disponibilidad en la cuenta sin verificar.",
                    Some(_) => "Sin catálogo. Abre una sesión de este agente y vuelve a Misiones para cargar sus modelos.",
                    None => "Selecciona primero un agente instalado.",
                };
                Some(("ELEGIR MODELO", hint, entry.map(|(_, models, _)| models.iter().map(|m| (m.clone(), m.clone())).collect()).unwrap_or_default()))
            }
            _ => None,
        }
    }
}

/// Para qué se abrió un selector.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pick {
    /// Un campo del formulario abierto.
    Field(usize),
    /// Una acción sobre la tarea detenida.
    TaskAction,
    /// El proveedor con el que reintentar la tarea.
    Agent,
    /// El modelo con el que reintentar la tarea.
    Model,
}

/// Selector con búsqueda para un campo de formulario o una acción.
#[derive(Debug, Clone)]
pub struct Choice {
    pub pick: Pick,
    pub title: String,
    pub hint: String,
    pub options: Vec<(String, String)>,
    pub query: String,
    pub selected: usize,
}

impl Choice {
    /// Opciones cuyo texto contiene la búsqueda (sin distinguir mayúsculas).
    pub fn matches(&self) -> Vec<&(String, String)> {
        let query = self.query.to_lowercase();
        self.options.iter().filter(|(label, _)| label.to_lowercase().contains(&query)).collect()
    }
}

/// Miembro vacío para añadir a un equipo.
pub fn new_member() -> crate::missions::Result<Member> {
    Ok(Member { id: crate::missions::id()?, label: "Nuevo miembro".into(), path: String::new(), agent: Agent { backend: "claude".into(), model: String::new() } })
}

/// Equipo nuevo con un miembro vacío.
pub fn new_team() -> crate::missions::Result<Team> {
    Ok(Team { id: crate::missions::id()?, name: "Equipo nuevo".into(), members: vec![new_member()?] })
}

/// Filas del formulario de equipo: nombre y, por miembro, nombre, proyecto, agente y modelo.
pub fn team_rows(team: &Team) -> Vec<String> {
    let mut rows = vec![format!("Nombre: {}", team.name)];
    for m in &team.members {
        rows.extend([format!("Miembro: {}", m.label), format!("  Proyecto: {}", m.path), format!("  Agente: {}", m.agent.backend), format!("  Modelo: {}", m.agent.model)]);
    }
    rows
}

/// Tipo de una fila del formulario de equipo: 0 texto libre, 1 proyecto, 2 agente, 3 modelo.
pub fn team_field_kind(i: usize) -> usize {
    if i == 0 { 0 } else { (i - 1) % 4 }
}

/// Valor actual de una fila del formulario de equipo.
pub fn team_field(team: &Team, i: usize) -> String {
    if i == 0 {
        return team.name.clone();
    }
    team.members
        .get((i - 1) / 4)
        .map(|m| match (i - 1) % 4 {
            0 => m.label.clone(),
            1 => m.path.clone(),
            2 => m.agent.backend.clone(),
            _ => m.agent.model.clone(),
        })
        .unwrap_or_default()
}

/// Guarda un valor en una fila del formulario de equipo. Cambiar de agente borra el modelo y elegir proyecto nombra al miembro nuevo.
pub fn set_team_field(team: &mut Team, i: usize, value: String, catalog: &Catalog) {
    if i == 0 {
        team.name = value;
        return;
    }
    let Some(m) = team.members.get_mut((i - 1) / 4) else { return };
    match (i - 1) % 4 {
        0 => m.label = value,
        1 => {
            if m.label == "Nuevo miembro"
                && let Some((name, _)) = catalog.projects.iter().find(|(_, path)| *path == value)
            {
                m.label = name.clone();
            }
            m.path = value;
        }
        2 => {
            if m.agent.backend != value {
                m.agent.model.clear();
            }
            m.agent.backend = value;
        }
        _ => m.agent.model = value,
    }
}

/// Etiquetas del formulario de misión nueva (coordinador, su modelo y objetivo).
pub const START_FIELDS: [&str; 3] = ["Coordinador", "Modelo del coordinador", "Objetivo"];

#[cfg(test)]
mod tests {
    use super::*;

    fn catalog() -> Catalog {
        Catalog {
            projects: vec![("Centro ñ".into(), "/tmp".into()), ("Web".into(), "/".into())],
            agents: vec![("claude".into(), vec!["sonnet".into()], false), ("codex".into(), vec!["modelo-del-servidor".into()], true)],
        }
    }

    #[test]
    fn catalog_uses_existing_projects_installed_binaries_and_configured_models() {
        let mut cfg: crate::config::Config = toml::from_str("[codex]\nbin = '/no-existe/agent-team-test'\n[cursor]\nbin = '/no-existe/agent-team-test'\n").unwrap();
        cfg.claude.bin = std::env::current_exe().unwrap().to_string_lossy().into_owned();
        cfg.claude.model = "modelo-configurado".into();
        cfg.claude.model_cycle = vec!["modelo-configurado".into(), "".into()];
        let projects = crate::store::Projects {
            projects: vec![
                crate::store::Project { name: "Existe".into(), path: "/tmp".into(), last_used: 0 },
                crate::store::Project { name: "Eliminado".into(), path: "/no-existe/agent-team-test".into(), last_used: 0 },
            ],
        };
        let catalog = Catalog::collect(&cfg, &projects, &[]);
        assert_eq!(catalog.projects, vec![("Existe".into(), "/tmp".into())]);
        assert_eq!(catalog.agents, vec![("claude".into(), vec!["modelo-configurado".into()], false)]);
    }

    #[test]
    fn elegir_proyecto_nombra_al_miembro_y_cambiar_de_agente_borra_el_modelo() {
        let c = catalog();
        let mut team = new_team().unwrap();
        set_team_field(&mut team, 2, "/tmp".into(), &c);
        assert_eq!((team.members[0].label.as_str(), team.members[0].path.as_str()), ("Centro ñ", "/tmp"));
        set_team_field(&mut team, 4, "sonnet".into(), &c);
        set_team_field(&mut team, 3, "codex".into(), &c);
        assert!(team.members[0].agent.model.is_empty());
        assert_eq!(team_field(&team, 3), "codex");
        assert_eq!((team_field_kind(0), team_field_kind(2), team_field_kind(4)), (0, 1, 3));
        assert_eq!(team_rows(&team).len(), 5);
    }

    #[test]
    fn validaciones_antes_de_enviar() {
        let c = catalog();
        let mut team = new_team().unwrap();
        assert!(c.validate_team(&team).unwrap_err().contains("proyecto"));
        team.members[0].path = "/tmp".into();
        team.members[0].agent.model = "modelo-ajeno".into();
        assert!(c.validate_team(&team).unwrap_err().contains("modelo"));
        team.members[0].agent.model = "sonnet".into();
        assert!(c.validate_team(&team).is_ok());
        let Some((_, hint, models)) = c.options(3, "codex") else { panic!() };
        assert_eq!((models.len(), hint.contains("anunciados")), (1, true));
        let choice = Choice { pick: Pick::Field(2), title: String::new(), hint: String::new(), options: c.options(1, "").unwrap().2, query: "ñ".into(), selected: 0 };
        assert_eq!(choice.matches().len(), 1);
    }
}
