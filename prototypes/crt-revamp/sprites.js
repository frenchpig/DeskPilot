/* Lenguaje CRT pixelart compartido: paleta, fuente bitmap 3×5, sprites, mascotas, iconos y bucle de animación. */

export const C = { dark: '#3a2800', mid: '#b36b00', fg: '#ffb000', hi: '#ffcc66', ok: '#7dff7d', err: '#ff5a3c', warn: '#ffcc66' };
export const motion = { level: 'full', sound: false };
export const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

export function setAccents(on) {
  C.ok = on ? '#7dff7d' : '#ffcc66';
  C.err = on ? '#ff5a3c' : '#ffcc66';
}
const pal = () => ({ 1: C.dark, 2: C.mid, 3: C.fg, 4: C.hi, a: C.err });

export const mirror = (rows) => rows.map((r) => r + [...r].reverse().join(''));
export const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
export function sprite(g, rows, x, y) {
  const p = pal();
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (p[ch]) rect(g, x + i, y + j, 1, 1, p[ch]); }));
}
export function paint(g, rows, x, y, map) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (map[ch]) rect(g, x + i, y + j, 1, 1, map[ch]); }));
}

/** Fuente bitmap 3×5, solo mayúsculas, dígitos y signos básicos. */
export const GLYPH = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001001010010', 8: '111101111101111', 9: '111101111001111',
  A: '111101111101101', B: '110101110101110', C: '111100100100111', D: '110101101101110', E: '111100111100111',
  F: '111100110100100', G: '111100101101111', H: '101101111101101', I: '111010010010111', J: '001001001101111',
  K: '101110100110101', L: '100100100100111', M: '101111111101101', N: '101111111101101', O: '111101101101111',
  P: '111101111100100', Q: '111101101111001', R: '111101110101101', S: '111100111001111', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', ' ': '000000000000000', '?': '110001010000010', '!': '010010010000010', ':': '000010000010000',
  '-': '000000111000000', '.': '000000000000010', _: '000000000000111', '>': '100010001010100', '/': '001001010100100',
};
export function text(g, str, x, y, color) {
  [...str].forEach((ch, n) => {
    const bits = GLYPH[ch] ?? GLYPH[' '];
    for (let i = 0; i < 15; i++) if (bits[i] === '1') rect(g, x + n * 4 + (i % 3), y + Math.floor(i / 3), 1, 1, color);
  });
}
export const ctext = (g, s, w, y, color) => text(g, s, Math.round((w - (s.length * 4 - 1)) / 2), y, color);

/* ───────── sprites ───────── */
export const ROCKET = mirror([
  '....44', '...433', '..4333', '..4333', '..4311', '..4312', '..4312', '..4311',
  '..4333', '..4333', '..4222', '..4222', '.a4222', 'aa4333', 'a...41', '....41',
]);
export const TERMINAL = mirror([
  '........', '..444444', '..433333', '..431111', '..431111', '..431111', '..431111', '..431111',
  '..433333', '..444444', '......44', '....4444', '...43333', '...43333', '...44444', '........',
]);
export const INVADER = [
  ['..1111..', '.111111.', '11011011', '11111111', '.1.11.1.', '1......1'],
  ['..1111..', '.111111.', '11011011', '11111111', '..1111..', '.1....1.'],
];
export const PUF = [['..1..', '.111.', '11111', '.111.', '..1..'], ['1.1.1', '.....', '1...1', '.....', '1.1.1']];

/** Iconos 12×12 del rail: se pintan de un solo color. */
export const ICONS = {
  chat: ['............', '.1111111111.', '.1........1.', '.1.11.11..1.', '.1........1.', '.1.11.1...1.', '.1........1.', '.1111111111.', '...111......', '....11......', '....1.......', '............'],
  missions: ['............', '.1111111....', '.11111111...', '.111111111..', '.11111111...', '.1111111....', '.1..........', '.1..........', '.1..........', '.1..........', '.111........', '............'],
  usage: ['............', '............', '.........11.', '.........11.', '......11.11.', '......11.11.', '...11.11.11.', '...11.11.11.', '.1.11.11.11.', '.1.11.11.11.', '.1111111111.', '............'],
  docs: ['............', '.11111.11111', '.1...1.1...1', '.1.1.1.1.1.1', '.1...1.1...1', '.1.1.1.1.1.1', '.1...1.1...1', '.1.1.1.1.1.1', '.1...1.1...1', '.11111.11111', '............', '............'],
  settings: ['............', '....1111....', '.1111111111.', '....1111....', '............', '.......1111.', '.1111111111.', '.......1111.', '............', '..1111......', '.1111111111.', '..1111......'],
};
export function icon(cv, name, color) {
  const g = cv.getContext('2d');
  g.clearRect(0, 0, 12, 12);
  ICONS[name].forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '1') rect(g, i, j, 1, 1, color); }));
}

/* Las mascotas viven en mascots.js / mascot-art.js. */

/* ───────── sonido y bucle ───────── */
export function beep(freqs, step = 0.09, force = false) {
  if (!force && !motion.sound) return;
  const ac = (beep.ctx ??= new AudioContext());
  freqs.forEach((f, i) => {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * step;
    o.type = 'square'; o.frequency.value = f;
    v.gain.setValueAtTime(0.04, t); v.gain.exponentialRampToValueAtTime(0.001, t + step * 0.9);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + step);
  });
}

const loops = new Set();
let started = false;
function pump(now) {
  requestAnimationFrame(pump);
  if (document.hidden) return;
  const level = reduced ? 'none' : motion.level;
  loops.forEach((l) => {
    if (!l.cv.isConnected) { loops.delete(l); return; }
    if (!l.vis) return;
    const fps = level === 'none' ? 1 : level === 'subtle' ? l.fps / 2 : l.fps;
    if (now - l.last < 1000 / fps) return;
    l.last = now;
    l.g.clearRect(0, 0, l.cv.width, l.cv.height);
    l.draw(l.g, level === 'none' ? 0 : l.n++, now / 1000);
  });
}

/** Registra un canvas que se redibuja a `fps` solo mientras es visible; respeta el nivel de movimiento. */
export function anim(cv, draw, fps = 10) {
  const l = { cv, g: cv.getContext('2d'), draw, fps, n: 0, last: 0, vis: true };
  new IntersectionObserver(([e]) => { l.vis = e.isIntersecting; }).observe(cv);
  loops.add(l);
  if (!started) { started = true; requestAnimationFrame(pump); }
  return l;
}
