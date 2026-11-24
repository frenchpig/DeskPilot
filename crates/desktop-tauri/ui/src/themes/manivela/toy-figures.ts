/**
 * Pato, gato y robot de cuerda de «manivela» como sprites 1-bit sobre `Grid`, y el escenario del tamaño grande. Cada
 * figura se calcula por fotograma `t` y ánimo; el gato y el pato comparten llave de cuerda, humo y chispas.
 */
import { type Grid, hash } from './toy-grid.ts';

/** Los cuatro ánimos que dibujan los sprites (los seis estados de la app se reducen a estos en `toy-canvas.ts`). */
export type ToyMood = 'running' | 'waiting' | 'idle' | 'error';

/** Figuras disponibles. */
export type ToyKind = 'pato' | 'gato' | 'robot';

type Eye = 'focus' | 'look' | 'closed' | 'happy' | 'x';

const GLYPH: Readonly<Record<string, readonly string[]>> = {
  q: ['.###.', '#...#', '....#', '..##.', '..#..', '.....', '..#..'],
  z: ['###', '..#', '.#.', '###'],
  bang: ['##', '##', '##', '##', '..', '##'],
  moon: ['.###', '#...', '#...', '.###'],
  bolt: ['..##', '.##.', '###.', '.##.', '.#..'],
};
const GEAR: readonly (readonly string[])[] = [['..#..', '.###.', '##.##', '.###.', '..#..'], ['#...#', '.###.', '.#.#.', '.###.', '#...#']];

/** Llave de cuerda de 8 fotogramas: brazo con perilla en cada extremo que gira con perspectiva; atascada se queda torcida. */
function key(s: Grid, x: number, y: number, f: number, stuck: boolean): void {
  const a = stuck ? 0.55 : (f * Math.PI) / 4;
  const dx = Math.round(Math.cos(a) * 4);
  const dy = Math.round(Math.sin(a) * 2);
  s.line(x - dx, y - dy, x + dx, y + dy, 2);
  for (const k of [-1, 1]) s.rect(x + k * dx - 1, y + k * dy - 1, 2, 2, 2);
  s.rect(x - 1, y - 1, 2, 2, 2);
  s.put(x, y, 1);
  if (stuck) { s.put(x + 4, y - 3, 2); s.put(x + 5, y - 4, 2); s.put(x - 4, y + 3, 2); }
}

/** Tres bocanadas de humo que suben y se ensanchan. */
function puffs(s: Grid, t: number, x: number, y: number): void {
  for (let i = 0; i < 3; i++) {
    const age = (t + i * 3) % 9;
    const r = 1 + Math.floor(age / 3);
    s.disc(x + (i - 1) * 2 + (Math.floor(age / 2) % 2), y - age, r, r, 3);
  }
}

/** Chispas sueltas que saltan según el fotograma. */
function sparks(s: Grid, t: number, x: number, y: number): void {
  const h = hash(t);
  ([[0, 0, 2, -2], [4, 2, 6, 0], [-3, 3, -5, 1]] as const).forEach(([a, b, c, d], i) => {
    if ((h >> i) % 2) s.line(x + a, y + b, x + c, y + d, 2);
  });
}

/** Ojo de cada expresión centrado en (`x`, `y`). */
function eyeAt(s: Grid, kind: Eye, x: number, y: number, t: number): void {
  if (kind === 'focus') {
    s.rect(x - 1, y - 1, 3, 4, 2);
    s.put(x - 1, y - 1, 1);
    s.line(x - 3, y - 3, x + 2, y - 3, 2);
  } else if (kind === 'look') {
    s.rect(x - 2, y - 2, 5, 5, 2);
    s.rect(x - 1, y - 1, 3, 3, 1);
    s.rect(x - 1 + (t % 8 < 4 ? 0 : 1), y, 2, 2, 2);
  } else if (kind === 'closed') {
    for (const [a, b] of [[-2, 0], [-1, 1], [0, 1], [1, 1], [2, 0]] as const) s.put(x + a, y + b + 1, 2);
  } else if (kind === 'happy') {
    for (const [a, b] of [[-2, 2], [-1, 1], [0, 0], [1, 1], [2, 2]] as const) s.put(x + a, y + b, 2);
  } else {
    for (const [a, b] of [[-2, -2], [-1, -1], [0, 0], [1, 1], [2, 2], [2, -2], [1, -1], [-1, 1], [-2, 2]] as const) s.put(x + a, y + b, 2);
  }
}

interface DuckPose { dy: number; hx: number; hy: number; br: number; eye: Eye; beak: number; wing: number; foot: number; key: number; tail: number; sit?: boolean; stuck?: boolean }

/** Pato de cuerda: trota con la llave girando, mira de lado al esperar, duerme sentado y se atasca al fallar. */
function pato(s: Grid, m: ToyMood, t: number): void {
  const run = m === 'running';
  const err = m === 'error';
  const p: DuckPose = run
    ? { dy: t % 2 ? -1 : 0, hx: [0, 1, 0, -1][t % 4] ?? 0, hy: 0, br: 0, eye: 'focus', beak: t % 4 < 2 ? 1 : 0, wing: t % 2, foot: t % 4, key: (t * 2) % 8, tail: t % 2 }
    : m === 'waiting'
      ? { dy: 0, hx: 2, hy: 1, br: 0, eye: 'look', beak: 0, wing: 2, foot: t % 4 < 2 ? 0 : 1, key: 0, tail: 0 }
      : m === 'idle'
        ? { dy: 2, hx: -1, hy: t % 24 >= 20 ? 1 : 0, br: t % 12 < 6 ? 1 : 0, eye: 'closed', beak: t % 12 < 6 ? 1 : 0, wing: 0, foot: 1, key: Math.floor(t / 6) % 8, tail: t % 16 < 2 ? 1 : 0, sit: true }
        : { dy: 0, hx: -1, hy: -1, br: 0, eye: 'x', beak: 2, wing: 2, foot: t % 2 ? 0 : 2, key: 0, tail: 2, stuck: true };
  if (t % 41 < 2 && !err) p.eye = 'closed';
  const { dy, hx, hy } = p;
  s.disc(14, 20 + dy, 9, 7 + p.br);
  s.disc(5, 15 + dy - p.tail, 2, 3);
  s.rect(16, 12 + dy, 5, 6);
  s.disc(21 + hx, 10 + dy + hy, 5, 5);
  const by = 10 + dy + hy;
  s.rect(25 + hx, by, 5, 2);
  if (p.beak) s.rect(25 + hx, by + 2 + (p.beak > 1 ? 1 : 0), 4, 1);
  if (!p.sit) for (const [x, up] of [[9, p.foot === 0], [17, p.foot === 2]] as const) s.rect(x, up ? 27 : 28, 5, 2);
  s.shade(24 + dy, 29, 3, 6, 22);
  s.shade(by, by + 3, 3, 26 + hx, 31);
  const wy = p.wing === 2 ? 15 : p.wing === 1 ? 20 : 21;
  s.disc(13, wy + dy, 5, 3, 2);
  s.disc(13, wy + dy, 4, 2, 1);
  s.line(11, wy + dy + 1, 14, wy + dy + 1, 2);
  s.outline();
  eyeAt(s, p.eye, 22 + hx, 9 + dy + hy, t);
  s.put(18 + hx, 12 + dy + hy, 2);
  s.put(20 + hx, 12 + dy + hy, 2);
  if (p.beak > 1) s.line(26 + hx, by + 3, 28 + hx, by + 3, 2);
  s.line(8, 13 + dy, 8, 16 + dy, 2);
  key(s, 8, 11 + dy, p.key, !!p.stuck);
  if (run) for (let i = 0; i < 3; i++) s.line(((t * 2 + i * 5) % 9) - 1, 17 + i * 3 + dy, ((t * 2 + i * 5) % 9) + 2, 17 + i * 3 + dy, 2);
  if (err) { puffs(s, t, 8, 9); sparks(s, t, 10, 8); }
}

/** Cola del gato: cadena de discos que se mece con una onda. */
function tail(s: Grid, bx: number, by: number, base: number, amp: number, ph: number): void {
  let x = bx;
  let y = by;
  for (let i = 0; i < 9; i++) {
    const a = base + amp * Math.sin(ph - i * 0.4);
    x += Math.cos(a) * 1.8;
    y -= Math.sin(a) * 1.8;
    s.disc(Math.round(x), Math.round(y), 1, 1, 1);
  }
}

interface CatPose { dy: number; hx: number; hy: number; br: number; eye: Eye; ear: number; tail: [number, number, number]; paw: number; key: number; open?: boolean; stuck?: boolean }

/** Gato dormilón: pestañea, sacude la cola, levanta una pata al esperar, se eriza al fallar. */
function gato(s: Grid, m: ToyMood, t: number): void {
  const run = m === 'running';
  const err = m === 'error';
  const p: CatPose = run
    ? { dy: 0, hx: 0, hy: 0, br: 0, eye: 'focus', ear: 1, tail: [0.3, 0.9, t * 1.3], paw: t % 2, key: (t * 2) % 8 }
    : m === 'waiting'
      ? { dy: 0, hx: 1, hy: 0, br: 0, eye: 'look', ear: 1, tail: [1.4, 0.35, t * 0.5], paw: 3, key: 0 }
      : m === 'idle'
        ? { dy: 1, hx: 0, hy: t % 24 >= 20 ? 1 : 0, br: t % 12 < 6 ? 1 : 0, eye: 'closed', ear: t % 16 === 0 ? 3 : 0, tail: [0.1, 0.18, t * 0.25], paw: 2, key: Math.floor(t / 6) % 8 }
        : { dy: 0, hx: 0, hy: -1, br: 1, eye: 'x', ear: 2, tail: [1.55, 0.08, t * 2], paw: 2, key: 0, open: true, stuck: true };
  if (t % 41 < 2 && (run || m === 'waiting')) p.eye = 'closed';
  const { dy, hx, hy } = p;
  const hd = 11 + dy + hy;
  s.disc(15, 23 + dy, 9 + (err ? 1 : 0), 6 + p.br);
  s.disc(15 + hx, hd, 7, 6);
  s.disc(15 + hx, hd + 2, 8, 4);
  const eh = p.ear === 1 ? 6 : p.ear === 2 ? 3 : 5;
  const ey0 = p.ear === 2 ? 4 : 1;
  s.tri(7 + hx - (p.ear === 2 ? 2 : 0), ey0 + dy + hy + (p.ear === 3 ? 1 : 0), p.ear === 2 ? 7 : 5, eh);
  s.tri(19 + hx, ey0 + dy + hy, p.ear === 2 ? 7 : 5, eh);
  tail(s, 23, 26 + dy, ...p.tail);
  s.shade(26 + dy, 31, 3, 7, 23);
  const raise = p.paw === 3 ? 3 : 0;
  s.disc(11, 28 + dy - (p.paw === 0 && run ? 2 : 0), 2, 2);
  s.disc(19, 28 + dy - (p.paw === 1 && run ? 2 : 0) - raise, 2, 2);
  const ring = s.outline();
  if (err) s.fuzz(ring, t);
  for (const x of [13, 15, 17]) s.line(x + hx, 5 + dy + hy, x + hx, 6 + dy + hy, 2);
  for (const x of [11 + hx, 19 + hx]) eyeAt(s, p.eye, x, 9 + dy + hy, t);
  s.rect(14 + hx, 12 + dy + hy, 2, 1, 2);
  if (p.open) s.rect(13 + hx, 14 + dy + hy, 4, 3, 2);
  else for (const [a, b] of [[13, 14], [14, 15], [15, 14], [16, 15], [17, 14]] as const) s.put(a + hx - 1, b + dy + hy, 2);
  const wd = m === 'idle' ? 1 : 0;
  for (const k of [0, 1]) {
    s.line(7 + hx, 12 + dy + hy + k, 3 + hx, 11 + dy + hy + k * 3 + wd, 2);
    s.line(23 + hx, 12 + dy + hy + k, 27 + hx, 11 + dy + hy + k * 3 + wd, 2);
  }
  if (run) { s.rect(8, 29, 15, 2, 2); for (let x = 9; x < 22; x += 2) s.put(x, 29, 1); }
  s.line(5, 23 + dy, 5, 25 + dy, 2);
  key(s, 4, 21 + dy, p.key, !!p.stuck);
  if (err) { puffs(s, t, 4, 17); sparks(s, t, 26, 6); }
}

type RobotFace = 'scan' | 'q' | 'sleep' | 'x';

interface RobotPose { dy: number; hx: number; arm: [number, number]; foot: number; key: number; bulb: number; face: RobotFace; bend?: boolean; stuck?: boolean }

/** Robot de cuerda: pantalla que escanea, interroga, duerme o se llena de nieve; brazos y pies marchan al trabajar. */
function robot(s: Grid, m: ToyMood, t: number): void {
  const run = m === 'running';
  const err = m === 'error';
  const p: RobotPose = run
    ? { dy: t % 2 ? -1 : 0, hx: 0, arm: [t % 2 ? 6 : 9, t % 2 ? 9 : 6], foot: t % 4, key: (t * 2) % 8, bulb: t % 2, face: 'scan' }
    : m === 'waiting'
      ? { dy: 0, hx: 1, arm: [9, t % 4 < 2 ? 1 : 3], foot: t % 4 < 2 ? 0 : 1, key: 0, bulb: t % 6 < 3 ? 1 : 0, face: 'q' }
      : m === 'idle'
        ? { dy: 1, hx: 0, arm: [10, 10], foot: 1, key: Math.floor(t / 6) % 8, bulb: 0, face: 'sleep', bend: true }
        : { dy: 0, hx: -1, arm: [10, 2], foot: t % 2 ? 0 : 2, key: 0, bulb: t % 2, face: 'x', bend: true, stuck: true };
  const { dy, hx } = p;
  const bend = p.bend ? 1 : 0;
  s.rect(8, 15 + dy, 16, 13);
  s.rect(10 + hx, 4 + dy, 12, 10);
  s.put(10 + hx, 4 + dy, 0);
  s.put(21 + hx, 4 + dy, 0);
  s.rect(14 + hx, 14 + dy, 4, 1);
  s.rect(8 + hx, 7 + dy, 2, 5);
  s.rect(22 + hx, 7 + dy, 2, 5);
  s.rect(15 + hx, 1 + dy + bend, 2, 3);
  s.disc(16 + hx + bend * 2, 1 + dy + bend * 2, 1, 1, p.bulb || p.face === 'q' ? 2 : 1);
  s.rect(5, p.arm[0] + 7 + dy, 3, 8);
  s.rect(24, p.arm[1] + 7 + dy, 3, 8);
  for (const [x, up] of [[8, p.foot === 0], [18, p.foot === 2]] as const) s.rect(x, up ? 27 : 28, 6, 2);
  s.shade(24 + dy, 29, 3, 8, 24);
  s.outline();
  s.rect(11 + hx, 6 + dy, 10, 7, 2);
  const sx = 11 + hx;
  const sy = 6 + dy;
  if (p.face === 'scan') {
    const sh = [-1, 0, 1, 0][t % 4] ?? 0;
    s.rect(sx + 2 + sh, sy + 2, 2, 3, 1);
    s.rect(sx + 6 + sh, sy + 2, 2, 3, 1);
  } else if (p.face === 'q') {
    if (t % 6 < 4) s.glyph(['.##.', '#..#', '..#.', '.#..', '....', '.#..'], sx + 3, sy, 1);
  } else if (p.face === 'sleep') {
    s.rect(sx + 2, sy + 3, 3, 1, 1);
    s.rect(sx + 6, sy + 3, 3, 1, 1);
    s.rect(sx, sy + (t % 7), 10, 1, 3);
  } else {
    const sh = (hash(t) % 3) - 1;
    s.glyph(['#.#', '.#.', '#.#'], sx + 1 + sh, sy + 2, 1);
    s.glyph(['#.#', '.#.', '#.#'], sx + 6 - sh, sy + 2, 1);
    [1, 4].forEach((r, i) => {
      const d = ((hash(t, i) % 3) - 1) * 2;
      for (let x = 0; x < 10; x++) if ((x + d) % 3 === 0) s.put(sx + x, sy + r, 2);
    });
  }
  s.rect(11 + hx, 17 + dy, 10, 8, 2);
  s.rect(12 + hx, 18 + dy, 8, 6, 1);
  const ang = run ? Math.sin(t * 0.9) * 0.9 : m === 'waiting' ? 0.2 : m === 'idle' ? -1.1 : 1.4;
  s.line(16 + hx, 23 + dy, 16 + hx + Math.round(Math.sin(ang) * 5), 23 + dy - Math.round(Math.cos(ang) * 4 + (err ? hash(t) % 2 : 0)), 2);
  for (let i = -2; i <= 2; i++) s.put(16 + hx + i * 2, 19 + dy, 2);
  s.put(6, p.arm[0] + 14 + dy, 2);
  s.put(25, p.arm[1] + 14 + dy, 2);
  s.line(27, 18 + dy, 29, 18 + dy, 2);
  key(s, 29, 18 + dy, p.key, !!p.stuck);
  if (run && t % 8 < 4) puffs(s, t, 6, 6);
  if (err) { sparks(s, t, 25, 3); puffs(s, t, 26, 6); }
}

const FIGURES: Readonly<Record<ToyKind, (s: Grid, m: ToyMood, t: number) => void>> = { pato, gato, robot };

/**
 * Escenario del tamaño grande: suelo y los adornos de cada ánimo (engranajes, signos, luna con zetas, humo y rayo).
 *
 * @param s rejilla de 48 x 44; se dibuja con el origen en cero.
 * @param m ánimo.
 * @param t fotograma.
 */
export function stage(s: Grid, m: ToyMood, t: number): void {
  s.ox = 0;
  s.oy = 0;
  for (let x = 6; x < s.w - 6; x++) { s.put(x, 39, 2); if (x % 2 === 0) s.put(x, 40, 2); }
  if (m === 'running') {
    const gear = GEAR[Math.floor(t / 2) % 2] ?? GEAR[0] ?? [];
    s.glyph(gear, 39, 4, 2);
    s.glyph(gear, 4, 24, 5);
    for (let i = 0; i < 3; i++) { const x = 5 + ((t * 2 + i * 9) % 22); s.line(x, 30 + i * 3, x + 3, 30 + i * 3, 2); }
  } else if (m === 'waiting') {
    s.glyph(GLYPH.q ?? [], 38, 3 + (t % 4 < 2 ? 0 : 1), 2);
    s.glyph(GLYPH.bang ?? [], 3, 9 + (t % 6 < 3 ? 0 : 1), 2);
  } else if (m === 'idle') {
    s.glyph(GLYPH.moon ?? [], 4, 5, 2);
    ([[12, 3], [38, 14], [30, 2]] as const).forEach(([x, y], i) => { if ((t + i * 5) % 16 < 10) s.put(x, y, 2); });
    const z = Math.floor(t / 2);
    for (const i of [0, 1, 2]) { const k = (z + i * 3) % 9; s.glyph(GLYPH.z ?? [], 35 + k, 14 - k, 2); }
  } else {
    for (let i = 0; i < 2; i++) { const age = (t + i * 5) % 12; const r = 2 + (age >> 2); s.disc(36 + i * 4, 18 - age, r, r, 3); }
    s.glyph(GLYPH.bolt ?? [], 3, 6 + (t % 2), 2);
    if (t % 2) s.glyph(GLYPH.bang ?? [], 40, 4, 2);
    ([[11, 37], [30, 38], [20, 38]] as const).forEach(([x, y], i) => s.rect(x + (i % 2), y, 2 + (i % 2), 1, 2));
  }
}

/**
 * Dibuja una figura en la rejilla.
 *
 * @param s rejilla ya colocada (origen y desplazamiento aplicados).
 * @param kind figura.
 * @param m ánimo.
 * @param t fotograma.
 */
export function drawFigure(s: Grid, kind: ToyKind, m: ToyMood, t: number): void {
  FIGURES[kind](s, m, t);
}
