/** Alto del campo del compositor: se ajusta a su contenido entre un mínimo y un máximo de líneas. */

/** Líneas que ocupa el campo vacío. */
export const COMPOSER_MIN_ROWS = 2;
/** Líneas a partir de las cuales el campo deja de crecer y hace scroll. */
export const COMPOSER_MAX_ROWS = 6;

/** Resultado del ajuste: alto en píxeles y si el contenido ya no cabe. */
export interface ComposerSize {
  height: number;
  scrolls: boolean;
}

/**
 * Alto que debe tener el campo para su contenido.
 *
 * @param contentHeight alto del contenido completo (`scrollHeight` sin relleno).
 * @param lineHeight alto de una línea en píxeles; si no es un número positivo no se puede acotar y el campo
 * toma el alto del contenido.
 * @param minRows líneas mínimas (2 por defecto; 1 cuando el compositor va compacto por una acción pendiente).
 * @returns el alto acotado entre `minRows` y 6 líneas y si hace falta scroll.
 */
export function composerSize(contentHeight: number, lineHeight: number, minRows: number = COMPOSER_MIN_ROWS): ComposerSize {
  if (!(lineHeight > 0)) return { height: contentHeight, scrolls: false };
  const min = lineHeight * minRows;
  const max = lineHeight * COMPOSER_MAX_ROWS;
  return { height: Math.min(Math.max(contentHeight, min), max), scrolls: contentHeight > max };
}
