/** Diff por líneas (subsecuencia común más larga) para mostrar ediciones en el permiso. Port de `crates/core/src/diff.rs`. */

export type DiffOp = 'same' | 'add' | 'del';

export interface DiffLine {
  op: DiffOp;
  text: string;
}

/** Máximo de celdas de la tabla LCS (líneas viejas × nuevas) antes de caer al diff trivial. */
export const MAX_CELLS = 250_000;

function lines(text: string): string[] {
  if (text === '') return [];
  const out = text.split(/\r?\n/);
  if (out.at(-1) === '') out.pop();
  return out;
}

/**
 * Diff de `old` a `new` por líneas. Si alguno de los textos es enorme se cae a «todo quitado, todo añadido».
 *
 * @param old texto anterior (vacío en un archivo nuevo).
 * @param next texto nuevo.
 * @returns líneas en orden, con las iguales, quitadas y añadidas intercaladas.
 */
export function lineDiff(old: string, next: string): DiffLine[] {
  const a = lines(old);
  const b = lines(next);
  if (a.length * b.length > MAX_CELLS) {
    return [...a.map((text): DiffLine => ({ op: 'del', text })), ...b.map((text): DiffLine => ({ op: 'add', text }))];
  }
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1]);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      out.push({ op: 'same', text: a[i] });
      i++;
      j++;
    } else if (i < n && (j === m || lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
      out.push({ op: 'del', text: a[i] });
      i++;
    } else {
      out.push({ op: 'add', text: b[j] });
      j++;
    }
  }
  return out;
}

/**
 * Líneas añadidas y quitadas.
 *
 * @param diff resultado de `lineDiff`.
 */
export function counts(diff: readonly DiffLine[]): { add: number; del: number } {
  let add = 0;
  let del = 0;
  for (const l of diff) {
    if (l.op === 'add') add++;
    else if (l.op === 'del') del++;
  }
  return { add, del };
}

/**
 * Deja solo los cambios con `context` líneas iguales alrededor; los tramos largos iguales se sustituyen por `null` (un «…»).
 *
 * @param diff diff completo.
 * @param context líneas iguales a conservar antes y después de cada cambio.
 */
export function hunks(diff: readonly DiffLine[], context: number): (DiffLine | null)[] {
  const nearChange = (i: number): boolean => {
    const lo = Math.max(0, i - context);
    const hi = Math.min(diff.length - 1, i + context);
    for (let k = lo; k <= hi; k++) if (diff[k].op !== 'same') return true;
    return false;
  };
  const out: (DiffLine | null)[] = [];
  let skipped = false;
  diff.forEach((line, i) => {
    if (line.op !== 'same' || nearChange(i)) {
      if (skipped && out.length > 0) out.push(null);
      skipped = false;
      out.push(line);
    } else {
      skipped = true;
    }
  });
  return out;
}
