/* Piel CRT: entrega al shell común iconos, barras, mascotas, subagentes y la animación de Ship it en pixelart. */
import { mount } from './shell.js';
import { C, motion, ICONS, icon, rect, sprite, paint as paintPx, text, ctext, ROCKET, INVADER, drawMascot, beep, anim } from './crt-sprites.js';

Object.assign(ICONS, {
  hist: ['....1111....', '..11....11..', '.1........1.', '.1....1...1.', '1.....1....1', '1.....111..1', '1..........1', '.1........1.', '.1........1.', '..11....11..', '....1111....', '............'],
  lib: ICONS.docs,
  palette: ['............', '...1111.....', '..1....1....', '.1......1...', '.1......1...', '.1......1...', '..1....1....', '...1111.11..', '..........11', '...........1', '............', '............'],
  term: ['............', '.1..........', '..1.........', '...1........', '....1.......', '...1........', '..1....1111.', '.1.....1111.', '............', '............', '............', '............'],
});

const rotate = (rows) => rows[0].split('').map((_, j) => rows.map((_, i) => rows[rows.length - 1 - i][j]).join(''));
const RK = rotate(ROCKET);
const PAC = { open: ['..111..', '.1111..', '11111..', '1111...', '11111..', '.1111..', '..111..'], shut: ['..111..', '.11111.', '1111111', '1111111', '1111111', '.11111.', '..111..'] };

/** Escena de Ship it en una franja de 128×16: cuenta atrás, chequeo, ignición y vuelo; con fallo, explosión. */
function shipScene(fail) {
  const parts = []; let boomed = false;
  const R = (a, b) => a + ((Math.sin(parts.length * 12.9898 + a) * 43758.5453) % 1 + 1) % 1 * (b - a);
  return (g, n) => {
    const t = n / 20, tick = Math.floor(n / 3);
    rect(g, 0, 0, 128, 16, '#060400');
    for (let i = 0; i < 26; i++) { const sp = 6 + (i % 3) * 8, x = (((i * 37) % 128) - t * sp * (t > 2.2 ? 2.5 : 0.5) + 256) % 128; rect(g, x, (i * 7) % 13 + 1, 1, 1, i % 4 ? C.mid : C.hi); }
    let x = 4, shake = 0, flame = 0, show = true;
    if (t > 1.2 && t < 2.2) shake = tick % 2;
    if (t >= 2.2) { shake = tick % 2; flame = t < 3.4 ? 0.6 : 1.2; }
    if (t >= 3.4) x = fail ? 4 + Math.min(66, (t - 3.4) ** 2 * 60) : 4 + (t - 3.4) ** 2 * 70;
    if (fail && x >= 70 && !boomed) { boomed = true; for (let i = 0; i < 60; i++) parts.push({ x: 78, y: 8, vx: R(-40, 40), vy: R(-30, 30), l: R(0.5, 1.6), c: [C.hi, C.fg, C.err, C.mid][i % 4] }); }
    if (boomed) show = false;
    if (show) {
      if (flame) { const f = [4, 6, 5, 7][tick % 4] * flame; rect(g, x - f, 7, f, 2, C.err); rect(g, x - f * 0.6, 7, f * 0.6, 2, C.fg); rect(g, x - f * 0.3, 7.5, f * 0.3, 1, C.hi); }
      sprite(g, RK, Math.round(x), 2 + shake);
    }
    parts.forEach((p) => { p.x += p.vx / 20; p.y += p.vy / 20; p.l -= 1 / 20; if (p.l > 0) rect(g, p.x, p.y, 1, 1, p.c); });
    if (t < 1.2) { text(g, String(3 - Math.floor(t / 0.4)), 120, 2, C.hi); text(g, 'LISTO', 96, 9, C.mid); }
    else if (t < 2.2) { text(g, 'CHECK OK', 84, 2, C.ok); }
    else if (t < 3.4) text(g, 'IGNICION', 84, 2, C.hi);
    if (!fail && t > 4.6 && tick % 4 < 3) ctext(g, 'SHIP IT!', 128, 5, C.ok);
    if (fail && t > 4.8 && tick % 4 < 3) ctext(g, 'GAME OVER', 128, 5, C.err);
    for (let i = 0; i < 32; i++) rect(g, 2 + i * 4, 14, 3, 1, i < Math.min(32, t / 6.2 * 32) ? C.fg : C.dark);
  };
}

const MASCOTS = [['terminal', 'VT100'], ['owl', 'Búho'], ['cassette', 'Casete']];

const skin = {
  label: 'CRT Ámbar',
  motion,
  mascots: MASCOTS,
  toggles: [['scan', 'Scanlines y viñeta'], ['roll', 'Barra de refresco'], ['glow', 'Brillo de fósforo']],
  motionLabel: () => ({ full: 'completo', subtle: 'sutil', none: 'ninguno' }[motion.level]),
  beep,
  icon: (id) => `<canvas width="12" height="12" data-icon="${id}"></canvas>`,
  bar: (pct) => `<span class="pbar" style="--p:${Math.max(0, Math.min(100, pct))}%"></span>`,
  working: () => '<canvas class="mini" width="28" height="7" data-pac></canvas>',
  agent: (i, on) => `<canvas width="10" height="8" data-inv="${i}" data-on="${on}"></canvas>`,
  chart: (vals) => `<div class="chart">${vals.map((v) => `<i style="height:${v * 2.2}px"></i>`).join('')}</div>`,
  ship(host, { fail, done }) {
    host.replaceChildren(Object.assign(document.createElement('canvas'), { width: 128, height: 16 }));
    const cv = host.firstChild;
    anim(cv, shipScene(fail), 20); beep([392, 523, 659]);
    const id = setTimeout(() => done(!fail), 6400);
    return () => { clearTimeout(id); host.replaceChildren(); };
  },
  paint(root) {
    root.querySelectorAll('canvas[data-icon]:not([data-d])').forEach((cv) => { cv.dataset.d = 1; icon(cv, cv.dataset.icon, C.fg); });
    root.querySelectorAll('[data-mascot]:not([data-d])').forEach((el) => {
      el.dataset.d = 1; const cv = Object.assign(document.createElement('canvas'), { width: 20, height: 22 });
      el.replaceChildren(cv); anim(cv, (g, n) => drawMascot(g, el.dataset.mascot, el.dataset.mstate, n), 7);
    });
    root.querySelectorAll('canvas[data-inv]:not([data-d])').forEach((cv) => {
      cv.dataset.d = 1; const on = cv.dataset.on === '1', i = Number(cv.dataset.inv);
      anim(cv, (g, n) => paintPx(g, INVADER[(n + i) % 2], 1, 1, { 1: on ? (i % 2 ? C.fg : C.hi) : C.dark }), 6);
    });
    root.querySelectorAll('canvas[data-pac]:not([data-d])').forEach((cv) => {
      cv.dataset.d = 1;
      anim(cv, (g, n) => { const px = (n % 24); for (let i = 0; i < 6; i++) { const x = 8 + i * 4; if (x > px + 5) rect(g, x, 3, 1, 1, C.mid); } paintPx(g, n % 2 ? PAC.open : PAC.shut, px, 0, { 1: C.hi }); }, 10);
    });
  },
};

mount(skin);
