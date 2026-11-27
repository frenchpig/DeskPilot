import { animate } from 'animejs';
import type { MotionLevel } from '../../../lib/motion/engine.ts';
import { MOTION } from '../motion.config.ts';
import { ART, BANG, HEART, SPARK, brush, hash, wave, type ArtKind, type ArtState, type Brush, type Pose } from './art.ts';

const M = MOTION.mascot;
/** Rejilla lógica del arte, en unidades. */
const GRID = { w: 24, h: 26 } as const;
/** Escala de la rejilla (`s`) y píxeles de pantalla por píxel lógico (`zoom`) de cada tamaño. */
const SIZES = { sm: { s: 1, zoom: 2 }, lg: { s: 2, zoom: 4 } } as const;
/** Párpado de cada estado en reposo. */
const LID: Record<ArtState, number> = { running: 0.34, waiting: 0, idle: 0.72, error: 0 };
/** Inclinación de cada mascota mientras espera. */
const TILT: Record<ArtKind, number> = { terminal: 2.2, owl: 3, cassette: 2.4 };

export type MascotSize = keyof typeof SIZES;

interface Part { type: 'heart' | 'bang' | 'spark'; born: number; life: number; x: number; y: number; vx: number; vy: number; g: number }

/** Mascota sobre un canvas: lo que la interfaz necesita para cambiar su estado o soltarla. */
export interface MascotHandle {
  /** Cambia de estado (y de mascota) con el efecto de cambio de canal; sin movimiento cambia de golpe. */
  setState(state: ArtState, kind?: ArtKind): void;
  /** Reacciona a un toque: rebote, corazones o chispas según el estado. */
  boop(): void;
  /** Libera el bucle, los oyentes y las animaciones pendientes. */
  destroy(): void;
}

export interface MascotOptions {
  size: MascotSize;
  kind: ArtKind;
  state: ArtState;
  /** Nivel de movimiento efectivo en este momento. */
  level: () => MotionLevel;
}

/* ───────── bucle y puntero compartidos ───────── */

interface Loop { cv: HTMLCanvasElement; draw: (g: CanvasRenderingContext2D, now: number) => void; fps: number; level: () => MotionLevel; last: number; visible: boolean }

const loops = new Set<Loop>();
const pointer = { x: 0, y: 0, on: false };
let frame = 0;

const onPointer = (e: PointerEvent): void => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.on = true;
};

/** Un solo `requestAnimationFrame` sirve a todas las mascotas; se detiene solo cuando no queda ninguna. */
function pump(now: number): void {
  frame = loops.size > 0 ? requestAnimationFrame(pump) : 0;
  if (document.hidden) return;
  for (const l of loops) {
    const level = l.level();
    const fps = level === 'none' ? 1 : level === 'subtle' ? l.fps / 2 : l.fps;
    if (!l.visible || now - l.last < 1000 / fps) continue;
    l.last = now;
    const g = l.cv.getContext('2d');
    if (!g) continue;
    g.clearRect(0, 0, l.cv.width, l.cv.height);
    l.draw(g, now / 1000);
  }
}

function addLoop(l: Loop): () => void {
  if (loops.size === 0) addEventListener('pointermove', onPointer, { passive: true });
  loops.add(l);
  if (frame === 0) frame = requestAnimationFrame(pump);
  const watch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { l.visible = e.isIntersecting; }) : null;
  watch?.observe(l.cv);
  return () => {
    watch?.disconnect();
    loops.delete(l);
    if (loops.size === 0) {
      removeEventListener('pointermove', onPointer);
      cancelAnimationFrame(frame);
      frame = 0;
      pointer.on = false;
    }
  };
}

/** Número de bucles vivos (para las pruebas). */
export const liveLoops = (): number => loops.size;

/* ───────── controlador ───────── */

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const clamp = (v: number, a = -1, b = 1): number => Math.max(a, Math.min(b, v));
const backOut = (u: number): number => {
  const c1 = M.flip.overshoot;
  const c3 = c1 + 1;
  return 1 + c3 * (u - 1) ** 3 + c1 * (u - 1) ** 2;
};

interface Model {
  kind: ArtKind; state: ArtState; fromKind: ArtKind; fromState: ArtState;
  flip: number; sq: number; hy: number; hover: number; gx: number; gy: number;
  blinkAt: number; blinkUntil: number; glanceAt: number; glanceUntil: number; boopAt: number; parts: Part[];
  tween: { cancel(): unknown } | null;
}

/**
 * Crea una mascota CRT sobre un canvas (se redimensiona al tamaño lógico × zoom): pose por estado, respiración, parpadeo,
 * mirada al cursor, hover, toque y cambio de canal. Port del controlador del prototipo `crt-revamp/mascots.js` sin el
 * sonido. Con movimiento «ninguno» la pose queda congelada; con «sutil» se dibuja a la mitad de fotogramas.
 *
 * @param cv canvas destino, ya dentro del documento.
 * @param opts tamaño, mascota y estado iniciales y lector del nivel de movimiento.
 * @returns manejador para cambiar de estado, tocar y liberar.
 */
export function createMascot(cv: HTMLCanvasElement, opts: MascotOptions): MascotHandle {
  const { s, zoom } = SIZES[opts.size];
  const gw = GRID.w * s;
  const gh = GRID.h * s;
  cv.width = gw * zoom;
  cv.height = gh * zoom;
  const layer = (): [HTMLCanvasElement, CanvasRenderingContext2D] => {
    const c = document.createElement('canvas');
    c.width = gw;
    c.height = gh;
    const g = c.getContext('2d') as CanvasRenderingContext2D;
    g.imageSmoothingEnabled = false;
    return [c, g];
  };
  const [body, bg] = layer();
  const [lo, lg] = layer();
  const [prev, pg] = layer();
  const Zb = brush(bg, s);
  const Zl = brush(lg, s);
  const m: Model = {
    kind: opts.kind, state: opts.state, fromKind: opts.kind, fromState: opts.state,
    flip: 1, sq: 0, hy: 0, hover: 0, gx: 0, gy: 0, blinkAt: 0, blinkUntil: 0, glanceAt: 0, glanceUntil: 0, boopAt: -99, parts: [], tween: null,
  };
  const still = (): boolean => opts.level() === 'none';
  const nowSecs = (): number => performance.now() / 1000;

  function setState(st: ArtState, kd: ArtKind = m.kind): void {
    if (st === m.state && kd === m.kind) return;
    const shown: [ArtState, ArtKind] = m.flip >= M.flip.split ? [m.state, m.kind] : [m.fromState, m.fromKind];
    [m.fromState, m.fromKind] = shown;
    m.state = st;
    m.kind = kd;
    m.tween?.cancel();
    if (still()) { m.flip = 1; return; }
    m.flip = 0;
    m.tween = animate(m, { flip: 1, duration: M.flip.ms, ease: 'linear' });
  }

  function spawn(): void {
    const B = M.boop;
    const add = (p: Omit<Part, 'born' | 'life'>): void => void m.parts.push({ born: nowSecs(), life: B.life, ...p });
    if (m.state === 'error') for (let i = 0; i < B.sparks; i++) { const a = (i / B.sparks) * Math.PI * 2; add({ type: 'spark', x: 12, y: 12, vx: Math.cos(a) * 9, vy: Math.sin(a) * 9 - 2, g: 12 }); }
    else if (m.state === 'idle') add({ type: 'bang', x: 11.5, y: 2, vx: 0, vy: -2, g: 0 });
    else for (let i = 0; i < B.hearts; i++) add({ type: 'heart', x: 9 + i * 3, y: 6, vx: (i - 1) * 3, vy: -7 - i, g: 4 });
  }

  function boop(): void {
    m.boopAt = nowSecs();
    if (still()) return;
    spawn();
    animate(m, { sq: M.boop.sq.map((k) => ({ ...k })), ease: 'outQuad' });
    animate(m, { hy: M.boop.hy.map((k) => ({ ...k })), ease: 'outQuad' });
  }

  const hover = (v: number): void => {
    if (still()) m.hover = v;
    else animate(m, { hover: v, duration: M.hover.ms, ease: M.hover.ease });
  };
  const host = cv.closest('button') ?? cv;
  const hoverOn = (): void => hover(1);
  const hoverOff = (): void => hover(0);
  host.addEventListener('pointerenter', hoverOn);
  host.addEventListener('pointerleave', hoverOff);
  host.addEventListener('focus', hoverOn);
  host.addEventListener('blur', hoverOff);
  host.addEventListener('click', boop);

  /** Calcula la pose (parámetros que consumen los dibujantes). */
  function pose(st: ArtState, t: number, now: number, quiet: boolean): Pose {
    if (!quiet && now >= m.blinkAt) { m.blinkUntil = now + M.blink.ms / 1000; m.blinkAt = now + rand(M.blink.min, M.blink.max) / 1000; }
    if (!quiet && now >= m.glanceAt) { m.glanceUntil = now + M.glance.ms / 1000; m.glanceAt = now + rand(M.glance.min, M.glance.max) / 1000; }
    const blink = !quiet && now < m.blinkUntil && st !== 'error';
    const gl = !quiet && now < m.glanceUntil ? Math.sin(((m.glanceUntil - now) / (M.glance.ms / 1000)) * Math.PI * 2) : 0;
    let lid = LID[st] * (1 - m.hover) + 0.08 * m.hover;
    if (st === 'idle' && gl) lid = Math.min(lid, 0.25);
    if (blink) lid = 1;
    const bob = (0.5 + 0.5 * Math.sin((t / M.breath[st]) * Math.PI * 2)) * (st === 'error' ? 0.5 : 1);
    const happy = Math.max(0, 1 - (now - m.boopAt) / M.boop.happy);
    let gx = m.gx;
    let gy = m.gy;
    if (st === 'idle') { gx = gx * 0.5 + gl * 0.9; gy *= 0.5; }
    return { st, t, n: Math.floor(t * 12), s, lid, gx, gy, up: m.hover, happy: quiet ? 0 : happy, by: Math.round(bob * s) / s, lift: m.hy, shakeX: st === 'error' ? (hash(Math.floor(t * 12)) - 0.5) * 1.2 : 0 };
  }

  function followCursor(quiet: boolean): void {
    if (quiet || !pointer.on) { m.gx = 0; m.gy = 0; return; }
    const r = cv.getBoundingClientRect();
    const dx = clamp((pointer.x - (r.left + r.width / 2)) / M.gaze.reach);
    const dy = clamp((pointer.y - (r.top + r.height / 2)) / M.gaze.reach);
    m.gx += (dx - m.gx) * M.gaze.follow;
    m.gy += (dy - m.gy) * M.gaze.follow;
  }

  /** Aplica la deformación (cambio de canal, aplastamiento del toque, inclinación, fallo de señal) volcando el cuerpo fila a fila. */
  function blit(P: Pose, kd: ArtKind, quiet: boolean): number {
    const f = m.flip;
    const F = M.flip;
    let syF = 1;
    let sxF = 1;
    let flash = 0;
    if (f < 1 && f < F.split) { const u = f / F.split; syF = 1 - 0.96 * u * u; sxF = 1 + F.stretch * u; flash = u; }
    else if (f < 1) { const u = (f - F.split) / (1 - F.split); syF = 0.04 + 0.96 * backOut(u); sxF = 1 + F.stretch * (1 - u); flash = 1 - u; }
    const sc = syF * (1 - m.sq);
    const sxT = sxF * (1 + m.sq * 0.55);
    const cy = 15 * s;
    const fl = 23 * s;
    const w = Math.round(gw * sxT);
    const x0 = Math.round((gw - w) / 2);
    const tilt = P.st === 'waiting' ? TILT[kd] + wave(P.t, 0.6) * 0.5 : P.st === 'running' ? wave(P.t, 4) * 0.35 : P.st === 'error' ? P.shakeX * 1.5 : 0;
    const bands = P.st === 'error' && !quiet ? [0, 1].map((i) => ({ a: hash(P.n * 3.1 + i) * gh, h: (1 + hash(P.n + i) * 3) * s, dx: (hash(P.n * 1.7 + i) - 0.5) * 6 * s })) : [];
    for (let j = 0; j < gh; j++) {
      const yF = cy + (j - cy) * syF;
      const yB = fl + (yF - fl) * (1 - m.sq);
      const dy = Math.round(yB - m.hy * s);
      const h = Math.max(1, Math.ceil(sc));
      let dx = Math.round((tilt * s * Math.max(0, fl - j)) / (16 * s) + P.shakeX * s);
      for (const b of bands) if (j >= b.a && j < b.a + b.h) dx += Math.round(b.dx);
      lg.drawImage(body, 0, j, gw, 1, x0 + dx, dy, w, h);
    }
    return flash;
  }

  function drawParts(Z: Brush, now: number): void {
    m.parts = m.parts.filter((p) => now - p.born < p.life);
    for (const p of m.parts) {
      const a = now - p.born;
      const x = p.x + p.vx * a;
      const y = p.y + p.vy * a + 0.5 * p.g * a * a;
      Z.alpha(1 - a / p.life);
      if (p.type === 'heart') Z.bm(HEART, x, y, SPARK.heart);
      else if (p.type === 'bang') Z.bm(BANG, x, y, SPARK.bang);
      else Z.r(x, y, 1, 1, a < p.life / 2 ? '#ffcc66' : SPARK.heart);
    }
  }

  /** Líneas de barrido de fósforo, barrido de refresco y destello del cambio de canal. */
  function finish(g: CanvasRenderingContext2D, now: number, flash: number, quiet: boolean): void {
    const W = cv.width;
    const H = cv.height;
    g.globalCompositeOperation = 'destination-out';
    g.globalAlpha = opts.size === 'lg' ? M.scan.lg : M.scan.sm;
    g.fillStyle = '#000';
    for (let y = zoom - 1; y < H; y += zoom) g.fillRect(0, y, W, 1);
    g.globalCompositeOperation = 'source-atop';
    if (!quiet) {
      g.globalAlpha = 1;
      g.fillStyle = `rgba(255,236,170,${M.scan.sweep})`;
      g.fillRect(0, (((now * 0.22) % 1.5) - 0.25) * H, W, zoom * 3 * s);
    }
    if (flash > 0) { g.fillStyle = `rgba(255,240,190,${flash * 0.6})`; g.fillRect(0, 0, W, H); }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
  }

  function render(g: CanvasRenderingContext2D, now: number): void {
    const quiet = still();
    const t = quiet ? 0 : now;
    followCursor(quiet);
    const shownOld = m.flip < M.flip.split && m.flip < 1;
    const st = shownOld ? m.fromState : m.state;
    const kd = shownOld ? m.fromKind : m.kind;
    const P = pose(st, t, now, quiet);
    const art = ART[kd];
    bg.clearRect(0, 0, gw, gh);
    Zb.ox = 0; Zb.oy = 0; Zb.alpha(1);
    art.body(Zb, P);
    lg.clearRect(0, 0, gw, gh);
    if (!quiet) { lg.globalAlpha = M.trail; lg.drawImage(prev, 0, 0); lg.globalAlpha = 1; }
    Zl.ox = 0; Zl.oy = 0;
    art.ground(Zl, P);
    const flash = blit(P, kd, quiet);
    Zl.oy = 0;
    art.top(Zl, P);
    drawParts(Zl, now);
    Zl.alpha(1);
    pg.clearRect(0, 0, gw, gh);
    pg.drawImage(lo, 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(lo, 0, 0, cv.width, cv.height);
    finish(g, now, flash, quiet);
  }

  const stop = addLoop({ cv, draw: render, fps: M.fps[opts.size], level: opts.level, last: 0, visible: true });
  return {
    setState,
    boop,
    destroy: () => {
      stop();
      m.tween?.cancel();
      host.removeEventListener('pointerenter', hoverOn);
      host.removeEventListener('pointerleave', hoverOff);
      host.removeEventListener('focus', hoverOn);
      host.removeEventListener('blur', hoverOff);
      host.removeEventListener('click', boop);
    },
  };
}
