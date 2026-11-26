/**
 * Pintado 2D de las mascotas de mercurio, encima de la esfera que dibuja el shader: cara de tinta, marca de la perilla,
 * suelo (sombra, ondas y anillos) y adornos («z», destello). Port de `prototypes/goo-revamp/mascots.js`.
 */
import { MOTION } from '../motion.config.ts';
import { TONE } from '../mercury.ts';
import { FACE_GAP, FLOOR, type Mood, type State } from './model.ts';

const INK = '#05070b';
const BLINK_S = MOTION.mascot.blink.ms / 1000;

const rgb = (c: readonly number[], a = 1): string => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;

/** Elipse rellena o trazada con los parámetros dados. */
function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, a0 = 0, a1 = 7): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, a0, a1);
}

/** Trazo de tinta con halo claro para que se lea sobre el reflejo oscuro del mercurio. */
function ink(ctx: CanvasRenderingContext2D, S: number, width: number): void {
  ctx.strokeStyle = 'rgba(232,244,255,.6)';
  ctx.lineWidth = width + Math.max(2, S * 0.014);
  ctx.stroke();
  ctx.strokeStyle = INK;
  ctx.lineWidth = width;
  ctx.stroke();
}

/** Un ojo: cruz en error, línea al parpadear o globo con iris, pupila y brillo. */
function eye(ctx: CanvasRenderingContext2D, st: State, x: number, y: number, e: number, open: number, S: number, big: boolean): void {
  const { mood, gx, gy, tone } = st;
  if (mood === 'error') {
    ctx.beginPath();
    ctx.moveTo(x - e * 0.8, y - e * 0.8);
    ctx.lineTo(x + e * 0.8, y + e * 0.8);
    ctx.moveTo(x + e * 0.8, y - e * 0.8);
    ctx.lineTo(x - e * 0.8, y + e * 0.8);
    ink(ctx, S, Math.max(1.6, S * 0.02));
    return;
  }
  if (open < 0.2) {
    ctx.beginPath();
    ctx.arc(x, y - e * 0.3, e * 0.9, 0.15 * Math.PI, 0.85 * Math.PI);
    ink(ctx, S, Math.max(1.5, S * 0.016));
    return;
  }
  const w = e * (mood === 'waiting' ? 1.5 : 1.3);
  const h = e * 1.55 * Math.min(open, 1.25);
  const px = x + gx.x * w * 0.38;
  const py = y + gy.x * h * 0.3 + h * 0.08;
  ctx.fillStyle = 'rgba(236,246,255,.96)';
  ellipse(ctx, x, y, w, h);
  ctx.fill();
  ctx.strokeStyle = rgb(tone, 0.55);
  ctx.lineWidth = Math.max(1, S * 0.006);
  ellipse(ctx, x, y, w, h, 0.1 * Math.PI, 0.9 * Math.PI);
  ctx.stroke();
  const pw = w * (mood === 'waiting' ? 0.5 : 0.62);
  const ph = Math.min(h * 0.82, pw * 1.35);
  if (big) {
    ctx.fillStyle = rgb(tone, 0.75);
    ellipse(ctx, px, py, pw, ph);
    ctx.fill();
  }
  ctx.fillStyle = INK;
  ellipse(ctx, px, py, big ? pw * 0.62 : pw, big ? ph * 0.7 : ph);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.arc(px - pw * 0.3, py - ph * 0.35, Math.max(1, pw * 0.28), 0, 7);
  ctx.fill();
}

/** Boca: óvalo abierto con lengua o curva de sonrisa; tiembla en error. */
function mouth(ctx: CanvasRenderingContext2D, st: State, cx: number, my: number, e: number, t: number, S: number): void {
  const { mood, tone } = st;
  const mw = e * (mood === 'running' ? 0.8 + 0.12 * Math.sin(t * 9) : 1.1);
  const m = st.spr.mouth.x;
  ctx.beginPath();
  if (m > 0.12) {
    const mh = e * (0.7 + 0.6 * m + (mood === 'waiting' ? 0.14 * Math.sin(t * 6) : 0));
    ctx.ellipse(cx, my, e * 0.62, mh, 0, 0, 7);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,244,255,.6)';
    ctx.lineWidth = Math.max(1.5, S * 0.008);
    ctx.stroke();
    ctx.fillStyle = rgb(tone, 0.6);
    ellipse(ctx, cx, my + mh * 0.38, e * 0.4, mh * 0.42);
    ctx.fill();
    return;
  }
  const wob = mood === 'error' ? Math.sin(t * 14) * e * 0.12 : 0;
  ctx.moveTo(cx - mw, my + wob);
  ctx.quadraticCurveTo(cx, my + st.spr.smile.x * e * 1.7, cx + mw, my - wob);
  ink(ctx, S, Math.max(1.5, S * 0.016));
}

/**
 * Cara de tinta: ojos con brillo y borde de luz, cejas, boca, mejillas e iris en la versión grande, y una lágrima en error.
 *
 * @param ctx lienzo 2D (en unidades CSS).
 * @param st estado vivo.
 * @param t tiempo en segundos.
 * @param S lado del lienzo en unidades CSS.
 * @param big `true` activa los detalles de la versión grande.
 */
export function face(ctx: CanvasRenderingContext2D, st: State, t: number, S: number, big: boolean): void {
  const { fp, spr: sp, mood, kind, tone } = st;
  const r = fp.r * S;
  const e = Math.min(S * 0.036, r * 0.21);
  const cx = (fp.x + st.gx.x * fp.r * 0.16) * S;
  const cy = (fp.y - fp.r * 0.06 + st.gy.x * fp.r * 0.09) * S;
  const gap = r * FACE_GAP[kind];
  const bl = st.blink >= 0 ? 1 - Math.sin((st.blink / BLINK_S) * Math.PI) : 1;
  const open = sp.open.x * bl;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of [-1, 1]) {
    const x = cx + s * gap;
    eye(ctx, st, x, cy, e, open, S, big);
    const b = sp.brow.x;
    if (Math.abs(b) > 0.08 && open >= 0.2) {
      ctx.beginPath();
      ctx.moveTo(x + s * e * 1.5, cy - e * (2.3 + 0.5 * b));
      ctx.lineTo(x - s * e * 1.4, cy - e * (2.3 - 0.9 * b));
      ink(ctx, S, Math.max(1.5, S * 0.016) * 1.1);
    }
    if (big && mood !== 'error') {
      ctx.fillStyle = rgb(tone, 0.16);
      ellipse(ctx, x + s * e * 0.7, cy + e * 2.1, e * 1.2, e * 0.65);
      ctx.fill();
    }
  }
  mouth(ctx, st, cx, cy + r * 0.34, e, t, S);
  if (mood === 'error') {
    const p = (t * 0.6) % 1;
    ctx.fillStyle = rgb(TONE.idle, 0.7 * (1 - p));
    ellipse(ctx, cx + gap + e * 0.6, cy + e * 1.2 + p * r * 0.6, e * 0.28, e * 0.42);
    ctx.fill();
  }
}

/**
 * Marca de la perilla: una muesca de tinta que apunta donde mira, con un punto de luz de lente en el borde.
 *
 * @param ctx lienzo 2D.
 * @param st estado vivo.
 * @param t tiempo en segundos.
 * @param S lado del lienzo.
 */
export function notch(ctx: CanvasRenderingContext2D, st: State, t: number, S: number): void {
  const { fp, mood, tone } = st;
  const aim = Math.atan2(st.gy.x, st.gx.x + 1e-4);
  const angles: Record<Mood, number> = {
    running: -1.57 + Math.sin(t * 1.4) * 0.9,
    waiting: -1.57 + Math.sin(t * 6) * 0.08,
    idle: st.asleep ? -2.3 : -1.57 + aim * 0.5 + 1.2 * st.gx.x * 0.3,
    error: 0.55,
  };
  const a = angles[mood];
  const cx = fp.x * S;
  const cy = fp.y * S;
  const r0 = fp.r * S * 0.65;
  const r1 = fp.r * S;
  ctx.strokeStyle = INK;
  ctx.lineWidth = Math.max(2, S * 0.03);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
  ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
  ctx.stroke();
  if (mood === 'error') return;
  ctx.fillStyle = rgb(tone);
  ctx.beginPath();
  ctx.arc(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, S * 0.022, 0, 7);
  ctx.fill();
}

/** Elipse de luz aplastada contra el suelo con un degradado radial de `color` a transparente. */
function floorGlow(ctx: CanvasRenderingContext2D, S: number, fy: number, radius: number, squash: number, inner: string, outer: string): void {
  const g = ctx.createRadialGradient(0.5 * S, fy, 0, 0.5 * S, fy, radius);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.save();
  ctx.translate(0, fy);
  ctx.scale(1, squash);
  ctx.translate(0, -fy);
  ctx.fillStyle = g;
  ctx.fillRect(0, fy - radius, S, radius * 2);
  ctx.restore();
}

/**
 * Suelo: sombra de contacto que se encoge al saltar, resplandor de tono (grande), ondas de espera y anillos de aterrizaje.
 *
 * @param ctx lienzo 2D.
 * @param st estado vivo.
 * @param t tiempo en segundos.
 * @param S lado del lienzo.
 * @param big `true` añade el resplandor del tono.
 */
export function ground(ctx: CanvasRenderingContext2D, st: State, t: number, S: number, big: boolean): void {
  const { mood } = st;
  const fy = (FLOOR + 0.03) * S;
  const sh = 1 - Math.min(0.5, st.jump.y * 1.8);
  if (big) floorGlow(ctx, S, fy, 0.46 * S, 0.24, rgb(st.tone, mood === 'error' ? 0.1 : 0.24), rgb(st.tone, 0));
  floorGlow(ctx, S, fy, 0.38 * S * sh, 0.22, `rgba(0,0,0,${(mood === 'error' ? 0.5 : 0.6) * sh})`, 'rgba(0,0,0,0)');
  if (mood === 'waiting') {
    for (let i = 0; i < 2; i++) {
      const p = (t * 0.7 + i * 0.5) % 1;
      const r = (0.3 + p * 0.22) * S;
      ctx.strokeStyle = rgb(st.tone, 0.55 * (1 - p));
      ctx.lineWidth = Math.max(1, S * 0.012);
      ellipse(ctx, 0.5 * S, FLOOR * S, r * 1.1, r * 0.32);
      ctx.stroke();
    }
  }
  for (const rg of st.rings) {
    const p = (t - rg.t0) / 0.9;
    const r = (0.16 + p * 0.3) * S;
    ctx.strokeStyle = rgb(st.tone, 0.5 * rg.a * (1 - p));
    ctx.lineWidth = Math.max(1, S * 0.01);
    ellipse(ctx, 0.5 * S, FLOOR * S, r, r * 0.28);
    ctx.stroke();
  }
}

/**
 * Letras «z» que suben del sueño y destello de lente (grande).
 *
 * @param ctx lienzo 2D.
 * @param st estado vivo.
 * @param t tiempo en segundos.
 * @param S lado del lienzo.
 * @param big `true` pinta el destello.
 */
export function accents(ctx: CanvasRenderingContext2D, st: State, t: number, S: number, big: boolean): void {
  for (const z of st.zs) {
    const p = 1 - z.life / z.max;
    ctx.fillStyle = rgb(st.tone, Math.sin(p * Math.PI) * 0.85);
    ctx.font = `italic 700 ${Math.round(S * (0.07 + p * 0.06))}px Figtree, sans-serif`;
    ctx.fillText('z', z.x * S, z.y * S);
  }
  if (!big || st.mood === 'error') return;
  const fp = st.fp;
  const a = 0.5 + 0.5 * Math.sin(t * 2.1);
  const x = (fp.x - fp.r * 0.55) * S;
  const y = (fp.y - fp.r * 0.72) * S;
  const s = S * (0.018 + a * 0.016);
  ctx.fillStyle = `rgba(255,255,255,${0.35 + a * 0.5})`;
  ctx.beginPath();
  ctx.moveTo(x, y - s * 2);
  ctx.lineTo(x + s * 0.35, y - s * 0.35);
  ctx.lineTo(x + s * 2, y);
  ctx.lineTo(x + s * 0.35, y + s * 0.35);
  ctx.lineTo(x, y + s * 2);
  ctx.lineTo(x - s * 0.35, y + s * 0.35);
  ctx.lineTo(x - s * 2, y);
  ctx.lineTo(x - s * 0.35, y - s * 0.35);
  ctx.closePath();
  ctx.fill();
}
