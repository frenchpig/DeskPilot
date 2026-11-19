/* Prototipo CRT pixelart del modo ligero. Todo es canvas 2D con píxeles enteros; sin dependencias. */

const $ = (id) => document.getElementById(id);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ───────── paleta ───────── */
const C = { dark: '#3a2800', mid: '#b36b00', fg: '#ffb000', hi: '#ffcc66', ok: '#7dff7d', err: '#ff5a3c', warn: '#ffcc66' };
function setAccents(on) {
  C.ok = on ? '#7dff7d' : '#ffcc66';
  C.err = on ? '#ff5a3c' : '#ffcc66';
}
const pal = () => ({ 1: C.dark, 2: C.mid, 3: C.fg, 4: C.hi, a: C.err });

/* ───────── motor de sprites ───────── */
const mirror = (rows) => rows.map((r) => r + [...r].reverse().join(''));
const rect = (g, x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), w, h); };
function sprite(g, rows, x, y) {
  const p = pal();
  rows.forEach((row, j) => [...row].forEach((ch, i) => { if (p[ch]) rect(g, x + i, y + j, 1, 1, p[ch]); }));
}

/* Fuente bitmap 3×5 */
const GLYPH = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  S: '111100111001111', H: '101101111101101', I: '111010010010111', P: '111101111100100', T: '111010010010010',
  G: '111100101101111', A: '111101111101101', M: '101111111101101', E: '111100111100111', O: '111101101101111',
  V: '101101101101010', R: '111101110101101', D: '110101101101110', L: '100100100100111', K: '101110100110101',
  X: '101101010101101', '?': '110001010000010', '!': '010010010000010', Z: '111001010100111', ' ': '000000000000000',
};
function text(g, str, x, y, color) {
  [...str].forEach((ch, n) => {
    const bits = GLYPH[ch] ?? GLYPH[' '];
    for (let i = 0; i < 15; i++) if (bits[i] === '1') rect(g, x + n * 4 + (i % 3), y + Math.floor(i / 3), 1, 1, color);
  });
}
const textW = (s) => s.length * 4 - 1;
const centered = (g, s, y, color) => text(g, s, Math.round((128 - textW(s)) / 2), y, color);

/* ───────── sprites ───────── */
const ROCKET = mirror([
  '....44', '...433', '..4333', '..4333', '..4311', '..4312', '..4312', '..4311',
  '..4333', '..4333', '..4222', '..4222', '.a4222', 'aa4333', 'a...41', '....41',
]);
const TERMINAL = mirror([
  '........', '..444444', '..433333', '..431111', '..431111', '..431111', '..431111', '..431111',
  '..433333', '..444444', '......44', '....4444', '...43333', '...43333', '...44444', '........',
]);
const OWL = mirror([
  '..44....', '..444444', '.4333333', '.4333333', '.4333333', '.4333333', '.4333333', '.4332222',
  '.4332222', '.4332222', '..433222', '..443333', '..444444', '..44.4..', '........', '........',
]);
const CASSETTE = mirror([
  '........', '.4444444', '.4333333', '.4333333', '.4333333', '.4333333', '.4333333', '.4333333',
  '.4333333', '.4333333', '.4333333', '.4333333', '.4333333', '.4444444', '........', '........',
]);

/* ───────── escena ShipIt ───────── */
const W = 128, H = 96, GROUND = 86;
const PHASES = [
  ['preparing', 'Preparando el lanzamiento'], ['checking', 'Comprobando el despliegue'], ['deploying', 'Motores encendidos'],
  ['success', '¡Despliegue confirmado!'], ['failure', 'No pudo despegar'], ['unconfirmed', 'Falta confirmar el despliegue'],
];
const DURATION = { preparing: 3.2, checking: 2.4, deploying: 2.6, success: 7, failure: 6, unconfirmed: 4 };
const NEXT = { preparing: 'checking', checking: 'deploying', deploying: 'success', success: 'preparing', failure: 'preparing', unconfirmed: 'preparing' };

const shipCanvas = $('ship');
const sg = shipCanvas.getContext('2d');
const stars = Array.from({ length: 46 }, (_, i) => ({ x: (i * 53) % W, y: (i * 37) % GROUND, s: i % 3 }));
let phase = 'preparing', phaseT = 0, particles = [], exploded = false, last = performance.now();

function setPhase(p) {
  phase = p; phaseT = 0; particles = []; exploded = false;
  document.querySelectorAll('#phases button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.p === p)));
  $('ship-label').textContent = PHASES.find(([id]) => id === p)[1];
}

PHASES.forEach(([id, label]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.p = id; b.textContent = label;
  b.onclick = () => setPhase(id);
  $('phases').append(b);
});

function emit(n, make) { for (let i = 0; i < n; i++) particles.push(make(i)); }
const rnd = (a, b) => a + Math.random() * (b - a);

function stepParticles(dt) {
  particles.forEach((p) => { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g ?? 0) * dt; p.life -= dt; });
  particles = particles.filter((p) => p.life > 0 && p.y < H + 4);
}

function smoke(x, rate, dt) {
  const n = rate * dt + (Math.random() < (rate * dt) % 1 ? 1 : 0);
  emit(Math.floor(n), () => ({ x: x + rnd(-3, 3), y: GROUND - 1, vx: rnd(-18, 18), vy: rnd(-10, -2), g: -1, life: rnd(0.8, 1.5), max: 1.5, k: 'smoke' }));
}

function drawStars(offset, tick) {
  stars.forEach((s, i) => {
    const y = (s.y + offset * (0.4 + s.s * 0.3)) % GROUND;
    const on = s.s === 0 ? (tick + i) % 5 !== 0 : true;
    if (on) rect(sg, s.x, y, 1, 1, s.s === 2 ? C.hi : C.mid);
  });
}

function drawGround(shift, armOut, light) {
  sg.save(); sg.translate(0, Math.round(shift));
  rect(sg, 0, GROUND, W, H - GROUND, C.dark);
  rect(sg, 0, GROUND, W, 1, C.mid);
  rect(sg, 48, GROUND - 1, 32, 2, C.fg);
  rect(sg, 84, 36, 3, GROUND - 36, C.mid);
  for (let y = 40; y < GROUND; y += 6) rect(sg, 84, y, 3, 1, C.dark);
  if (armOut > 0) rect(sg, 84 - armOut, 56, armOut, 2, C.mid);
  rect(sg, 83, 32, 5, 4, light ? C.warn : C.dark);
  sg.restore();
}

function drawFlame(x, y, tick, power) {
  const f = [3, 5, 4, 6][tick % 4] * power;
  rect(sg, x + 4, y, 4, Math.round(f * 0.5) + 1, C.hi);
  rect(sg, x + 3, y, 6, Math.round(f * 0.8), C.fg);
  rect(sg, x + 2, y, 8, Math.round(f), C.err === '#ff5a3c' ? C.err : C.mid);
  rect(sg, x + 5, y, 2, Math.round(f * 1.2), C.hi);
}

function drawParticles(shift) {
  sg.save(); sg.translate(0, Math.round(shift));
  particles.forEach((p) => {
    const f = p.life / (p.max ?? 1);
    if (p.k === 'smoke') rect(sg, p.x, p.y, f > 0.5 ? 3 : 2, f > 0.5 ? 3 : 2, f > 0.5 ? C.mid : C.dark);
    else rect(sg, p.x, p.y, p.s ?? 1, p.s ?? 1, p.c);
  });
  sg.restore();
}

function drawShip(dt) {
  phaseT += dt;
  const t = phaseT, tick = Math.floor(performance.now() / 120);
  sg.clearRect(0, 0, W, H);
  let ry = GROUND - 16, rx = 58, shift = 0, offset = 0, flame = 0, shake = 0, showRocket = true, arm = 14, light = false;

  if (phase === 'preparing') {
    arm = 14 - Math.min(2, t);
  } else if (phase === 'checking') {
    shake = tick % 2; arm = 12;
  } else if (phase === 'deploying') {
    shake = tick % 2; arm = Math.max(0, 12 - t * 8); flame = t > 0.6 ? 1 : 0.5; smoke(64, 22, dt);
  } else if (phase === 'success') {
    const lift = t < 0.8 ? 0 : (t - 0.8) ** 2 * 26;
    flame = 1.3; arm = 0; smoke(64, t < 2.5 ? 28 : 0, dt);
    offset = lift; ry = GROUND - 16 - Math.min(lift, 40); shift = Math.max(0, lift - 40) * 1.4; shake = t < 0.8 ? tick % 2 : 0;
    if (t > 3 && particles.filter((p) => p.k === 'conf').length < 30 && tick % 2 === 0) {
      emit(3, () => ({ x: rnd(10, 118), y: -2, vx: rnd(-6, 6), vy: rnd(12, 26), life: 5, c: [C.hi, C.ok, C.fg, C.err][Math.floor(rnd(0, 4))], s: 2, k: 'conf' }));
    }
  } else if (phase === 'failure') {
    const lift = t < 1.1 ? t * t * 9 : 0;
    ry = GROUND - 16 - lift; flame = t < 1.1 ? 1 : 0; arm = 0; shake = t < 1.1 ? tick % 2 : 0;
    if (t < 1.1) smoke(64, 14, dt);
    if (t >= 1.1 && !exploded) {
      exploded = true; showRocket = false;
      emit(70, () => ({ x: 64 + rnd(-4, 4), y: ry + 8 + rnd(-6, 6), vx: rnd(-48, 48), vy: rnd(-56, 12), g: 70, life: rnd(1, 2.6), max: 2.6, c: [C.hi, C.fg, C.err, C.mid][Math.floor(rnd(0, 4))], s: Math.random() < 0.3 ? 2 : 1 }));
    }
    if (t >= 1.1) { showRocket = false; if (t < 4.5) smoke(64 + rnd(-6, 6), 8, dt); }
  } else if (phase === 'unconfirmed') {
    light = tick % 4 < 2; arm = 14;
  }

  drawStars(offset, tick);
  drawGround(shift, Math.max(0, arm), light || (phase === 'checking' && tick % 4 < 2));
  if (phase === 'failure' && t >= 1.1) { rect(sg, 54, GROUND, 20, 2, C.dark); rect(sg, 58, GROUND + 2, 12, 1, C.dark); }
  if (showRocket) {
    if (flame) drawFlame(rx, ry + 16 + (phase === 'success' ? 0 : 0), tick, flame);
    sprite(sg, ROCKET, rx + shake - (shake ? 0 : 0), ry);
  }
  stepParticles(dt);
  drawParticles(shift);
  drawHud(t, tick);
}

function drawHud(t, tick) {
  const blinkOn = tick % 4 < 2;
  if (phase === 'preparing') {
    const n = 3 - Math.min(2, Math.floor(t / 1.0));
    text(sg, String(n), 8, 6, C.hi); text(sg, 'LISTO', 16, 6, C.mid);
    const fill = Math.min(1, t / 3);
    rect(sg, 8, 16, 34, 5, C.dark); rect(sg, 9, 17, Math.round(32 * fill), 3, C.fg);
    text(sg, 'FUEL', 8, 24, C.mid);
  } else if (phase === 'checking') {
    ['O2 OK', 'NAV OK', 'FUEL OK'].forEach((l, i) => { if (t > i * 0.7) text(sg, l, 8, 6 + i * 8, C.ok); });
    if (t > 2.1 && blinkOn) centered(sg, 'GO', 40, C.hi);
  } else if (phase === 'deploying') {
    const blocks = Math.min(10, Math.floor(t / DURATION.deploying * 11));
    for (let i = 0; i < 10; i++) rect(sg, 8 + i * 4, 8, 3, 5, i < blocks ? C.fg : C.dark);
    text(sg, 'LANZANDO', 8, 16, C.mid);
  } else if (phase === 'success') {
    if (t > 3.2 && (reduced || blinkOn || t > 6)) centered(sg, 'SHIP IT!', 40, C.ok);
  } else if (phase === 'failure') {
    if (t > 1.1 && t < 2.2) rect(sg, 0, 0, W, H, tick % 2 ? 'rgba(255,204,102,.18)' : 'rgba(0,0,0,0)');
    if (t > 2.4) { if (blinkOn) centered(sg, 'GAME OVER', 38, C.err); centered(sg, 'REINTENTAR', 48, C.mid); }
  } else if (phase === 'unconfirmed') {
    if (blinkOn) centered(sg, 'HOLD', 38, C.warn);
    centered(sg, 'ESPERANDO', 48, C.mid);
  }
}

/* ───────── mascotas ───────── */
const STATES = ['running', 'waiting', 'ok', 'error', 'idle'];
const KINDS = [['terminal', 'VT100'], ['owl', 'Búho'], ['cassette', 'Casete']];
const stateColor = (s, tick) => (s === 'ok' ? C.ok : s === 'error' ? (tick % 2 ? C.err : C.mid) : s === 'waiting' ? C.warn : C.mid);

function floaters(g, s, tick) {
  if (s === 'waiting') text(g, '?', 8, -5 + (tick % 4 < 2 ? 0 : 1), C.warn);
  if (s === 'idle') text(g, 'Z', 12 + (tick % 6 < 3 ? 0 : 1), -4 - (tick % 6 < 3 ? 0 : 1), C.mid);
  if (s === 'ok') [[2, -2], [13, -3], [8, -5]].forEach(([x, y], i) => { if ((tick + i) % 3 !== 0) rect(g, x, y + (tick % 2), 1, 1, C.ok); });
  if (s === 'error') for (let i = 0; i < 3; i++) rect(g, 6 + i * 2 + (tick % 2), -1 - ((tick + i * 2) % 5), 1, 1, C.mid);
}

function drawTerminal(g, s, tick) {
  sprite(g, TERMINAL, 0, 0);
  if (s === 'running') {
    for (let r = 0; r < 3; r++) rect(g, 4, 3 + r * 2, ((tick + r * 2) * 5) % 6 + 2, 1, C.fg);
    if (tick % 2) rect(g, 10, 7, 1, 1, C.hi);
  } else if (s === 'waiting') { text(g, '?', 7, 3, C.warn); if (tick % 2) rect(g, 4, 7, 1, 1, C.hi); }
  else if (s === 'ok') text(g, 'OK', 4, 3, C.ok);
  else if (s === 'error') { if (tick % 2 || C.err === '#ff5a3c') text(g, 'X', 7, 3, C.err); }
  else if (tick % 4 < 2) rect(g, 4, 7, 1, 1, C.mid);
}

function drawOwl(g, s, tick) {
  sprite(g, OWL, 0, 0);
  rect(g, 7, 6, 2, 2, C.hi);
  const eyes = [3, 10];
  const closed = s === 'idle' || (s === 'running' && tick % 12 === 11);
  eyes.forEach((x) => {
    if (closed) { rect(g, x, 4, 3, 1, C.dark); return; }
    rect(g, x, 3, 3, 3, C.hi);
    if (s === 'error') [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]].forEach(([a, b]) => rect(g, x + a, 3 + b, 1, 1, stateColor(s, tick)));
    else if (s === 'ok') [[0, 1], [1, 0], [2, 1]].forEach(([a, b]) => rect(g, x + a, 3 + b, 1, 1, C.dark));
    else if (s === 'waiting') rect(g, x, 3, 3, 3, C.dark), rect(g, x + 1, 4, 1, 1, C.hi);
    else rect(g, x + (s === 'running' ? (tick % 6 < 3 ? 0 : 2) : 1), 4, 1, 1, C.dark);
  });
}

function reel(g, cx, cy, size, spin, tick) {
  rect(g, cx - size, cy - size, size * 2 + 1, size * 2 + 1, C.mid);
  rect(g, cx, cy, 1, 1, C.hi);
  const plus = !spin || tick % 2 === 0;
  const pts = plus ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 1], [-1, -1], [1, -1], [-1, 1]];
  pts.forEach(([a, b]) => rect(g, cx + a, cy + b, 1, 1, C.dark));
}

function drawCassette(g, s, tick) {
  sprite(g, CASSETTE, 0, 0);
  rect(g, 3, 3, 10, 3, C.hi); rect(g, 4, 4, 8, 1, C.dark);
  rect(g, 3, 7, 10, 5, C.dark);
  const spin = s === 'running';
  const big = s === 'ok' ? [1, 2] : [2, 2];
  reel(g, 5, 9, big[0], spin, tick); reel(g, 10, 9, big[1], spin, tick);
  if (s === 'error') for (let i = 0; i < 4; i++) rect(g, 7 + (i % 2) + (tick % 2 && i > 1 ? 1 : 0), 12 + i, 1, 1, stateColor(s, tick));
}

const DRAW = { terminal: drawTerminal, owl: drawOwl, cassette: drawCassette };
const cells = [];
const grid = $('mascots');
grid.append(document.createElement('span'));
STATES.forEach((s) => { const l = document.createElement('span'); l.className = 'lbl'; l.textContent = s; grid.append(l); });
KINDS.forEach(([kind, name]) => {
  const l = document.createElement('span'); l.className = 'row'; l.textContent = name; grid.append(l);
  STATES.forEach((s) => {
    const cv = document.createElement('canvas'); cv.width = 20; cv.height = 22; grid.append(cv);
    cells.push({ g: cv.getContext('2d'), kind, s });
  });
});

function drawMascots(tick) {
  cells.forEach(({ g, kind, s }) => {
    g.clearRect(0, 0, 20, 22); g.save(); g.translate(2, 5);
    DRAW[kind](g, s, s === 'idle' ? Math.floor(tick / 2) : tick);
    floaters(g, s, tick);
    g.restore();
  });
}

/* ───────── bucle ───────── */
let lastMascotTick = -1;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!reduced || phase) drawShip(dt);
  const tick = Math.floor(now / 140);
  if (tick !== lastMascotTick && !reduced) { lastMascotTick = tick; drawMascots(tick); }
  if ($('auto').checked && phaseT > DURATION[phase]) setPhase(NEXT[phase]);
  requestAnimationFrame(frame);
}
if (reduced) drawMascots(0);

/* ───────── arranque BIOS ───────── */
const BOOT = [
  'AGENT-TEAM BIOS v1.9  (C) 2026 WIWO SYSTEMS', '', 'CPU: AMBER-6502 @ 2.0 MHz ........ OK',
  'MEM: 640K ', 'VIDEO: CRT 80x24 PHOSPHOR ..... OK', 'SERVICIO: 127.0.0.1 ............. OK', '',
  'CARGANDO AGENTES: CLAUDE ▓▓▓▓▓▓▓▓▓▓', '                  CODEX  ▓▓▓▓▓▓▓▓▓▓', '                  CURSOR ▓▓▓▓▓▓▓▓▓▓', '', 'LISTO_',
];
let bootRun = 0;
function bootSeq() {
  const el = $('boot'), out = $('boot-text'), id = ++bootRun;
  el.classList.remove('off'); out.textContent = '';
  const done = () => { if (id === bootRun) el.classList.add('off'); };
  if (reduced) return done();
  let line = 0, ch = 0, memK = 0;
  const tickBoot = () => {
    if (id !== bootRun) return;
    if (line >= BOOT.length) return setTimeout(done, 450);
    const l = BOOT[line];
    if (l.startsWith('MEM')) {
      memK += 80; out.textContent = BOOT.slice(0, line).join('\n') + '\n' + `MEM: ${Math.min(memK, 640)}K` + (memK >= 640 ? ' ................ OK' : '');
      if (memK >= 640) { line++; }
      return setTimeout(tickBoot, 50);
    }
    ch += 3;
    out.textContent = BOOT.slice(0, line).join('\n') + (line ? '\n' : '') + l.slice(0, ch);
    if (ch >= l.length) { line++; ch = 0; return setTimeout(tickBoot, l.startsWith('CPU') || l === '' ? 40 : 90); }
    setTimeout(tickBoot, 14);
  };
  tickBoot();
}
const skip = () => { bootRun++; $('boot').classList.add('off'); };
addEventListener('keydown', skip, { once: false });
$('boot').addEventListener('click', skip);
$('replay').onclick = bootSeq;

/* ───────── micro-animaciones ───────── */
const LINES = ['> agent-team --status', '3 agentes en línea. 0 errores.', '> ship --confirm'];
let li = 0, ci = 0;
(function typing() {
  const el = $('typing');
  if (reduced) { el.textContent = LINES.join('\n'); return; }
  el.style.whiteSpace = 'pre-wrap';
  const full = LINES.slice(0, li).join('\n') + (li ? '\n' : '') + LINES[li].slice(0, ci);
  el.textContent = full;
  if (++ci > LINES[li].length) { ci = 0; if (++li >= LINES.length) { li = 0; return setTimeout(typing, 2200); } return setTimeout(typing, 500); }
  setTimeout(typing, 55);
})();

$('degauss').onclick = () => {
  const b = $('degauss-box'); b.classList.remove('degauss'); void b.offsetWidth; b.classList.add('degauss');
};
$('glitch').onclick = () => {
  const g = document.querySelector('.glitch'); g.classList.remove('on'); void g.offsetWidth; g.classList.add('on');
};
let pct = 0;
setInterval(() => {
  pct = (pct + 1) % 21;
  $('bar').textContent = `[${'▓'.repeat(pct)}${'░'.repeat(20 - pct)}] ${String(pct * 5).padStart(3, ' ')}%`;
}, 220);

/* ───────── controles globales ───────── */
$('accents').onchange = (e) => setAccents(e.target.checked);
$('roll').onchange = (e) => $('crt-roll').classList.toggle('off', !e.target.checked);
$('scan').onchange = (e) => $('crt-scan').classList.toggle('off', !e.target.checked);

setAccents(true);
setPhase('preparing');
bootSeq();
requestAnimationFrame(frame);

export { $, C, GLYPH, ROCKET, TERMINAL, OWL, CASSETTE, rect, sprite, text, reduced };
