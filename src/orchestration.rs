//! Política de coordinación de las sesiones normales, independiente de Misiones.
use std::path::Path;

use crate::host::HostConfig;

const BUNDLED_SKILL: &str = include_str!("../skills/orquestador/SKILL.md");

/// Carga la skill compartida del usuario o la copia incluida si no está instalada.
/// `home` permite resolver rutas sin modificar el entorno. Falla ante una copia ilegible o vacía.
pub fn prompt(home: Option<&Path>) -> Result<String, String> {
    let mut skill = BUNDLED_SKILL.to_string();
    if let Some(home) = home {
        for relative in [".claude/skills/orquestador/SKILL.md", ".agents/skills/orquestador/SKILL.md"] {
            let path = home.join(relative);
            match std::fs::read_to_string(&path) {
                Ok(contents) if contents.trim().is_empty() => return Err(format!("skill orquestador vacía: {}", path.display())),
                Ok(contents) => { skill = contents; break; }
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(format!("no se pudo cargar {}: {e}", path.display())),
            }
        }
    }
    Ok(format!("ORQUESTADOR DE SESIÓN\nEl usuario configuró sessions.orchestrator=true: activa la skill orquestador como modo inicial de esta sesión normal, también al retomar una conversación. Esta configuración autoriza su activación sin pedir /orquestador. Si el usuario ya pidió salir del modo en esta conversación, respeta esa decisión y no lo reactives por recibir estas instrucciones de nuevo. Confirma el modo una sola vez.\nUsa los subagentes y herramientas realmente disponibles en el proveedor de esta sesión (Claude, Codex o Cursor), adaptando los roles a sus equivalentes. No simules delegaciones ni fuerces modelos de otro proveedor. Si no puedes delegar, explica la limitación y pide una alternativa; no afirmes haber ejecutado trabajo delegado. Mantén las autorizaciones, sandbox y reglas del proyecto. Este modo no activa el servicio de Misiones ni team-coordinator.\n\n{skill}"))
}

/// Añade el modo configurado al perfil de una sesión normal sin alterar su plan previo.
///
/// @param host perfil que recibirá las instrucciones del proveedor.
/// @param enabled valor de `sessions.orchestrator`.
/// @param home carpeta del usuario para buscar su skill instalada.
/// @returns éxito o error de lectura de la skill.
pub fn configure(host: &mut HostConfig, enabled: bool, home: Option<&Path>) -> Result<(), String> {
    if enabled {
        let mode = prompt(home)?;
        host.system_prompt = if host.system_prompt.is_empty() {
            mode
        } else {
            format!("{mode}\n\n{}", host.system_prompt)
        };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copia_incluida_activa_el_modo_y_respeta_salida_explicita() {
        let text = prompt(None).unwrap();
        assert!(text.contains("# Orquestador de sesión"));
        assert!(text.contains("sessions.orchestrator=true"));
        assert!(text.contains("no lo reactives"));
    }

    #[test]
    fn prioriza_la_skill_compartida_y_no_oculta_errores() {
        let home = std::env::temp_dir().join(format!("orchestrator-skill-{}", std::process::id()));
        let dir = home.join(".claude/skills/orquestador");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("SKILL.md");
        std::fs::write(&path, "regla local exclusiva").unwrap();
        assert!(prompt(Some(&home)).unwrap().contains("regla local exclusiva"));
        std::fs::write(&path, "").unwrap();
        assert!(prompt(Some(&home)).unwrap_err().contains("vacía"));
        std::fs::remove_file(&path).unwrap();
        assert!(prompt(Some(&home)).unwrap().contains("# Orquestador de sesión"));
        std::fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn configura_solo_sesiones_con_orquestador_habilitado() {
        let mut host = HostConfig::from_agent(crate::config::Config::default().codex(), Some("/tmp".into()), None);
        host.system_prompt = "plan existente".into();
        configure(&mut host, false, None).unwrap();
        assert_eq!(host.system_prompt, "plan existente");
        configure(&mut host, true, None).unwrap();
        assert!(host.system_prompt.contains("ORQUESTADOR DE SESIÓN"));
        assert!(host.system_prompt.ends_with("plan existente"));
        assert!(host.system_prompt.contains("no lo reactives"));
    }
}
