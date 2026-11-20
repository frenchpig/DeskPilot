/* Mascotas de la piel Manivela: pato, gato y robot de cuerda como sprites 1-bit con tramado (papel, tinta, damero, punteado). Cuatro estados con pose, cara y ritmo propios, micro-animaciones de reposo, reacción a hover/clic y salto con squash & stretch al cambiar de estado. */
import { calm, motion as M } from './motion.config.js';

const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) >>> 0; h = ((h ^ (h >>> 13)) * 1274126177) >>> 0; return (h ^ (h >>> 16)) >>> 0; };
const GLYPH = {
  q: ['.###.', '#...#', '....#', '..##.', '..#..', '.....', '..#..'], z: ['###', '..#', '.#.', '###'], bang: ['##', '##', '##', '##', '..', '##'],
  heart: ['.#.#.', '#####', '.###.', '..#..'], gear: [['..#..', '.###.', '##.##', '.###.', '..#..'], ['#...#', '.###.', '.#.#.', '.###.', '#...#']],
  moon: ['.###', '#...', '#...', '.###'], star: ['.#.', '###', '.#.'], bolt: ['..##', '.##.', '###.', '.##.', '.#..'],
};

/** Rejilla de píxeles (0 vacío, 1 papel, 2 tinta, 3 damero, 5 punteado, 6 denso) con primitivas y origen desplazable. */
class G {
  constructor(w, h) { this.w = w; this.h = h; this.ox = 0; this.oy = 0; this.g = Array.from({ length: h }, () => new Uint8Array(w)); }
  put(x, y, v) { x += this.ox; y += this.oy; if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.g[y][x] = v; }
  rect(x, y, w, h, v = 1) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, v); }
  disc(cx, cy, rx, ry, v = 1) { for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx + 0.25) + (y * y) / (ry * ry + 0.25) <= 1) this.put(cx + x, cy + y, v); }
  line(x0, y0, x1, y1, v = 2) { const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy, x = x0, y = y0; for (;;) { this.put(x, y, v); if (x === x1 && y === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x += sx; } if (e2 <= dx) { e += dx; y += sy; } } }
  tri(x, y, w, h, v = 1) { for (let r = 0; r < h; r++) { const wd = Math.max(1, Math.round((w * (r + 1)) / h)); this.rect(x + Math.floor((w - wd) / 2), y + r, wd, 1, v); } }
  glyph(rows, x, y, v = 2) { rows.forEach((row, j) => [...row].forEach((c, i) => c === '#' && this.put(x + i, y + j, v))); }
  /** Convierte las celdas de papel de una franja en un tramado (3 damero, 5 punteado). */
  shade(y0, y1, v = 3, x0 = -99, x1 = 99) { for (let y = Math.max(0, y0 + this.oy); y <= Math.min(this.h - 1, y1 + this.oy); y++) for (let x = Math.max(0, x0 + this.ox); x <= Math.min(this.w - 1, x1 + this.ox); x++) if (this.g[y][x] === 1) this.g[y][x] = v; }
  outline() { const o = []; for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!this.g[y][x] && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => [1, 3, 5, 6].includes(this.g[y + b]?.[x + a]))) o.push([x, y]); o.forEach(([x, y]) => { this.g[y][x] = 2; }); return o; }
  fuzz(cells, seed) { cells.forEach(([x, y], i) => { if (hash(i, seed) % 3 === 0) { const [dx, dy] = [[0, -1], [1, 0], [-1, 0], [0, 1]][hash(i, seed + 7) % 4]; if (!this.g[y + dy]?.[x + dx] && this.g[y + dy]) this.g[y + dy][x + dx] = 2; } }); }
}

/** Llave de cuerda de 8 fotogramas: brazo con perilla en cada extremo que gira con perspectiva. */
function key(s, x, y, f, stuck) {
  const a = stuck ? 0.55 : (f * Math.PI) / 4, dx = Math.round(Math.cos(a) * 4), dy = Math.round(Math.sin(a) * 2);
  s.line(x - dx, y - dy, x + dx, y + dy, 2);
  for (const k of [-1, 1]) s.rect(x + k * dx - 1, y + k * dy - 1, 2, 2, 2);
  s.rect(x - 1, y - 1, 2, 2, 2); s.put(x, y, 1);
  if (stuck) { s.put(x + 4, y - 3, 2); s.put(x + 5, y - 4, 2); s.put(x - 4, y + 3, 2); }
}
const puffs = (s, t, x, y) => { for (let i = 0; i < 3; i++) { const age = (t + i * 3) % 9, r = 1 + ((age / 3) | 0); s.disc(x + (i - 1) * 2 + ((age / 2) | 0) % 2, y - age, r, r, 3); } };
const sparks = (s, t, x, y) => { const h = hash(t); [[0, 0, 2, -2], [4, 2, 6, 0], [-3, 3, -5, 1]].forEach(([a, b, c, d], i) => (h >> i) % 2 && s.line(x + a, y + b, x + c, y + d, 2)); };
const eyeAt = (s, kind, x, y, t, side = 1) => {
  if (kind === 'focus') { s.rect(x - 1, y - 1, 3, 4, 2); s.put(x - 1, y - 1, 1); s.line(x - 3, y - 3, x + 2, y - 2 * side + (side > 0 ? -1 : 0), 2); }
  else if (kind === 'look') { s.rect(x - 2, y - 2, 5, 5, 2); s.rect(x - 1, y - 1, 3, 3, 1); s.rect(x - 1 + (t % 8 < 4 ? 0 : 1), y, 2, 2, 2); }
  else if (kind === 'closed') { [[-2, 0], [-1, 1], [0, 1], [1, 1], [2, 0]].forEach(([a, b]) => s.put(x + a, y + b + 1, 2)); }
  else if (kind === 'happy') { [[-2, 2], [-1, 1], [0, 0], [1, 1], [2, 2]].forEach(([a, b]) => s.put(x + a, y + b, 2)); }
  else { [[-2, -2], [-1, -1], [0, 0], [1, 1], [2, 2], [2, -2], [1, -1], [-1, 1], [-2, 2]].forEach(([a, b]) => s.put(x + a, y + b, 2)); }
};

/** Estado de la interacción compartido por las tres figuras. */
const reactEye = (p, o, base) => (o.hover || o.poke > 0 ? 'happy' : base);

/* ───────── pato de cuerda ───────── */
function pato(s, m, t, o) {
  const run = m === 'running', wait = m === 'waiting', idle = m === 'idle', err = m === 'error', hop = o.hover && !err ? (t % 2 ? -1 : 0) : 0;
  const p = run ? { dy: t % 2 ? -1 : 0, hx: [0, 1, 0, -1][t % 4], hy: 0, br: 0, eye: 'focus', beak: t % 4 < 2 ? 1 : 0, wing: t % 2, foot: t % 4, key: (t * 2) % 8, tail: t % 2 }
    : wait ? { dy: 0, hx: 2, hy: 1, br: 0, eye: 'look', beak: 0, wing: 2, foot: t % 4 < 2 ? 0 : 1, key: 0, tail: 0 }
    : idle ? { dy: 2, hx: -1, hy: t % 24 >= 20 ? 1 : 0, br: t % 12 < 6 ? 1 : 0, eye: 'closed', beak: t % 12 < 6 ? 1 : 0, wing: 0, foot: 1, key: ((t / 6) | 0) % 8, tail: t % 16 < 2 ? 1 : 0, sit: true }
    : { dy: 0, hx: -1, hy: -1, br: 0, eye: 'x', beak: 2, wing: 2, foot: t % 2 ? 0 : 2, key: 0, tail: 2, stuck: true };
  if (t % 41 < 2 && !err) p.eye = idle ? 'closed' : 'closed';
  if (o.poke > 0) p.key = (t * 3) % 8;
  const eye = reactEye(p, o, p.eye), dy = p.dy + hop;
  s.disc(14, 20 + dy, 9, 7 + p.br); s.disc(5, 15 + dy - p.tail, 2, 3); s.rect(16, 12 + dy, 5, 6);
  s.disc(21 + p.hx, 10 + dy + p.hy, 5, 5);
  const by = 10 + dy + p.hy; s.rect(25 + p.hx, by, 5, 2); if (p.beak) s.rect(25 + p.hx, by + 2 + (p.beak > 1 ? 1 : 0), 4, 1);
  if (!p.sit) { for (const [x, up] of [[9, p.foot === 0], [17, p.foot === 2]]) s.rect(x, up ? 27 : 28, 5, 2); }
  s.shade(24 + dy, 29, 3, 6, 22); s.shade(by, by + 3, 3, 26 + p.hx, 31);
  const wy = p.wing === 2 ? 15 : p.wing === 1 ? 20 : 21; s.disc(13, wy + dy, 5, 3, 2); s.disc(13, wy + dy, 4, 2, 1); s.line(11, wy + dy + 1, 14, wy + dy + 1, 2);
  s.outline();
  eyeAt(s, eye, 22 + p.hx, 9 + dy + p.hy, t); s.put(18 + p.hx, 12 + dy + p.hy, 2); s.put(20 + p.hx, 12 + dy + p.hy, 2);
  if (p.beak > 1) s.line(26 + p.hx, by + 3, 28 + p.hx, by + 3, 2);
  s.line(8, 13 + dy, 8, 16 + dy, 2); key(s, 8, 11 + dy, p.key, p.stuck);
  if (run) for (let i = 0; i < 3; i++) s.line(((t * 2 + i * 5) % 9) - 1, 17 + i * 3 + dy, ((t * 2 + i * 5) % 9) + 2, 17 + i * 3 + dy, 2);
  if (err) { puffs(s, t, 8, 9); sparks(s, t, 10, 8); }
}

/* ───────── gato dormilón ───────── */
function tail(s, bx, by, base, amp, ph, thick) { let x = bx, y = by; for (let i = 0; i < 9; i++) { const a = base + amp * Math.sin(ph - i * 0.4); x += Math.cos(a) * 1.8; y -= Math.sin(a) * 1.8; s.disc(Math.round(x), Math.round(y), thick, thick, 1); } }
function gato(s, m, t, o) {
  const run = m === 'running', wait = m === 'waiting', idle = m === 'idle', err = m === 'error', hop = o.hover && !err ? (t % 2 ? -1 : 0) : 0;
  const p = run ? { dy: t % 2 ? 0 : 0, hx: 0, hy: 0, br: 0, eye: 'focus', ear: 1, tail: [0.3, 0.9, t * 1.3], paw: t % 2, key: (t * 2) % 8, mouth: 'w' }
    : wait ? { dy: 0, hx: 1, hy: 0, br: 0, eye: 'look', ear: 1, tail: [1.4, 0.35, t * 0.5], paw: 3, key: 0, mouth: 'w' }
    : idle ? { dy: 1, hx: 0, hy: t % 24 >= 20 ? 1 : 0, br: t % 12 < 6 ? 1 : 0, eye: 'closed', ear: t % 16 === 0 ? 3 : 0, tail: [0.1, 0.18, t * 0.25], paw: 2, key: ((t / 6) | 0) % 8, mouth: 'w' }
    : { dy: 0, hx: 0, hy: -1, br: 1, eye: 'x', ear: 2, tail: [1.55, 0.08, t * 2], paw: 2, key: 0, mouth: 'open', stuck: true };
  if (t % 41 < 2 && (run || wait)) p.eye = 'closed';
  if (o.poke > 0) p.key = (t * 3) % 8;
  const eye = reactEye(p, o, p.eye), dy = p.dy + hop, hx = p.hx, hy = p.hy, hd = 11 + dy + hy;
  s.disc(15, 23 + dy, 9 + (err ? 1 : 0), 6 + p.br); s.disc(15 + hx, hd, 7, 6); s.disc(15 + hx, hd + 2, 8, 4);
  const eh = p.ear === 1 ? 6 : p.ear === 2 ? 3 : 5, ey0 = p.ear === 2 ? 4 : 1;
  s.tri(7 + hx - (p.ear === 2 ? 2 : 0), ey0 + dy + hy + (p.ear === 3 ? 1 : 0), p.ear === 2 ? 7 : 5, eh); s.tri(19 + hx + (p.ear === 2 ? 2 : 0) - (p.ear === 2 ? 2 : 0), ey0 + dy + hy, p.ear === 2 ? 7 : 5, eh);
  tail(s, 23, 26 + dy, ...p.tail, 1);
  s.shade(26 + dy, 31, 3, 7, 23);
  const raise = p.paw === 3 ? 1 : 0; s.disc(11, 28 + dy - (p.paw === 0 && run ? 2 : 0), 2, 2); s.disc(19, 28 + dy - (p.paw === 1 && run ? 2 : 0) - raise * 3, 2, 2);
  const cells = s.outline(); if (err) s.fuzz(cells, t);
  for (const x of [13, 15, 17]) s.line(x + hx, 5 + dy + hy, x + hx, 6 + dy + hy, 2);
  const ex = [11 + hx, 19 + hx], ey = 9 + dy + hy; ex.forEach((x) => eyeAt(s, eye, x, ey, t));
  s.rect(14 + hx, 12 + dy + hy, 2, 1, 2);
  if (p.mouth === 'open') s.rect(13 + hx, 14 + dy + hy, 4, 3, 2); else [[13, 14], [14, 15], [15, 14], [16, 15], [17, 14]].forEach(([a, b]) => s.put(a + hx - 1, b + dy + hy, 2));
  const wd = idle ? 1 : 0; for (const k of [0, 1]) { s.line(7 + hx, 12 + dy + hy + k, 3 + hx, 11 + dy + hy + k * 3 + wd, 2); s.line(23 + hx, 12 + dy + hy + k, 27 + hx, 11 + dy + hy + k * 3 + wd, 2); }
  if (run) { s.rect(8, 29, 15, 2, 2); for (let x = 9; x < 22; x += 2) s.put(x, 29, 1); }
  s.line(5, 23 + dy, 5, 25 + dy, 2); key(s, 4, 21 + dy, p.key, p.stuck);
  if (err) { puffs(s, t, 4, 17); sparks(s, t, 26, 6); }
}

/* ───────── robot de cuerda ───────── */
function robot(s, m, t, o) {
  const run = m === 'running', wait = m === 'waiting', idle = m === 'idle', err = m === 'error', hop = o.hover && !err ? (t % 2 ? -1 : 0) : 0;
  const p = run ? { dy: t % 2 ? -1 : 0, hx: 0, arm: [t % 2 ? 6 : 9, t % 2 ? 9 : 6], foot: t % 4, key: (t * 2) % 8, bulb: t % 2, face: 'scan' }
    : wait ? { dy: 0, hx: 1, arm: [9, t % 4 < 2 ? 1 : 3], foot: t % 4 < 2 ? 0 : 1, key: 0, bulb: t % 6 < 3 ? 1 : 0, face: 'q' }
    : idle ? { dy: 1, hx: 0, arm: [10, 10], foot: 1, key: ((t / 6) | 0) % 8, bulb: 0, face: 'sleep', bend: true }
    : { dy: 0, hx: -1, arm: [10, 2], foot: t % 2 ? 0 : 2, key: 0, bulb: t % 2, face: 'x', bend: true, stuck: true };
  const dy = p.dy + hop, hx = p.hx;
  s.rect(8, 15 + dy, 16, 13); s.rect(10 + hx, 4 + dy, 12, 10); s.put(10 + hx, 4 + dy, 0); s.put(21 + hx, 4 + dy, 0); s.rect(14 + hx, 14 + dy, 4, 1);
  s.rect(8 + hx, 7 + dy, 2, 5); s.rect(22 + hx, 7 + dy, 2, 5);
  s.rect(15 + hx, 1 + dy + (p.bend ? 1 : 0), 2, 3); s.disc(16 + hx + (p.bend ? 2 : 0), 1 + dy + (p.bend ? 2 : 0), 1, 1, p.bulb || p.face === 'q' ? 2 : 1);
  s.rect(5, p.arm[0] + 7 + dy, 3, 8); s.rect(24, p.arm[1] + 7 + dy, 3, 8);
  for (const [x, up] of [[8, p.foot === 0], [18, p.foot === 2]]) s.rect(x, up ? 27 : 28, 6, 2 - (up ? 0 : 0));
  s.shade(24 + dy, 29, 3, 8, 24);
  s.outline();
  s.rect(11 + hx, 6 + dy, 10, 7, 2);
  const sx = 11 + hx, sy = 6 + dy;
  if (p.face === 'scan') { const sh = [-1, 0, 1, 0][t % 4]; s.rect(sx + 2 + sh, sy + 2, 2, 3, 1); s.rect(sx + 6 + sh, sy + 2, 2, 3, 1); }
  else if (p.face === 'q') { if (t % 6 < 4) s.glyph(['.##.', '#..#', '..#.', '.#..', '....', '.#..'], sx + 3, sy + 0, 1); }
  else if (p.face === 'sleep') { s.rect(sx + 2, sy + 3, 3, 1, 1); s.rect(sx + 6, sy + 3, 3, 1, 1); s.rect(sx, sy + (t % 7), 10, 1, 3); }
  else { const sh = hash(t) % 3 - 1; s.glyph(['#.#', '.#.', '#.#'], sx + 1 + sh, sy + 2, 1); s.glyph(['#.#', '.#.', '#.#'], sx + 6 - sh, sy + 2, 1); [1, 4].forEach((r, i) => { const d = (hash(t, i) % 3 - 1) * 2; for (let x = 0; x < 10; x++) if ((x + d) % 3 === 0) s.put(sx + x, sy + r, 2); }); }
  s.rect(11 + hx, 17 + dy, 10, 8, 2); s.rect(12 + hx, 18 + dy, 8, 6, 1);
  const ang = run ? Math.sin(t * 0.9) * 0.9 : wait ? 0.2 : idle ? -1.1 : 1.4;
  s.line(16 + hx, 23 + dy, 16 + hx + Math.round(Math.sin(ang) * 5), 23 + dy - Math.round(Math.cos(ang) * 4 + (err ? hash(t) % 2 : 0)), 2);
  for (let i = -2; i <= 2; i++) s.put(16 + hx + i * 2, 19 + dy, 2);
  s.line(6, p.arm[0] + 14 + dy, 6, p.arm[0] + 14 + dy, 2); s.line(25, p.arm[1] + 14 + dy, 25, p.arm[1] + 14 + dy, 2);
  s.line(27, 18 + dy, 29, 18 + dy, 2); key(s, 29, 18 + dy, p.key, p.stuck);
  if (run && t % 8 < 4) puffs(s, t, 6, 6); if (err) { sparks(s, t, 25, 3); puffs(s, t, 26, 6); }
}

const KINDS = { pato, gato, robot };

/** Elementos del escenario de la versión grande: suelo, destellos y adornos por estado. */
function props(s, m, t, kind) {
  s.ox = s.oy = 0; const W = s.w;
  for (let x = 6; x < W - 6; x++) { s.put(x, 39, 2); if (x % 2 === (t > -1 ? 0 : 1)) s.put(x, 40, 2); }
  const fl = (n) => s.glyph(GLYPH.star, n, 6 + ((t + n) % 4 < 2 ? 0 : 0), 2);
  if (m === 'running') { s.glyph(GLYPH.gear[((t / 2) | 0) % 2], 39, 4, 2); s.glyph(GLYPH.gear[((t / 2) | 0) % 2], 4, 24, 5); for (let i = 0; i < 3; i++) { const x = 5 + ((t * 2 + i * 9) % 22); s.line(x, 30 + i * 3, x + 3, 30 + i * 3, 2); } }
  else if (m === 'waiting') { s.glyph(GLYPH.q, 38, 3 + (t % 4 < 2 ? 0 : 1), 2); s.glyph(GLYPH.bang, 3, 9 + (t % 6 < 3 ? 0 : 1), 5 - 3); }
  else if (m === 'idle') { s.glyph(GLYPH.moon, 4, 5, 2); [[12, 3], [38, 14], [30, 2]].forEach(([x, y], i) => (t + i * 5) % 16 < 10 && s.put(x, y, 2)); const z = (t / 2) | 0; [0, 1, 2].forEach((i) => { const k = (z + i * 3) % 9; s.glyph(GLYPH.z, 35 + k, 14 - k, 2); }); }
  else { for (let i = 0; i < 2; i++) { const age = (t + i * 5) % 12; s.disc(36 + i * 4, 18 - age, 2 + (age >> 2), 2 + (age >> 2), 3); } s.glyph(GLYPH.bolt, 3, 6 + (t % 2), 2); if (t % 2) s.glyph(GLYPH.bang, 40, 4, 2); [[11, 37], [30, 38], [20, 38]].forEach(([x, y], i) => s.rect(x + (i % 2), y, 2 + (i % 2), 1, 2)); }
  void fl; void kind;
}

/** Pinta una rejilla en `cv` con las tintas vigentes aplicando squash & stretch con anclaje en el suelo. */
function paint(cv, buf, g, tf) {
  const cs = getComputedStyle(document.body), ink = cs.getPropertyValue('--ink').trim() || '#15140e', paper = cs.getPropertyValue('--paper').trim() || '#f0e4ab';
  const b = buf.getContext('2d'); b.clearRect(0, 0, g.w, g.h);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const v = g.g[y][x]; if (!v) continue;
    const on = v === 2 || (v === 3 && (x + y) % 2 === 0) || (v === 5 && x % 2 === 0 && y % 2 === 0) || (v === 6 && !(x % 2 === 0 && y % 2 === 0));
    b.fillStyle = on ? ink : paper; b.fillRect(x, y, 1, 1);
  }
  const c = cv.getContext('2d'); c.imageSmoothingEnabled = false; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, g.w, g.h);
  const floor = g.floor ?? g.h - 2;
  c.translate(g.w / 2, floor + tf.dy); c.scale(tf.sx, tf.sy); c.translate(-g.w / 2, -floor); c.drawImage(buf, 0, 0);
}

/**
 * Anima una mascota en un lienzo: pocos fotogramas por segundo, transición con salto al cambiar de estado y reacción a hover/clic.
 * @param {HTMLCanvasElement} cv Lienzo (se escala con `image-rendering: pixelated`).
 * @param {()=>string} mood Estado: running | waiting | idle | error.
 * @param {()=>string} kind Tipo: pato | gato | robot.
 * @param {'sm'|'lg'} [size] `sm` 32x32 (rail y arranque); `lg` 48x44 con escenario (estado vacío).
 * @returns {{redraw:()=>void, poke:()=>void}} Redibujo forzado y reacción al clic.
 */
export function mascotLoop(cv, mood, kind, size = 'sm') {
  const big = size === 'lg', W = big ? 48 : 32, H = big ? 44 : 32;
  cv.width = W; cv.height = H;
  const buf = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const o = { hover: false, poke: 0 }, T0 = performance.now(), TR = M.mascot.transition;
  let cur = mood(), prev = cur, since = -1e9, lastKind = kind(), lastSig = '';

  function frame(now) {
    const t = Math.floor((now - T0) / (1000 / M.mascot.fps)), nowMood = mood();
    if (nowMood !== cur) { prev = cur; cur = nowMood; since = now; }
    const e = now - since, tr = calm() || e >= TR ? null : e / TR;
    let dy = 0, sx = 1, sy = 1, m = cur;
    if (tr !== null) {
      m = tr < 0.35 ? prev : cur;
      if (tr < 0.2) { sy = 1 - 0.2 * (tr / 0.2); sx = 1 + 0.14 * (tr / 0.2); }
      else if (tr < 0.55) { const u = (tr - 0.2) / 0.35; dy = -M.mascot.hop * Math.sin(Math.PI * u); sy = 0.8 + 0.4 * Math.sin(Math.PI * Math.min(1, u * 1.2)) + 0.2 * (u > 0.8 ? 0 : 0); sx = 1 / sy; }
      else if (tr < 0.8) { const u = (tr - 0.55) / 0.25; sy = 0.85 + 0.15 * u; sx = 1 + 0.12 * (1 - u); }
    } else if (o.poke > 0 && !calm()) { const u = o.poke / M.mascot.poke; dy = -3 * Math.sin(Math.PI * (1 - u)); sy = 1 + 0.08 * Math.sin(Math.PI * (1 - u)); sx = 1 / sy; }
    const tt = calm() ? 0 : t;
    const s = new G(W, H); s.floor = H - 2;
    if (big) { props(s, m, tt, kind()); s.ox = 8; s.oy = 6; }
    const jit = m === 'error' && !calm() ? [hash(tt) % 3 - 1, hash(tt, 3) % 3 - 1] : [0, 0]; s.ox += jit[0]; s.oy += jit[1];
    KINDS[kind()](s, m, tt, o);
    if (!big) for (let x = 5; x < 27; x++) if (!s.g[H - 1][x]) s.g[H - 1][x] = 3;
    if (o.poke > 0 && !calm()) { const k = M.mascot.poke - o.poke; s.ox = big ? 8 : 0; s.oy = big ? 6 : 0; s.glyph(GLYPH.heart, 24 + (k % 3), 4 - (k >> 1), 2); }
    const sig = `${tt}|${m}|${tr === null ? 0 : Math.round(tr * 30)}|${o.poke}|${kind()}|${o.hover}|${document.body.dataset.mood}`;
    if (sig === lastSig) return; lastSig = sig;
    if (o.poke > 0 && t !== frame.lastT) o.poke--; frame.lastT = t;
    paint(cv, buf, s, { dy, sx, sy });
  }

  const host = cv.closest('button') ?? cv;
  host.addEventListener('pointerenter', () => { o.hover = true; });
  host.addEventListener('pointerleave', () => { o.hover = false; });
  frame(performance.now());
  setInterval(() => { if (!document.hidden) { if (kind() !== lastKind) { lastKind = kind(); lastSig = ''; } frame(performance.now()); } }, 1000 / M.mascot.draw);
  return { redraw() { lastSig = ''; frame(performance.now()); }, poke() { if (!calm()) o.poke = M.mascot.poke; } };
}
