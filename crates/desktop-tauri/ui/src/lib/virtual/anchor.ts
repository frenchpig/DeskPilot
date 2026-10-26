export type RowKey = string | number;

/**
 * Cuántas filas se añadieron al principio de la lista (prepend) desde la última vez.
 *
 * Busca la antigua primera fila en la lista nueva; si sigue siendo la primera, o desapareció
 * (la lista se reemplazó), devuelve 0 y no hay nada que compensar.
 *
 * @param previousFirst clave de la primera fila anterior (`undefined` si la lista estaba vacía).
 * @param count número de filas actual.
 * @param keyOf clave de la fila `i`.
 * @returns filas nuevas antes de la que era primera.
 */
export function prependedCount(previousFirst: RowKey | undefined, count: number, keyOf: (index: number) => RowKey): number {
  if (previousFirst === undefined || count === 0 || keyOf(0) === previousFirst) return 0;
  for (let i = 1; i < count; i++) if (keyOf(i) === previousFirst) return i;
  return 0;
}

/**
 * Si el usuario está lo bastante cerca del final como para seguir el streaming.
 *
 * @param scrollHeight alto total del contenido.
 * @param scrollTop desplazamiento actual.
 * @param clientHeight alto visible.
 * @param tolerance píxeles de margen.
 */
export function isNearBottom(scrollHeight: number, scrollTop: number, clientHeight: number, tolerance: number): boolean {
  return scrollHeight - scrollTop - clientHeight < tolerance;
}
