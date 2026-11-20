/* Mascotas narradoras de Verbos v2: Loro, Calavera y Cangrejo como marionetas de píxeles articuladas (cabeza, sombrero, mandíbula, alas, pinzas, cola y patas se mueven por separado), con ojos propios que siguen el cursor y parpadean, biselado y contorno automáticos, y palabras-verbo de letras de píxel que bailan encima (tipografía cinética: la mascota «está hecha de verbos»).
 * Referencias: animación limitada de sprites (idle de 2–3 estados, parpadeo y respiración como acciones secundarias, anticipación y squash con volumen constante: cxong.github.io/2023/03/12-principles-of-animation y wigglypaint.com/blog/pixel-art-animation-guide), cabezas pequeñas legibles y movimiento «snappy» al hablar al estilo Monkey Island (blog.thimbleweedpark.com/eyes.html, indiedb.com/tutorials/talking-sprite-animations), tipografía cinética con letras que se mueven una a una (en.wikipedia.org/wiki/Kinetic_typography; arxiv.org/abs/2404.11614 «Dynamic Typography»).
 * Canvas de rejilla fija con escalado entero por CSS; se redibujan a ~20 fps con un único rAF. Con movimiento reducido solo se pintan fotogramas fijos. */
import { calm } from './motion.config.js';

export const KINDS = ['loro', 'calavera', 'cangrejo'];
export const NAMES = { loro: 'Loro', calavera: 'Calavera', cangrejo: 'Cangrejo' };
/** Color de diálogo de cada narrador (estilo «cada personaje tiene su color»). */
export const VOICE = { loro: '#ff726b', calavera: '#6ef278', cangrejo: '#ff9b4d' };
export const MOODS = ['running', 'waiting', 'idle', 'error'];

const INK = '#0b0a1c';
const FPS = 20;
const PAL = { a: '#e04a3c', b: '#3d7bf0', c: '#f19a2e', d: '#b8651a', e: '#f7d23e', f: '#2a4fb5', g: '#f4f0e6', h: '#9a94ab', i: '#15131f', j: '#4a4170', k: '#fff3a0', l: '#ff6b5a', o: '#e8532d', p: '#ff8a5b', q: '#9c2a17', s: '#c9c2d6', u: '#7ff4ff' };
/** Rejillas: mini (avatar, 24x24, x3 por CSS) y grande (estado vacío/error/arranque, 56x64, x2 o x3). `u` = píxeles de lienzo por píxel de sprite. */
const SIZES = { mini: { w: 24, h: 24, u: 1, ox: 2, oy: 2, q: 1 }, big: { w: 56, h: 64, u: 2, ox: 4, oy: 7, q: 0.5 } };
/** Palabras-verbo de cada ánimo (fuente de píxeles 3x5). */
const WORDS = { running: ['USAR', 'MIRAR', 'COGER', 'ABRIR', 'DAR'], waiting: ['¿DAR?'], idle: ['ZZZ'], error: ['¡AY!'] };

/** Pieza = [nombre, x, y, filas]. Los ojos y las bocas se dibujan aparte. */
const FIG = {
  loro: [
    ['tail', 1, 14, ['...aa', '..aab', '.aab.', '.ab..', 'aab..', 'bb...']],
    ['leg-back', 7, 17, ['.c.', '.c.', 'ccc']], ['leg-front', 10, 17, ['.c.', '.c.', 'ccc']],
    ['body', 5, 10, ['.aaaaaaaa..', 'aaaaaaaaaa.', 'aaaaaaaaaaa', 'aaaaaaaaaaa', '.aaaaaaaaa.', '.aaaaaaaa..', '..aaaaaa...']],
    ['belly', 12, 11, ['.cc.', '.ccc', '.ccc', 'ccc.']],
    ['wing', 5, 11, ['bbbbbb.', 'bbbbbbb', 'eeeeeee', '.bbbbbb', '.bbbbb.', '.bbb...', '.ff....']],
    ['head', 5, 6, ['aaaaaaaaaa', 'aaaaggggga', 'aaaaggggga', 'aaaaggggga']],
    ['beak-bottom', 14, 9, ['hhh']], ['beak-top', 15, 6, ['eee.', 'eeee', 'eeee', '..dd']],
    ['hat', 2, 1, ['.....jjjjj.....', '....jgigigj....', '....jjjgjjj....', '.jjjjjjjjjjjjj.', 'jeeeeeeeeeeeeej']],
  ],
  calavera: [
    ['bone', 1, 16, ['gg..........gg', 'gggggggggggggg', 'ss..........ss']],
    ['mouth', 4, 12, ['iiiiiiii', 'iiiiiiii']],
    ['jaw', 4, 12, ['gigeggig', '.gggggg.', '..gggg..']],
    ['cranium', 2, 3, ['..gggggggg..', '.gggggggggg.', 'gggggggggggg', 'gggggggggggg', 'gggggggggggs', 'gggggggggggs', 'gggggggggggs', '.gggggggggs.', '..ggggggss..']],
    ['bandana', 0, 4, ['...aaaaaaaaaa.', '..aaagaagaagaa', 'aa............']],
    ['earring', 14, 8, ['e', 'e']], ['nose', 7, 10, ['ii']],
  ],
  cangrejo: [
    ['legs-a', 5, 16, ['.q....q.', 'qq....qq']], ['legs-b', 7, 16, ['.q....q.', 'qq....qq']],
    ['claw-l', 0, 7, ['p.p.', 'oooo', 'oooo', '.ooo', '..oo', '..oo']], ['claw-r', 16, 7, ['.p.p', 'oooo', 'oooo', 'ooo.', 'oo..', 'oo..']],
    ['stalks', 6, 8, ['o......o', 'o......o']],
    ['body', 4, 10, ['..oppooooo..', '.oppooooooo.', 'oooooooooooo', 'oooooooooooo', '.oooooooooo.', '..qqqqqqqq..']],
    ['hat', 8, 8, ['.jj.', 'jggj']],
  ],
};

/** Grupo de articulación de cada pieza. */
const GROUP = {
  loro: { tail: 'tail', 'leg-back': 'leg', 'leg-front': 'leg', body: 'body', belly: 'body', wing: 'armL', head: 'head', 'beak-bottom': 'jaw', 'beak-top': 'head', hat: 'hat' },
  calavera: { bone: 'armL', mouth: 'head', jaw: 'jaw', cranium: 'head', bandana: 'hat', earring: 'head', nose: 'head' },
  cangrejo: { 'legs-a': 'leg', 'legs-b': 'leg', 'claw-l': 'armL', 'claw-r': 'armR', stalks: 'body', body: 'body', hat: 'hat' },
};

/** Marcas de estado de la versión mini (esquina superior). */
const MARKS = {
  running: [15, 0, ['eeeee', '.eee.', '..e..', '.eee.', 'eeeee']],
  waiting: [16, 0, ['eee', '..e', '.e.', '...', '.e.']],
  idle: [17, 1, ['kkk', '.k.', 'kkk']],
  error: [17, 0, ['ll', 'll', 'll', '..', 'll']],
};

/** Letras de 3x5 píxeles. */
const GLYPH = {
  A: '.#.|#.#|###|#.#|#.#', B: '##.|#.#|##.|#.#|##.', C: '.##|#..|#..|#..|.##', D: '##.|#.#|#.#|#.#|##.', E: '###|#..|##.|#..|###', G: '.##|#..|#.#|#.#|.##',
  H: '#.#|#.#|###|#.#|#.#', I: '###|.#.|.#.|.#.|###', L: '#..|#..|#..|#..|###', M: '#.#|###|###|#.#|#.#', O: '.#.|#.#|#.#|#.#|.#.', R: '##.|#.#|##.|#.#|#.#',
  S: '.##|#..|.#.|..#|##.', U: '#.#|#.#|#.#|#.#|###', Y: '#.#|#.#|.#.|.#.|.#.', Z: '###|..#|.#.|#..|###',
  '?': '##.|..#|.#.|...|.#.', '¿': '.#.|...|.#.|#..|.##', '!': '.#.|.#.|.#.|...|.#.', '¡': '.#.|...|.#.|.#.|.#.',
};
const glyphRows = (ch) => (GLYPH[ch] ?? '...|...|...|...|...').split('|');

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

/* ── estado por mascota ── */
const hosts = new Map();
let talking = false;
const ptr = { x: -9999, y: -9999, on: false };

/** Registra mascotas en el bucle; cada host recibe su lienzo según su clase (`big` o mini). */
export function track(...els) { els.forEach(attach); start(); }
/** Monta una mascota suelta (galería): devuelve el host registrado. */
export function mount(el, kind, mood) { attach(el); const s = hosts.get(el); s.kind = kind; setMood(s, mood, true); start(); return el; }

function attach(el) {
  if (hosts.has(el)) return;
  const size = el.classList.contains('big') ? 'big' : 'mini', g = SIZES[size];
  const cv = document.createElement('canvas'); cv.width = g.w; cv.height = g.h; cv.className = 'px';
  const buf = document.createElement('canvas'); buf.width = g.w; buf.height = g.h;
  el.replaceChildren(cv);
  const s = { el, cv, ctx: cv.getContext('2d', { willReadFrequently: true }), bctx: buf.getContext('2d', { willReadFrequently: true }), g, size, kind: el.dataset.kind || 'loro', mood: '', pose: null, hat: 0, jy: 0, jv: 0, look: { x: 0, y: 0 }, hover: false, pokeAt: -9, t0: 0, tm: 0, nextBlink: 1.5 + Math.random() * 2, blinkAt: -9, dirty: true };
  hosts.set(el, s);
  el.addEventListener('pointerenter', () => { s.hover = true; hop(s, -9); s.dirty = true; });
  el.addEventListener('pointerleave', () => { s.hover = false; s.dirty = true; });
  el.addEventListener('pointerdown', () => pokeHost(s));
  el.dataset.size = size;
}

function hop(s, v) { s.jv = v; }
function pokeHost(s) {
  s.pokeAt = now(); hop(s, -22); s.dirty = true;
  document.dispatchEvent(new CustomEvent('mascot-poke', { detail: { el: s.el, kind: s.kind, mood: s.mood } }));
}
export function poke(el) { const s = hosts.get(el); if (s) pokeHost(s); }

function setMood(s, mood, snap = false) {
  if (s.mood === mood && !snap) return;
  const first = !s.mood;
  s.mood = mood; s.el.dataset.mood = mood; s.el.dataset.kind = s.kind; s.t0 = now(); s.dirty = true;
  if (!first && !snap) hop(s, -16);
  if (first || snap) s.pose = null;
}

/** Pinta todas las mascotas con la figura y el ánimo dados (las que tienen `data-fixed` conservan la suya). */
export function paintAll(kind, mood) {
  for (const s of hosts.values()) {
    const k = s.el.dataset.fixed || kind;
    if (s.kind !== k) { s.kind = k; s.pose = null; s.dirty = true; }
    setMood(s, mood);
  }
}
/** Habla (mandíbulas y manos) en todas las mascotas. */
export function talk(on) { talking = !!on; for (const s of hosts.values()) s.dirty = true; }
/** Repinta de inmediato (cambio de modo de movimiento). */
export function refresh() { for (const s of hosts.values()) { s.pose = null; s.dirty = true; } }

addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; }, { passive: true });
document.addEventListener('pointerleave', () => { ptr.on = false; });

const now = () => performance.now() / 1000;
let raf = 0, last = 0;
function start() { if (!raf) raf = requestAnimationFrame(loop); }
function loop(ts) {
  raf = requestAnimationFrame(loop);
  if (ts - last < 1000 / FPS) return;
  const dt = Math.min(0.1, (ts - last) / 1000); last = ts;
  const still = calm();
  for (const s of hosts.values()) {
    if (!s.el.getClientRects().length || !s.mood) continue;
    if (still) { if (s.dirty) { frame(s, 0.6, dt, true); s.dirty = false; } continue; }
    frame(s, now(), dt, false); s.dirty = false;
  }
}

/* ── pose ── */
/** Objetivo numérico de la pose según ánimo y tiempo `t` (unidades de sprite; q = paso mínimo visible). */
function target(s, t) {
  const { q } = s.g, k = s.kind, m = s.mood, tt = t - s.t0;
  const wave = (f, p = 0) => Math.sin(t * f + p);
  const hov = s.hover || t - s.pokeAt < 0.9;
  const near = ptr.on && (() => { const r = s.el.getBoundingClientRect(); return Math.hypot(ptr.x - (r.left + r.width / 2), ptr.y - (r.top + r.height / 2)) < 150; })();
  const p = { by: 0, hy: 0, hx: 0, jaw: 0, open: 1, brow: 0, lw: 1, ar: [0, 0], al: [0, 0], tail: 0, legs: 0, smile: 0, blush: 0 };
  if (m === 'running') {
    p.by = wave(10) > 0 ? -q : 0; p.hy = wave(10, 1) > 0 ? 0 : q; p.open = 0.7; p.brow = -1; p.lw = 0.45;
    const f = wave(14) > 0;
    p.al = [k === 'cangrejo' ? 0 : (f ? -q * 2 : q), f ? -q * 3 : 0]; p.ar = [0, f ? 0 : -q * 3];
    p.tail = wave(6) > 0 ? q * 2 : 0; p.legs = wave(14) > 0 ? 1 : 0;
    if (k === 'calavera') { p.al = [0, f ? -q * 2 : 0]; }
  } else if (m === 'waiting') {
    p.hx = Math.round(wave(2.4) * 2) * q; p.by = wave(4.5) > 0.6 ? -q : 0; p.brow = 1; p.lw = 1;
    p.al = [0, -q * 4 + (wave(11) > 0 ? q : 0)]; p.ar = [0, -q * 2]; p.legs = wave(5) > 0 ? 1 : 0; p.tail = wave(3) > 0 ? q : 0;
  } else if (m === 'idle') {
    const awake = hov || near;
    p.by = wave(1.7) > 0.2 ? 0 : q; p.hy = awake ? 0 : q * 2; p.open = awake ? 1 : 0.35; p.smile = 1; p.blush = awake ? 1 : 0; p.brow = awake ? 1 : 0;
    p.lw = awake ? 1 : 0.2; p.al = [0, wave(1.7) > 0.2 ? 0 : q]; p.ar = [0, 0]; p.tail = wave(1.2) > 0.5 ? q : 0;
    const y = (t % 8) < 0.9 && !awake; if (y) { p.jaw = q * 3; p.open = 0.1; p.hy = q * 2; p.al = [0, -q * 3]; p.ar = [0, -q * 3]; }
  } else {
    const sh = Math.floor(t * 20) % 2 ? q : -q;
    p.by = q * 2; p.hx = tt < 1.2 ? sh * 2 : sh; p.hy = q * 2; p.jaw = q * 3; p.open = 0; p.brow = -1;
    p.al = [0, q * 4]; p.ar = [0, q * 4]; p.tail = -q; p.legs = Math.floor(t * 20) % 2;
  }
  if (hov && m !== 'idle') { p.open = 1; p.brow = 1; p.smile = 1; }
  if (hov && m === 'idle') p.smile = 1;
  if (talking && m !== 'error') {
    const o = Math.floor(t * 7) % 2;
    p.jaw = o ? q * 2 : 0; p.hy += o ? q : 0;
    if (k === 'cangrejo') { p.al = [0, o ? -q * 3 : 0]; p.ar = [0, o ? 0 : -q * 3]; } else if (k === 'loro') p.al = [0, o ? -q * 2 : 0];
  }
  const poking = t - s.pokeAt < 0.6;
  if (poking) { p.jaw = Math.floor(t * 10) % 2 ? q * 2 : 0; p.open = 1; p.brow = 1; p.smile = 1; }
  // mirada: sigue al cursor; sin cursor, vaga despacio
  let lx = Math.sin(t * 0.7) * 0.6, ly = Math.sin(t * 0.5 + 2) * 0.3;
  if (ptr.on) { const r = s.el.getBoundingClientRect(); lx = clamp((ptr.x - (r.left + r.width / 2)) / 220, -1, 1); ly = clamp((ptr.y - (r.top + r.height / 2)) / 220, -1, 1); }
  if (m === 'running') ly = Math.max(ly, 0.5);
  p.lx = lx; p.ly = ly;
  if (calm()) return p;
  const bl = t - s.blinkAt < 0.14; if (bl && m !== 'error') p.open = 0;
  if (t > s.nextBlink) { s.blinkAt = t; s.nextBlink = t + 2.2 + Math.random() * 3.2; }
  return p;
}

function step(s, tg, dt, snap) {
  if (snap || !s.pose) { s.pose = JSON.parse(JSON.stringify(tg)); s.hat = 0; s.jy = 0; s.jv = 0; return; }
  const P = s.pose, a = 0.5;
  for (const key of Object.keys(tg)) {
    if (Array.isArray(tg[key])) tg[key].forEach((v, i) => { P[key][i] += (v - P[key][i]) * a; });
    else P[key] += (tg[key] - P[key]) * (key === 'open' ? 0.7 : a);
  }
  s.jv += (-90 * s.jy - 8 * s.jv) * dt; s.jy = clamp(s.jy + s.jv * dt, -1.6, 1.4);
  s.hat += ((-tg.hy * 0.7 + tg.hx * 0.3) - s.hat) * 0.25;
}

/* ── dibujo ── */
function frame(s, t, dt, snap) {
  const tg = target(s, t); step(s, tg, dt, snap);
  const { g, bctx: b, ctx, kind } = s, P = s.pose, { u, ox, oy, q } = g;
  const sn = (v) => Math.round(v / q) * q; // cuantiza al paso del tamaño
  const jy = s.jy * (q === 1 ? 0.8 : 1) * 0.9;
  const by = sn(P.by + jy), hy = Math.max(kind === 'calavera' ? -q * 2 : 0, sn(P.hy - jy * 0.3));
  const hx = sn(P.hx), jaw = sn(P.jaw);
  const off = {
    body: [0, by], head: [hx, by + hy], hat: [hx, by + hy + sn(s.hat)], jaw: [hx, by + hy + jaw], tail: [sn(P.tail), by], leg: [0, 0],
    armL: [sn(P.al[0]), by + sn(P.al[1])], armR: [sn(P.ar[0]), by + sn(P.ar[1])],
  };
  b.clearRect(0, 0, g.w, g.h);
  const R = (x, y, w, h, c, o = [0, 0]) => { b.fillStyle = c; b.fillRect(Math.round((ox + x + o[0]) * u), Math.round((oy + y + o[1]) * u), Math.max(1, Math.round(w * u)), Math.max(1, Math.round(h * u))); };
  const rows = (x0, y0, rs, o, ext = 0) => rs.forEach((row, y) => { for (let x = 0; x < row.length; x++) { const c = PAL[row[x]]; if (!c) continue; R(x0 + x, y0 + y, 1, 1, c, o); if (y === 0 && ext > 0) R(x0 + x, y0 + y - ext, 1, ext, c, o); } });
  const crab = kind === 'cangrejo';
  for (const [name, x, y, rs] of FIG[kind]) {
    if (crab && (name === 'legs-a' || name === 'legs-b') && (name === 'legs-b') !== !!Math.round(P.legs)) continue;
    const gname = GROUP[kind][name], o = off[gname] ?? [0, 0];
    rows(x, y, rs, o, gname === 'leg' ? Math.max(0, -by) : 0);
  }
  face(s, R, off, P);
  compose(s, ctx, b);
  fx(s, ctx, t, snap, by);
}

/** Ojos, bocas, cejas y rubor (se pintan sobre las piezas, antes del contorno). */
function face(s, R, off, P) {
  const { kind, mood, g } = s, big = s.size === 'big', px1 = 1 / g.u, hd = off.head;
  const o = clamp(P.open, 0, 1), x = mood === 'error', happy = !x && P.smile && mood === 'idle' && o > 0.6;
  const eye = (sx, sy, w, h, bg, lidC, pupil, ps) => {
    R(sx, sy, w, h, bg, hd);
    if (x) { return; }
    if (happy) { R(sx, sy, w, h, lidC, hd); return; }
    const pw = ps[0], ph = ps[1], pxp = sx + (w - pw) / 2 + P.lx * (w - pw) / 2, pyp = sy + (h - ph) / 2 + P.ly * (h - ph) / 2;
    R(Math.round(pxp / px1) * px1, Math.round(pyp / px1) * px1, pw, ph, pupil, hd);
    if (big && pupil === INK) R(Math.round(pxp / px1) * px1, Math.round(pyp / px1) * px1, px1, px1, '#ffffff', hd);
    const lid = (1 - o) * h; if (lid > 0.01) { R(sx, sy, w, Math.max(px1, Math.round(lid / px1) * px1), lidC, hd); if (big) R(sx, sy + Math.round(lid / px1) * px1 - px1, w, px1, INK, hd); }
  };
  const X = (sx, sy, c) => [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]].forEach(([a, b2]) => R(sx + a, sy + b2, 1, 1, c, hd));
  const Hh = (sx, sy, c) => [[0, 1], [1, 0], [2, 1]].forEach(([a, b2]) => R(sx + a, sy + b2, 1, 1, c, hd));
  const brow = (sx, w, y0, c) => {
    if (!big) return; const bw = w * g.u;
    for (let i = 0; i < bw; i++) {
      const inner = sx < 10 ? i / (bw - 1) : 1 - i / (bw - 1);
      const yy = Math.round(y0 * g.u - Math.round(inner * 2 * P.brow) - (P.brow > 0 ? 1 : 0));
      R((sx * g.u + i) / g.u, yy / g.u, px1, px1 * 2, c, hd);
    }
  };
  if (kind === 'loro') {
    R(9, 6, 5, 4, '#f4f0e6', hd);
    if (x) { [[10, 7], [12, 7], [11, 8], [10, 9], [12, 9]].forEach(([a, b2]) => R(a, b2, 1, 1, INK, hd)); }
    else if (happy) { R(9, 6, 5, 4, '#e04a3c', hd); [[10, 8], [11, 7], [12, 8]].forEach(([a, b2]) => R(a, b2, 1, 1, INK, hd)); }
    else eye(9, 6, 5, 4, '#f4f0e6', '#e04a3c', INK, [2, 2]);
    if (P.blush > 0 && big) R(9, 9, 2, px1 * 2, '#ff9b8a', hd);
  } else if (kind === 'calavera') {
    for (const sx of [4, 9]) {
      eye(sx, 7, 3, 3, INK, '#f4f0e6', '#7ff4ff', [1, 1]);
      if (x) { X(sx, 7, '#ff726b'); }
      if (happy) { R(sx, 7, 3, 3, INK, hd); Hh(sx, 7, '#7ff4ff'); }
      brow(sx, 3, 6, '#4a4170');
    }
    if (P.blush > 0 && big) { R(3, 11, 1, 1, '#f06cf0', hd); R(12, 11, 1, 1, '#f06cf0', hd); }
  } else {
    const bd = off.body;
    for (const sx of [5, 12]) {
      const hd2 = [0, bd[1] + Math.max(0, P.hy)];
      R(sx, 5, 3, 3, '#f4f0e6', hd2);
      if (x) { X(sx, 5, INK); } else if (happy) { Hh(sx, 5, INK); } else {
        const pxp = sx + 1 + Math.round(P.lx), pyp = 5 + (P.ly > 0.2 ? 1 : 0) + (P.ly < -0.4 ? 0 : 0);
        R(clamp(pxp, sx, sx + 2), pyp, 1, 2, INK, hd2);
        const lid = Math.round((1 - o) * 3); if (lid > 0) R(sx, 5, 3, lid, '#e8532d', hd2);
      }
      brow(sx, 3, 4, '#9c2a17');
    }
    const m = s.mood, mo = off.body;
    if (talking && m !== 'error') { R(8, 12, 4, 2, INK, mo); R(9, 13, 2, 1, '#ff6b5a', mo); }
    else if (m === 'error') { R(8, 13, 1, 1, INK, mo); R(9, 12, 2, 1, INK, mo); R(11, 13, 1, 1, INK, mo); }
    else if (m === 'waiting') R(9, 12, 2, 2, INK, mo);
    else if (m === 'idle') { R(8, 12, 1, 1, INK, mo); R(11, 12, 1, 1, INK, mo); R(9, 13, 2, 1, INK, mo); }
    else R(8, 13, 4, 1, INK, mo);
    if (P.blush > 0) { R(5, 12, 1, 1, '#ff9b8a', mo); R(14, 12, 1, 1, '#ff9b8a', mo); }
  }
}

const lum = (r, gg, bb, d) => [clamp(r + d, 0, 255), clamp(gg + d, 0, 255), clamp(bb + d, 0, 255)];
/** Biselado (luz arriba-izquierda) y contorno de 1 px sobre el lienzo de trabajo; escribe el resultado. */
function compose(s, ctx, b) {
  const { w, h } = s.g, src = b.getImageData(0, 0, w, h).data, out = ctx.createImageData(w, h), d = out.data;
  const A = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src[(y * w + x) * 4 + 3]);
  const [or, og, ob] = [11, 10, 28];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (src[i + 3]) {
      const lit = !A(x - 1, y) || !A(x, y - 1), shade = !A(x + 1, y) || !A(x, y + 1);
      const [r, gg, bb] = lit && !shade ? lum(src[i], src[i + 1], src[i + 2], 34) : shade && !lit ? lum(src[i], src[i + 1], src[i + 2], -44) : [src[i], src[i + 1], src[i + 2]];
      d[i] = r; d[i + 1] = gg; d[i + 2] = bb; d[i + 3] = 255;
    } else if (A(x - 1, y) || A(x + 1, y) || A(x, y - 1) || A(x, y + 1)) { d[i] = or; d[i + 1] = og; d[i + 2] = ob; d[i + 3] = 255; }
  }
  ctx.putImageData(out, 0, 0);
}

/** Efectos y palabras (sobre el contorno): sombra de suelo, chispas, estrellas, humo, zZz y la palabra-verbo en letras de píxel. */
function fx(s, ctx, t, snap, by) {
  const { g, kind, mood, size } = s, { u, ox, oy, q } = g, big = size === 'big', tt = snap ? 3 : t - s.t0, anim = !snap;
  const R = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round((ox + x) * u), Math.round((oy + y) * u), Math.max(1, Math.round(w * u)), Math.max(1, Math.round(h * u))); };
  ctx.save(); ctx.globalCompositeOperation = 'destination-over';
  const sw = Math.round(13 + Math.min(0, by) * 3 / q * q);
  R(10 - sw / 2, 20, sw, 1, '#1a1744'); R(10 - sw / 2 + 1, 21, sw - 2, 1, '#100f2e');
  ctx.restore();
  if (mood === 'running' && anim) for (let i = 0; i < (big ? 5 : 2); i++) {
    const ph = (t * 1.7 + i / 5) % 1; if (ph > 0.8) continue;
    R(5 + i * 3 + Math.sin(i * 7) * 1.5, 14 - ph * 13, q, q, i % 2 ? '#ffea6e' : '#fff3a0');
  }
  if (mood === 'error') {
    if (anim) for (let i = 0; i < 3; i++) { const a = t * 6 + i * 2.09; R(10 + Math.cos(a) * 7 - 0.5, 2 + Math.sin(a) * 1.5, q * (big ? 2 : 1), q * (big ? 2 : 1), i === 1 ? '#fff3a0' : '#ffea6e'); }
    if (anim) for (let i = 0; i < 2; i++) { const ph = (t * 0.9 + i * 0.5) % 1; if (ph < 0.85) R(7 + i * 5 + Math.sin(ph * 6) * 1, 2 - ph * 6, q * 2, q * 2, i ? '#6b6580' : '#9a94ab'); }
  }
  if (!big) {
    const mk = MARKS[mood], bob = anim && Math.sin(t * 6) > 0 ? 1 : 0;
    if (mk && !(mood === 'idle' && (s.hover || false))) mk[2].forEach((row, y) => { for (let x = 0; x < row.length; x++) { const c = PAL[row[x]]; if (c) { ctx.fillStyle = c; ctx.fillRect(ox + mk[0] + x - 1, oy + mk[1] + y - bob - 2, 1, 1); } } });
    return;
  }
  const list = WORDS[mood], idx = Math.floor(tt / 1.6) % list.length, word = list[mood === 'running' && anim ? idx : 0], wt = mood === 'running' ? tt - idx * 1.6 : tt;
  drawWord(ctx, word, 28, 5, wt, mood, VOICE[kind], t, anim);
}

function drawWord(ctx, word, cx, y0, wt, mood, color, t, anim) {
  const sc = 2, n = word.length, wpx = n * 4 * sc - sc, x0 = Math.round((cx - wpx / 2) / sc) * sc;
  [...word].forEach((ch, i) => {
    const age = wt - i * 0.06; if (age < 0) return;
    let dy = age < 0.25 && anim ? -Math.round((1 - age / 0.25) * 4) * sc : 0, dx = 0;
    if (anim && age >= 0.25) {
      if (mood === 'running') dy = ((t * 5 - i * 0.6) % 4 + 4) % 4 < 1 ? -sc : 0;
      else if (mood === 'waiting') dy = Math.round(Math.sin(t * 3 + i * 0.9)) * sc;
      else if (mood === 'idle') dy = -Math.floor((t * 3 + i * 1.3) % 4) * sc;
      else { dx = Math.floor(t * 20 + i) % 2 ? 1 : -1; const f = (t % 3) - 1 - i * 0.3; if (f > 0) dy = Math.round(f * f * 18); }
    }
    if (dy > 40) return;
    glyphRows(ch).forEach((row, ry) => { for (let rx = 0; rx < 3; rx++) if (row[rx] === '#') {
      const px = x0 + i * 4 * sc + rx * sc + dx, py = y0 + ry * sc + dy;
      ctx.fillStyle = INK; ctx.fillRect(px + 1, py + 1, sc, sc); ctx.fillStyle = color; ctx.fillRect(px, py, sc, sc);
    } });
  });
}
