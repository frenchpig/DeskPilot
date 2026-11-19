/** Resumen de un bloque de razonamiento persistido: cuántas líneas tiene y su primera frase. */

/** Largo máximo de la primera frase que se muestra plegada. */
const MAX_FIRST = 140;

/**
 * @param text razonamiento completo.
 * @returns `lines` (no vacías) y `first`, la primera frase (hasta el primer punto o salto de línea, acotada).
 */
export function thinkingSummary(text: string): { lines: number; first: string } {
  const lines = text.split('\n').filter((l) => l.trim() !== '');
  const head = (lines[0] ?? '').trim();
  const stop = head.search(/[.!?…](\s|$)/);
  const first = stop >= 0 ? head.slice(0, stop + 1) : head;
  return { lines: lines.length, first: first.length > MAX_FIRST ? `${first.slice(0, MAX_FIRST - 1)}…` : first };
}

/**
 * «1 línea» o «N líneas».
 *
 * @param count número de líneas.
 */
export function linesText(count: number): string {
  return `${count} ${count === 1 ? 'línea' : 'líneas'}`;
}
