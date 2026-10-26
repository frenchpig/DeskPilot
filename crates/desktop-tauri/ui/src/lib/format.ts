/**
 * Texto relativo para el reinicio de una ventana de uso.
 *
 * @param seconds segundos que faltan; los valores negativos o no finitos se tratan como 0.
 * @returns por ejemplo `2 h 14 min`, `4 d 17 h` o `menos de 1 min`.
 */
export function formatReset(seconds: number): string {
  const s = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3_600);
  const m = Math.floor((s % 3_600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return m > 0 ? `${m} min` : 'menos de 1 min';
}

/**
 * Convierte una utilización 0..1 en porcentaje entero acotado.
 *
 * @param value fracción; valores fuera de rango se recortan.
 * @returns entero entre 0 y 100.
 */
export function percent(value: number): number {
  return Math.round(Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)) * 100);
}

/**
 * Nivel de aviso de una utilización, igual que los umbrales de `usage.rs` (80 % y 95 %).
 *
 * @param value fracción 0..1.
 * @returns `ok`, `warn` o `danger`.
 */
export function usageTone(value: number): 'ok' | 'warn' | 'danger' {
  const p = percent(value);
  return p >= 95 ? 'danger' : p >= 80 ? 'warn' : 'ok';
}

/**
 * Formato compacto de tokens.
 *
 * @param n cantidad de tokens.
 * @returns por ejemplo `138,2k`.
 */
export function formatTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace('.', ',')}k` : String(n);
}
