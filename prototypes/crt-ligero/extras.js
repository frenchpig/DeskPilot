/* Animaciones adicionales del prototipo CRT: estados, agentes, interfaz, ambiente y three.js (bajo demanda). */
import { $, C, GLYPH, TERMINAL, OWL, rect, sprite, text, reduced } from './main.js';

Object.assign(GLYPH, {
  N: '101111111101101', C: '111100100100111', B: '110101110101110', U: '101101101101111', F: '111100110100100',
  Y: '101101010010010', W: '101101111111101', J: '001001001101111', Q: '111101101111001', 5: '111100111001111',
  6: '111100111101111', 7: '111001001010010', 8: '111101111101111', 9: '111101111001111', ':': '000010000010000',
  '-': '000000111000000', '.': '000000000000010', _: '000000000000111', '>': '100010001010100', '/': '001001010100100',
});

const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const ctext = (g, s, w, y, color) => text(g, s, Math.round((w - (s.length * 4 - 1)) / 2), y, color);

/** Pitido de 8 bits; solo suena con la casilla de sonido o si `force` (clic explícito del usuario). */
function beep(freqs, step = 0.09, force = false) {
  if (!force && !$('sound').checked) return;
  const ac = (beep.ctx ??= new AudioContext());
  freqs.forEach((f, i) => {
    const o = ac.createOscillator(), v = ac.createGain(), t = ac.currentTime + i * step;
    o.type = 'square'; o.frequency.value = f;
    v.gain.setValueAtTime(0.04, t); v.gain.exponentialRampToValueAtTime(0.001, t + step * 0.9);
    o.connect(v).connect(ac.destination); o.start(t); o.stop(t + step);
  });
}

/** Bucle por canvas: solo corre visible y con la pestaña activa. Con movimiento reducido pinta un fotograma. */
function anim(cv, draw, fps = 10) {
  const g = cv.getContext('2d');
  let vis = true, last = 0, n = 0;
  if (reduced) { draw(g, 0, 0); return g; }
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; }).observe(cv);
  const f = (now) => {
    requestAnimationFrame(f);
    if (!vis || document.hidden || now - last < 1000 / fps) return;
    last = now; g.clearRect(0, 0, cv.width, cv.height); draw(g, n++, now / 1000);
  };
  requestAnimationFrame(f);
  return g;
}

function paint(g, rows, x, y, map) {
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (map[ch]) rect(g, x + i, y + j, 1, 1, map[ch]); }));
}

/* ═════════ 4 · Estados ═════════ */

/* Carga: disquete que entra a la unidad + reloj de arena */
anim($('c-loader'), (g, n) => {
  const k = n % 34, ease = (t) => t * t * (3 - 2 * t);
  const y = k < 14 ? 2 + ease(k / 14) * 26 : k < 24 ? 28 : 28 - ease((k - 24) / 10) * 26;
  rect(g, 12, y, 16, 16, C.fg); rect(g, 14, y + 8, 12, 8, C.hi); rect(g, 17, y, 7, 5, C.dark); rect(g, 21, y + 1, 2, 3, C.mid);
  rect(g, 6, 34, 36, 12, C.mid); rect(g, 10, 38, 28, 2, C.dark); rect(g, 36, 43, 3, 1, k >= 14 && k < 24 && n % 2 ? C.ok : C.dark);
  const p = (n % 40) / 40, top = Math.round(15 * (1 - p)), bot = Math.round(15 * p);
  rect(g, 60, 4, 24, 2, C.mid); rect(g, 60, 42, 24, 2, C.mid);
  for (let j = 0; j < 15; j++) {
    const w = 16 - j, x = 72 - w / 2, sand = j >= 15 - top;
    rect(g, x, 6 + j, w, 1, sand ? C.hi : C.dark);
    const wb = 2 + j, yb = 27 + j;
    rect(g, 72 - wb / 2, yb, wb, 1, j >= 15 - bot ? C.fg : C.dark);
  }
  if (p < 0.95) rect(g, 71, 21, 2, 12, C.hi);
});

/* Sin señal: nieve de TV o carta de ajuste */
let bars = false;
$('b-bars').onclick = () => { bars = !bars; };
const BARS = ['#ffcc66', '#ffb000', '#d98f00', '#b36b00', '#7a4f00', '#3a2800', '#0d0900'];
anim($('c-nosignal'), (g, n) => {
  if (bars) {
    BARS.forEach((c, i) => rect(g, Math.round(i * 64 / 7), 0, 10, 36, c));
    BARS.slice().reverse().forEach((c, i) => rect(g, Math.round(i * 64 / 7), 36, 10, 12, c));
  } else {
    const id = g.createImageData(64, 48);
    for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 230; id.data.set([v, v * 0.69, 0, 255], i); }
    g.putImageData(id, 0, 0);
    rect(g, 12, 18, 40, 11, '#000');
    if (n % 6 < 4) ctext(g, 'NO SIGNAL', 64, 21, C.hi);
  }
}, 14);

/* Offline: el enchufe se desconecta con chispa y vuelve a conectar con destello */
let plugOn = true, plugX = 50, sparks = 0, flash = 0;
function togglePlug() { plugOn = !plugOn; sparks = 6; flash = plugOn ? 0 : 0; }
$('b-plug').onclick = togglePlug;
anim($('c-offline'), (g, n) => {
  if (n % 50 === 49) togglePlug();
  const target = plugOn ? 50 : 22, was = plugX;
  plugX += Math.sign(target - plugX) * Math.min(3, Math.abs(target - plugX));
  if (plugX === 50 && was !== 50) flash = 2;
  for (let x = 0; x < plugX; x++) rect(g, x, 24 + Math.round(Math.sin(x / 7 + (plugOn ? 0 : 1)) * (plugOn ? 1 : 3)), 1, 2, C.mid);
  rect(g, plugX, 19, 16, 10, C.fg); rect(g, plugX + 16, 21, 4, 2, C.hi); rect(g, plugX + 16, 25, 4, 2, C.hi);
  rect(g, 70, 18, 16, 12, C.mid); rect(g, 74, 21, 2, 2, C.dark); rect(g, 74, 25, 2, 2, C.dark);
  rect(g, 80, 8, 4, 4, plugOn ? (n % 4 < 3 ? C.ok : C.dark) : (n % 2 ? C.err : C.dark));
  if (sparks > 0) { sparks--; for (let i = 0; i < 6; i++) rect(g, plugX + 20 + rnd(-6, 10), 22 + rnd(-8, 8), 1, 1, pick([C.hi, C.fg, C.err])); }
  if (flash > 0) { flash--; rect(g, 0, 0, 96, 48, 'rgba(255,204,102,.35)'); }
  ctext(g, plugOn ? 'ONLINE' : 'OFFLINE', 96, 38, plugOn ? C.ok : C.err);
}, 12);

/* Kernel panic: volcado hexadecimal que baja */
const panic = $('panic');
const panicLines = [];
setInterval(() => {
  if (document.hidden) return;
  const addr = (Math.random() * 65535 | 0).toString(16).toUpperCase().padStart(4, '0');
  const bytes = Array.from({ length: 8 }, () => (Math.random() * 255 | 0).toString(16).toUpperCase().padStart(2, '0')).join(' ');
  panicLines.push(`0x${addr}: ${bytes}`);
  if (panicLines.length > 8) panicLines.shift();
  panic.innerHTML = `<b>KERNEL PANIC — agent-svc</b>${panicLines.join('\n')}\n${'SIGSEGV en worker #3'}${Math.random() < 0.5 ? '_' : ' '}`;
}, 160);

/* Tarea completada: estrellas y LEVEL CLEAR */
let clearAt = 0;
const STAR = ['00100', '01110', '11111', '01110', '10101'];
function celebrate() { clearAt = performance.now(); beep([523, 659, 784, 1047]); }
$('b-clear').onclick = celebrate;
anim($('c-clear'), (g, n, now) => {
  if (n % 70 === 0) celebrate();
  const age = Math.floor((performance.now() - clearAt) / 100);
  if (age > 40) return ctext(g, 'LISTO', 96, 20, C.mid);
  [8, 24, 40, 56, 72].forEach((x, i) => {
    if (age > i * 3) paint(g, STAR.map((r) => r.replace(/1/g, 'x')), x + 4, 4 + (i % 2) * 3 + (age % 2 && i % 2 ? 1 : 0), { x: [C.hi, C.fg, C.ok][i % 3] });
  });
  if (age > 6 && (age % 6 < 4 || age > 30)) ctext(g, 'LEVEL CLEAR', 96, 24, C.hi);
  if (age > 10) ctext(g, '+100 XP', 96, 34, C.ok);
}, 10);

/* ═════════ 5 · Agentes ═════════ */

/* Pac-man de progreso */
const PAC = { open: ['..111..', '.1111..', '11111..', '1111...', '11111..', '.1111..', '..111..'], shut: ['..111..', '.11111.', '1111111', '1111111', '1111111', '.11111.', '..111..'] };
const GHOST = ['..111..', '.11111.', '1011101', '1111111', '1111111', '1111111', '1.1.1.1'];
anim($('c-pac'), (g, n) => {
  const p = (n % 70) / 70, px = 4 + p * 112;
  for (let i = 0; i < 21; i++) { const x = 8 + i * 5.5; if (x > px + 4) rect(g, x, 8, 2, 2, i % 7 === 0 ? C.hi : C.mid); }
  paint(g, n % 2 ? PAC.open : PAC.shut, Math.round(px), 4, { 1: C.hi });
  paint(g, GHOST, Math.round(px) - 22 - (n % 2), 4, { 1: C.err, 0: C.dark });
  text(g, `${Math.round(p * 100)}`, 112, 5, C.hi);
}, 12);

/* Tetris de progreso */
const TW = 10, TH = 8;
const tet = { grid: Array.from({ length: TH }, () => Array(TW).fill(0)), cur: null, clear: null };
anim($('c-tetris'), (g, n) => {
  if (tet.clear) {
    if (--tet.clear.t <= 0) { tet.grid.splice(tet.clear.row, 1); tet.grid.unshift(Array(TW).fill(0)); tet.clear = null; }
  } else if (!tet.cur) {
    tet.cur = { c: Math.floor(rnd(0, TW)), r: 0, col: pick([C.fg, C.hi, C.mid]) };
  } else {
    const { c, r } = tet.cur;
    if (r + 1 >= TH || tet.grid[r + 1][c]) {
      tet.grid[r][c] = tet.cur.col; tet.cur = null;
      const full = tet.grid.findIndex((row) => row.every(Boolean));
      if (full >= 0) tet.clear = { row: full, t: 4 };
      else if (tet.grid[1].some(Boolean)) tet.grid.forEach((row) => row.fill(0));
    } else tet.cur.r++;
  }
  const cell = (c, r, col) => { rect(g, c * 6, r * 6, 6, 6, C.dark); rect(g, c * 6 + 1, r * 6 + 1, 4, 4, col); rect(g, c * 6 + 1, r * 6 + 1, 4, 1, C.hi); };
  tet.grid.forEach((row, r) => row.forEach((v, c) => { if (v) cell(c, r, tet.clear?.row === r && n % 2 ? C.hi : v); }));
  if (tet.cur) cell(tet.cur.c, tet.cur.r, tet.cur.col);
}, 9);

/* Subagentes invaders */
const INV = [
  ['..1111..', '.111111.', '11011011', '11111111', '.1.11.1.', '1......1'],
  ['..1111..', '.111111.', '11011011', '11111111', '..1111..', '.1....1.'],
];
const PUF = [['..1..', '.111.', '11111', '.111.', '..1..'], ['1.1.1', '.....', '1...1', '.....', '1.1.1']];
const inv = [];
const SLOTS = [0, 1, 2, 3, 4, 5].map((i) => ({ x: 44 + (i % 3) * 26, y: 6 + Math.floor(i / 3) * 22 }));
function launch() {
  const free = SLOTS.findIndex((_, i) => !inv.some((v) => v.slot === i));
  if (free >= 0) inv.push({ slot: free, born: performance.now(), life: rnd(4500, 7500) });
}
$('b-invader').onclick = launch;
anim($('c-invaders'), (g, n) => {
  if (Math.random() < 0.06) launch();
  sprite(g, TERMINAL, 6, 16);
  rect(g, 11, 19, 6, 1, n % 2 ? C.fg : C.mid);
  const now = performance.now();
  for (let i = inv.length - 1; i >= 0; i--) {
    const v = inv[i], age = now - v.born, s = SLOTS[v.slot];
    if (age > v.life + 500) { inv.splice(i, 1); continue; }
    if (age > v.life) { paint(g, PUF[Math.floor((age - v.life) / 250)] ?? PUF[1], s.x + 1, s.y + 1, { 1: C.hi }); continue; }
    const t = Math.min(1, age / 700), x = 24 + (s.x - 24) * t, y = 24 + (s.y - 24) * t + (t >= 1 ? (n % 4 < 2 ? 0 : 1) : 0);
    paint(g, INV[n % 2], Math.round(x), Math.round(y), { 1: v.slot % 2 ? C.fg : C.hi, 0: 0 });
    if (t < 1) rect(g, Math.round(x) - 4, Math.round(y) + 3, 3, 1, C.mid);
  }
}, 8);

/* Cartucho: cambio de agente */
const AGENTS = [['CLAUDE', 'CL', () => C.fg], ['CODEX', 'CX', () => C.ok], ['CURSOR', 'CU', () => C.hi]];
let curAgent = 0, nextAgent = 0, swapT = 99, flashCart = 0;
const cartBtns = $('cart-btns');
AGENTS.forEach(([name], i) => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
  b.onclick = () => { if (i !== curAgent && swapT >= 14) { nextAgent = i; swapT = 0; beep([330, 220]); } };
  cartBtns.append(b);
});
function cart(g, i, y) {
  const col = AGENTS[i][2]();
  rect(g, 36, y, 24, 22, C.mid); rect(g, 38, y + 2, 20, 18, col); rect(g, 40, y + 5, 16, 9, C.dark);
  ctext(g, AGENTS[i][1], 96, y + 7, col); rect(g, 44, y + 17, 8, 3, C.dark);
}
anim($('c-cart'), (g) => {
  if (swapT < 14) {
    swapT++;
    if (swapT <= 7) cart(g, curAgent, 12 - swapT * 5.4);
    else { if (swapT === 8) { curAgent = nextAgent; } cart(g, curAgent, -26 + (swapT - 7) * 5.4); if (swapT === 14) { flashCart = 2; beep([880]); } }
  } else cart(g, curAgent, 12);
  rect(g, 16, 30, 64, 16, C.mid); rect(g, 20, 33, 56, 3, C.dark); rect(g, 70, 40, 4, 3, swapT < 14 ? C.err : C.ok);
  if (flashCart > 0) { flashCart--; rect(g, 20, 31, 56, 3, C.hi); }
}, 14);

/* Idle largo: la mascota se duerme y entra un salvapantallas */
const saver = $('c-saver');
let lastMove = performance.now(), mode = 0;
const MODES = ['rebote', 'tuberías', 'matrix ámbar'];
const wake = () => { lastMove = performance.now(); };
['pointermove', 'pointerdown', 'keydown'].forEach((e) => addEventListener(e, wake));
const bounce = { x: 20, y: 10, vx: 1, vy: 1, c: 0 };
const pipes = { x: 64, y: 36, dx: 1, dy: 0, trail: [] };
const rain = Array.from({ length: 32 }, () => ({ y: rnd(-72, 0), v: rnd(1, 3) }));
$('saver-btns').append(...MODES.map((m, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = m;
  b.onclick = () => { mode = i; lastMove = performance.now() - 6500; }; return b;
}));
anim(saver, (g, n) => {
  const idle = performance.now() - lastMove;
  if (idle < 3000) {
    sprite(g, TERMINAL, 56, 10);
    for (let r = 0; r < 3; r++) rect(g, 60, 13 + r * 2, ((n + r * 2) * 5) % 6 + 2, 1, C.fg);
    ctext(g, 'TRABAJANDO', 128, 52, C.mid);
  } else if (idle < 6000) {
    sprite(g, TERMINAL, 56, 10); rect(g, 60, 17, 1, 1, n % 4 < 2 ? C.mid : C.dark);
    text(g, 'Z', 74 + (n % 6 < 3 ? 0 : 2), 8 - (n % 6 < 3 ? 0 : 2), C.mid); text(g, 'Z', 80, 3, C.dark);
    ctext(g, 'ZZZ...', 128, 52, C.mid);
  } else if (mode === 0) {
    rect(g, 0, 0, 128, 72, '#000');
    bounce.x += bounce.vx; bounce.y += bounce.vy;
    if (bounce.x <= 0 || bounce.x >= 128 - 15) { bounce.vx *= -1; bounce.c++; }
    if (bounce.y <= 0 || bounce.y >= 72 - 5) { bounce.vy *= -1; bounce.c++; }
    text(g, 'TEAM', bounce.x, bounce.y, [C.fg, C.hi, C.ok, C.err][bounce.c % 4]);
  } else if (mode === 1) {
    rect(g, 0, 0, 128, 72, '#000');
    const p = pipes;
    for (let i = 0; i < 2; i++) {
      p.trail.push([p.x, p.y]); p.x += p.dx * 2; p.y += p.dy * 2;
      if (Math.random() < 0.12) { [p.dx, p.dy] = p.dx ? [0, pick([-1, 1])] : [pick([-1, 1]), 0]; }
      if (p.x < 2 || p.x > 124 || p.y < 2 || p.y > 68) { p.dx *= -1; p.dy *= -1; p.x = Math.max(2, Math.min(124, p.x)); p.y = Math.max(2, Math.min(68, p.y)); }
    }
    if (p.trail.length > 420) p.trail.splice(0, 120);
    p.trail.forEach(([x, y], k) => rect(g, x, y, 2, 2, k % 9 === 0 ? C.hi : C.fg));
  } else {
    rect(g, 0, 0, 128, 72, '#000');
    rain.forEach((d, i) => {
      d.y += d.v; if (d.y > 72 + 40) { d.y = rnd(-40, 0); d.v = rnd(1, 3); }
      for (let k = 0; k < 8; k++) {
        const y = d.y - k * 6; if (y < -6 || y > 72) continue;
        text(g, String((i * 7 + k * 3 + n) % 10), i * 4, y, k === 0 ? C.hi : k < 3 ? C.fg : k < 6 ? C.mid : C.dark);
      }
    });
  }
  const s = idle < 3000 ? 'activo' : idle < 6000 ? 'dormido' : MODES[mode];
  $('saver-hint').textContent = `(${s} · deja el ratón quieto 6 s)`;
}, 14);

/* Búho que sigue el ratón; el clic lo hace dar una pirueta */
const owl = $('c-owl');
let look = [0, 0], spinT = -1;
addEventListener('pointermove', (e) => {
  const r = owl.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
  look = [Math.abs(dx) < 40 ? 0 : Math.sign(dx), Math.abs(dy) < 40 ? 0 : Math.sign(dy)];
});
owl.onclick = () => { spinT = 0; beep([660, 880, 660], 0.07, true); };
const SPIN = [1, 0.5, 0.2, -0.5, -1, -0.5, 0.2, 0.5, 1];
anim(owl, (g, n) => {
  g.save(); g.translate(10, 5);
  if (spinT >= 0) {
    const sx = SPIN[Math.min(SPIN.length - 1, spinT)], jump = Math.round(Math.sin(Math.PI * spinT / SPIN.length) * 4);
    g.translate(0, -jump); g.scale(sx, 1); if (++spinT > SPIN.length) spinT = -1;
  }
  g.translate(-8, 0);
  sprite(g, OWL, 0, 0); rect(g, 7, 6, 2, 2, C.hi);
  [3, 10].forEach((x) => {
    if (n % 40 > 37) return rect(g, x, 4, 3, 1, C.dark);
    rect(g, x, 3, 3, 3, C.hi); rect(g, x + 1 + look[0], 4 + look[1], 1, 1, C.dark);
  });
  g.restore();
}, 14);

/* ═════════ 6 · Interfaz ═════════ */

/* Diff con cursor de bloque */
const DIFF = [['hunk', '@@ features/chat/ship.ts'], ['del', '- const phase = "idle";'], ['add', '+ const phase = "preparing";'], ['add', '+ beep(RAMP_UP);'], ['hunk', '@@ ShipIt.svelte'], ['add', '+ <PixelRocket {phase} />']];
const diffEl = $('diff');
(async function typeDiff() {
  if (reduced) { DIFF.forEach(([cls, line]) => { const row = document.createElement('div'); row.className = cls; row.textContent = line; diffEl.append(row); }); return; }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  for (;;) {
    diffEl.innerHTML = '';
    let prev = null;
    for (const [cls, line] of DIFF) {
      prev?.remove();
      const row = document.createElement('div'), label = document.createTextNode(''), cur = document.createElement('span');
      row.className = cls; cur.className = 'cursor'; cur.textContent = ' ';
      row.append(label, cur); diffEl.append(row); prev = cur;
      for (let i = 2; i <= line.length + 1; i += 2) { label.data = line.slice(0, i); await wait(22); }
      await wait(160);
    }
    await wait(3500);
  }
})();

/* Pestañas con glitch */
const PANES = { Chat: 'Conversación con 3 agentes activos.', Misiones: 'Misión #12: pasar a pixelart el ShipIt.', Docs: 'Reporte de graphify actualizado.' };
const pane = $('tabpane');
Object.keys(PANES).forEach((name, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = name;
  b.onclick = () => {
    pane.textContent = PANES[name]; pane.classList.remove('glitching'); void pane.offsetWidth; if (!reduced) pane.classList.add('glitching');
    $('tabs').querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  };
  $('tabs').append(b); if (i === 0) b.click();
});

/* Toast de impresora */
const MSGS = [['IMPRESORA 01', 'Misión #12 completada.'], ['IMPRESORA 01', 'Codex terminó el análisis.'], ['AVISO', 'Falta confirmar el despliegue.']];
let toastN = 0;
export function toast(title, msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<b>▒ ${title} ▒</b>${msg}`;
  $('toasts').append(t); beep([440, 440]);
  setTimeout(() => { t.classList.add('tear'); setTimeout(() => t.remove(), 450); }, 3800);
}
$('b-toast').onclick = () => { const [a, b] = MSGS[toastN++ % MSGS.length]; toast(a, b); };

/* VU analógico y LEDs */
let vu = 0, vuT = 0.4, l = 0, r = 0;
anim($('c-vu'), (g, n) => {
  if (n % 5 === 0) vuT = Math.random() < 0.15 ? rnd(0.85, 1) : rnd(0.2, 0.75);
  vu += (vuT - vu) * 0.35;
  rect(g, 0, 0, 64, 48, '#1a1000'); rect(g, 2, 2, 60, 44, C.dark);
  for (let i = 0; i <= 6; i++) {
    const a = (-60 + i * 20) * Math.PI / 180, x = 32 + Math.sin(a) * 33, y = 44 - Math.cos(a) * 33;
    rect(g, x, y, 1, 3, i >= 5 ? C.err : C.hi);
  }
  const a = (-60 + vu * 120) * Math.PI / 180;
  for (let s = 0; s < 30; s++) rect(g, 32 + Math.sin(a) * s, 44 - Math.cos(a) * s, 1, 1, C.hi);
  rect(g, 29, 43, 7, 4, C.mid);
  ctext(g, 'VU', 64, 12, C.mid);
  l += ((vu * 12 + rnd(-1.5, 1.5)) - l) * 0.5; r += ((vu * 12 + rnd(-1.5, 1.5)) - r) * 0.5;
  [[l, 14], [r, 28]].forEach(([lv, y]) => { for (let i = 0; i < 12; i++) rect(g, 70 + i * 5, y, 4, 8, i < lv ? (i < 7 ? C.ok : i < 10 ? C.warn : C.err) : C.dark); });
}, 16);

/* Reloj de siete segmentos con segmentos apagados fantasma */
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
const SEGR = { a: [1, 0, 6, 2], f: [0, 1, 2, 6], b: [6, 1, 2, 6], g: [1, 6, 6, 2], e: [0, 7, 2, 6], c: [6, 7, 2, 6], d: [1, 12, 6, 2] };
anim($('c-clock'), (g, n) => {
  const d = new Date(), s = [d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, '0')).join('');
  let x = 12;
  [...s].forEach((ch, i) => {
    Object.entries(SEGR).forEach(([k, [sx, sy, w, h]]) => rect(g, x + sx, 5 + sy, w, h, SEG[ch].includes(k) ? C.hi : '#2a1c00'));
    x += 10;
    if (i % 2 === 1 && i < 5) { if (n % 8 < 5) { rect(g, x, 9, 2, 2, C.hi); rect(g, x, 15, 2, 2, C.hi); } x += 6; }
  });
}, 8);

/* ═════════ Ambiente y extras ═════════ */

/* Estática al recuperar el foco */
const fsCv = $('focus-static'), fsG = fsCv.getContext('2d');
let staticTimer = 0;
function focusStatic() {
  if (reduced) return;
  clearInterval(staticTimer); let k = 0; fsCv.classList.add('on');
  staticTimer = setInterval(() => {
    const id = fsG.createImageData(80, 45);
    for (let i = 0; i < id.data.length; i += 4) { const v = Math.random() * 255; id.data.set([v, v * 0.69, 0, 255], i); }
    fsG.putImageData(id, 0, 0);
    if (++k > 7) { clearInterval(staticTimer); fsCv.classList.remove('on'); }
  }, 35);
}
$('btn-static').onclick = focusStatic;
addEventListener('focus', focusStatic);

/* Reflejo diagonal sobre el cristal */
function glare() { const el = $('glare'); el.classList.remove('go'); void el.offsetWidth; if (!reduced) el.classList.add('go'); }
$('btn-glare').onclick = glare;
setInterval(glare, 35000);

/* Konami: modo arcade */
const KONAMI = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
let ki = 0;
addEventListener('keydown', (e) => {
  ki = e.key === KONAMI[ki] ? ki + 1 : e.key === KONAMI[0] ? 1 : 0;
  if (ki < KONAMI.length) return;
  ki = 0; const on = document.body.classList.toggle('arcade'); $('arcade-banner').hidden = !on;
  toast('MODO ARCADE', on ? '¡Vidas infinitas!' : 'Modo normal.'); beep([392, 523, 659, 784, 1047], 0.08);
});

/* Clic en el casete: suena y suelta notas */
document.querySelectorAll('#mascots canvas').forEach((cv, i) => {
  if (i < 10) return;
  cv.style.cursor = 'pointer';
  cv.onclick = (e) => {
    beep([392, 440, 523, 440, 392, 330], 0.11, true);
    for (let k = 0; k < 3; k++) setTimeout(() => {
      const n = document.createElement('span'); n.className = 'note-float'; n.textContent = pick(['♪', '♫']);
      n.style.left = `${e.clientX + rnd(-20, 20)}px`; n.style.top = `${e.clientY - 20}px`; n.style.setProperty('--dx', `${rnd(-30, 30)}px`);
      document.body.append(n); setTimeout(() => n.remove(), 1200);
    }, k * 160);
  };
});

/* ═════════ 7 · three.js, bajo demanda ═════════ */
const threeSec = $('three-section');
const io = new IntersectionObserver(async ([e]) => {
  if (!e.isIntersecting) return;
  io.disconnect();
  $('three-status').textContent = 'Cargando three.js…';
  try {
    const mod = await import('./three-demo.js');
    mod.start();
    $('three-status').textContent = 'three.js activo: solo renderiza lo visible.';
  } catch (err) {
    $('three-status').textContent = `No se pudo cargar three.js: ${err.message}`;
  }
}, { rootMargin: '200px' });
io.observe(threeSec);
