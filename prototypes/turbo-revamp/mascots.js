/* Mascotas de Turbo Azul: sprites de 16 bits (rejilla de 32 casillas de 4 u) en SVG plano. Bicho (el bug del depurador), Diálogo (una ventana de Turbo Vision con cara) y Cursor (el bloque del editor con su código). Comparten rostro (ojos con pupila, cejas, bocas, párpado) y cambian de ánimo por data-mood; mascots.css muestra y mueve las partes con transform y opacity a saltos. Aquí vive la vida: parpadeo, mirada que sigue al puntero, mirada suelta en reposo, reacción a hover/clic y transición animada entre estados con anticipación y remate (anime.js). */
import { animate, steps } from 'anime';
import { calm, k, motion } from './motion.config.js';

const C = 4;
const M = motion.mascot;

/** Sprite de píxeles: una ruta por letra de paleta (clase p-x); '.' es transparente. Coordenadas absolutas, sin transform. */
function S(rows, col, row, part = '', extra = '') {
  const by = {};
  rows.forEach((line, y) => [...line].forEach((ch, x) => { if (ch !== '.') (by[ch] ||= []).push(`M${(col + x) * C} ${(row + y) * C}h${C}v${C}h-${C}z`); }));
  const paths = Object.entries(by).map(([ch, d]) => `<path class="p-${ch}" d="${d.join('')}"/>`).join('');
  return `<g${part ? ` data-part="${part}"` : ''} ${extra}>${paths}</g>`;
}
const flip = (rows) => rows.map((r) => [...r].reverse().join(''));
const R = (x, y, w, h, cls) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const G = (part, inner, extra = '') => `<g data-part="${part}" ${extra}>${inner}</g>`;

/** Trama de casillas en tablero de ajedrez sobre un rectángulo de la rejilla (profundidad del cuerpo). */
function dither(col, row, cols, rows) {
  const d = [];
  for (let r = 0; r < rows; r++) for (let c = r % 2; c < cols; c += 2) d.push(`M${(col + c) * C} ${(row + r) * C}h${C}v${C}h-${C}z`);
  return `<path class="p-s" d="${d.join('')}" opacity=".5"/>`;
}

const SCLERA = ['.kkkkk.', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', '.kkkkk.'];
const PUPIL = ['kk', 'kk'];
const LID = ['kkkkkkk'];
const HAPPY = ['..kkk..', '.k...k.', 'k.....k'];
const CROSS = ['kk...kk', '.kk.kk.', '..kkk..', '..kkk..', '.kk.kk.', 'kk...kk'];
const BROW_RUN = ['kkk....', '..kkkkk'];
const BROW_ERR = ['....kkk', 'kkkk...'];
const BROW_WAIT = ['.kkkkk.'];
const MOUTH_RUN_A = ['kkkkkk'];
const MOUTH_RUN_B = ['kkkkkk', '.krrk.'];
const MOUTH_WAIT = ['.kk.', 'k..k', '.kk.'];
const MOUTH_IDLE = ['kkkkkkkk', 'kwwwwwwk', '.krrrrk.', '..kkkk..'];
const MOUTH_ERR = ['kkkkkkkk', 'kwkwkwkk', 'kkkkkkkk'];
const QUESTION = ['.yyy.', 'y...y', '....y', '..yy.', '..y..', '.....', '..y..'];
const OK_BADGE = ['gggggggggg', 'gggggggwwg', 'ggggggwwgg', 'gwwggwwggg', 'ggwwwwgggg', 'gggwwggggg', 'gggggggggg', 'gggggggggg'];
const DIGIT = { 2: ['XXX', '..X', 'XXX', 'X..', 'XXX'], 0: ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'] };
const SPARK = ['.y.', 'yyy', '.y.'];
const SWEAT = ['.q.', 'qqq', 'qqq', '.q.'];
const PUFF = ['.aa.', 'aaaa', '.aa.'];
const CRACK = ['.k.', 'k..', '.k.', '..k', '.k.'];

/** Rostro compartido: ojos con mirada (gaze > pupils), párpado, ojos feliz/aspa, cejas, bocas y rubor por ánimo. */
function face({ lx, rx, ey, mx, my }) {
  const eye = (x) => S(SCLERA, x, ey);
  const lid = (x) => S(LID, x, ey + 4);
  const pup = (x) => S(PUPIL, x + 3, ey + 3);
  return `
  ${G('eyes', eye(lx) + eye(rx) + G('gaze', G('pupils', pup(lx) + pup(rx))))}
  ${G('lid', lid(lx) + lid(rx))}
  ${G('eye-happy', S(HAPPY, lx, ey + 3) + S(HAPPY, rx, ey + 3))}
  ${G('eye-x', S(CROSS, lx, ey + 1) + S(CROSS, rx, ey + 1))}
  ${G('brow-run', S(BROW_RUN, lx, ey - 2) + S(flip(BROW_RUN), rx, ey - 2))}
  ${G('brow-wait', S(BROW_WAIT, lx, ey - 3) + S(BROW_WAIT, rx, ey - 3))}
  ${G('brow-err', S(BROW_ERR, lx, ey - 2) + S(flip(BROW_ERR), rx, ey - 2))}
  ${G('mouth-run-a', S(MOUTH_RUN_A, mx + 1, my + 1))}
  ${G('mouth-run-b', S(MOUTH_RUN_B, mx + 1, my + 1))}
  ${G('mouth-wait', S(MOUTH_WAIT, mx + 2, my))}
  ${G('mouth-idle', S(MOUTH_IDLE, mx, my))}
  ${G('mouth-err', S(MOUTH_ERR, mx, my + 1))}`;
}

/** Marcas de estado sueltas del cuerpo: ? de permiso, check de vacía y banner «200» de error. */
function marks({ qx, qy, ex, ey }) {
  const digits = [2, 0, 0].map((n, i) => S(DIGIT[n].map((r) => r.replace(/X/g, 'w')), ex + 2 + i * 4, ey + 1)).join('');
  return `
  ${G('mark-waiting', S(QUESTION.map((r) => r.replace(/y/g, 'k')), qx + 1, qy + 1) + S(QUESTION, qx, qy))}
  ${G('mark-ok', S(OK_BADGE.map((r) => r.replace(/[gw]/g, 'k')), qx + 1, qy + 1) + S(OK_BADGE, qx, qy))}
  ${G('mark-error', R((ex + 1) * C, (ey + 1) * C, 56, 28, 'p-k') + R(ex * C, ey * C, 56, 28, 'p-er') + digits)}`;
}

/** Elementos de ambiente: sudor al trabajar, humo y grieta al fallar, chispas en reposo y al tocar. */
function ambient({ sx, sy, px, py, kx, ky }) {
  return `
  ${G('sweat', S(SWEAT, sx, sy))}
  ${G('smoke-a', S(PUFF, kx, ky))}${G('smoke-b', S(PUFF, kx + 6, ky + 1))}
  ${G('spark', S(SPARK, px, py, 'spark-a') + S(SPARK, 0, 6, 'spark-b') + S(SPARK, 30, 20, 'spark-c'))}`;
}

const barRun = (x, y, w) => G('mark-run', R(x, y, w, 8, 'p-n') + `<rect class="p-line" x="${x}" y="${y}" width="${w}" height="8" fill="none" stroke-width="2"/>` + G('run-fill', R(x + 4, y + 2, w - 8, 4, 'p-c')));

function bicho(big) {
  const antL = ['yy....', 'yy....', '.k....', '.k....', '..k...', '..k...', '...k..', '...k..'];
  const leg = ['..kkk', '.kk..', 'kk...'];
  const body = ['....kkkkkkkk', '..kkchhcccck', '.kcchhccccck', '.kchcccsssck', 'kcccccsssssk', 'kccccccsssck', 'kcccccccccck', 'kccsscccccck', 'kcsssscccsck', 'kccssccccssk', 'kcccccccsssk', '.kccccccccck', '.kcsccccccck', '..kkccccccck', '....kkkkkkkk'];
  const full = body.map((r) => r + [...r].reverse().join(''));
  const extra = big ? G('detail', S(['rr', 'rr'], 8, 15) + S(['h.h', '.h.'], 12, 13) + S(['..k..', 'k.k.k'], 14, 12)) : '';
  return `
  ${G('rig', G('figure',
    G('antennae', G('ant-l', S(antL, 8, 4)) + G('ant-r', S(flip(antL), 18, 4))) +
    G('leg-a', S(leg, 0, 15) + S(flip(leg), 27, 19) + S(leg, 0, 23)) +
    G('leg-b', S(flip(leg), 27, 15) + S(leg, 0, 19) + S(flip(leg), 27, 23)) +
    G('body', S(full, 4, 12) + dither(8, 15, 16, 10)) + extra +
    face({ lx: 7, rx: 18, ey: 14, mx: 12, my: 22 }) +
    G('crack', S(CRACK, 15, 12) + S(CRACK, 14, 16))))}
  ${ambient({ sx: 27, sy: 13, px: 26, py: 6, kx: 8, ky: 6 })}
  ${barRun(16, 116, 96)}
  ${marks({ qx: 24, qy: 0, ex: 17, ey: 0 })}`;
}

function dialogo(big) {
  const detail = big ? G('detail', R(104, 52, 8, 48, 'p-sd') + R(105, 53, 6, 6, 'p-k') + R(105, 93, 6, 6, 'p-k') + R(105, 62, 6, 6, 'p-k') + R(100, 100, 12, 8, 'p-w') + R(40, 42, 12, 2, 'p-w') + R(76, 42, 12, 2, 'p-w')) : '';
  const prog = G('mouth-prog', R(36, 92, 56, 8, 'p-k') + R(37, 93, 54, 6, 'p-n') + G('run-fill', R(38, 94, 52, 4, 'p-g')));
  return `
  ${G('rig', G('figure',
    R(12, 36, 112, 80, 'p-k') + G('win', R(8, 32, 112, 80, 'p-a') + `<rect class="p-fr" x="13" y="37" width="102" height="70" fill="none" stroke-width="2"/>` + R(20, 40, 88, 8, 'p-c') + dither(5, 10, 22, 2) + R(24, 42, 4, 4, 'p-w') + R(30, 42, 2, 4, 'p-w') + R(96, 42, 4, 4, 'p-w') + R(60, 43, 8, 2, 'p-w')) + detail +
    face({ lx: 7, rx: 18, ey: 14, mx: 12, my: 22 }) + prog + G('crack', S(CRACK, 15, 8) + S(CRACK, 14, 12))))}
  ${ambient({ sx: 26, sy: 12, px: 26, py: 0, kx: 8, ky: 3 })}
  ${marks({ qx: 24, qy: 0, ex: 17, ey: 0 })}`;
}

function cursor(big) {
  const lines = [[1, 8], [3, 7], [1, 6], [3, 7]].map(([c, w], i) => G('line', R(c * C, (10 + i * 4) * C, w * C, 4, 'p-c'), `data-i="${i}"`)).join('');
  const gutter = big ? R(0, 68, 44, 12, 'p-sel') : '';
  return `
  ${R(0, 116, 120, 4, 'p-c base')}
  ${G('rig', G('figure',
    G('text', gutter + lines) +
    G('block', R(52, 36, 72, 80, 'p-k') + R(48, 32, 72, 80, 'p-c') + R(48, 32, 72, 4, 'p-h') + R(48, 32, 4, 80, 'p-h') + R(116, 36, 4, 76, 'p-s') + R(52, 108, 68, 4, 'p-s') + dither(13, 10, 17, 18)) +
    face({ lx: 13, rx: 22, ey: 11, mx: 17, my: 21 }) +
    G('crack', S(CRACK, 20, 9) + S(CRACK, 19, 13))))}
  ${ambient({ sx: 30, sy: 14, px: 28, py: 2, kx: 14, ky: 3 })}
  ${marks({ qx: 25, qy: 0, ex: 17, ey: 0 })}`;
}

const FIGURES = { bicho, dialogo, cursor };

export const KINDS = ['bicho', 'dialogo', 'cursor'];

let currentMood = 'idle';
let started = false;
const lastMove = { t: 0 };

const svgs = () => [...document.querySelectorAll('svg.tk')];
const rigOf = (s) => s.querySelector('[data-part="rig"]');

/**
 * Pinta la figura `kind` dentro de `el` y le da vida (hover, clic y mirada).
 * @param {HTMLElement} el Contenedor de la mascota.
 * @param {string} kind Una de KINDS.
 * @param {'sm'|'big'} size sm: versión pequeña del rail; big: versión rica con detalles.
 */
export function drawMascot(el, kind, size = 'sm') {
  el.innerHTML = `<svg class="tk" viewBox="0 0 128 128" aria-hidden="true" focusable="false" shape-rendering="crispEdges" data-kind="${kind}" data-size="${size}" data-mood="${currentMood}">${FIGURES[kind](size === 'big')}</svg>`;
  const svg = el.firstElementChild;
  el.onpointerenter = () => poke(svg, 'hover');
  el.onpointerdown = () => poke(svg, 'click');
  startLife();
  scheduleBlink(svg);
}

/** Reacción al tocar: ojos felices un momento, salto corto y, con clic, chispas. */
function poke(svg, how) {
  if (calm() || svg.dataset.mood === 'error' && how === 'hover') return;
  const cfg = M.poke[how];
  svg.dataset.poke = how;
  clearTimeout(svg._poke);
  svg._poke = setTimeout(() => delete svg.dataset.poke, cfg.hold * k());
  svg._hop?.pause();
  svg._hop = animate(rigOf(svg), { translateY: [{ to: cfg.lift, duration: cfg.up * k() }, { to: 0, duration: cfg.down * k() }], scaleY: [{ to: cfg.sy, duration: cfg.up * k() }, { to: 1, duration: cfg.down * k() }], ease: steps(cfg.steps) });
}

/** Parpadeo: los ojos se cierran 120 ms a intervalos aleatorios. */
function scheduleBlink(svg) {
  const wait = M.blink.min + Math.random() * (M.blink.max - M.blink.min);
  clearTimeout(svg._blink);
  svg._blink = setTimeout(() => {
    if (!svg.isConnected) return;
    if (!calm()) { svg.dataset.blink = '1'; setTimeout(() => delete svg.dataset.blink, M.blink.ms); }
    scheduleBlink(svg);
  }, wait);
}

/** Mirada: cada pupila se mueve de a casilla (4 u) hacia el puntero; fuera de zona muerta mira ese lado. */
function lookAt(x, y) {
  for (const s of svgs()) {
    const r = s.getBoundingClientRect();
    if (!r.width) continue;
    const dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2);
    gaze(s, Math.abs(dx) > M.gaze.dead ? Math.sign(dx) : 0, Math.abs(dy) > M.gaze.dead ? Math.sign(dy) : 0);
  }
}
function gaze(s, gx, gy) {
  const g = s.querySelector('[data-part="gaze"]');
  if (g) g.style.transform = `translate(${gx * C}px, ${gy * C}px)`;
}

/** Arranque único: puntero global y mirada suelta cuando nadie mueve el ratón. */
function startLife() {
  if (started) return;
  started = true;
  let raf = 0;
  addEventListener('pointermove', (e) => {
    lastMove.t = performance.now();
    if (calm() || raf) return;
    raf = requestAnimationFrame(() => { raf = 0; lookAt(e.clientX, e.clientY); });
  }, { passive: true });
  const wander = () => {
    setTimeout(() => {
      if (!calm() && performance.now() - lastMove.t > M.look.idleAfter) {
        for (const s of svgs()) gaze(s, Math.round(Math.random() * 2 - 1), Math.round(Math.random() * 2 - 1));
        setTimeout(() => { for (const s of svgs()) gaze(s, 0, 0); }, M.look.hold);
      }
      wander();
    }, M.look.min + Math.random() * (M.look.max - M.look.min));
  };
  wander();
}

/** Transición entre ánimos: anticipación (agacharse), cambio de estado en el punto bajo y remate con rebote. */
function enter(svg, mood) {
  const e = M.enter[mood] ?? M.enter.idle;
  const t = (n) => n * k();
  svg._hop?.pause();
  svg._hop = animate(rigOf(svg), {
    scaleX: [{ to: e.pre[0], duration: t(M.enter.pre) }, { to: e.post[0], duration: t(M.enter.post) }, { to: 1, duration: t(M.enter.settle) }],
    scaleY: [{ to: e.pre[1], duration: t(M.enter.pre) }, { to: e.post[1], duration: t(M.enter.post) }, { to: 1, duration: t(M.enter.settle) }],
    translateY: [{ to: e.pre[2], duration: t(M.enter.pre) }, { to: e.post[2], duration: t(M.enter.post) }, { to: 0, duration: t(M.enter.settle) }],
    translateX: e.shake ? [{ to: 0, duration: t(M.enter.pre) }, { to: -e.shake, duration: t(40) }, { to: e.shake, duration: t(50) }, { to: 0, duration: t(60) }] : 0,
    ease: steps(M.enter.steps),
  });
  clearTimeout(svg._swap);
  svg._swap = setTimeout(() => { svg.dataset.mood = mood; }, t(M.enter.pre));
}

/**
 * Cambia el ánimo de todas las mascotas; si no hay movimiento reducido cada una anticipa y remata.
 * @param {string} mood running | waiting | idle | error
 */
export function setMood(mood) {
  const changed = mood !== currentMood;
  currentMood = mood;
  for (const s of svgs()) {
    if (!changed || calm()) { s.dataset.mood = mood; continue; }
    enter(s, mood);
  }
}
