//! Diff por líneas (subsecuencia común más larga) para mostrar ediciones con contexto.
//!
//! Pensado para fragmentos de `Edit`/`Write`: si alguno de los textos es enorme se cae a
//! «todo quitado, todo añadido» para no gastar memoria cuadrática.

/// Tipo de una línea del diff.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum Op {
    Same,
    Add,
    Del,
}

/// Una línea del diff.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct DiffLine {
    pub op: Op,
    pub text: String,
}

/// Máximo de celdas de la tabla LCS (líneas viejas × nuevas) antes de caer al diff trivial.
const MAX_CELLS: usize = 250_000;

/// Diff de `old` a `new` por líneas.
///
/// @param old texto anterior (vacío en un archivo nuevo).
/// @param new texto nuevo.
/// @returns líneas en orden, iguales, quitadas y añadidas intercaladas.
pub fn line_diff(old: &str, new: &str) -> Vec<DiffLine> {
    let a: Vec<&str> = old.lines().collect();
    let b: Vec<&str> = new.lines().collect();
    if a.len().saturating_mul(b.len()) > MAX_CELLS {
        return trivial(&a, &b);
    }
    // lcs[i][j] = largo de la subsecuencia común de a[i..] y b[j..].
    let (n, m) = (a.len(), b.len());
    let mut lcs = vec![0u32; (n + 1) * (m + 1)];
    let at = |i: usize, j: usize| i * (m + 1) + j;
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            lcs[at(i, j)] = if a[i] == b[j] { lcs[at(i + 1, j + 1)] + 1 } else { lcs[at(i + 1, j)].max(lcs[at(i, j + 1)]) };
        }
    }
    let mut out = Vec::with_capacity(n + m);
    let (mut i, mut j) = (0, 0);
    while i < n || j < m {
        let line = |op: Op, text: &str| DiffLine { op, text: text.to_string() };
        if i < n && j < m && a[i] == b[j] {
            out.push(line(Op::Same, a[i]));
            i += 1;
            j += 1;
        } else if i < n && (j == m || lcs[at(i + 1, j)] >= lcs[at(i, j + 1)]) {
            // Ante un empate se quita antes de añadir, como en un diff unificado.
            out.push(line(Op::Del, a[i]));
            i += 1;
        } else {
            out.push(line(Op::Add, b[j]));
            j += 1;
        }
    }
    out
}

fn trivial(a: &[&str], b: &[&str]) -> Vec<DiffLine> {
    let del = a.iter().map(|t| DiffLine { op: Op::Del, text: t.to_string() });
    del.chain(b.iter().map(|t| DiffLine { op: Op::Add, text: t.to_string() })).collect()
}

/// Líneas añadidas y quitadas.
pub fn counts(diff: &[DiffLine]) -> (usize, usize) {
    diff.iter().fold((0, 0), |(add, del), l| match l.op {
        Op::Add => (add + 1, del),
        Op::Del => (add, del + 1),
        Op::Same => (add, del),
    })
}

/// Deja solo los cambios con `context` líneas iguales alrededor; los tramos iguales largos se sustituyen por `None` (un «…»).
///
/// @param diff diff completo.
/// @param context líneas iguales a conservar antes y después de cada cambio.
/// @returns líneas visibles; `None` marca un salto.
pub fn hunks(diff: &[DiffLine], context: usize) -> Vec<Option<&DiffLine>> {
    let near_change = |i: usize| {
        let lo = i.saturating_sub(context);
        let hi = (i + context).min(diff.len().saturating_sub(1));
        diff[lo..=hi].iter().any(|l| l.op != Op::Same)
    };
    let mut out = Vec::new();
    let mut skipped = false;
    for (i, line) in diff.iter().enumerate() {
        if line.op != Op::Same || near_change(i) {
            if skipped && !out.is_empty() {
                out.push(None);
            }
            skipped = false;
            out.push(Some(line));
        } else {
            skipped = true;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ops(d: &[DiffLine]) -> String {
        d.iter().map(|l| match l.op { Op::Same => '=', Op::Add => '+', Op::Del => '-' }).collect()
    }

    #[test]
    fn intercala_cambios_y_conserva_lo_comun() {
        let d = line_diff("a\nb\nc\nd", "a\nB\nc\nd\ne");
        assert_eq!(ops(&d), "=-+==+");
        assert_eq!(counts(&d), (2, 1));
        assert_eq!(ops(&line_diff("", "x\ny")), "++", "archivo nuevo");
        assert_eq!(ops(&line_diff("x", "")), "-");
        assert!(line_diff("", "").is_empty());
    }

    #[test]
    fn los_textos_enormes_no_gastan_memoria_cuadratica() {
        let big: String = (0..1000).map(|i| format!("l{i}\n")).collect();
        let d = line_diff(&big, &big);
        assert_eq!(counts(&d), (1000, 1000), "cae al diff trivial");
    }

    #[test]
    fn los_hunks_recortan_tramos_iguales_largos() {
        let old: String = (0..20).map(|i| format!("{i}\n")).collect();
        let new = old.replace("10\n", "diez\n");
        let d = line_diff(&old, &new);
        let h = hunks(&d, 2);
        assert_eq!(h.len(), 6, "2 de contexto + quitada + añadida + 2 de contexto");
        assert!(h.iter().all(Option::is_some), "sin salto al principio porque no hay nada visible antes");
        let two = old.replace("2\n", "dos\n").replace("17\n", "diecisiete\n");
        let far = line_diff(&old, &two);
        let h = hunks(&far, 1);
        assert!(h.contains(&None), "dos cambios lejanos se separan con un salto");
    }
}
