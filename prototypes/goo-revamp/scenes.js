/* Escenas de mercurio de la piel Goo. Error: una esfera se oxida y estalla en perlas que ruedan por la piedra; reparar las atrae y las funde. Ship it: una gota se hincha, se estira, forma cuello y suelta un hilo de perlas que sube; luego llueve y vuelve a quedar en calma. */
import { calm, motion as M } from './motion.config.js';
import { drawMercury, fitCanvas, TONE } from './mercury.js';

const lerp = (a, b, u) => a + (b - a) * u;
const ease = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const rnd = (a, b) => a + Math.random() * (b - a);
const rgb = (c, a) => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;

/** Prepara el lienzo a su tamaño CSS y devuelve su contexto, escala y medidas. */
function surface(cv, dw, dh) {
  const w = cv.clientWidth || dw, h = cv.clientHeight || dh;
  if (cv.dataset.fit !== `${w}x${h}`) { cv.dataset.fit = `${w}x${h}`; cv.dataset.scale = fitCanvas(cv, w, h, 1.5); }
  return { ctx: cv.getContext('2d'), s: +cv.dataset.scale, w, h };
}

/** Piedra con borde pulido bajo el nivel `y`. */
function stoneFloor(ctx, w, h, y) {
  const g = ctx.createLinearGradient(0, y, 0, h);
  g.addColorStop(0, '#2b2b33'); g.addColorStop(0.35, '#1a1a20'); g.addColorStop(1, '#0a0a0e');
  ctx.fillStyle = g; ctx.fillRect(0, y, w, h - y);
  ctx.fillStyle = 'rgba(240,245,255,.16)'; ctx.fillRect(0, y, w, 1.4);
}

/** Atmósfera de fondo: viñeta oscura con un resplandor frío de lente arriba. */
function backdrop(ctx, w, h, tone, k = 0.12) {
  const g = ctx.createRadialGradient(w * 0.32, -h * 0.1, 10, w * 0.5, h * 0.5, w * 0.8);
  g.addColorStop(0, rgb(tone, k)); g.addColorStop(1, 'rgba(8,8,11,0)');
  ctx.fillStyle = '#0b0b0f'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}

/** Pinta los blobs en CSS px a través de la densidad `s`. */
function mercury(ctx, s, cv, blobs, o) {
  drawMercury(ctx, blobs.map((b) => ({ x: b.x * s, y: b.y * s, r: b.r * s })), { w: cv.width, h: cv.height, lens: [cv.width * 0.25, -cv.height * 0.25], ...o });
}

/** Bucle con rAF que solo corre mientras `on()` sea cierto y el lienzo sea visible. */
function loop(step) {
  let raf = 0, run = false;
  const frame = (now) => { if (!run) return; step(now / 1000); raf = requestAnimationFrame(frame); };
  return {
    start() { if (run) return; run = true; raf = requestAnimationFrame(frame); },
    stop() { run = false; cancelAnimationFrame(raf); },
  };
}

/**
 * Escena del error: núcleo de mercurio que se oxida y se dispersa.
 * @param {HTMLCanvasElement} cv Lienzo (≈368×286).
 * @returns {{setActive:(on:boolean)=>void, crash:()=>void, repair:()=>void}}
 */
export function createErrorScene(cv) {
  const G = 1500, R0 = 62;
  let mode = 'calm', ox = 0, core = { r: R0, x: 0, y: 0 }, pearls = [], t0 = 0, burst = 0, cx = 184, floorY = 240, W = 368, H = 286, s = 1;
  const settleY = (r) => floorY - r;
  const reset = () => { mode = 'calm'; ox = 0; pearls = []; core.r = R0; };

  /** Un paso de física de las perlas (dt en segundos). */
  const physics = (dt, pull) => {
    for (const p of pearls) {
      if (pull) { const dx = core.x - p.x, dy = core.y - p.y, d = Math.hypot(dx, dy) || 1; p.vx += (dx / d) * 2600 * dt; p.vy += (dy / d) * 2600 * dt - G * dt * 0.4; p.vx *= 0.94; p.vy *= 0.94; }
      else p.vy += G * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (!pull && p.y > settleY(p.r)) { p.y = settleY(p.r); p.vy *= -0.42; p.vx *= 0.93; if (Math.abs(p.vy) < 40) p.vy = 0; }
      if (p.x < p.r) { p.x = p.r; p.vx *= -0.6; } if (p.x > W - p.r) { p.x = W - p.r; p.vx *= -0.6; }
    }
  };
  const explode = () => {
    burst = performance.now() / 1000;
    pearls = Array.from({ length: 16 }, () => ({ x: core.x, y: core.y, vx: rnd(-330, 330), vy: rnd(-520, -150), r: rnd(5, 11) }));
    core.r = 38;
  };

  const draw = (t) => {
    const S = surface(cv, 368, 286); ({ w: W, h: H, s } = S); cx = W / 2; floorY = H - 46;
    if (!cv.clientWidth) return;
    const { ctx } = S;
    core.x = cx; core.y = settleY(core.r) + (mode === 'calm' ? Math.sin(t * 1.4) * 1.5 : 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(s, 0, 0, s, 0, 0);
    backdrop(ctx, W, H, mode === 'calm' ? TONE.idle : TONE.error, 0.16); stoneFloor(ctx, W, H, floorY);
    for (const b of [core, ...pearls]) { const hh = Math.max(0, 1 - (floorY - b.y - b.r) / 160); ctx.fillStyle = `rgba(0,0,0,${(0.5 * hh).toFixed(3)})`; ctx.beginPath(); ctx.ellipse(b.x, floorY + 6, b.r * (0.8 + 0.5 * hh), b.r * 0.16, 0, 0, 7); ctx.fill(); }
    const shake = mode === 'crash' && !pearls.length ? (1 - Math.exp(-(t - t0) * 2)) * 3 : 0;
    const body = { x: core.x + Math.sin(t * 60) * shake, y: core.y, r: core.r * (mode === 'calm' ? 1 + Math.sin(t * 2.1) * 0.015 : 1) };
    mercury(ctx, s, cv, [body, ...pearls], { ox, tone: mode === 'calm' ? TONE.idle : TONE.error, t });
    if (burst && t >= burst && t - burst < 0.6) { const u = (t - burst) / 0.6; ctx.strokeStyle = rgb(TONE.error, (1 - u) * 0.8); ctx.lineWidth = 3 * (1 - u); ctx.beginPath(); ctx.arc(core.x, core.y, core.r + u * 120, 0, 7); ctx.stroke(); }
  };

  let last = 0;
  const lp = loop((t) => {
    const dt = Math.min(0.08, last ? t - last : 0.016); last = t;
    if (mode === 'crash') {
      const u = (t - t0) / 1.0; ox = ease(u);
      if (u >= 1 && !pearls.length && core.r > 40) explode();
      if (pearls.length) physics(dt, false);
    } else if (mode === 'repair') {
      physics(dt, true);
      pearls = pearls.filter((p) => { const hit = Math.hypot(core.x - p.x, core.y - p.y) < core.r * 0.75; if (hit) core.r = Math.min(R0, Math.sqrt(core.r * core.r + p.r * p.r * 1.3)); return !hit; });
      if (!pearls.length) { ox = Math.max(0, ox - dt * 1.4); core.r = Math.min(R0, core.r + dt * 40); if (ox === 0 && core.r >= R0) mode = 'calm'; }
    }
    draw(t);
  });

  return {
    setActive(on) { if (on) lp.start(); else lp.stop(); if (on && calm()) requestAnimationFrame(() => draw(1)); },
    crash() {
      reset(); mode = 'crash'; last = 0; t0 = performance.now() / 1000;
      if (calm()) { core.r = 38; ox = 1; explode(); for (let i = 0; i < 240; i++) physics(1 / 60, false); mode = 'crash'; draw(2); }
    },
    repair() {
      if (mode === 'calm') return;
      mode = 'repair';
      if (calm()) { reset(); draw(1); }
    },
  };
}

/**
 * Escena de Ship it: gota que se hincha, se estira y suelta un hilo de perlas.
 * @param {HTMLCanvasElement} cv Lienzo (720×442).
 * @returns {{start:()=>void, stop:()=>void, time:()=>number}}
 */
export function createLaunchScene(cv) {
  const T = M.scene.t, DONE_FROZEN = T.done + 0.4;
  let t0 = 0, now = 0;
  const hash = (i) => { const n = Math.sin(i * 91.7) * 43758.5453; return n - Math.floor(n); };

  const draw = (t) => {
    const { ctx, s, w: W, h: H } = surface(cv, 720, 442);
    if (!cv.clientWidth) return;
    const cx = W / 2, PY = H - 90;
    const tone = t >= T.done ? TONE.ok : t >= T.fill && t < T.rise ? TONE.waiting : TONE.running;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(s, 0, 0, s, 0, 0);
    backdrop(ctx, W, H, tone, 0.2);
    /* pedestal */
    const pg = ctx.createLinearGradient(0, PY, 0, PY + 46); pg.addColorStop(0, '#34343d'); pg.addColorStop(1, '#101014');
    ctx.fillStyle = pg; ctx.beginPath(); ctx.roundRect(cx - 150, PY, 300, 46, [10, 10, 4, 4]); ctx.fill();
    ctx.fillStyle = 'rgba(240,245,255,.22)'; ctx.fillRect(cx - 146, PY, 292, 1.5);
    ctx.fillStyle = '#0a0a0e'; ctx.fillRect(0, PY + 46, W, H - PY - 46);
    ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.ellipse(cx, PY + 3, 130, 8, 0, 0, 7); ctx.fill();

    const bigR = 34 + 32 * ease(Math.min(t, T.fill) / T.fill);
    const rel = t >= T.neck ? ease(Math.min(1, (t - T.neck) / 1.2)) : 0;
    const baseR = t >= T.neck ? lerp(bigR, 40, rel) + Math.exp(-(t - T.neck) * 2.4) * Math.cos((t - T.neck) * 11) * 8 : bigR + (t > T.fill - 1 && t < T.fill ? Math.sin(t * 40) * 1.4 * (t - (T.fill - 1)) : 0);
    const mainY = PY - baseR * 0.86;
    const blobs = [{ x: cx, y: mainY, r: baseR }, { x: cx - baseR * 0.78, y: PY - baseR * 0.3, r: baseR * 0.46 }, { x: cx + baseR * 0.78, y: PY - baseR * 0.3, r: baseR * 0.46 }];
    const ballAt = (tt) => { const d = Math.max(0, tt - T.neck); return PY - bigR * 1.7 - 230 - 0.5 * 360 * d * d - 40 * d; };

    if (t >= T.fill && t < T.neck) {
      const e = ease((t - T.fill) / (T.neck - T.fill)), yb = PY - bigR * 1.7 - e * 230, ballR = bigR * (0.85 - 0.22 * e);
      for (let i = 1; i <= 7; i++) { const u = i / 8; blobs.push({ x: cx + Math.sin(t * 7 + i) * e * 1.5, y: lerp(mainY, yb, u), r: bigR * (0.9 - 0.64 * e * Math.sin(Math.PI * u)) }); }
      blobs.push({ x: cx, y: yb, r: ballR });
    } else if (t >= T.neck) {
      const by = ballAt(t);
      if (by > -60) blobs.push({ x: cx, y: by, r: bigR * 0.62 });
      for (let k = 0; k < 12; k++) {
        const ts = T.neck + k * 0.09, age = t - ts;
        if (age < 0 || age > 1.5) continue;
        const y = ballAt(ts) - age * 30; if (y < -30) continue;
        blobs.push({ x: cx + Math.sin(k * 1.7 + t * 3) * 7, y, r: 9 * (1 - age / 1.5) + 1.5 });
      }
    }
    const rings = [];
    if (t >= T.rain) for (let i = 0; i < 14; i++) {
      const ts = T.rain + i * 0.11, dt = t - ts; if (dt < 0) continue;
      const x = cx + (hash(i) - 0.5) * 220, r = 6 + hash(i + 40) * 6, tHit = Math.sqrt((2 * (PY - r + 24)) / 640);
      if (dt < tHit) blobs.push({ x, y: -24 + 0.5 * 640 * dt * dt, r });
      else if (dt < tHit + 1) rings.push({ x, u: dt - tHit });
    }
    mercury(ctx, s, cv, blobs, { tone, t, lens: [cv.width * 0.22, -cv.height * 0.2] });
    for (const g of rings) { ctx.strokeStyle = rgb(tone, (1 - g.u) * 0.6); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.ellipse(g.x, PY + 2, 6 + g.u * 54, 1.5 + g.u * 9, 0, 0, 7); ctx.stroke(); }
    if (t >= T.rise - 0.2 && t < T.rain + 0.6) {
      const u = Math.sin(Math.PI * Math.min(1, (t - (T.rise - 0.2)) / 1.4)), fg = ctx.createLinearGradient(cx - 260, 0, cx + 260, 0);
      fg.addColorStop(0, 'rgba(90,221,235,0)'); fg.addColorStop(0.5, `rgba(220,250,255,${(0.85 * u).toFixed(3)})`); fg.addColorStop(1, 'rgba(90,221,235,0)');
      ctx.fillStyle = fg; ctx.fillRect(cx - 260, 26, 520, 3); ctx.strokeStyle = `rgba(200,245,255,${(0.6 * u).toFixed(3)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, 28, 10 + u * 26, 0, 7); ctx.stroke();
    }
    if (t >= T.done) { const u = ((t - T.done) % 1.6) / 1.6; ctx.strokeStyle = rgb(TONE.ok, (1 - u) * 0.5); ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(cx, PY + 2, baseR + u * 90, 6 + u * 16, 0, 0, 7); ctx.stroke(); }
  };

  const lp = loop(() => { now = performance.now() / 1000; draw(calm() ? DONE_FROZEN : now - t0); });
  return {
    start() { t0 = performance.now() / 1000; now = t0; lp.start(); },
    stop() { lp.stop(); },
    time: () => (calm() ? DONE_FROZEN : performance.now() / 1000 - t0),
  };
}
