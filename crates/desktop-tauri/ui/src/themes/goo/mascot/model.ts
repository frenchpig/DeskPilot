/**
 * Simulación de las mascotas de mercurio (Gota, Perilla y Mojón). Port de `prototypes/goo-revamp/mascots.js`: cada una es un
 * pequeño sistema vivo con muelles de squash & stretch, piezas con retraso, salto con anticipación, parpadeo, respiración y
 * mirada. Este módulo no toca el DOM ni dibuja: `controller.ts` lo avanza y `draw.ts` pinta la cara y los adornos.
 * Las coordenadas son unitarias (0..1 sobre el lado del lienzo, con el origen arriba a la izquierda).
 */
import type { MascotState } from '../../../features/shell/mascot.ts';
import { MOTION } from '../motion.config.ts';
import { TONE } from '../mercury.ts';

const M = MOTION.mascot;

/** Figuras del taller. */
export type Kind = 'gota' | 'perilla' | 'mojon';
/** Los cuatro estados que dibuja el taller; `ok` descansa como `idle` y `killed` cae como `error`. */
export type Mood = 'running' | 'waiting' | 'idle' | 'error';
/** Tono RGB (0..1) de la luz de lente. */
export type Tone = [number, number, number];

/** Altura del suelo y encogimiento global del dibujo (deja aire para saltos y adornos). */
export const FLOOR = 0.9;
export const SCALE = 0.84;
/** Pieza de mercurio que lleva la cara y separación de los ojos (fracción del radio) por figura. */
export const FACE_PIECE: Readonly<Record<Kind, number>> = { gota: 0, perilla: 0, mojon: 3 };
export const FACE_GAP: Readonly<Record<Kind, number>> = { gota: 0.4, perilla: 0.41, mojon: 0.52 };
/** Esferas de mercurio como máximo por dibujo. */
export const MAX_PIECES = 30;

/** Muelle amortiguado: posición y velocidad. */
export interface Spring { x: number; v: number }
/** Una esfera ya colocada (coordenadas unitarias). */
export interface Piece { x: number; y: number; r: number }
interface Particle { x: number; y: number; vx: number; vy: number; r: number; g: number; life: number }
interface Zed { x: number; y: number; life: number; max: number }
interface Ring { t0: number; a: number }
interface Lagged { x: number; y: number; vx: number; vy: number }
type Shape = [number, number, number, boolean?];

/** Estado vivo de una mascota. */
export interface State {
  mood: Mood;
  kind: Kind;
  last: number;
  px: Lagged[];
  jump: { y: number; v: number };
  pend: number;
  pow: number;
  awake: number;
  asleep: boolean;
  blink: number;
  blinkAt: number;
  part: Particle[];
  zs: Zed[];
  rings: Ring[];
  ev: number;
  shiver: number;
  tone: Tone;
  ox: number;
  eb: number;
  errT: number;
  mark: number;
  spin: number;
  spinV: number;
  gx: Spring;
  gy: Spring;
  gt: [number, number];
  wander: { x: number; y: number; at: number };
  fp: Piece;
  tip: { x: number; y: number };
  hover: boolean;
  spr: Record<'sy' | 'sx' | 'open' | 'smile' | 'mouth' | 'brow' | 'lean', Spring>;
}

/** Postura objetivo de ojos, boca y cuerpo. */
export interface Target { sy: number; sx: number; open: number; smile: number; mouth: number; brow: number; lean: number }

/**
 * Estado de dibujo que corresponde a un estado de mascota de la app.
 *
 * @param mood estado de la app.
 * @returns el estado del taller (`ok` descansa y `killed` cae).
 */
export function moodOf(mood: MascotState): Mood {
  if (mood === 'running' || mood === 'waiting' || mood === 'error') return mood;
  return mood === 'killed' ? 'error' : 'idle';
}

/**
 * Número aleatorio en [a, b).
 *
 * @param a mínimo.
 * @param b máximo.
 * @returns el valor.
 */
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
/** Limita `v` al rango [a, b]. */
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const mk = (x: number): Spring => ({ x, v: 0 });

/** Avanza un muelle semi-implícito hacia `tg` con frecuencia `w` y amortiguamiento `z`. */
function spring(s: Spring, tg: number, dt: number, p: { readonly w: number; readonly z: number }): void {
  s.v += (p.w * p.w * (tg - s.x) - 2 * p.z * p.w * s.v) * dt;
  s.x += s.v * dt;
}

/** Piezas base de cada figura en coordenadas unitarias, según el estado y la posición del sueño. */
const SHAPES: Readonly<Record<Kind, (t: number, mood: Mood, st: State) => Shape[]>> = {
  gota: (t, mood, st) => {
    const tips: Record<Mood, [number, number]> = { running: [Math.sin(t * 5) * 0.012, 0], waiting: [Math.sin(t * 2.2) * 0.045, -0.01], idle: st.asleep ? [0.04, 0.045] : [0, 0], error: [-0.09, 0.11] };
    const tip = tips[mood];
    const out: Shape[] = [[0.5, 0.63, 0.27], [0.5, 0.45, 0.19], [0.5 + tip[0], 0.31 + tip[1], mood === 'error' ? 0.09 : 0.105]];
    if (mood === 'running') out.push([0.5 + Math.sin(t * 3) * 0.035, 0.18 + Math.sin(t * 6) * 0.014, 0.034]);
    return out;
  },
  perilla: (t, mood, st) => {
    const n = 12;
    const rads: Record<Mood, number> = { running: 0.29 + Math.sin(t * 6) * 0.012, waiting: 0.285, idle: st.asleep ? 0.245 : 0.27, error: 0.31 };
    const rad = rads[mood];
    const out: Shape[] = [[0.5, 0.6, 0.26]];
    for (let i = 0; i < n; i++) {
      const a = st.spin + (i / n) * Math.PI * 2;
      let x = 0.5 + Math.cos(a) * rad;
      let y = 0.6 + Math.sin(a) * rad + (mood === 'idle' && st.asleep ? 0.03 : 0);
      if (mood === 'waiting' && (i === 10 || i === 7)) {
        x += (i === 10 ? 1 : -1) * 0.07;
        y += -0.08 + Math.sin(t * 7 + i) * 0.03;
      }
      if (st.eb > 0.001) {
        const fx = 0.5 + Math.cos(a) * 0.37;
        const fy = i % 3 === 0 ? FLOOR - 0.06 : y + 0.045;
        x += (fx - x) * st.eb;
        y += (fy - y) * st.eb;
      }
      out.push([x, y, 0.06, false]);
    }
    return out;
  },
  mojon: (t, mood, st) => {
    const tw = mood === 'running' ? 0.018 : 0;
    const tips: Record<Mood, [number, number]> = { running: [0, 0], waiting: [st.gx.x * 0.06 + Math.sin(t * 2) * 0.03, -0.02], idle: st.asleep ? [0.05, 0.04] : [0, 0], error: [0.15, 0.2] };
    const tip = tips[mood];
    const w = (y: number): number => Math.sin(t * 3.5 + y * 9) * tw;
    return [[0.35, 0.77, 0.15], [0.65, 0.77, 0.15], [0.5, 0.73, 0.17], [0.51 + w(0.53), 0.53, 0.145], [0.49 + w(0.35) + tip[0] * 0.5, 0.4 + tip[1] * 0.5, 0.1], [0.49 + w(0.28) + tip[0], 0.29 + tip[1], 0.07]];
  },
};

/**
 * Postura objetivo según el estado y si la mascota está despierta.
 *
 * @param st estado vivo.
 * @param mood estado de dibujo.
 * @returns valores a los que tiran los muelles.
 */
export function targets(st: State, mood: Mood): Target {
  const P = M.pose[mood];
  const idle = mood === 'idle';
  return { sy: P.sy + (idle && !st.asleep ? 0.1 : 0), sx: P.sx, open: idle && st.asleep ? 0.04 : P.open, smile: idle && st.asleep ? 0.45 : P.smile, mouth: P.mouth, brow: P.brow, lean: P.lean };
}

/**
 * Estado vivo nuevo de una mascota.
 *
 * @param mood estado de dibujo inicial.
 * @param kind figura.
 * @returns el estado, ya en su postura de reposo.
 */
export function makeState(mood: Mood, kind: Kind): State {
  const st: State = {
    mood, kind, last: 0, px: [], jump: { y: 0, v: 0 }, pend: 0, pow: 0, awake: 0, asleep: mood === 'idle', blink: -1, blinkAt: 2, part: [], zs: [], rings: [], ev: 1, shiver: 0,
    tone: [...TONE[mood]], ox: M.pose[mood].ox, eb: 0, errT: 0, mark: 0, spin: 0.3, spinV: 0, gx: mk(0), gy: mk(0), gt: [0, 0], wander: { x: 0, y: 0, at: 0 },
    fp: { x: 0.5, y: 0.6, r: 0.25 }, tip: { x: 0.5, y: 0.3 }, hover: false,
    spr: { sy: mk(0), sx: mk(0), open: mk(0), smile: mk(0), mouth: mk(0), brow: mk(0), lean: mk(0) },
  };
  const T = targets(st, mood);
  for (const k of Object.keys(st.spr) as (keyof State['spr'])[]) st.spr[k].x = T[k];
  return st;
}

/** Salto con anticipación: se agacha, estira y despega; al aterrizar aplasta (squash & stretch). */
export function hop(st: State, power: number): void {
  if (st.jump.y > 0.01 || st.pend > 0) return;
  st.pend = M.hop.wait;
  st.pow = power;
  st.spr.sy.v -= M.hop.squash;
  st.spr.sx.v += M.hop.squash * 0.6;
}

/** Suelta `n` perlas de mercurio hacia arriba desde el cuerpo. */
export function burst(st: State, n: number): void {
  for (let i = 0; i < n; i++) st.part.push({ x: st.fp.x + rnd(-0.1, 0.1), y: st.fp.y - st.fp.r * 0.6, vx: rnd(-0.5, 0.5), vy: rnd(-1.1, -0.6), r: rnd(0.022, 0.034), g: 2.2, life: 0.9 });
}

/** Cambio de estado: salto, perlas y el gesto propio de cada estado. */
export function onMood(st: State, to: Mood): void {
  st.mood = to;
  st.zs = [];
  burst(st, 7);
  hop(st, to === 'waiting' ? M.hop.alert : M.hop.mood);
  if (to === 'error') {
    st.shiver = 1;
    st.errT = 0;
  }
  if (to === 'idle') {
    st.spr.sy.v -= 3;
    st.asleep = true;
    st.awake = 0;
  }
  if (to === 'waiting') st.spr.sy.v += 4;
}

/** Reacción a hover o clic: despierta la mascota y la hace saltar (en error solo tiembla). */
export function react(st: State, power: number, awake: number, n = 0): void {
  if (st.mood === 'error') {
    st.shiver = 0.6;
    return;
  }
  st.awake = awake;
  st.asleep = false;
  hop(st, power);
  if (n) burst(st, n);
}

/** Pone la mascota en su postura final sin animar (para movimiento reducido y el primer dibujo). */
export function snapTo(st: State, mood: Mood): void {
  st.asleep = mood === 'idle';
  const T = targets(st, mood);
  for (const k of Object.keys(st.spr) as (keyof State['spr'])[]) {
    st.spr[k].x = T[k];
    st.spr[k].v = 0;
  }
  st.ox = M.pose[mood].ox;
  st.tone = [...TONE[mood]];
  st.eb = mood === 'error' ? 1 : 0;
  st.mark = mood === 'waiting' ? 1 : 0;
  st.errT = 9;
  st.jump = { y: 0, v: 0 };
  st.gx.x = st.gy.x = 0;
  st.part = [];
  st.zs = [];
}

/**
 * Avanza la simulación `dt` segundos: muelles, salto, parpadeo, mirada y partículas.
 *
 * @param st estado vivo.
 * @param mood estado de dibujo.
 * @param t tiempo en segundos.
 * @param dt paso en segundos.
 * @param idleMs ms desde que se movió el puntero por última vez (la mirada vaga si nadie lo mueve).
 */
export function step(st: State, mood: Mood, t: number, dt: number, idleMs: number): void {
  const T = targets(st, mood);
  const P = M.pose[mood];
  const S = M.spring;
  if (mood === 'idle') {
    st.awake = Math.max(0, st.awake - dt);
    st.asleep = st.awake <= 0 && !st.hover;
  }
  const [bf, ba] = P.breath;
  const breath = Math.sin(t * bf) * ba * (st.asleep ? 0.6 : 1);
  const sp = st.spr;
  spring(sp.sy, T.sy + breath, dt, S.body);
  spring(sp.sx, T.sx - breath * 0.6, dt, S.body);
  for (const k of ['open', 'smile', 'mouth', 'brow', 'lean'] as const) spring(sp[k], T[k], dt, S.soft);
  st.tone.forEach((v, i) => {
    st.tone[i] = v + (TONE[mood][i]! - v) * Math.min(1, dt * 6);
  });
  st.ox += (P.ox - st.ox) * Math.min(1, dt * (P.ox > st.ox ? 5 : 2.5));
  st.eb += ((mood === 'error' ? 1 : 0) - st.eb) * Math.min(1, dt * 4);
  st.mark += ((mood === 'waiting' ? 1 : 0) - st.mark) * Math.min(1, dt * 8);
  st.errT = mood === 'error' ? st.errT + dt : 0;
  st.shiver = Math.max(0, st.shiver - dt * 1.4);
  const spinTo: Record<Mood, number> = { running: 2.2, waiting: 0, idle: st.asleep ? 0.25 : 0.7, error: 0 };
  st.spinV += (spinTo[mood] - st.spinV) * Math.min(1, dt * 3);
  st.spin += st.spinV * dt;
  gaze(st, t, dt, idleMs);
  blink(st, t, dt);
  jump(st, t, dt);
  events(st, mood, t, dt);
}

/** Mirada: sigue al cursor o vaga cuando nadie mueve el ratón; dormida mira al frente. */
function gaze(st: State, t: number, dt: number, idleMs: number): void {
  const W = M.wander;
  if (idleMs > W.idleMs && t > st.wander.at) st.wander = { x: rnd(-0.6, 0.6), y: rnd(-0.3, 0.3), at: t + rnd(W.min, W.max) };
  const tgt = idleMs > W.idleMs ? [st.wander.x, st.wander.y] : st.gt;
  spring(st.gx, st.asleep ? 0 : tgt[0]!, dt, M.spring.gaze);
  spring(st.gy, st.asleep ? 0 : tgt[1]!, dt, M.spring.gaze);
}

/** Parpadeo a intervalos irregulares. */
function blink(st: State, t: number, dt: number): void {
  if (st.blink < 0 && t > st.blinkAt) st.blink = 0;
  if (st.blink < 0) return;
  st.blink += dt;
  if (st.blink > M.blink.ms / 1000) {
    st.blink = -1;
    st.blinkAt = t + rnd(M.blink.min, M.blink.max);
  }
}

/** Salto: despegue tras la anticipación, gravedad y aplastamiento al aterrizar con su onda. */
function jump(st: State, t: number, dt: number): void {
  const sp = st.spr;
  if (st.pend > 0) {
    st.pend -= dt;
    if (st.pend <= 0) {
      st.jump.v = st.pow;
      sp.sy.v += M.hop.stretch;
      sp.sx.v -= M.hop.stretch * 0.6;
    }
  }
  if (st.jump.y <= 0 && st.jump.v <= 0) return;
  st.jump.v -= M.hop.g * dt;
  st.jump.y += st.jump.v * dt;
  if (st.jump.y > 0) return;
  const v = Math.abs(st.jump.v);
  st.jump = { y: 0, v: 0 };
  sp.sy.v -= v * 2.4;
  sp.sx.v += v * 1.6;
  st.rings.push({ t0: t, a: Math.min(1, v / 1.4) });
}

/** Eventos periódicos por estado (chispas al trabajar, «z» al dormir) y vida de las partículas. */
function events(st: State, mood: Mood, t: number, dt: number): void {
  st.ev -= dt;
  if (st.ev <= 0) {
    if (mood === 'running') {
      st.part.push({ x: st.tip.x, y: st.tip.y, vx: rnd(-0.28, 0.28), vy: rnd(-0.75, -0.45), r: 0.03, g: 1.7, life: 1.1 });
      st.ev = rnd(0.7, 1.3);
    } else if (mood === 'idle' && st.asleep) {
      st.zs.push({ x: st.fp.x + st.fp.r * 0.6, y: st.fp.y - st.fp.r * 0.9, life: 2.6, max: 2.6 });
      st.ev = 2.2;
    } else st.ev = 1;
  }
  st.rings = st.rings.filter((r) => t - r.t0 < 0.9);
  for (let i = st.part.length - 1; i >= 0; i--) {
    const p = st.part[i]!;
    p.life -= dt;
    p.vy += p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.life <= 0) st.part.splice(i, 1);
  }
  for (let i = st.zs.length - 1; i >= 0; i--) {
    const z = st.zs[i]!;
    z.life -= dt;
    z.x += 0.03 * dt;
    z.y -= 0.075 * dt;
    if (z.life <= 0) st.zs.splice(i, 1);
  }
}

/**
 * Esferas ya deformadas (squash, inclinación, retraso) más las perlas extra: órbita, «!», amigas, perlas de error y partículas.
 *
 * @param st estado vivo (se actualizan `fp`, `tip` y el retraso de cada pieza).
 * @param t tiempo en segundos.
 * @param dt paso en segundos.
 * @param snap `true` coloca las piezas sin retraso.
 * @param big `true` añade los detalles de la versión grande.
 * @returns las esferas en coordenadas unitarias.
 */
export function pieces(st: State, t: number, dt: number, snap: boolean, big: boolean): Piece[] {
  const { kind, mood } = st;
  const sp = st.spr;
  const P = M.pose[mood];
  const rr = Math.sqrt((sp.sx.x + sp.sy.x) / 2);
  const sh = sp.lean.x + st.gx.x * 0.22;
  const L = M.spring.lag;
  const shv = st.shiver > 0 ? Math.sin(t * 55) * 0.012 * st.shiver : 0;
  const out: Piece[] = [];
  SHAPES[kind](t, mood, st).forEach(([x, y, r, lag = true], i) => {
    const X = 0.5 + (x - 0.5) * sp.sx.x + sh * (FLOOR - y) * 0.35 + shv;
    const Y = FLOOR + (y - FLOOR) * sp.sy.x - st.jump.y;
    const p = st.px[i] ?? (st.px[i] = { x: X, y: Y, vx: 0, vy: 0 });
    if (!lag || snap) {
      p.x = X;
      p.y = Y;
      p.vx = p.vy = 0;
    } else {
      const w = Math.max(9, L.w + 1 - i * 2.5);
      p.vx += (w * w * (X - p.x) - 2 * L.z * w * p.vx) * dt;
      p.vy += (w * w * (Y - p.y) - 2 * L.z * w * p.vy) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    out.push({ x: 0.5 + (p.x - 0.5) * SCALE, y: FLOOR + (p.y - FLOOR) * SCALE, r: r * rr * SCALE * (1 + Math.sin(t * 4.1 + i * 1.7) * P.wob) });
  });
  const face = out[FACE_PIECE[kind]]!;
  st.fp = face;
  const top = out[kind === 'gota' ? 2 : kind === 'mojon' ? 5 : 0]!;
  st.tip = { x: top.x, y: top.y - (kind === 'perilla' ? top.r * 1.1 : top.r * 0.5) };
  extras(st, out, t, big);
  return out;
}

/** Perlas extra del estado: órbita al trabajar, «!» al esperar, amigas (grande), perlas caídas al fallar y partículas. */
function extras(st: State, out: Piece[], t: number, big: boolean): void {
  const { kind, mood } = st;
  if (mood === 'running') {
    for (let i = 0; i < 3; i++) {
      const a = t * 1.7 + (i * Math.PI * 2) / 3;
      out.push({ x: 0.5 + Math.cos(a) * 0.43, y: 0.5 + Math.sin(a) * 0.1 - Math.abs(Math.sin(a)) * 0.04 - st.jump.y * SCALE, r: 0.04 });
    }
  }
  if (st.mark > 0.03) {
    const by = Math.sin(t * 5) * 0.012;
    for (const [y, r] of [[0.08, 0.03], [0.115, 0.028], [0.15, 0.026], [0.185, 0.024], [0.265, 0.03]] as const) out.push({ x: 0.84, y: y + by, r: r * st.mark });
  }
  if (big && (mood === 'idle' || mood === 'waiting')) {
    for (const [i, x] of [[0, 0.13], [1, 0.9]] as const) out.push({ x, y: 0.62 + Math.sin(t * 1.6 + i * 2.4) * 0.03, r: 0.032 });
  }
  if (mood === 'error') {
    const drops = big ? [[-0.36, 0.045], [0.4, 0.035], [-0.14, 0.03], [0.3, 0.025], [-0.26, 0.022], [0.12, 0.028]] : [[-0.36, 0.045], [0.4, 0.035], [-0.14, 0.03], [0.3, 0.025]];
    drops.forEach(([dx, r], i) => {
      const tt = st.errT - i * 0.08;
      if (tt < 0) return;
      const bounce = Math.abs(Math.sin(tt * 9)) * Math.exp(-tt * 3.2) * 0.3 * (kind === 'perilla' && i < 2 ? 0 : 1);
      out.push({ x: 0.5 + dx! * (1 - Math.exp(-tt * 6)), y: FLOOR - r! - bounce, r: r! });
    });
  }
  for (const p of st.part) out.push({ x: p.x, y: p.y, r: p.r * Math.min(1, p.life / 0.3) });
}
