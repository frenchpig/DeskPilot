/**
 * Aparición progresiva de líneas de código y de diff («como si se fuera escribiendo»). Cada línea nueva entra con
 * `.reveal` (opacity + translateY, solo compositor) y un retraso `--k × --step`; el tiempo total de un bloque se acota
 * a REVEAL_TOTAL_MS: pocas líneas van a un ritmo cómodo y las largas se aceleran.
 */

/** Tiempo máximo en el que debe haber aparecido todo un bloque. */
export const REVEAL_TOTAL_MS = 400;
/** Retraso máximo entre líneas consecutivas. */
export const REVEAL_MAX_STEP_MS = 40;

/**
 * Retraso entre líneas para un bloque de `lines` líneas nuevas.
 *
 * @param lines número de líneas que aparecen a la vez.
 * @returns milisegundos entre una línea y la siguiente (≥ 0).
 */
export function revealStep(lines: number): number {
  if (!Number.isFinite(lines) || lines <= 1) return 0;
  return Math.min(REVEAL_MAX_STEP_MS, Math.floor(REVEAL_TOTAL_MS / lines));
}

/**
 * Valor de `--step` listo para `style:--step`.
 *
 * @param lines líneas que aparecen a la vez.
 */
export function stepVar(lines: number): string {
  return `${revealStep(lines)}ms`;
}
