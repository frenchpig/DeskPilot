/** Dibujo de píxeles de las figuras de Turbo Azul: glifos y tramas que generan el `d` de un path. */

/** Signo de interrogación en una rejilla de 5x7 casillas (`X` = pintada). */
export const QUESTION: readonly string[] = ['.XXX.', 'X...X', '....X', '..XX.', '..X..', '.....', '..X..'];

/**
 * Path de un glifo de píxeles.
 *
 * @param rows filas de la rejilla; `X` marca las casillas pintadas.
 * @param x origen horizontal en unidades del dibujo.
 * @param y origen vertical.
 * @param cell lado de cada casilla.
 * @returns el atributo `d`, un cuadrado por casilla pintada.
 */
export function glyph(rows: readonly string[], x: number, y: number, cell: number): string {
  return rows
    .flatMap((row, r) => [...row].flatMap((ch, c) => (ch === 'X' ? [`M${x + c * cell} ${y + r * cell}h${cell}v${cell}h-${cell}z`] : [])))
    .join('');
}

/**
 * Trama de puntos de un cuerpo: una casilla de 4x4 de cada dos, en tablero de ajedrez.
 *
 * @param x0 borde izquierdo del rectángulo.
 * @param y0 borde superior.
 * @param cols ancho en casillas de 4 unidades (cada fila pinta una de cada dos).
 * @param rows alto en casillas.
 * @returns el atributo `d` de un único path.
 */
export function dither(x0: number, y0: number, cols: number, rows: number): string {
  const cells: string[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = row % 2; col < cols; col += 2) cells.push(`M${x0 + col * 4} ${y0 + row * 4}h4v4h-4z`);
  }
  return cells.join('');
}
