/* Controlador de mascotas CRT: pose por estado, respiración, parpadeo, mirada al cursor, hover, clic y cambio de canal.
 * Pinta en capas lógicas (cuerpo → composición → pantalla) y todo tiempo/curva sale de motion.config.js. */
import { animate } from 'anime';
import { anim, beep } from './sprites.js';
import { calm, k, motion as T } from './motion.config.js';
import { ART, brush, HEART, BANG, hash, wave } from './mascot-art.js';

const M = T.mascot;
const GRID = { w: 24, h: 26 };
const SIZES = { sm: { s: 1, zoom: 2 }, lg: { s: 2, zoom: 4 } };
const LID = { running: 0.34, waiting: 0, idle: 0.72, error: 0 };
const TILT = { terminal: 2.2, owl: 3, cassette: 2.4 };
const BOOP_SOUND = { running: [660, 880], waiting: [520, 780, 1040], idle: [440, 660], error: [180, 120] };

const ptr = { x: 0, y: 0, on: false };
addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = true; }, { passive: true });

const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a = -1, b = 1) => Math.max(a, Math.min(b, v));
const backOut = (u) => { const c1 = M.flip.overshoot, c3 = c1 + 1; return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2; };

/**
 * Crea una mascota sobre un canvas.
 * @param {HTMLCanvasElement} cv Canvas destino (se redimensiona al tamaño lógico × zoom).
 * @param {{size?: 'sm'|'lg', kind?: string, state?: string, at?: number|null}} o `at` congela el tiempo (galería y capturas).
 * @returns {{setState: Function, setKind: Function, boop: Function, get: Function}}
 */
export function createMascot(cv, { size = 'sm', kind = 'terminal', state = 'idle', at = null } = {}) {
  const { s, zoom } = SIZES[size];
  const gw = GRID.w * s, gh = GRID.h * s;
  cv.width = gw * zoom; cv.height = gh * zoom;
  const layer = () => { const c = document.createElement('canvas'); c.width = gw; c.height = gh; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; return [c, g]; };
  const [body, bg] = layer(), [lo, lg] = layer(), [prev, pg] = layer();
  const Zb = brush(bg, s), Zl = brush(lg, s);
  const m = { kind, state, fromKind: kind, fromState: state, flip: 1, sq: 0, hy: 0, hover: 0, gx: 0, gy: 0, blinkAt: 0, blinkUntil: 0, glanceAt: 0, glanceUntil: 0, boopAt: -99, parts: [], tw: null };
  const still = () => at != null || calm();

  function setState(st, kd = m.kind) {
    if (st === m.state && kd === m.kind) return;
    const shown = m.flip >= M.flip.split ? [m.state, m.kind] : [m.fromState, m.fromKind];
    [m.fromState, m.fromKind] = shown;
    m.state = st; m.kind = kd;
    m.tw?.cancel();
    if (still()) { m.flip = 1; return; }
    m.flip = 0;
    m.tw = animate(m, { flip: 1, duration: M.flip.ms * k(), ease: 'linear' });
  }

  function spawn() {
    const t0 = performance.now() / 1000, B = M.boop;
    const add = (p) => m.parts.push({ born: t0, life: B.life, ...p });
    if (m.state === 'error') for (let i = 0; i < B.sparks; i++) { const a = (i / B.sparks) * Math.PI * 2; add({ type: 'spark', x: 12, y: 12, vx: Math.cos(a) * 9, vy: Math.sin(a) * 9 - 2, g: 12 }); }
    else if (m.state === 'idle') add({ type: 'bang', x: 11.5, y: 2, vx: 0, vy: -2, g: 0 });
    else for (let i = 0; i < B.hearts; i++) add({ type: 'heart', x: 9 + i * 3, y: 6, vx: (i - 1) * 3, vy: -7 - i, g: 4 });
  }

  function boop() {
    m.boopAt = performance.now() / 1000;
    beep(BOOP_SOUND[m.state] ?? BOOP_SOUND.idle);
    if (still()) return;
    spawn();
    animate(m, { sq: M.boop.sq, ease: 'outQuad' });
    animate(m, { hy: M.boop.hy, ease: 'outQuad' });
  }

  const hover = (v) => { if (!still()) animate(m, { hover: v, duration: M.hover.ms * k(), ease: M.hover.ease }); else m.hover = v; };
  const host = cv.closest('button') ?? cv;
  host.addEventListener('pointerenter', () => hover(1));
  host.addEventListener('pointerleave', () => hover(0));
  host.addEventListener('focus', () => hover(1));
  host.addEventListener('blur', () => hover(0));
  host.addEventListener('click', boop);

  /** Calcula la pose (parámetros que consumen los dibujantes). */
  function pose(st, t, now, quiet) {
    if (!quiet && now >= m.blinkAt) { m.blinkUntil = now + M.blink.ms / 1000; m.blinkAt = now + rand(M.blink.min, M.blink.max) / 1000; }
    if (!quiet && now >= m.glanceAt) { m.glanceUntil = now + M.glance.ms / 1000; m.glanceAt = now + rand(M.glance.min, M.glance.max) / 1000; }
    const blink = !quiet && now < m.blinkUntil && st !== 'error';
    const gl = !quiet && now < m.glanceUntil ? Math.sin(((m.glanceUntil - now) / (M.glance.ms / 1000)) * Math.PI * 2) : 0;
    let lid = LID[st] * (1 - m.hover) + 0.08 * m.hover;
    if (st === 'idle' && gl) lid = Math.min(lid, 0.25);
    if (blink) lid = 1;
    const per = M.breath[st], bob = (0.5 + 0.5 * Math.sin((t / per) * Math.PI * 2)) * (st === 'error' ? 0.5 : 1);
    const happy = Math.max(0, 1 - (now - m.boopAt) / M.boop.happy);
    let gx = m.gx, gy = m.gy;
    if (st === 'idle') { gx = gx * 0.5 + gl * 0.9; gy *= 0.5; }
    return { st, t, n: Math.floor(t * 12), s, lid, gx, gy, up: m.hover, happy: quiet ? 0 : happy, by: Math.round(bob * s) / s, lift: m.hy, shakeX: st === 'error' ? (hash(Math.floor(t * 12)) - 0.5) * 1.2 : 0 };
  }

  function followCursor(still_) {
    if (still_ || !ptr.on) { m.gx = m.gy = 0; return; }
    const r = cv.getBoundingClientRect();
    const dx = clamp((ptr.x - (r.left + r.width / 2)) / M.gaze.reach), dy = clamp((ptr.y - (r.top + r.height / 2)) / M.gaze.reach);
    m.gx += (dx - m.gx) * M.gaze.follow; m.gy += (dy - m.gy) * M.gaze.follow;
  }

  /** Aplica deformación (cambio de canal, squash del clic, inclinación, glitch) volcando el cuerpo fila a fila. */
  function blit(P, kd) {
    const f = m.flip, F = M.flip;
    let syF = 1, sxF = 1, flash = 0;
    if (f < 1) {
      if (f < F.split) { const u = f / F.split; syF = 1 - 0.96 * u * u; sxF = 1 + F.stretch * u; flash = u; }
      else { const u = (f - F.split) / (1 - F.split); syF = 0.04 + 0.96 * backOut(u); sxF = 1 + F.stretch * (1 - u); flash = 1 - u; }
    }
    const sc = syF * (1 - m.sq), sxT = sxF * (1 + m.sq * 0.55);
    const cy = 15 * s, fl = 23 * s, w = Math.round(gw * sxT), x0 = Math.round((gw - w) / 2);
    const tilt = P.st === 'waiting' ? TILT[kd] + wave(P.t, 0.6) * 0.5 : P.st === 'running' ? wave(P.t, 4) * 0.35 : P.st === 'error' ? P.shakeX * 1.5 : 0;
    const bands = P.st === 'error' && !still() ? [0, 1].map((i) => ({ a: hash(P.n * 3.1 + i) * gh, h: (1 + hash(P.n + i) * 3) * s, dx: (hash(P.n * 1.7 + i) - 0.5) * 6 * s })) : [];
    for (let j = 0; j < gh; j++) {
      const yF = cy + (j - cy) * syF, yB = fl + (yF - fl) * (1 - m.sq);
      const dy = Math.round(yB - m.hy * s), h = Math.max(1, Math.ceil(sc));
      let dx = Math.round(tilt * s * Math.max(0, fl - j) / (16 * s) + P.shakeX * s);
      for (const b of bands) if (j >= b.a && j < b.a + b.h) dx += Math.round(b.dx);
      lg.drawImage(body, 0, j, gw, 1, x0 + dx, dy, w, h);
    }
    return flash;
  }

  function render(g, now) {
    const quiet = still(), t = at ?? (quiet ? 0 : now);
    followCursor(quiet);
    const f = m.flip, shownOld = f < M.flip.split && f < 1;
    const st = shownOld ? m.fromState : m.state, kd = shownOld ? m.fromKind : m.kind;
    const P = pose(st, t, now, quiet), art = ART[kd];
    bg.clearRect(0, 0, gw, gh); Zb.ox = 0; Zb.oy = 0; Zb.alpha(1); art.body(Zb, P);
    lg.clearRect(0, 0, gw, gh);
    if (!quiet) { lg.globalAlpha = M.trail; lg.drawImage(prev, 0, 0); lg.globalAlpha = 1; }
    Zl.ox = 0; Zl.oy = 0; art.ground(Zl, P);
    const flash = blit(P, kd);
    Zl.oy = 0; art.top(Zl, P);
    drawParts(now);
    Zl.alpha(1);
    pg.clearRect(0, 0, gw, gh); pg.drawImage(lo, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(lo, 0, 0, cv.width, cv.height);
    finish(g, now, flash, quiet);
  }

  function drawParts(now) {
    m.parts = m.parts.filter((p) => now - p.born < p.life);
    for (const p of m.parts) {
      const a = now - p.born, x = p.x + p.vx * a, y = p.y + p.vy * a + 0.5 * p.g * a * a;
      Zl.alpha(1 - a / p.life);
      if (p.type === 'heart') Zl.bm(HEART, x, y, '#ff5a3c');
      else if (p.type === 'bang') Zl.bm(BANG, x, y, '#ffcc66');
      else Zl.r(x, y, 1, 1, a < p.life / 2 ? '#ffcc66' : '#ff5a3c');
    }
  }

  /** Scanlines de fósforo, barrido de refresco y destello del cambio de canal. */
  function finish(g, now, flash, quiet) {
    const W = cv.width, H = cv.height;
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = size === 'lg' ? M.scan.lg : M.scan.sm; g.fillStyle = '#000';
    for (let y = zoom - 1; y < H; y += zoom) g.fillRect(0, y, W, 1);
    g.globalCompositeOperation = 'source-atop';
    if (!quiet) {
      g.globalAlpha = 1; g.fillStyle = `rgba(255,236,170,${M.scan.sweep})`;
      g.fillRect(0, (((now * 0.22) % 1.5) - 0.25) * H, W, zoom * 3 * s);
    }
    if (flash > 0) { g.fillStyle = `rgba(255,240,190,${flash * 0.6})`; g.fillRect(0, 0, W, H); }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  }

  anim(cv, (g, _n, now) => render(g, now), M.fps[size]);
  const redraw = () => { const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); render(g, performance.now() / 1000); };
  /** Congela el cambio de canal `from → to` en el progreso `f` (0..1): secuencia estática de la galería. */
  const scrub = (from, to, f) => { m.tw?.cancel(); m.fromState = from; m.fromKind = m.kind; m.state = to; m.flip = f; redraw(); };
  return { setState, setKind: (kd) => setState(m.state, kd), boop, redraw, scrub, get: () => ({ state: m.state, kind: m.kind }) };
}
