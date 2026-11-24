import { MOTION as M } from './motion.config.ts';

/** Glifos de píxel (cada `#` es una celda): el color lo pone la tinta del elemento que los usa como máscara. */
export const ICONS: Readonly<Record<string, readonly string[]>> = {
  chat: ['..##########..', '.#..........#.', '.#..........#.', '.#..##..##..#.', '.#..........#.', '.#..........#.', '..####..####..', '.....#.##.....', '.....##.......'],
  hist: ['....######....', '..##......##..', '.#....#.....#.', '#.....#......#', '#.....#......#', '#.....####...#', '#............#', '.#..........#.', '..##......##..', '....######....'],
  mis: ['.##...........', '.#.####.......', '.#.######.....', '.#.#######....', '.#.######.....', '.#.####.......', '.#............', '.#............', '.#............', '####..........'],
  uso: ['..........##..', '..........##..', '......##..##..', '......##..##..', '..##..##..##..', '..##..##..##..', '..##..##..##..', '##############'],
  bib: ['.####.####.#..', '.#..#.#..#.##.', '.#..#.#..#.##.', '.####.####.##.', '.#..#.#..#.##.', '.#..#.#..#.##.', '.#..#.#..#.##.', '##############'],
  cmd: ['..##....##..', '.#..#..#..#.', '.#..####..#.', '..##.##.##..', '..##.##.##..', '.#..####..#.', '.#..#..#..#.', '..##....##..'],
  ajus: ['..#.........', '..#...###...', '..#...#.#...', '..#...###...', '#####...#...', '.....#..#...', '.###.#..#...', '.#.#.#.###..', '.###.#.#.#..', '.....#.###..'],
  apar: ['...######...', '.##......##.', '#.##..##...#', '#.##..##...#', '#......##..#', '.##..###..#.', '...######...'],
  ses: ['##########', '#.##.....#', '#.##.....#', '#.##.....#', '#.##.....#', '##########'],
  ok: ['.........##', '........##.', '.......##..', '##....##...', '.##..##....', '..####.....', '...##......'],
  err: ['##......##', '###....###', '.###..###.', '..######..', '...####...', '..######..', '.###..###.', '###....###', '##......##'],
  wait: ['..####..', '.##..##.', '.....##.', '....##..', '...##...', '........', '...##...', '...##...'],
  busy: ['...##...', '.#.##.#.', '..####..', '########', '########', '..####..', '.#.##.#.', '...##...'],
  caret: ['##....', '####..', '######', '####..', '##....'],
  dot: ['..##..', '.####.', '######', '######', '.####.', '..##..'],
};

/** Matriz de umbrales de Bayer 4×4. */
const BAYER_4 = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]] as const;

/** Densidades de tramado que se publican como `--bayer-<n>` (celdas encendidas de 16). */
export const DITHER_LEVELS = [2, 4, 8, 12] as const;

/**
 * Arma una máscara `url()` SVG con una celda de `px` píxeles por cada `#` de la rejilla.
 *
 * @param rows filas de la rejilla (`#` encendido, cualquier otro apagado).
 * @param px lado de la celda en px CSS.
 * @returns valor CSS `url("data:image/svg+xml,…")`.
 */
export function maskOf(rows: readonly string[], px: number = M.px): string {
  const w = Math.max(...rows.map((r) => r.length));
  let d = '';
  rows.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (row[x] !== '#') {
        x++;
        continue;
      }
      let end = x;
      while (row[end] === '#') end++;
      d += `M${x * px} ${y * px}h${(end - x) * px}v${px}h-${(end - x) * px}z`;
      x = end;
    }
  });
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w * px}' height='${rows.length * px}' shape-rendering='crispEdges'><path d='${d}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/**
 * Máscara de tramado Bayer de 4×4 celdas con `n` de 16 encendidas.
 *
 * @param n celdas encendidas (0 a 16).
 * @returns valor CSS de la máscara.
 */
export function ditherOf(n: number): string {
  return maskOf(BAYER_4.map((row) => row.map((v) => (v < n ? '#' : '.')).join('')));
}

/**
 * Publica los glifos (`--ic-*`) y los tramados (`--bayer-*`) como variables CSS de la raíz.
 *
 * @param root elemento raíz (`<html>`).
 * @returns función que las quita.
 */
export function installMasks(root: HTMLElement): () => void {
  const names: string[] = [];
  const set = (name: string, value: string): void => {
    root.style.setProperty(name, value);
    names.push(name);
  };
  for (const [name, rows] of Object.entries(ICONS)) set(`--ic-${name}`, maskOf(rows));
  for (const n of DITHER_LEVELS) set(`--bayer-${n}`, ditherOf(n));
  return () => names.forEach((name) => root.style.removeProperty(name));
}
