/* Píxeles 1-bit: glifos ASCII convertidos en máscaras SVG (el color lo pone la tinta del elemento) y tramado Bayer en celdas de PX. */
import { PX } from './motion.config.js';

const ICONS = {
  chat: ['..##########..', '.#..........#.', '.#..........#.', '.#..##..##..#.', '.#..........#.', '.#..........#.', '..####..####..', '.....#.##.....', '.....##.......'],
  hist: ['....######....', '..##......##..', '.#....#.....#.', '#.....#......#', '#.....#......#', '#.....####...#', '#............#', '.#..........#.', '..##......##..', '....######....'],
  mis: ['.##...........', '.#.####.......', '.#.######.....', '.#.#######....', '.#.######.....', '.#.####.......', '.#............', '.#............', '.#............', '####..........'],
  uso: ['..........##..', '..........##..', '......##..##..', '......##..##..', '..##..##..##..', '..##..##..##..', '..##..##..##..', '##############'],
  bib: ['.####.####.#..', '.#..#.#..#.##.', '.#..#.#..#.##.', '.####.####.##.', '.#..#.#..#.##.', '.#..#.#..#.##.', '.#..#.#..#.##.', '##############'],
  cmd: ['..##....##..', '.#..#..#..#.', '.#..####..#.', '..##.##.##..', '..##.##.##..', '.#..####..#.', '.#..#..#..#.', '..##....##..'],
  ajus: ['..#.........', '..#...###...', '..#...#.#...', '..#...###...', '#####...#...', '.....#..#...', '.###.#..#...', '.#.#.#.###..', '.###.#.#.#..', '.....#.###..'],
  ok: ['.........##', '........##.', '.......##..', '##....##...', '.##..##....', '..####.....', '...##......'],
  err: ['##......##', '###....###', '.###..###.', '..######..', '...####...', '..######..', '.###..###.', '###....###', '##......##'],
  wait: ['..####..', '.##..##.', '.....##.', '....##..', '...##...', '........', '...##...', '...##...'],
  busy: ['...##...', '.#.##.#.', '..####..', '########', '########', '..####..', '.#.##.#.', '...##...'],
  caret: ['##....', '####..', '######', '####..', '##....'],
  dot: ['..##..', '.####.', '######', '######', '.####.', '..##..'],
};

/** Arma una máscara `url()` SVG con una celda de `PX` px por cada `#` de la rejilla. */
export function maskOf(rows, px = PX) {
  const w = Math.max(...rows.map((r) => r.length)), h = rows.length;
  let d = '';
  rows.forEach((row, y) => { let x = 0; while (x < row.length) { if (row[x] !== '#') { x++; continue; } let e = x; while (row[e] === '#') e++; d += `M${x * px} ${y * px}h${(e - x) * px}v${px}h-${(e - x) * px}z`; x = e; } });
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w * px}' height='${h * px}' shape-rendering='crispEdges'><path d='${d}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Máscara de tramado Bayer de 4x4 celdas con `n` de 16 celdas encendidas. */
export function ditherOf(n) {
  const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  const rows = BAYER.map((r) => r.map((v) => (v < n ? '#' : '.')).join(''));
  return maskOf(rows);
}

/** Publica todos los glifos y tramas como variables CSS de la raíz. */
export function installMasks() {
  const root = document.documentElement.style;
  for (const [name, rows] of Object.entries(ICONS)) root.setProperty(`--ic-${name}`, maskOf(rows));
  for (const n of [2, 4, 8, 12]) root.setProperty(`--bayer-${n}`, ditherOf(n));
}

/** Tamaño en px de un glifo (ancho, alto). */
export const iconSize = (name) => { const r = ICONS[name]; return [Math.max(...r.map((s) => s.length)) * PX, r.length * PX]; };
