/**
 * Rejilla de píxeles de los juguetes de «manivela» dibujados en canvas (`toy-canvas.ts`): cada celda guarda papel, tinta
 * o un tramado, y las figuras (`toy-figures.ts`) la rellenan con primitivas. Sin DOM: se prueba en memoria.
 */

/** Contenido de una celda: 0 vacío, 1 papel, 2 tinta, 3 damero, 5 punteado, 6 denso. */
export type Cell = 0 | 1 | 2 | 3 | 5 | 6;

/** Celdas con relleno que reciben contorno de tinta. */
const FILLED: readonly Cell[] = [1, 3, 5, 6];

const NEIGHBORS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Hash entero determinista para las irregularidades (humo, chispas, felpa): mismo par de entradas, misma salida.
 *
 * @param a primera semilla.
 * @param b segunda semilla opcional.
 * @returns entero sin signo de 32 bits.
 */
export function hash(a: number, b = 0): number {
  let h = (a * 374761393 + b * 668265263) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Decide si una celda se pinta con tinta (si no, con papel) según su tramado y su posición.
 *
 * @param v contenido de la celda.
 * @param x columna.
 * @param y fila.
 * @returns `true` para tinta.
 */
export function inkOn(v: Cell, x: number, y: number): boolean {
  if (v === 2) return true;
  if (v === 3) return (x + y) % 2 === 0;
  if (v === 5) return x % 2 === 0 && y % 2 === 0;
  if (v === 6) return !(x % 2 === 0 && y % 2 === 0);
  return false;
}

/** Rejilla con origen desplazable (`ox`, `oy`) y primitivas de dibujo; lo que cae fuera se descarta. */
export class Grid {
  ox = 0;
  oy = 0;
  readonly cells: Uint8Array[];

  constructor(readonly w: number, readonly h: number) {
    this.cells = Array.from({ length: h }, () => new Uint8Array(w));
  }

  /** Lee una celda en coordenadas absolutas (sin origen); fuera de la rejilla devuelve 0. */
  get(x: number, y: number): Cell {
    return (this.cells[y]?.[x] ?? 0) as Cell;
  }

  private raw(x: number, y: number, v: Cell): void {
    const row = this.cells[y];
    if (row && x >= 0 && x < this.w) row[x] = v;
  }

  /** Pone una celda respetando el origen. */
  put(x: number, y: number, v: Cell): void {
    this.raw(x + this.ox, y + this.oy, v);
  }

  rect(x: number, y: number, w: number, h: number, v: Cell = 1): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, v);
  }

  /** Elipse rellena de radios `rx` y `ry` centrada en (`cx`, `cy`). */
  disc(cx: number, cy: number, rx: number, ry: number, v: Cell = 1): void {
    for (let y = -ry; y <= ry; y++) {
      for (let x = -rx; x <= rx; x++) {
        if ((x * x) / (rx * rx + 0.25) + (y * y) / (ry * ry + 0.25) <= 1) this.put(cx + x, cy + y, v);
      }
    }
  }

  /** Línea de Bresenham. */
  line(x0: number, y0: number, x1: number, y1: number, v: Cell = 2): void {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let e = dx + dy;
    let x = x0;
    let y = y0;
    for (;;) {
      this.put(x, y, v);
      if (x === x1 && y === y1) break;
      const e2 = 2 * e;
      if (e2 >= dy) { e += dy; x += sx; }
      if (e2 <= dx) { e += dx; y += sy; }
    }
  }

  /** Triángulo isósceles con la punta arriba. */
  tri(x: number, y: number, w: number, h: number, v: Cell = 1): void {
    for (let r = 0; r < h; r++) {
      const wd = Math.max(1, Math.round((w * (r + 1)) / h));
      this.rect(x + Math.floor((w - wd) / 2), y + r, wd, 1, v);
    }
  }

  /** Dibuja un glifo de filas de texto (`#` enciende la celda). */
  glyph(rows: readonly string[], x: number, y: number, v: Cell = 2): void {
    rows.forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') this.put(x + i, y + j, v); }));
  }

  /** Convierte en tramado (`v`) las celdas de papel de una franja de filas y columnas. */
  shade(y0: number, y1: number, v: Cell = 3, x0 = -99, x1 = 99): void {
    for (let y = Math.max(0, y0 + this.oy); y <= Math.min(this.h - 1, y1 + this.oy); y++) {
      for (let x = Math.max(0, x0 + this.ox); x <= Math.min(this.w - 1, x1 + this.ox); x++) {
        if (this.get(x, y) === 1) this.raw(x, y, v);
      }
    }
  }

  /**
   * Rodea de tinta cada celda vacía pegada a un relleno.
   *
   * @returns las celdas de contorno añadidas, por si hay que deshilacharlas (`fuzz`).
   */
  outline(): [number, number][] {
    const ring: [number, number][] = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) === 0 && NEIGHBORS.some(([a, b]) => FILLED.includes(this.get(x + a, y + b)))) ring.push([x, y]);
      }
    }
    for (const [x, y] of ring) this.raw(x, y, 2);
    return ring;
  }

  /** Deshilacha el contorno: salta algunas celdas un paso hacia fuera, de forma determinista según `seed`. */
  fuzz(ring: readonly (readonly [number, number])[], seed: number): void {
    const dirs = [[0, -1], [1, 0], [-1, 0], [0, 1]] as const;
    ring.forEach(([x, y], i) => {
      if (hash(i, seed) % 3 !== 0) return;
      const [dx, dy] = dirs[hash(i, seed + 7) % 4] ?? dirs[0];
      if (this.get(x + dx, y + dy) === 0) this.raw(x + dx, y + dy, 2);
    });
  }
}
