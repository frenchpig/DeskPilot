//! Búsqueda difusa para filtrar listas (proyectos y sesiones) mientras se escribe.

const BONUS_START: i32 = 8;
const BONUS_WORD: i32 = 6;
const BONUS_RUN: i32 = 4;
const PENALTY_GAP: i32 = 1;

/// Minúscula sin acento, para que `jose` encuentre `José`.
fn fold(c: char) -> char {
    let lower = c.to_lowercase().next().unwrap_or(c);
    match lower {
        'á' | 'à' | 'ä' | 'â' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        other => other,
    }
}

fn is_separator(c: char) -> bool {
    !c.is_alphanumeric()
}

/// Si los caracteres de `wanted` aparecen en orden en `text` (sin mayúsculas ni acentos).
fn is_subsequence(wanted: &[char], text: &str) -> bool {
    let mut rest = wanted.iter();
    let mut next = rest.next();
    for c in text.chars() {
        match next {
            Some(w) if fold(c) == *w => next = rest.next(),
            None => return true,
            _ => {}
        }
    }
    next.is_none()
}

/// Puntaje de `text` para `query`, o `None` si los caracteres de la búsqueda no aparecen en orden.
///
/// Reglas: subsecuencia sin importar mayúsculas ni acentos; suman las coincidencias al inicio de
/// palabra y las seguidas, y restan los saltos. Una búsqueda vacía coincide con todo (puntaje 0).
///
/// @param query lo que escribió el usuario.
/// @param text texto candidato.
#[cfg(test)]
fn score(query: &str, text: &str) -> Option<i32> {
    score_folded(&folded_query(query), text)
}

/// Caracteres de la búsqueda ya normalizados (sin espacios, minúsculas y sin acentos).
fn folded_query(query: &str) -> Vec<char> {
    query.chars().filter(|c| !c.is_whitespace()).map(fold).collect()
}

/// `score` con la búsqueda ya normalizada, para no repetirla con cada candidato.
fn score_folded(wanted: &[char], text: &str) -> Option<i32> {
    if wanted.is_empty() {
        return Some(0);
    }
    // Descarte rápido sin reservar memoria: la mayoría de los candidatos no contienen la búsqueda.
    if !is_subsequence(wanted, text) {
        return None;
    }
    let hay: Vec<char> = text.chars().collect();
    let mut total = 0;
    let mut at = 0;
    let mut previous: Option<usize> = None;
    for &w in wanted {
        let found = (at..hay.len()).find(|&i| fold(hay[i]) == w)?;
        total += 1;
        if found == 0 {
            total += BONUS_START;
        } else if is_separator(hay[found - 1]) {
            total += BONUS_WORD;
        }
        match previous {
            Some(p) if found == p + 1 => total += BONUS_RUN,
            Some(p) => total -= (found - p - 1) as i32 * PENALTY_GAP,
            None => total -= found as i32 * PENALTY_GAP / 2,
        }
        previous = Some(found);
        at = found + 1;
    }
    Some(total)
}

/// Índices de `items` que coinciden con `query`, de mejor a peor (empates en el orden original).
///
/// @param query búsqueda; vacía devuelve todos en su orden.
/// @param items textos candidatos.
pub fn filter<S: AsRef<str>>(query: &str, items: &[S]) -> Vec<usize> {
    let wanted = folded_query(query);
    let mut hits: Vec<(usize, i32)> = items.iter().enumerate().filter_map(|(i, t)| score_folded(&wanted, t.as_ref()).map(|s| (i, s))).collect();
    hits.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    hits.into_iter().map(|(i, _)| i).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subsecuencia_sin_mayusculas_ni_acentos() {
        assert!(score("prm", "primeros-pueblos").is_some());
        assert!(score("JOSE", "José Pérez").is_some());
        assert!(score("pp", "Primeros Pueblos").is_some());
        assert!(score("zzz", "primeros").is_none());
        assert!(score("sop", "pos").is_none(), "el orden importa");
    }

    #[test]
    fn busqueda_vacia_coincide_con_todo_en_orden() {
        assert_eq!(score("", "x"), Some(0));
        assert_eq!(score("  ", "x"), Some(0));
        assert_eq!(filter("", &["b", "a", "c"]), vec![0, 1, 2]);
    }

    #[test]
    fn el_inicio_de_palabra_y_las_rachas_ganan() {
        let items = ["xaxb", "xab", "ab"];
        assert_eq!(filter("ab", &items), vec![2, 1, 0], "inicio de texto, luego racha, luego dispersa");
    }

    #[test]
    fn filtra_y_ordena_proyectos_reales() {
        let items = ["aima-facturas  ·  ~/aima-facturas", "primeros-pueblos  ·  ~/pp", "agent-control  ·  ~/vacio/agent-control"];
        assert_eq!(filter("agent", &items), vec![2]);
        assert_eq!(filter("a", &items).len(), 2, "«primeros-pueblos · ~/pp» no tiene ninguna a");
        assert_eq!(filter("aima", &items), vec![0]);
        assert!(filter("nada", &items).is_empty());
    }
}
