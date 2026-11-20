/* Mascotas de la piel TUI. Cada una es una rejilla de celdas (caracteres monoespaciados con rol de color) pintada en un canvas, no un <pre>:
   así el parpadeo, la mirada, el aliento y el paso entre estados se calculan por celda y por fotograma.
   Referencias: Copilot CLI (texto aparte de estilos y roles de color semánticos: https://github.blog/engineering/from-pixels-to-characters-the-engineering-behind-github-copilot-clis-animated-ascii-banner/),
   buddy de Claude Code (figuras de 5 líneas con pocos fotogramas), cowsay/nyancat (carácter fijo + efectos flotantes),
   principios de animación (anticipación, squash/stretch en el parpadeo, acción secundaria: https://www.studiobinder.com/blog/what-are-the-12-principles-of-animation/). */
import { animate } from 'anime';
import { calm, motion as M, springOf } from './motion.config.js';

const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
const TICKS = '▁▂▃▄▅▆▇█';
const ARCS = ['◜', '◝', '◞', '◟'];
const CODE = 'fn migrate(db: &Db) -> Result<()> { let seg = plan.next()?; db.apply(seg)?; log::ok(seg.id); Ok(()) }   ';
const SIZES = { small: { cols: 11, rows: 7, font: 10 }, big: { cols: 27, rows: 15, font: 17 } };
const BOX = {
  round: ['╭', '╮', '╰', '╯', '─', '│'],
  dash: ['╭', '╮', '╰', '╯', '╌', '╎'],
  heavy: ['┏', '┓', '┗', '┛', '━', '┃'],
  sharp: ['┌', '┐', '└', '┘', '─', '│'],
};
const BURST = { running: ['✦', '+', '·'], waiting: ['?', '!', '·'], idle: ['♥', '♡', '·'], error: ['✖', '#', '·'] };

const hash = (x, y = 0, z = 0) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fit = (str, n) => (str.length >= n ? str.slice(0, n) : str + ' '.repeat(n - str.length));
const mid = (str, n) => { const l = Math.floor((n - str.length) / 2); return fit(' '.repeat(Math.max(0, l)) + str, n); };
const scroll = (str, n, off) => { let o = ''; for (let i = 0; i < n; i++) o += str[(off + i) % str.length]; return o; };

/** Rejilla de celdas: carácter, rol de color y estado de cada celda; los espacios de `put` son transparentes. */
class Grid {
  constructor(w, h, mood) {
    this.w = w; this.h = h; this.mood = mood; this.ox = 0; this.oy = 0;
    this.c = Array(w * h).fill(' '); this.r = Array(w * h).fill('b'); this.m = Array(w * h).fill(mood);
  }

  set(x, y, ch, role = 'b') {
    x += this.ox; y += this.oy;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x; this.c[i] = ch; this.r[i] = role;
  }

  put(x, y, str, role = 'b') { let i = 0; for (const ch of str) { if (ch !== ' ') this.set(x + i, y, ch, role); i++; } }

  solid(x, y, str, role = 'b') { let i = 0; for (const ch of str) this.set(x + i++, y, ch, role); }
}

/** Marco con la pieza de caja del estilo dado; el interior queda sin tocar. */
function box(g, x, y, w, h, role, style = 'round') {
  const [tl, tr, bl, br, hz, vt] = BOX[style];
  g.solid(x, y, tl + hz.repeat(w - 2) + tr, role);
  g.solid(x, y + h - 1, bl + hz.repeat(w - 2) + br, role);
  for (let r = 1; r < h - 1; r++) { g.set(x, y + r, vt, role); g.set(x + w - 1, y + r, vt, role); }
}

/** Partículas que suben (o caen) en bucle desde un punto; posición determinista según el tiempo. */
function rise(g, s, x0, y0, o) {
  const { n = 4, up = 3, spread = 3, glyphs = ['·'], period = 2, role = 'f', down = false, seed = 1 } = o;
  for (let i = 0; i < n; i++) {
    const p = (s.t / period + i / n) % 1;
    const x = Math.round(x0 + (hash(i, seed) - 0.5) * 2 * spread + Math.sin(s.t * 1.6 + i * 2.1) * 0.9);
    g.set(x, Math.round(y0 + (down ? 1 : -1) * p * up), glyphs[Math.min(glyphs.length - 1, Math.floor(p * glyphs.length))], role);
  }
}

/** Ráfaga de la reacción al clic: ocho glifos que se abren y se apagan. */
function burst(g, s, cx, cy, reach) {
  if (s.poke <= 0.02) return;
  const p = 1 - s.poke, set = BURST[s.mood], r = 2 + p * reach;
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 + 0.3;
    g.set(cx + Math.round(Math.cos(a) * r * 1.7), cy + Math.round(Math.sin(a) * r * 0.85), set[p < 0.4 ? 0 : p < 0.75 ? 1 : 2], 'a');
  }
}

/** Mirada: mezcla la deriva propia del estado con el cursor; el hover y la espera lo siguen más. */
function look(s, autoX = 0, autoY = 0, follow = 0.55) {
  const w = clamp(Math.max(s.hover, follow), 0, 1);
  return { px: autoX * (1 - w) + s.gx * w, py: autoY * (1 - w) + s.gy * w };
}

/** Pupila de una celda según hacia dónde mira (◐ izquierda, ◑ derecha, ◓ arriba, ◒ abajo). */
function pupil(s, px, py) {
  if (s.poke > 0.4) return '•';
  if (Math.abs(px) > 0.35 && Math.abs(px) >= Math.abs(py)) return px < 0 ? '◐' : '◑';
  if (Math.abs(py) > 0.35) return py < 0 ? '◓' : '◒';
  return s.hover > 0.5 ? '◈' : '◉';
}

/** Ojo grande 7x5 (interior 5x3). kind: look | shut | half | wow | x | dizzy | reel. */
function eye(g, x, y, o) {
  const { kind = 'look', px = 0, py = 0, lid = 0, glyph = '◉', rot = 0, role = 'b', style = 'round' } = o;
  box(g, x, y, 7, 5, role, style);
  for (let r = 1; r <= 3; r++) g.solid(x + 1, y + r, '     ', 'e');
  const ix = x + 3 + clamp(Math.round(px * 2), -2, 2), iy = y + 2 + clamp(Math.round(py), -1, 1);
  if (kind === 'shut') { g.put(x + 1, y + 2, '╰───╯', 'e'); return; }
  if (kind === 'x') { g.put(x + 1, y + 1, ' ╲ ╱ ', 'e'); g.put(x + 1, y + 2, '  ╳  ', 'e'); g.put(x + 1, y + 3, ' ╱ ╲ ', 'e'); return; }
  if (kind === 'dizzy') {
    const a = ARCS[rot % 4], b = ARCS[(rot + 2) % 4];
    g.put(x + 2, y + 1, `${a} ${b}`, 'e'); g.put(x + 3, y + 2, '@', 'e'); g.put(x + 2, y + 3, `${ARCS[(rot + 3) % 4]} ${ARCS[(rot + 1) % 4]}`, 'e');
    return;
  }
  if (kind === 'reel') {
    const cx = x + 3 + clamp(Math.round(px), -1, 1), plus = rot % 2 === 0;
    g.put(cx - 1, y + 1, `${ARCS[rot % 4]}${plus ? '│' : ' '}${ARCS[(rot + 1) % 4]}`, 'e');
    g.put(cx - 1, y + 2, plus ? '─◉─' : ' ◉ ', 'e');
    g.put(cx - 1, y + 3, `${ARCS[(rot + 3) % 4]}${plus ? '│' : ' '}${ARCS[(rot + 2) % 4]}`, 'e');
    if (!plus) { g.set(cx - 1, y + 2, '╲', 'e'); g.set(cx + 1, y + 2, '╱', 'e'); }
    return;
  }
  if (kind === 'wow') { g.put(x + 2, y + 1, '◦ ◦', 'e'); g.put(x + 2, y + 2, ' • ', 'e'); g.put(x + 2, y + 3, '◦ ◦', 'e'); return; }
  if (lid > 0.66) { g.put(x + 1, y + 2, '─────', 'e'); return; }
  const cxi = clamp(ix, x + 2, x + 4);
  const drawIris = (yy) => g.put(cxi - 1, yy, glyph === '◉' ? '▐█▌' : `(${glyph})`, 'e');
  if (lid > 0.33 || kind === 'half') { g.put(x + 1, y + 1, '▀▀▀▀▀', 'd'); drawIris(Math.max(iy, y + 2)); return; }
  drawIris(iy);
}

/** Sombra en el suelo: se estrecha cuando la mascota salta. */
function shadow(g, s, y, w, ch = '░') {
  const n = Math.max(3, w - (s.hop < -0.5 ? 4 : 0));
  g.put(Math.floor((g.w - n) / 2), y, ch.repeat(n), 'g');
}

/* ───────────────────────── VT: terminal con cara de prompt ───────────────────────── */

function vtBig(g, s) {
  const { mood, f, t } = s, cx = 13;
  const run = mood === 'running', wait = mood === 'waiting', idle = mood === 'idle', err = mood === 'error';
  shadow(g, s, 14, 15, idle ? '▔' : '░');
  if (err && f % 3 === 0) g.ox = hash(f, 3) > 0.5 ? 1 : -1;
  g.oy = Math.round(s.hop);

  /* antena: pulso al trabajar, ondas al pedir permiso, caída al dormir, chispa al fallar */
  g.put(cx, 2, err ? '╱' : idle ? '╮' : '│', 'd');
  if (run) g.set(cx, 1, ['◌', '○', '◍', '●'][f % 4], 'b');
  else if (wait) g.put(cx - 2, 1, ['  ●  ', ' (●) ', '((●))', ' (●) '][f % 4], 'b');
  else if (idle) g.set(cx + 1, 2, s.breath > 0 ? 'o' : '·', 'd');
  else g.set(cx - 1, 1, f % 2 ? '✸' : '✧', 'r');

  box(g, 3, 3, 21, 9, 'b', run ? 'round' : wait ? 'dash' : err ? 'heavy' : 'round');
  for (let r = 4; r <= 10; r++) g.solid(4, r, ' '.repeat(19), 'b');
  const title = run ? `RUN ${['▸  ', '▸▸ ', '▸▸▸', '   '][(f >> 1) % 4]}` : wait ? (f % 8 < 5 ? 'PERMISO ?' : '') : idle ? 'LISTA' : 'ERR 0x7F';
  g.put(5, 4, fit(title, 13), 'd');
  g.set(21, 4, run ? (f % 4 < 2 ? '●' : '○') : wait ? (f % 6 < 3 ? '◆' : '◇') : idle ? (s.breath > 0 ? '○' : '·') : '✖', 'b');

  /* ojos */
  const wow = s.poke > 0.4;
  const auto = look(s, Math.sin(t * 2.3) * 0.95, Math.sin(t * 0.7) * 0.4, run ? 0.45 : 0.9);
  const peek = idle && (s.peek > 0 || s.hover > 0.4);
  const base = { px: auto.px, py: auto.py, lid: s.blink };
  let L, R;
  if (wow) L = R = { kind: 'wow' };
  else if (run) L = R = { ...base, glyph: s.hover > 0.5 ? '◈' : '◉' };
  else if (wait) { L = { ...base, glyph: '◎' }; R = { ...base, glyph: '◎', lid: s.blink * 0.8 }; }
  else if (idle) L = R = peek ? { ...base, kind: 'half', glyph: pupil(s, auto.px, auto.py) } : { kind: 'shut' };
  else { const dz = Math.floor(f / 2) % 4; L = { kind: 'x' }; R = { kind: 'dizzy', rot: dz }; }
  eye(g, 5, 5, L); eye(g, 15, 5, R);
  g.put(11, 8, wait ? '·°·' : err ? '╳╳╳' : '·▾·', 'd');

  /* boca = línea de prompt */
  const blink = f % 8 < 5;
  let line;
  if (run) line = `❯ ${scroll(CODE, 15, Math.floor(t * 9))}▮`;
  else if (wait) line = `❯ ¿ejecutar? [y/n]${blink ? '▮' : ' '}`;
  else if (idle) line = wow ? '❯ ¡hola!' : `❯ ${f % 16 < 10 ? '▮' : ' '}`;
  else line = f % 6 < 2 ? '✖ panic!  ▚▞▚▞▚▞▚' : `✖ ${Array.from({ length: 16 }, (_, i) => '▚▞░▒▓#%&'[Math.floor(hash(i, f) * 8)]).join('')}`;
  g.put(5, 10, fit(line, 17), err ? 'r' : 'a');

  /* barriga: el pecho respira al dormir */
  if (idle && s.breath > 0.3) g.put(10, 11, '▁▁▁▁▁', 'b');

  /* brazos y piernas */
  const tap = f % 4 < 2;
  if (run) { g.put(1, tap ? 8 : 9, '╶─', 'b'); g.put(24, tap ? 9 : 8, '─╴', 'b'); }
  else if (wait) { g.put(1, 8, '╱', 'b'); g.set(0, 9, '╱', 'b'); g.put(24, 6, '╱', 'b'); g.put(25, 5, '╱', 'b'); g.set(26, f % 4 < 2 ? 3 : 4, f % 4 < 2 ? '⌃' : '¡', 'a'); }
  else if (idle) { g.put(2, 7, '╱', 'd'); g.put(1, 8, '╱', 'd'); g.put(24, 7, '╲', 'd'); g.put(25, 8, '╲', 'd'); }
  else { const up = f % 2; g.put(2, up ? 6 : 8, up ? '╲' : '╱', 'b'); g.put(1, up ? 5 : 9, up ? '╲' : '╱', 'b'); g.put(24, up ? 8 : 6, up ? '╲' : '╱', 'b'); g.put(25, up ? 9 : 5, up ? '╲' : '╱', 'b'); }
  const stepA = run ? f % 4 < 2 : false, stepB = run ? f % 4 >= 2 : false;
  if (!stepA) g.put(8, 12, '┃', 'b');
  g.put(7, stepA ? 12 : 13, stepA ? '╵' : '▀▀▀', 'b');
  if (!stepB) g.put(18, 12, '┃', 'b');
  g.put(17, stepB ? 12 : 13, stepB ? '╵' : '▀▀▀', 'b');
  if (wait && f % 10 < 3) g.put(17, 13, '▄▄▄', 'b');
  if (err) { g.set(7, 13, '╱', 'b'); g.set(19, 13, '╲', 'b'); }

  /* acción secundaria */
  if (run) { rise(g, s, cx, 2, { n: 5, up: 2.6, spread: 6, glyphs: ['1', '0', '·'], period: 1.3, role: 'f' }); g.set(23, 1, SPIN[f % 10], 'a'); }
  if (wait) g.set(22, 0 + (f % 8 < 4 ? 0 : 1), '?', 'a');
  if (idle) rise(g, s, 21, 2, { n: 3, up: 2.4, spread: 1, glyphs: ['z', 'z', 'Z', 'Z'], period: 3.6, role: 'a', seed: 4 });
  if (err) rise(g, s, 13, 3, { n: 7, up: 3, spread: 7, glyphs: ['▓', '▒', '░', '·'], period: 1.5, role: 'f', seed: 9 });
  burst(g, s, cx, 7, 6);
}

function vtSmall(g, s) {
  const { mood, f } = s, run = mood === 'running', wait = mood === 'waiting', idle = mood === 'idle', err = mood === 'error';
  shadow(g, s, 6, 7, idle ? '▔' : '░');
  if (err && f % 3 === 0) g.ox = hash(f, 3) > 0.5 ? 1 : 0;
  g.oy = Math.round(s.hop);
  box(g, 1, 1, 9, 4, 'b', wait ? 'dash' : err ? 'heavy' : 'round');
  const auto = look(s, Math.sin(s.t * 2.3), 0, run ? 0.25 : 0.9);
  const eyeL = idle && !(s.peek > 0 || s.hover > 0.4) ? '─' : err ? '×' : wait ? (s.blink > 0.5 ? '─' : '◎') : s.blink > 0.5 ? '─' : pupil(s, auto.px, auto.py);
  const eyeR = err ? '✖' : eyeL;
  g.solid(2, 2, '       ', 'b'); g.solid(2, 3, '       ', 'b');
  g.set(3, 2, eyeL, 'e'); g.set(7, 2, eyeR, 'e');
  const mouth = run ? [' ▁▃▅▃▁ ', ' ▃▅▃▁▃ ', ' ▅▃▁▃▅ ', ' ▃▁▃▅▃ '][f % 4] : wait ? (f % 8 < 4 ? '  ❯▮   ' : '  ❯    ') : idle ? (s.breath > 0.3 ? '  ‿‿‿  ' : '  ‿‿   ') : (f % 2 ? ' ▚▞▚▞▚ ' : ' ▞▚▞▚▞ ');
  g.put(2, 3, s.poke > 0.4 ? '  ◦O◦  ' : mouth, err ? 'r' : 'a');
  if (run && f % 4 < 2) g.set(0, 3, '╶', 'b');
  if (wait) { g.set(0, 3, '╱', 'b'); g.set(10, 1, '╱', 'b'); }
  const lift = run ? (f % 4 < 2 ? 0 : 1) : 0;
  g.put(3, 5, lift ? ' ' : '╵', 'b'); g.put(7, 5, lift ? '╵' : ' ', 'b');
  const cx = 5;
  if (run) g.set(cx, 0, SPIN[f % 10], 'a');
  else if (wait) g.set(cx, f % 8 < 4 ? 0 : 1, f % 8 < 5 ? '?' : '¿', 'a');
  else if (idle) g.put(cx - 1, 0, ['z ', 'zz', 'zZ', 'Zz', 'Z ', '  '][Math.floor(s.t * 1.6) % 6], 'a');
  else g.put(cx - 1, 0, f % 4 < 2 ? '✖!' : '!✖', 'r');
  burst(g, s, cx, 3, 4);
}

/* ───────────────────────── Búho: vigía de la sesión ───────────────────────── */

function owlBig(g, s) {
  const { mood, f, t } = s, cx = 13;
  const run = mood === 'running', wait = mood === 'waiting', idle = mood === 'idle', err = mood === 'error';
  /* percha fija; el búho se balancea una celda al dormir */
  g.put(2, 13, err ? '━━━━━━━━━━  ━━━━━━━━━━━' : '━━━━━━━━━━━━━━━━━━━━━━━', 'd');
  g.oy = Math.round(s.hop);
  if (err && f % 4 === 0) g.ox = hash(f, 8) > 0.5 ? 1 : -1;
  else if (idle) g.ox = Math.round(Math.sin(t * 0.9) * 0.6);

  /* orejas */
  if (run) { g.put(6, 0, '╱╲', 'b'); g.put(19, 0, '╱╲', 'b'); }
  else if (wait) { g.put(6, 0, '╱╲', 'b'); g.put(19, 0, f % 8 < 4 ? '╱▔' : '╱╲', 'b'); }
  else if (idle) { g.put(6, 0, '▁▁', 'd'); g.put(19, 0, '▁▁', 'd'); }
  else { g.put(5, 0, '╲╱╲', 'b'); g.put(19, 0, '╱╲╱', 'b'); }

  box(g, 4, 1, 19, 11, 'b', err ? 'heavy' : wait ? 'dash' : 'round');
  for (let r = 2; r <= 10; r++) g.solid(5, r, ' '.repeat(17), 'b');

  /* cejas */
  const brow = run ? [' ╲_____', '_____╱ '] : wait ? [' ╭───╮ ', ' ╭───╮ '] : err ? ['  ╱╲╱╲ ', ' ╲╱╲╱  '] : ['       ', '       '];
  g.put(6, 2, brow[0], err ? 'r' : 'd'); g.put(14, 2, brow[1], err ? 'r' : 'd');

  /* ojos */
  const auto = look(s, Math.sin(t * 3.1) * 1.0, 0.15, run ? 0.45 : 0.95);
  const wow = s.poke > 0.4, peek = idle && (s.peek > 0 || s.hover > 0.4);
  const base = { px: auto.px, py: auto.py, lid: s.blink, role: 'b' };
  let L, R;
  if (wow) L = R = { kind: 'wow' };
  else if (run) L = R = { ...base, glyph: s.hover > 0.5 ? '◈' : '◉' };
  else if (wait) { L = { ...base, glyph: '◎' }; R = { ...base, glyph: '◉', lid: 0 }; }
  else if (idle) L = R = peek ? { ...base, kind: 'half', glyph: pupil(s, auto.px, auto.py) } : { kind: 'shut' };
  else { const dz = Math.floor(f / 2) % 4; L = { kind: 'dizzy', rot: dz }; R = { kind: 'dizzy', rot: (dz + 2) % 4 }; }
  eye(g, 6, 3, L); eye(g, 14, 3, R);

  /* pico y pecho */
  g.set(cx, 6, err ? '◊' : '▼', 'w');
  if (wow) g.set(cx, 7, 'o', 'w');
  const sh = (f >> 2) % 2 && (run || err) ? 1 : s.breath > 0.2 && idle ? 1 : 0;
  for (let r = 8; r <= 10; r++) g.put(6 + ((r + sh) % 2), r, '╲╱╲╱╲╱╲╱╲╱╲╱╲╱╲╱'.slice(0, 14), 'd');

  /* alas */
  const fl = f % 4 < 2;
  const wingFold = (x, d) => { g.put(x, 6, d < 0 ? '╱' : '╲', 'b'); for (let r = 7; r <= 9; r++) g.set(x, r, '▕', 'b'); g.put(x, 10, d < 0 ? '╲' : '╱', 'b'); g.set(x + d, 8, '░', 'd'); };
  const wingUp = (x, d, long) => { for (let i = 0; i < (long ? 4 : 3); i++) g.set(x + d * i, 6 - i, d < 0 ? '╱' : '╲', 'b'); };
  if (run) { fl ? wingUp(3, -1) : wingFold(3, -1); fl ? wingFold(23, 1) : wingUp(23, 1); }
  else if (wait) { wingFold(3, -1); wingUp(23, 1, true); g.set(26, 2 + (f % 8 < 4 ? 0 : 1), '‼', 'a'); }
  else if (idle) { wingFold(3, -1); wingFold(23, 1); }
  else { wingUp(3, -1, true); wingUp(23, 1, true); }

  /* patas */
  g.put(10, 12, '╥ ╥', 'w'); g.put(15, 12, '╥ ╥', 'w');

  /* acción secundaria */
  if (run) { rise(g, s, 24, 1, { n: 4, up: 2, spread: 2, glyphs: ['✦', '·'], period: 1.1, role: 'f', seed: 3 }); g.set(1, 1, SPIN[f % 10], 'a'); }
  if (wait) g.set(24, f % 8 < 4 ? 1 : 0, '?', 'a');
  if (idle) rise(g, s, 24, 2, { n: 3, up: 2.4, spread: 1, glyphs: ['z', 'z', 'Z', 'Z'], period: 3.8, role: 'a', seed: 5 });
  if (err) { rise(g, s, 13, 0, { n: 9, up: 13, spread: 12, glyphs: ['~', '˜', '\'', ','], period: 2.6, role: 'f', down: true, seed: 6 }); g.put(1, 0, f % 2 ? '✸' : '✧', 'r'); }
  burst(g, s, cx, 6, 6);
}

function owlSmall(g, s) {
  const { mood, f } = s, run = mood === 'running', wait = mood === 'waiting', idle = mood === 'idle', err = mood === 'error';
  shadow(g, s, 6, 9, '━');
  if (err && f % 3 === 0) g.ox = hash(f, 3) > 0.5 ? 1 : 0;
  g.oy = Math.round(s.hop);
  g.put(2, 0, run ? '╱╲  ╱╲' : wait ? '╱╲  ╱▔' : idle ? '▁▁  ▁▁' : '╲╱╲╱╲╱', idle ? 'd' : 'b');
  box(g, 2, 1, 7, 4, 'b', wait ? 'dash' : err ? 'heavy' : 'round');
  const auto = look(s, Math.sin(s.t * 3.1), 0, run ? 0.2 : 0.9);
  const open = !(idle && !(s.peek > 0 || s.hover > 0.4));
  const e = err ? '@' : !open ? '─' : s.blink > 0.5 ? '─' : wait ? '◎' : pupil(s, auto.px, auto.py);
  g.solid(3, 2, '     ', 'b'); g.solid(3, 3, '     ', 'b');
  g.set(3, 2, e, 'e'); g.set(5, 2, '▼', 'w'); g.set(7, 2, err ? '@' : e, 'e');
  g.put(3, 3, s.poke > 0.4 ? '  o  ' : (f >> 2) % 2 && (run || err) ? '╲╱╲╱╲' : '╱╲╱╲╱', 'd');
  const fl = f % 4 < 2;
  g.set(1, run && fl ? 2 : 3, run ? '╱' : err ? '╱' : '│', 'b'); g.set(9, run && !fl ? 2 : 3, run ? '╲' : wait ? '╱' : err ? '╲' : '│', 'b');
  if (wait) g.set(10, 2, '╱', 'b');
  g.put(4, 5, '╥ ╥', 'w');
  const cx = 5;
  if (run) g.set(cx, 0, f % 4 < 2 ? '✦' : '·', 'a');
  else if (wait) g.set(10, f % 8 < 4 ? 0 : 1, '?', 'a');
  else if (idle) g.put(9, 0, ['z', 'z', 'Z', ' '][Math.floor(s.t * 1.4) % 4], 'a');
  else g.put(0, 0, f % 2 ? '~ ,' : ', ~', 'f');
  burst(g, s, cx, 3, 4);
}

/* ───────────────────────── Casete: cinta que piensa ───────────────────────── */

function cassetteBig(g, s) {
  const { mood, f, t } = s, cx = 13;
  const run = mood === 'running', wait = mood === 'waiting', idle = mood === 'idle', err = mood === 'error';
  shadow(g, s, 14, 17, idle ? '▔' : '░');
  if (err && f % 3 === 0) g.ox = hash(f, 5) > 0.5 ? 1 : -1;
  g.oy = Math.round(s.hop);

  box(g, 2, 1, 23, 11, 'b', err ? 'heavy' : wait ? 'dash' : 'round');
  for (let r = 2; r <= 10; r++) g.solid(3, r, ' '.repeat(21), 'b');
  g.set(3, 2, '◦', 'd'); g.set(23, 2, '◦', 'd'); g.set(3, 10, '◦', 'd'); g.set(23, 10, '◦', 'd');

  /* etiqueta: ecualizador, pausa, reposo o fallo */
  box(g, 5, 2, 17, 3, 'd', 'sharp');
  let lab;
  if (run) lab = Array.from({ length: 15 }, (_, i) => TICKS[Math.floor((0.5 + 0.5 * Math.sin(t * 7 + i * 0.8 + hash(i, 2) * 4)) * 7.99)]).join('');
  else if (wait) lab = f % 8 < 5 ? mid('▮▮ ¿SEGUIR?', 15) : mid('▮▮ PAUSA', 15);
  else if (idle) lab = mid(s.poke > 0.4 ? '▶ ¡hola!' : 'SIDE A · ▶ 0:00', 15);
  else lab = f % 6 < 2 ? mid('⏏ ERR 0x7F', 15) : Array.from({ length: 15 }, (_, i) => '▚▞░▒▓#%'[Math.floor(hash(i, f) * 7)]).join('');
  g.put(6, 3, lab, err ? 'r' : run ? 'a' : 'e');

  /* reels = ojos */
  const auto = look(s, Math.sin(t * 1.4) * 0.6, 0, 0.3);
  const rot = run ? f : wait ? (f % 12 < 6 ? 0 : 1) : idle ? 0 : f;
  const wow = s.poke > 0.4, peek = idle && (s.peek > 0 || s.hover > 0.4);
  let L, R;
  if (wow) L = R = { kind: 'wow' };
  else if (err) { L = { kind: 'x' }; R = { kind: 'dizzy', rot: Math.floor(f / 2) % 4 }; }
  else if (idle && !peek) L = R = { kind: 'shut' };
  else { const sp = idle ? 0 : s.hover > 0.5 ? rot + 1 : rot; L = R = { kind: 'reel', px: auto.px, rot: sp }; R = { ...R, rot: sp + 1 }; }
  eye(g, 5, 5, L); eye(g, 15, 5, R);
  if (!wow && !err && !(idle && !peek) && s.blink > 0.5) { g.put(6, 7, '─────', 'e'); g.put(16, 7, '─────', 'e'); }

  /* cinta entre carretes */
  g.put(12, 7, run ? ['═╌═', '╌═╌', '═╍═', '╍═╍'][f % 4] : wait ? '─┄─' : idle ? '┄┄┄' : '╌ ╌', err ? 'r' : 'b');
  g.put(12, 6, wait ? '▮▮' : '', 'a');

  /* ventana de cinta */
  g.solid(5, 10, '╲' + '▁'.repeat(15) + '╱', 'd');
  if (run) g.put(6, 10, scroll('▔▔▔ ▔▔▔▔ ▔ ▔▔▔', 15, Math.floor(f / 1.5)), 'b');
  else if (err) g.put(6, 10, scroll('▚▞▚▞░▒', 15, f), 'r');
  g.solid(5, 11, '╰─┴' + '─'.repeat(13) + '┴─╯', 'b');

  /* patas y cinta enredada */
  const tap = wait && f % 8 < 3;
  g.put(7, 12, tap ? '╵' : '┃', 'b'); g.put(19, 12, run && f % 4 < 2 ? '╵' : '┃', 'b');
  g.put(6, 13, tap ? ' ▀ ' : '▀▀▀', 'b'); g.put(18, 13, '▀▀▀', 'b');
  if (err) for (let i = 0; i < 8; i++) { g.set(8 + i * 1, 12 + (i % 3 === 0 ? 0 : i % 2 ? 1 : 2), '∿≈~'[(i + f) % 3], 'r'); }

  /* acción secundaria */
  if (run) { rise(g, s, cx, 0, { n: 5, up: 0.9, spread: 8, glyphs: ['♪', '♫', '·'], period: 1.2, role: 'f', seed: 7 }); g.set(25, 0, SPIN[f % 10], 'a'); }
  if (wait) g.set(cx, 0, f % 8 < 5 ? '?' : '¿', 'a');
  if (idle) rise(g, s, 22, 0, { n: 3, up: 0.9, spread: 1, glyphs: ['z', 'Z'], period: 3.4, role: 'a', seed: 2 });
  if (err) rise(g, s, 13, 0, { n: 6, up: 0.9, spread: 9, glyphs: ['▒', '░', '·'], period: 1.4, role: 'f', seed: 11 });
  burst(g, s, cx, 6, 6);
}

function cassetteSmall(g, s) {
  const { mood, f } = s, run = mood === 'running', wait = mood === 'waiting', idle = mood === 'idle', err = mood === 'error';
  shadow(g, s, 6, 9, idle ? '▔' : '░');
  if (err && f % 3 === 0) g.ox = hash(f, 3) > 0.5 ? 1 : 0;
  g.oy = Math.round(s.hop);
  box(g, 1, 1, 9, 4, 'b', wait ? 'dash' : err ? 'heavy' : 'round');
  g.solid(2, 2, '       ', 'b'); g.solid(2, 3, '       ', 'b');
  const auto = look(s, 0, 0, 0.9);
  const reel = (k) => err ? '✖' : run ? ARCS[(f + k) % 4] : wait ? (f % 12 < 6 ? '◐' : '◑') : idle && !(s.peek > 0 || s.hover > 0.4) ? '○' : pupil(s, auto.px, auto.py);
  g.put(2, 2, `(${reel(0)})─(${reel(2)})`, 'e');
  const eq = run ? [' ▁▃▅▃▁ ', ' ▃▅▃▁▃ ', ' ▅▃▁▃▅ ', ' ▃▁▃▅▃ '][f % 4] : wait ? (f % 8 < 5 ? ' ▮▮ ?  ' : ' ▮▮    ') : idle ? (s.breath > 0.3 ? ' ▶ ‿‿  ' : ' ▶ ‿   ') : f % 2 ? ' ▚▞▚▞▚ ' : ' ▞▚▞▚▞ ';
  g.put(2, 3, s.poke > 0.4 ? '  ¡♪!  ' : eq, err ? 'r' : 'a');
  g.put(3, 5, run && f % 4 < 2 ? ' ' : '╵', 'b'); g.put(7, 5, run && f % 4 >= 2 ? ' ' : '╵', 'b');
  const cx = 5;
  if (run) g.set(cx, 0, f % 6 < 3 ? '♪' : '♫', 'a');
  else if (wait) g.set(cx, 0, f % 8 < 5 ? '?' : '¿', 'a');
  else if (idle) g.put(cx, 0, ['z', 'z', 'Z', ' '][Math.floor(s.t * 1.4) % 4], 'a');
  else g.put(cx - 2, 0, f % 2 ? '∿≈~∿' : '≈~∿≈', 'r');
  if (err) g.put(2, 5, f % 2 ? '~∿' : '∿~', 'r');
  burst(g, s, cx, 3, 4);
}

export const MASCOTS = {
  terminal: { small: vtSmall, big: vtBig, label: 'VT' },
  owl: { small: owlSmall, big: owlBig, label: 'búho' },
  cassette: { small: cassetteSmall, big: cassetteBig, label: 'casete' },
};
export const MOODS = ['running', 'waiting', 'idle', 'error'];
export const MOOD_LABEL = { running: 'trabajando', waiting: 'esperando permiso', idle: 'lista', error: 'con error' };

/** Construye un fotograma de rejilla; separado del canvas para poder componerlo y mezclarlo. */
export function buildGrid(kind, size, s) {
  const S = SIZES[size], g = new Grid(S.cols, S.rows, s.mood);
  MASCOTS[kind][size](g, { ...s, big: size === 'big' });
  return g;
}

/** Mezcla dos rejillas celda a celda (como el repintado por diff de ratatui): avanza `p` de 0 a 1 con un frente de ruido. */
function compose(a, b, p) {
  const g = new Grid(b.w, b.h, b.mood);
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const i = y * b.w + x, n = hash(x, y, 1) * 0.7 + (y / b.h) * 0.3;
      const src = n < p - 0.12 ? b : a;
      g.c[i] = src.c[i]; g.r[i] = src.r[i]; g.m[i] = src.mood;
      if (Math.abs(n - p) <= 0.12) { g.c[i] = '░▒▓▚▞'[Math.floor(hash(x, y, p * 9) * 5)]; g.r[i] = 'a'; g.m[i] = b.mood; }
    }
  }
  return g;
}

const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#fff';

/** Colores por estado y rol; los roles siguen la idea de roles semánticos de la mascota de Copilot CLI. */
function palette(mood) {
  const base = cssVar({ running: '--acc', waiting: '--warn', idle: '--info', error: '--err' }[mood]);
  return {
    b: [base, 1], d: [base, 0.5], f: [base, 0.85], e: [cssVar('--fg'), 1], a: ['#ffffff', 0.95],
    g: [cssVar('--dim'), 0.8], w: [cssVar('--warn'), 1], c: [cssVar('--info'), 1], r: [cssVar('--err'), 1], base,
  };
}

const live = new Set();
let ticking = false;
function pump(now) {
  if (!live.size) { ticking = false; return; }
  requestAnimationFrame(pump);
  if (!document.hidden) for (const m of live) m(now);
}

/**
 * Monta una mascota viva en un canvas.
 * @param {HTMLCanvasElement} canvas destino (decorativo: aria-hidden)
 * @param {{size: 'small'|'big', mood: () => string, kind: () => string, level: () => string, hit?: HTMLElement, onMood?: (mood: string, kind: string) => void}} o
 *   `mood` devuelve running | waiting | idle | error; `level` full | subtle | none; `hit` recibe hover y clic.
 * @returns {{poke(): void, dispose(): void}} controles
 */
export function mountMascot(canvas, o) {
  const S = SIZES[o.size], T = M.mascot, ctx = canvas.getContext('2d');
  const s = { mood: o.mood(), kind: o.kind(), t: 0, f: 0, gx: 0, gy: 0, hover: 0, poke: 0, hop: 0, blink: 0, peek: 0, breath: 0 };
  const ptr = { x: null, y: null };
  let cw = 8, chh = 14, dpr = 1, last = 0, from = null, morph = 1, lastGrid = null, lastKey = '', nextBlink = 1.6, blinkAt = -9, peekAt = -9, nextPeek = 5, pal = palette(s.mood), t0 = 0;
  const mood = { current: s.mood };

  function measure() {
    dpr = window.devicePixelRatio || 1;
    ctx.font = `${S.font}px 'JetBrains Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace`;
    cw = Math.max(5, ctx.measureText('M').width); chh = Math.round(S.font * 1.32);
    canvas.width = Math.ceil(S.cols * cw * dpr); canvas.height = S.rows * chh * dpr;
    canvas.style.width = `${Math.ceil(S.cols * cw)}px`; canvas.style.height = `${S.rows * chh}px`;
    lastKey = '';
  }
  measure();
  document.fonts?.ready.then(measure);

  /** Dibuja una rejilla en el canvas con el color de cada celda. */
  function paint(g) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = `${S.font}px 'JetBrains Mono', 'Cascadia Mono', Consolas, ui-monospace, monospace`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const pals = { [g.mood]: pal };
    for (let i = 0; i < g.c.length; i++) {
      const ch = g.c[i]; if (ch === ' ') continue;
      const m = g.m[i], p = (pals[m] ??= palette(m)), [color, alpha] = p[g.r[i]] ?? p.b;
      ctx.globalAlpha = alpha; ctx.fillStyle = color;
      ctx.shadowColor = g.r[i] === 'e' ? p.base : 'transparent'; ctx.shadowBlur = g.r[i] === 'e' ? 5 : 0;
      ctx.fillText(ch, ((i % g.w) + 0.5) * cw, (Math.floor(i / g.w) + 0.5) * chh);
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }

  /** Salto de anticipación (agacharse, subir, caer con muelle) y ráfaga de glifos. */
  function poke() {
    if (calm() || o.level() !== 'full') return;
    animate(s, { poke: [{ to: 1, duration: 1 }, { to: 0, duration: T.poke, ease: 'linear' }] });
    animate(s, { hop: [{ to: T.hop.crouch, duration: T.hop.down }, { to: -T.hop.up, duration: T.hop.rise, ease: 'outQuad' }, { to: 0, duration: T.hop.fall, ease: springOf(T.hop.spring) }] });
  }

  const hover = (v) => { if (!calm() && o.level() !== 'none') animate(s, { hover: v, duration: v ? T.hover.in : T.hover.out, ease: 'outQuad' }); };
  const track = (e) => { ptr.x = e.clientX; ptr.y = e.clientY; };
  const enter = () => hover(1), leave = () => hover(0);
  window.addEventListener('pointermove', track, { passive: true });
  o.hit?.addEventListener('pointerenter', enter); o.hit?.addEventListener('pointerleave', leave);
  o.hit?.addEventListener('focus', enter); o.hit?.addEventListener('blur', leave);
  o.hit?.addEventListener('click', poke);

  /** Cambia de estado o de mascota: anticipación (agachada), mezcla por celdas y salto al aterrizar. */
  function change(m, k, still) {
    from = lastGrid; s.mood = m; s.kind = k; pal = palette(m); mood.current = m;
    o.onMood?.(m, k);
    if (still || !from) { morph = 1; return; }
    morph = 0;
    animate(s, { hop: [{ to: T.hop.crouch, duration: T.hop.down }, { to: -T.hop.up, duration: T.hop.rise, ease: 'outQuad' }, { to: 0, duration: T.hop.fall, ease: springOf(T.hop.spring) }] });
    const mo = { p: 0 };
    animate(mo, { p: 1, duration: T.morph.ms, ease: 'linear', onUpdate: () => { morph = mo.p; } });
  }

  /** Avanza la simulación: parpadeo, mirada, aliento y vistazos de reposo. */
  function simulate(now, dt) {
    const sub = document.body.dataset.motion === 'subtle';
    s.t = (now - t0) / 1000; s.f = Math.floor(s.t * (sub ? T.fpsSubtle : T.fps));
    s.breath = Math.sin((s.t * Math.PI * 2) / T.breathe);
    if (s.t > nextBlink) {
      blinkAt = s.t; nextBlink = s.t + (Math.random() < 0.2 ? 0.28 : T.blinkEvery[0] + Math.random() * (T.blinkEvery[1] - T.blinkEvery[0]));
    }
    const bt = (s.t - blinkAt) / (T.blinkMs / 1000);
    s.blink = bt >= 0 && bt <= 1 ? 1 - Math.abs(bt * 2 - 1) : 0;
    if (s.t > nextPeek) { peekAt = s.t; nextPeek = s.t + T.peek.every[0] + Math.random() * (T.peek.every[1] - T.peek.every[0]); }
    s.peek = s.t - peekAt < T.peek.ms / 1000 ? 1 : 0;
    if (ptr.x !== null) {
      const r = canvas.getBoundingClientRect();
      const tx = clamp((ptr.x - (r.left + r.width / 2)) / T.gaze.rangeX, -1, 1), ty = clamp((ptr.y - (r.top + r.height / 2)) / T.gaze.rangeY, -1, 1);
      const e = 1 - Math.pow(1 - T.gaze.ease, dt * 60) * (sub ? 1.4 : 1);
      s.gx += (tx - s.gx) * e; s.gy += (ty - s.gy) * e;
    }
  }

  function step(now) {
    if (!canvas.offsetParent && canvas.isConnected) return;
    const still = calm() || o.level() === 'none';
    const m = o.mood(), k = o.kind();
    if (m !== s.mood || k !== s.kind) change(m, k, still);
    if (still) {
      const key = `${s.kind}|${s.mood}|${dpr}`;
      if (key === lastKey) return;
      lastKey = key; paint(lastGrid = buildGrid(s.kind, o.size, { ...s, t: 0, f: 0, gx: 0, gy: 0, hover: 0, poke: 0, hop: 0, blink: 0, peek: 0, breath: 0 }));
      return;
    }
    const sub = document.body.dataset.motion === 'subtle';
    if (now - last < 1000 / (sub ? T.fpsSubtle : T.fps)) return;
    const dt = Math.min(0.2, (now - last) / 1000 || 0.08); last = now;
    simulate(now, dt);
    lastKey = '';
    const g = buildGrid(s.kind, o.size, sub ? { ...s, hop: 0, poke: 0 } : s);
    lastGrid = g;
    paint(morph < 1 && from ? compose(from, g, morph) : g);
  }

  t0 = performance.now();
  live.add(step);
  if (!ticking) { ticking = true; requestAnimationFrame(pump); }
  step(t0 + 1000);

  return {
    poke,
    dispose() {
      live.delete(step); window.removeEventListener('pointermove', track);
      o.hit?.removeEventListener('pointerenter', enter); o.hit?.removeEventListener('pointerleave', leave);
      o.hit?.removeEventListener('focus', enter); o.hit?.removeEventListener('blur', leave); o.hit?.removeEventListener('click', poke);
    },
  };
}

export { SPIN, SIZES };
