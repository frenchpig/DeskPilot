/* Mascotas de la piel Goo: Gota, Perilla y Mojón de mercurio (metaballs en shader) con cara de tinta encima. Cada una es un pequeño sistema vivo: muelles de squash & stretch, piezas con retraso (follow-through), anticipación al saltar, parpadeo, respiración, mirada que sigue el cursor y reacción a hover/clic. Los 4 estados difieren en pose, expresión y movimiento: trabajando (concentrada, chispas), permiso (alerta, brazos y «!»), vacía (dormita y despierta al tocarla) y error (oxidada, derrumbada). La versión grande añade iris, mejillas, destellos y perlas amigas. */
import { calm, motion as M } from './motion.config.js';
import { drawMercury, fitCanvas, TONE } from './mercury.js';

export const KINDS = ['gota', 'perilla', 'mojon'];

const FLOOR = 0.9, K = 0.84, INK = '#05070b';
const FACE_PIECE = { gota: 0, perilla: 0, mojon: 3 }, FACE_GAP = { gota: 0.4, perilla: 0.41, mojon: 0.52 };
const rgb = (c, a = 1) => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;
const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Muelle amortiguado semi-implícito: s={x,v} hacia tg con frecuencia w y amortiguamiento z. */
const spr = (s, tg, dt, { w, z }) => { s.v += (w * w * (tg - s.x) - 2 * z * w * s.v) * dt; s.x += s.v * dt; };
const mk = (x) => ({ x, v: 0 });

/** Piezas base [x, y, r, retraso?] de cada mascota en coordenadas unitarias. */
const SHAPES = {
  gota: (t, mood, st) => {
    const tip = { running: [Math.sin(t * 5) * 0.012, 0], waiting: [Math.sin(t * 2.2) * 0.045, -0.01], idle: st.asleep ? [0.04, 0.045] : [0, 0], error: [-0.09, 0.11] }[mood];
    const out = [[0.5, 0.63, 0.27], [0.5, 0.45, 0.19], [0.5 + tip[0], 0.31 + tip[1], mood === 'error' ? 0.09 : 0.105]];
    if (mood === 'running') out.push([0.5 + Math.sin(t * 3) * 0.035, 0.18 + Math.sin(t * 6) * 0.014, 0.034]);
    return out;
  },
  perilla: (t, mood, st) => {
    const n = 12, out = [[0.5, 0.6, 0.26]], rad = { running: 0.29 + Math.sin(t * 6) * 0.012, waiting: 0.285, idle: st.asleep ? 0.245 : 0.27, error: 0.31 }[mood], fall = st.eb;
    for (let i = 0; i < n; i++) {
      const a = st.spin + (i / n) * Math.PI * 2;
      let x = 0.5 + Math.cos(a) * rad, y = 0.6 + Math.sin(a) * rad + (mood === 'idle' && st.asleep ? 0.03 : 0);
      if (mood === 'waiting' && (i === 10 || i === 7)) { x += (i === 10 ? 1 : -1) * 0.07; y += -0.08 + Math.sin(t * 7 + i) * 0.03; }
      if (fall > 0.001) { const fx = 0.5 + Math.cos(a) * 0.37, fy = i % 3 === 0 ? FLOOR - 0.06 : y + 0.045; x += (fx - x) * fall; y += (fy - y) * fall; }
      out.push([x, y, 0.06, false]);
    }
    return out;
  },
  mojon: (t, mood, st) => {
    const tw = mood === 'running' ? 0.018 : 0, tip = { running: [0, 0], waiting: [st.gx.x * 0.06 + Math.sin(t * 2) * 0.03, -0.02], idle: st.asleep ? [0.05, 0.04] : [0, 0], error: [0.15, 0.2] }[mood];
    const w = (y) => Math.sin(t * 3.5 + y * 9) * tw;
    return [[0.35, 0.77, 0.15], [0.65, 0.77, 0.15], [0.5, 0.73, 0.17], [0.51 + w(0.53), 0.53, 0.145], [0.49 + w(0.35) + tip[0] * 0.5, 0.4 + tip[1] * 0.5, 0.1], [0.49 + w(0.28) + tip[0], 0.29 + tip[1], 0.07]];
  },
};

/** Postura objetivo de ojos, boca y cuerpo según el estado y si la mascota está despierta. */
function targets(st, mood) {
  const P = M.mascot.pose[mood], idle = mood === 'idle';
  return { sy: P.sy + (idle && !st.asleep ? 0.1 : 0), sx: P.sx, open: idle && st.asleep ? 0.04 : P.open, smile: idle && st.asleep ? 0.45 : P.smile, mouth: P.mouth, brow: P.brow, lean: P.lean };
}

/** Estado vivo de una mascota: muelles, salto, partículas, parpadeo y mirada. */
function makeState(mood, kind) {
  const st = { mood, kind, last: 0, px: [], jump: { y: 0, v: 0 }, pend: 0, pow: 0, awake: 0, asleep: mood === 'idle', blink: -1, blinkAt: 2, part: [], zs: [], rings: [], ev: 1, shiver: 0, tone: [...TONE[mood]], ox: M.mascot.pose[mood].ox, eb: 0, errT: 0, mark: 0, spin: 0.3, spinV: 0, gx: mk(0), gy: mk(0), gt: [0, 0], wander: { x: 0, y: 0, at: 0 }, rect: null, rectAge: 99, fp: { x: 0.5, y: 0.6, r: 0.25 }, tip: { x: 0.5, y: 0.3 }, hover: false };
  const T = targets(st, mood);
  st.spr = { sy: mk(T.sy), sx: mk(T.sx), open: mk(T.open), smile: mk(T.smile), mouth: mk(T.mouth), brow: mk(T.brow), lean: mk(T.lean) };
  return st;
}

/** Salto con anticipación: se agacha, estira y despega; al aterrizar aplasta (squash & stretch). */
function hop(st, power) {
  if (st.jump.y > 0.01 || st.pend > 0) return;
  st.pend = M.mascot.hop.wait; st.pow = power;
  st.spr.sy.v -= M.mascot.hop.squash; st.spr.sx.v += M.mascot.hop.squash * 0.6;
}

/** Suelta `n` perlas de mercurio hacia arriba desde el cuerpo. */
function burst(st, n) {
  for (let i = 0; i < n; i++) st.part.push({ x: st.fp.x + rnd(-0.1, 0.1), y: st.fp.y - st.fp.r * 0.6, vx: rnd(-0.5, 0.5), vy: rnd(-1.1, -0.6), r: rnd(0.022, 0.034), g: 2.2, life: 0.9 });
}

/** Cambio de estado: salto, perlas en el tono nuevo y gesto propio de cada estado. */
function onMood(st, to) {
  st.mood = to; st.zs = []; burst(st, 7); hop(st, to === 'waiting' ? M.mascot.hop.alert : M.mascot.hop.mood);
  if (to === 'error') { st.shiver = 1; st.errT = 0; }
  if (to === 'idle') { st.spr.sy.v -= 3; st.asleep = true; st.awake = 0; }
  if (to === 'waiting') st.spr.sy.v += 4;
}

/** Reacción a hover o clic: despierta la mascota y la hace saltar. */
function react(st, power, awake, n = 0) {
  if (st.mood === 'error') { st.shiver = 0.6; return; }
  st.awake = awake; st.asleep = false; hop(st, power); if (n) burst(st, n);
}

/** Avanza la simulación `dt` segundos: muelles, salto, parpadeo, mirada y partículas. */
function step(st, mood, t, dt, ptr) {
  const T = targets(st, mood), P = M.mascot.pose[mood], S = M.mascot.spring;
  if (mood === 'idle') { st.awake = Math.max(0, st.awake - dt); st.asleep = st.awake <= 0 && !st.hover; }
  const [bf, ba] = P.breath, breath = Math.sin(t * bf) * ba * (st.asleep ? 0.6 : 1);
  const sp = st.spr;
  spr(sp.sy, T.sy + breath, dt, S.body); spr(sp.sx, T.sx - breath * 0.6, dt, S.body);
  for (const k of ['open', 'smile', 'mouth', 'brow', 'lean']) spr(sp[k], T[k], dt, S.soft);
  st.tone.forEach((v, i) => { st.tone[i] += (TONE[mood][i] - v) * Math.min(1, dt * 6); });
  st.ox += (P.ox - st.ox) * Math.min(1, dt * (P.ox > st.ox ? 5 : 2.5));
  st.eb += ((mood === 'error' ? 1 : 0) - st.eb) * Math.min(1, dt * 4);
  st.mark += ((mood === 'waiting' ? 1 : 0) - st.mark) * Math.min(1, dt * 8);
  st.errT = mood === 'error' ? st.errT + dt : 0; st.shiver = Math.max(0, st.shiver - dt * 1.4);
  st.spinV += ({ running: 2.2, waiting: 0, idle: st.asleep ? 0.25 : 0.7, error: 0 }[mood] - st.spinV) * Math.min(1, dt * 3); st.spin += st.spinV * dt;
  /* mirada: cursor o vagabundeo cuando nadie mueve el ratón */
  const idleMs = performance.now() - ptr.moved;
  if (idleMs > M.mascot.wander.idleMs && t > st.wander.at) { st.wander = { x: rnd(-0.6, 0.6), y: rnd(-0.3, 0.3), at: t + rnd(M.mascot.wander.min, M.mascot.wander.max) }; }
  const tgt = idleMs > M.mascot.wander.idleMs ? [st.wander.x, st.wander.y] : st.gt;
  spr(st.gx, st.asleep ? 0 : tgt[0], dt, S.gaze); spr(st.gy, st.asleep ? 0 : tgt[1], dt, S.gaze);
  /* parpadeo */
  if (st.blink < 0 && t > st.blinkAt) st.blink = 0;
  if (st.blink >= 0) { st.blink += dt; if (st.blink > M.mascot.blink.ms / 1000) { st.blink = -1; st.blinkAt = t + rnd(M.mascot.blink.min, M.mascot.blink.max); } }
  /* salto */
  if (st.pend > 0) { st.pend -= dt; if (st.pend <= 0) { st.jump.v = st.pow; sp.sy.v += M.mascot.hop.stretch; sp.sx.v -= M.mascot.hop.stretch * 0.6; } }
  if (st.jump.y > 0 || st.jump.v > 0) {
    st.jump.v -= M.mascot.hop.g * dt; st.jump.y += st.jump.v * dt;
    if (st.jump.y <= 0) { const v = Math.abs(st.jump.v); st.jump.y = 0; st.jump.v = 0; sp.sy.v -= v * 2.4; sp.sx.v += v * 1.6; st.rings.push({ t0: t, a: Math.min(1, v / 1.4) }); }
  }
  /* eventos periódicos por estado */
  st.ev -= dt;
  if (st.ev <= 0) {
    if (mood === 'running') { st.part.push({ x: st.tip.x, y: st.tip.y, vx: rnd(-0.28, 0.28), vy: rnd(-0.75, -0.45), r: 0.03, g: 1.7, life: 1.1 }); st.ev = rnd(0.7, 1.3); }
    else if (mood === 'idle' && st.asleep) { st.zs.push({ x: st.fp.x + st.fp.r * 0.6, y: st.fp.y - st.fp.r * 0.9, life: 2.6, max: 2.6 }); st.ev = 2.2; }
    else st.ev = 1;
  }
  st.rings = st.rings.filter((r) => t - r.t0 < 0.9);
  for (let i = st.part.length - 1; i >= 0; i--) { const p = st.part[i]; p.life -= dt; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; if (p.life <= 0) st.part.splice(i, 1); }
  for (let i = st.zs.length - 1; i >= 0; i--) { const z = st.zs[i]; z.life -= dt; z.x += 0.03 * dt; z.y -= 0.075 * dt; if (z.life <= 0) st.zs.splice(i, 1); }
}

/** Piezas ya deformadas (squash, inclinación, retraso) más perlas extra: órbita, «!», amigas, perlas de error y partículas. */
function pieces(st, kind, mood, t, dt, snap, big) {
  const sp = st.spr, P = M.mascot.pose[mood], rr = Math.sqrt((sp.sx.x + sp.sy.x) / 2), sh = sp.lean.x + st.gx.x * 0.22, L = M.mascot.spring.lag;
  const shv = st.shiver > 0 ? Math.sin(t * 55) * 0.012 * st.shiver : 0, out = [];
  SHAPES[kind](t, mood, st).forEach(([x, y, r, lag = true], i) => {
    const X = 0.5 + (x - 0.5) * sp.sx.x + sh * (FLOOR - y) * 0.35 + shv, Y = FLOOR + (y - FLOOR) * sp.sy.x - st.jump.y;
    const p = st.px[i] || (st.px[i] = { x: X, y: Y, vx: 0, vy: 0 });
    if (!lag || snap) { p.x = X; p.y = Y; p.vx = p.vy = 0; } else {
      const w = Math.max(9, L.w + 1 - i * 2.5);
      p.vx += (w * w * (X - p.x) - 2 * L.z * w * p.vx) * dt; p.vy += (w * w * (Y - p.y) - 2 * L.z * w * p.vy) * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    }
    out.push({ x: 0.5 + (p.x - 0.5) * K, y: FLOOR + (p.y - FLOOR) * K, r: r * rr * K * (1 + Math.sin(t * 4.1 + i * 1.7) * P.wob) });
  });
  const fp = out[FACE_PIECE[kind]]; st.fp = fp; const top = out[kind === 'gota' ? 2 : kind === 'mojon' ? 5 : 0];
  st.tip = { x: top.x, y: top.y - (kind === 'perilla' ? top.r * 1.1 : top.r * 0.5) };
  if (mood === 'running') for (let i = 0; i < 3; i++) { const a = t * 1.7 + (i * Math.PI * 2) / 3; out.push({ x: 0.5 + Math.cos(a) * 0.43, y: 0.5 + Math.sin(a) * 0.1 - Math.abs(Math.sin(a)) * 0.04 - st.jump.y * K, r: 0.04 }); }
  if (st.mark > 0.03) { const m = st.mark, by = Math.sin(t * 5) * 0.012; for (const [y, r] of [[0.08, 0.03], [0.115, 0.028], [0.15, 0.026], [0.185, 0.024], [0.265, 0.03]]) out.push({ x: 0.84, y: y + by, r: r * m }); }
  if (big && (mood === 'idle' || mood === 'waiting')) for (const [i, x] of [[0, 0.13], [1, 0.9]]) out.push({ x, y: 0.62 + Math.sin(t * 1.6 + i * 2.4) * 0.03, r: 0.032 });
  if (mood === 'error') for (const [i, [dx, r]] of (big ? [[-0.36, 0.045], [0.4, 0.035], [-0.14, 0.03], [0.3, 0.025], [-0.26, 0.022], [0.12, 0.028]] : [[-0.36, 0.045], [0.4, 0.035], [-0.14, 0.03], [0.3, 0.025]]).entries()) {
    const tt = st.errT - i * 0.08; if (tt < 0) continue;
    out.push({ x: 0.5 + dx * (1 - Math.exp(-tt * 6)), y: FLOOR - r - Math.abs(Math.sin(tt * 9)) * Math.exp(-tt * 3.2) * 0.3 * (kind === 'perilla' && i < 2 ? 0 : 1), r });
  }
  for (const p of st.part) out.push({ x: p.x, y: p.y, r: p.r * Math.min(1, p.life / 0.3) });
  return out;
}

/** Cara de tinta: ojos con brillo y borde de luz, cejas, boca, mejillas e iris en la versión grande, y una lágrima en error. */
function face(ctx, st, kind, mood, t, S, big) {
  const fp = st.fp, sp = st.spr, tone = st.tone, r = fp.r * S, e = Math.min(S * 0.036, r * 0.21);
  const cx = (fp.x + st.gx.x * fp.r * 0.16) * S, cy = (fp.y - fp.r * 0.06 + st.gy.x * fp.r * 0.09) * S, gap = r * FACE_GAP[kind];
  const bl = st.blink >= 0 ? 1 - Math.sin((st.blink / (M.mascot.blink.ms / 1000)) * Math.PI) : 1, open = sp.open.x * bl;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const lw = Math.max(1.5, S * 0.016);
  /* Trazo de tinta con halo claro para que se lea sobre el reflejo oscuro del mercurio. */
  const line = (wd) => { ctx.strokeStyle = 'rgba(232,244,255,.6)'; ctx.lineWidth = wd + Math.max(2, S * 0.014); ctx.stroke(); ctx.strokeStyle = INK; ctx.lineWidth = wd; ctx.stroke(); };
  const eye = (x, y) => {
    if (mood === 'error') {
      ctx.beginPath(); ctx.moveTo(x - e * 0.8, y - e * 0.8); ctx.lineTo(x + e * 0.8, y + e * 0.8); ctx.moveTo(x + e * 0.8, y - e * 0.8); ctx.lineTo(x - e * 0.8, y + e * 0.8); line(Math.max(1.6, S * 0.02)); return;
    }
    if (open < 0.2) { ctx.beginPath(); ctx.arc(x, y - e * 0.3, e * 0.9, 0.15 * Math.PI, 0.85 * Math.PI); line(lw); return; }
    const w = e * (mood === 'waiting' ? 1.5 : 1.3), h = e * 1.55 * Math.min(open, 1.25), px = x + st.gx.x * w * 0.38, py = y + st.gy.x * h * 0.3 + h * 0.08;
    ctx.fillStyle = 'rgba(236,246,255,.96)'; ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = rgb(tone, 0.55); ctx.lineWidth = Math.max(1, S * 0.006); ctx.beginPath(); ctx.ellipse(x, y, w, h, 0, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
    const pw = w * (mood === 'waiting' ? 0.5 : 0.62), ph = Math.min(h * 0.82, pw * 1.35);
    if (big) { ctx.fillStyle = rgb(tone, 0.75); ctx.beginPath(); ctx.ellipse(px, py, pw, ph, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(px, py, big ? pw * 0.62 : pw, big ? ph * 0.7 : ph, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(px - pw * 0.3, py - ph * 0.35, Math.max(1, pw * 0.28), 0, 7); ctx.fill();
  };
  const eyeY = cy;
  for (const s of [-1, 1]) {
    const x = cx + s * gap;
    eye(x, eyeY);
    const b = sp.brow.x;
    if (Math.abs(b) > 0.08 && open >= 0.2) {
      ctx.beginPath(); ctx.moveTo(x + s * e * 1.5, eyeY - e * (2.3 + 0.5 * b)); ctx.lineTo(x - s * e * 1.4, eyeY - e * (2.3 - 0.9 * b)); line(lw * 1.1);
    }
    if (big && mood !== 'error') { ctx.fillStyle = rgb(tone, 0.16); ctx.beginPath(); ctx.ellipse(x + s * e * 0.7, eyeY + e * 2.1, e * 1.2, e * 0.65, 0, 0, 7); ctx.fill(); }
  }
  const my = cy + r * 0.34, mw = e * (mood === 'running' ? 0.8 + 0.12 * Math.sin(t * 9) : 1.1), m = sp.mouth.x, sm = sp.smile.x;
  ctx.beginPath();
  if (m > 0.12) {
    const mh = e * (0.7 + 0.6 * m + (mood === 'waiting' ? 0.14 * Math.sin(t * 6) : 0));
    ctx.ellipse(cx, my, e * 0.62, mh, 0, 0, 7); ctx.fillStyle = INK; ctx.fill(); ctx.strokeStyle = 'rgba(232,244,255,.6)'; ctx.lineWidth = Math.max(1.5, S * 0.008); ctx.stroke();
    ctx.fillStyle = rgb(tone, 0.6); ctx.beginPath(); ctx.ellipse(cx, my + mh * 0.38, e * 0.4, mh * 0.42, 0, 0, 7); ctx.fill();
  } else {
    const wob = mood === 'error' ? Math.sin(t * 14) * e * 0.12 : 0;
    ctx.moveTo(cx - mw, my + wob); ctx.quadraticCurveTo(cx, my + sm * e * 1.7, cx + mw, my - wob); line(lw);
  }
  if (mood === 'error') {
    const p = (t * 0.6) % 1, x = cx + gap + e * 0.6;
    ctx.fillStyle = rgb(TONE.idle, 0.7 * (1 - p)); ctx.beginPath(); ctx.ellipse(x, eyeY + e * 1.2 + p * r * 0.6, e * 0.28, e * 0.42, 0, 0, 7); ctx.fill();
  }
}

/** Marca de la perilla: una muesca de tinta que apunta donde mira, con un punto de luz de lente en el borde. */
function notch(ctx, st, mood, t, S) {
  const fp = st.fp, tone = st.tone, aim = Math.atan2(st.gy.x, st.gx.x + 1e-4);
  const a = mood === 'running' ? -1.57 + Math.sin(t * 1.4) * 0.9 : mood === 'waiting' ? -1.57 + Math.sin(t * 6) * 0.08 : mood === 'idle' ? (st.asleep ? -2.3 : -1.57 + aim * 0.5 + 1.2 * st.gx.x * 0.3) : 0.55;
  const c = [fp.x * S, fp.y * S], r0 = fp.r * S * 0.65, r1 = fp.r * S;
  ctx.strokeStyle = INK; ctx.lineWidth = Math.max(2, S * 0.03); ctx.lineCap = 'round'; ctx.beginPath();
  ctx.moveTo(c[0] + Math.cos(a) * r0, c[1] + Math.sin(a) * r0); ctx.lineTo(c[0] + Math.cos(a) * r1, c[1] + Math.sin(a) * r1); ctx.stroke();
  if (mood !== 'error') { ctx.fillStyle = rgb(tone); ctx.beginPath(); ctx.arc(c[0] + Math.cos(a) * r1, c[1] + Math.sin(a) * r1, S * 0.022, 0, 7); ctx.fill(); }
}

/** Suelo: sombra de contacto que se encoge al saltar, resplandor de tono (grande), ondas de espera y anillos de aterrizaje. */
function ground(ctx, st, mood, t, S, big) {
  const fy = (FLOOR + 0.03) * S, h = st.jump.y, sh = 1 - Math.min(0.5, h * 1.8);
  if (big) {
    const g = ctx.createRadialGradient(0.5 * S, fy, 0, 0.5 * S, fy, 0.46 * S); g.addColorStop(0, rgb(st.tone, mood === 'error' ? 0.1 : 0.24)); g.addColorStop(1, rgb(st.tone, 0));
    ctx.save(); ctx.translate(0, fy); ctx.scale(1, 0.24); ctx.translate(0, -fy); ctx.fillStyle = g; ctx.fillRect(0, fy - 0.46 * S, S, 0.92 * S); ctx.restore();
  }
  const g = ctx.createRadialGradient(0.5 * S, fy, 0, 0.5 * S, fy, 0.38 * S * sh);
  g.addColorStop(0, `rgba(0,0,0,${(mood === 'error' ? 0.5 : 0.6) * sh})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.save(); ctx.translate(0, fy); ctx.scale(1, 0.22); ctx.translate(0, -fy); ctx.fillStyle = g; ctx.fillRect(0, fy - 0.4 * S, S, 0.8 * S); ctx.restore();
  if (mood === 'waiting') for (let i = 0; i < 2; i++) {
    const p = (t * 0.7 + i * 0.5) % 1, r = (0.3 + p * 0.22) * S;
    ctx.strokeStyle = rgb(st.tone, 0.55 * (1 - p)); ctx.lineWidth = Math.max(1, S * 0.012); ctx.beginPath(); ctx.ellipse(0.5 * S, FLOOR * S, r * 1.1, r * 0.32, 0, 0, 7); ctx.stroke();
  }
  for (const rg of st.rings) {
    const p = (t - rg.t0) / 0.9, r = (0.16 + p * 0.3) * S;
    ctx.strokeStyle = rgb(st.tone, 0.5 * rg.a * (1 - p)); ctx.lineWidth = Math.max(1, S * 0.01); ctx.beginPath(); ctx.ellipse(0.5 * S, FLOOR * S, r, r * 0.28, 0, 0, 7); ctx.stroke();
  }
}

/** Letras «z» que suben del sueño y destello de lente (grande). */
function accents(ctx, st, t, S, big) {
  for (const z of st.zs) {
    const p = 1 - z.life / z.max;
    ctx.fillStyle = rgb(st.tone, Math.sin(p * Math.PI) * 0.85); ctx.font = `italic 700 ${Math.round(S * (0.07 + p * 0.06))}px Figtree, sans-serif`; ctx.fillText('z', z.x * S, z.y * S);
  }
  if (big && st.mood !== 'error') {
    const fp = st.fp, a = 0.5 + 0.5 * Math.sin(t * 2.1), x = (fp.x - fp.r * 0.55) * S, y = (fp.y - fp.r * 0.72) * S, s = S * (0.018 + a * 0.016);
    ctx.fillStyle = `rgba(255,255,255,${0.35 + a * 0.5})`; ctx.beginPath(); ctx.moveTo(x, y - s * 2); ctx.lineTo(x + s * 0.35, y - s * 0.35); ctx.lineTo(x + s * 2, y); ctx.lineTo(x + s * 0.35, y + s * 0.35); ctx.lineTo(x, y + s * 2); ctx.lineTo(x - s * 0.35, y + s * 0.35); ctx.lineTo(x - s * 2, y); ctx.lineTo(x - s * 0.35, y - s * 0.35); ctx.closePath(); ctx.fill();
  }
}

const ptr = { x: -1e4, y: -1e4, moved: 0 };
addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.moved = performance.now(); }, { passive: true });

const live = new Set();
let rafId = 0, last = 0;
function tick(now) {
  rafId = requestAnimationFrame(tick);
  if (now - last < 1000 / M.mascot.fps) return;
  last = now;
  for (const m of live) m.frame(now / 1000);
}

/**
 * Anima una mascota sobre un lienzo; el tamaño sale del CSS del lienzo (≥150 px activa los detalles de la versión grande).
 * @param {HTMLCanvasElement} cv Lienzo.
 * @param {() => string} moodFn Estado: running | waiting | idle | error.
 * @param {() => string} kindFn Tipo: gota | perilla | mojon.
 * @returns {{frame: (t:number) => void, redraw: () => void, state: object}} Control del bucle y estado interno (para pruebas).
 */
export function mascotLoop(cv, moodFn, kindFn) {
  const ctx = cv.getContext('2d'), st = makeState(moodFn(), kindFn());
  let w = 0, s = 1;
  const aim = () => {
    if (st.rectAge++ > 12 || !st.rect) { st.rect = cv.getBoundingClientRect(); st.rectAge = 0; }
    const r = st.rect, d = Math.max(r.width, 140) * 1.6;
    st.gt = [clamp((ptr.x - (r.left + r.width / 2)) / d, -1, 1), clamp((ptr.y - (r.top + r.height / 2)) / d, -1, 1)];
  };
  const draw = (t, dt, snap) => {
    const cw = cv.clientWidth, ch = cv.clientHeight;
    if (!cw || !ch) return;
    if (cw !== w) { w = cw; s = fitCanvas(cv, cw, ch, 2); }
    if (!cv.width) return;
    const mood = moodFn(), kind = kindFn(), S = cw, big = S >= 150;
    if (kind !== st.kind) { st.kind = kind; st.px = []; }
    if (mood !== st.mood) { if (snap) { Object.assign(st, makeState(mood, kind), { kind }); } else onMood(st, mood); }
    if (snap) { st.asleep = mood === 'idle'; const T = targets(st, mood), sp = st.spr; for (const k of Object.keys(sp)) { sp[k].x = T[k]; sp[k].v = 0; } st.ox = M.mascot.pose[mood].ox; st.tone = [...TONE[mood]]; st.eb = mood === 'error' ? 1 : 0; st.mark = mood === 'waiting' ? 1 : 0; st.errT = 9; st.jump = { y: 0, v: 0 }; st.gx.x = st.gy.x = 0; st.part = []; st.zs = []; }
    else if (dt > 0) { aim(); step(st, mood, t, dt, ptr); }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.setTransform(s, 0, 0, s, 0, 0);
    const blobs = pieces(st, kind, mood, t, dt, snap, big).slice(0, 30).map((b) => ({ x: b.x * S * s, y: b.y * S * s, r: b.r * S * s }));
    ground(ctx, st, mood, t, S, big);
    ctx.save(); ctx.scale(1 / s, 1 / s);
    drawMercury(ctx, blobs, { w: cv.width, h: cv.height, ox: st.ox, tone: st.tone, lens: [cv.width * 0.2, -cv.height * 0.3] });
    ctx.restore();
    if (kind === 'perilla') notch(ctx, st, mood, t, S);
    face(ctx, st, kind, mood, t, S, big);
    accents(ctx, st, t, S, big);
  };
  const handle = {
    state: st,
    frame: (t) => { if (calm()) return; const dt = st.last ? clamp(t - st.last, 0, 0.05) : 0; st.last = t; draw(t, dt, false); },
    redraw: () => { if (calm()) draw(0.5, 0, true); else { st.last = 0; draw(performance.now() / 1000, 0, false); } },
  };
  const host = cv.closest('button') || cv;
  cv.addEventListener('pointerenter', () => { st.hover = true; if (!calm()) react(st, M.mascot.hop.hover, M.mascot.awake.hover); });
  cv.addEventListener('pointerleave', () => { st.hover = false; });
  host.addEventListener('click', () => { if (!calm()) react(st, M.mascot.hop.click, M.mascot.awake.click, 5); });
  live.add(handle);
  if (!rafId) rafId = requestAnimationFrame(tick);
  requestAnimationFrame(() => draw(0.5, 0, true));
  return handle;
}
