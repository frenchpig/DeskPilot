/**
 * Búsqueda difusa para filtrar listas (proyectos, sesiones, archivos). Port de `src/fuzzy.rs`:
 * subsecuencia sin mayúsculas ni acentos; puntúan el inicio de palabra y las rachas y restan los saltos.
 */

const BONUS_START = 8;
const BONUS_WORD = 6;
const BONUS_RUN = 4;
const PENALTY_GAP = 1;

/** Minúscula sin acento, para que `jose` encuentre `José`. */
function fold(c: string): string {
  return c.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');
}

const isSeparator = (c: string): boolean => !/[\p{L}\p{N}]/u.test(c);

/** Caracteres de la búsqueda normalizados (sin espacios, minúsculas, sin acentos). */
function foldedQuery(query: string): string[] {
  return [...query].filter((c) => !/\s/u.test(c)).map(fold);
}

/**
 * Puntaje de `text` para `query`.
 *
 * @param query lo que escribió el usuario; vacía coincide con todo (puntaje 0).
 * @param text texto candidato.
 * @returns el puntaje, o `null` si los caracteres de la búsqueda no aparecen en orden.
 */
export function score(query: string, text: string): number | null {
  return scoreFolded(foldedQuery(query), text);
}

function scoreFolded(wanted: string[], text: string): number | null {
  if (wanted.length === 0) return 0;
  const hay = [...text];
  const folded = hay.map(fold);
  let total = 0;
  let at = 0;
  let previous: number | null = null;
  for (const w of wanted) {
    let found = -1;
    for (let i = at; i < folded.length; i++) {
      if (folded[i] === w) {
        found = i;
        break;
      }
    }
    if (found < 0) return null;
    total += 1;
    if (found === 0) total += BONUS_START;
    else if (isSeparator(hay[found - 1])) total += BONUS_WORD;
    if (previous === null) total -= Math.trunc((found * PENALTY_GAP) / 2);
    else if (found === previous + 1) total += BONUS_RUN;
    else total -= (found - previous - 1) * PENALTY_GAP;
    previous = found;
    at = found + 1;
  }
  return total;
}

/**
 * Índices de `items` que coinciden con `query`, de mejor a peor (empates en el orden original).
 *
 * @param query búsqueda; vacía devuelve todos en su orden.
 * @param items textos candidatos.
 */
export function filterIndices(query: string, items: readonly string[]): number[] {
  const wanted = foldedQuery(query);
  const hits: { i: number; s: number }[] = [];
  items.forEach((text, i) => {
    const s = scoreFolded(wanted, text);
    if (s !== null) hits.push({ i, s });
  });
  hits.sort((a, b) => b.s - a.s || a.i - b.i);
  return hits.map((h) => h.i);
}

/**
 * Filtra una lista con `filterIndices`.
 *
 * @param query búsqueda.
 * @param items elementos.
 * @param text texto de cada elemento sobre el que se busca.
 */
export function filterBy<T>(query: string, items: readonly T[], text: (item: T) => string): T[] {
  return filterIndices(query, items.map(text)).map((i) => items[i]);
}
