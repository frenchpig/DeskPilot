//! Orden de las sesiones agrupado por proyecto: las de una misma carpeta quedan contiguas.

/// Posición donde insertar una sesión nueva para que quede junto a las de su proyecto.
///
/// @param cwds carpeta de cada sesión abierta, en orden.
/// @param cwd carpeta de la sesión nueva.
/// @returns el índice tras la última sesión de esa carpeta, o el final si no hay ninguna.
pub fn group_slot(cwds: &[&str], cwd: &str) -> usize {
    cwds.iter().rposition(|c| *c == cwd).map_or(cwds.len(), |i| i + 1)
}

/// Permutación estable que agrupa por carpeta, en el orden en que aparece cada una por primera vez.
///
/// @param cwds carpeta de cada sesión.
/// @returns índices originales en el orden agrupado.
pub fn group_order(cwds: &[&str]) -> Vec<usize> {
    let mut groups: Vec<&str> = Vec::new();
    for c in cwds {
        if !groups.contains(c) {
            groups.push(c);
        }
    }
    groups.iter().flat_map(|g| (0..cwds.len()).filter(move |&i| cwds[i] == *g)).collect()
}

/// Índice de la primera sesión de cada proyecto (las sesiones ya están agrupadas).
///
/// @param cwds carpeta de cada sesión, en orden.
/// @returns el inicio de cada grupo, de menor a mayor.
pub fn project_starts(cwds: &[&str]) -> Vec<usize> {
    (0..cwds.len()).filter(|&i| i == 0 || cwds[i] != cwds[i - 1]).collect()
}

/// Primera sesión del proyecto a `step` grupos del de la sesión `active`, dando la vuelta.
///
/// @param cwds carpeta de cada sesión, ya agrupadas.
/// @param active sesión activa.
/// @param step grupos a avanzar (negativo retrocede).
/// @returns el índice de destino, o `None` sin sesiones.
pub fn project_step(cwds: &[&str], active: usize, step: isize) -> Option<usize> {
    let starts = project_starts(cwds);
    let current = starts.iter().rposition(|&s| s <= active)?;
    let n = starts.len() as isize;
    Some(starts[(current as isize + step).rem_euclid(n) as usize])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inserta_junto_a_su_proyecto_o_al_final() {
        assert_eq!(group_slot(&[], "a"), 0);
        assert_eq!(group_slot(&["a", "a", "b"], "a"), 2);
        assert_eq!(group_slot(&["a", "b"], "c"), 2);
    }

    #[test]
    fn agrupa_de_forma_estable() {
        assert_eq!(group_order(&["a", "b", "a", "c", "b"]), vec![0, 2, 1, 4, 3]);
        assert!(group_order(&[]).is_empty());
    }

    #[test]
    fn salta_entre_proyectos_dando_la_vuelta() {
        let cwds = ["a", "a", "b", "c", "c"];
        assert_eq!(project_starts(&cwds), vec![0, 2, 3]);
        assert_eq!(project_step(&cwds, 1, 1), Some(2));
        assert_eq!(project_step(&cwds, 4, 1), Some(0));
        assert_eq!(project_step(&cwds, 0, -1), Some(3));
        assert_eq!(project_step(&[], 0, 1), None);
    }
}
