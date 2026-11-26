/**
 * Modelo puro de las mascotas de la bitácora (sin three.js ni DOM): ánimos, expresión de cada ánimo y el estado común que
 * avanza fotograma a fotograma (ánimo mezclado, mirada, hover, squash, salto, parpadeo y eventos). Lo usan `figures.ts`,
 * `controller.ts` y las pruebas.
 */
import type { MascotState } from '../../../features/shell/mascot.ts';
import { MOTION } from '../motion.config.ts';

const MC = MOTION.mascot;

/** Ánimos que dibujan las figuras (`ok` descansa como `idle`; `killed` se apaga como `error`). */
export type Mood = 'running' | 'waiting' | 'idle' | 'error';
/** Figuras del catálogo. */
export type Figure = 'malvavisco' | 'sonda' | 'fogata';
/** Cara de un ánimo: apertura de ojos, sonrisa, boca abierta, cejas, mejillas y ojos en X. */
export interface Expr { open: number; smile: number; mouth: number; brow: number; cheek: number; x: number }
/** Peso (0..1) de cada ánimo; suman 1 en reposo y se mezclan al cambiar. */
export type Weights = Record<Mood, number>;
/** Entrada del usuario sobre la mascota. */
export interface Input { lx: number; ly: number; hover: boolean; boop: boolean; lastMove: number }
/** Eventos de un fotograma. */
export interface Events { error: boolean; boop: boolean; swap: boolean; crackle: boolean }
/** Estado común que reciben las figuras. */
export interface State {
  t: number; dt: number; mood: Mood | ''; w: Weights; e: Expr; look: { x: number; y: number }; hov: number;
  sq: number; sqv: number; hop: number; hv: number; sx: number; sy: number; blink: number; bt: number; nextBlink: number; nextCrackle: number; ev: Events;
}

export const EXPR: Readonly<Record<Mood, Expr>> = {
  running: { open: 0.95, smile: 0.75, mouth: 0.22, brow: -0.3, cheek: 0.7, x: 0 },
  waiting: { open: 1.2, smile: -0.2, mouth: 0.3, brow: 0.95, cheek: 0.3, x: 0 },
  idle: { open: 0.1, smile: 0.4, mouth: 0, brow: 0.15, cheek: 0.85, x: 0 },
  error: { open: 0, smile: -1, mouth: 0.18, brow: 0.9, cheek: 0, x: 1 },
};
export const MOODS: readonly Mood[] = ['running', 'waiting', 'idle', 'error'];

const MOOD_OF: Readonly<Record<MascotState, Mood>> = { running: 'running', waiting: 'waiting', idle: 'idle', ok: 'idle', error: 'error', killed: 'error' };
const FIGURES: readonly Figure[] = ['malvavisco', 'sonda', 'fogata'];

/** Limita `v` al rango [a, b]. */
export const clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
/** Acerca `c` a `g` con una tasa exponencial `r` durante `dt` segundos. */
export const damp = (c: number, g: number, r: number, dt: number): number => c + (g - c) * (1 - Math.exp(-r * dt));
/** Número al azar en [a, b). */
export const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/**
 * Ánimo que dibujan las figuras para el ánimo de la interfaz.
 *
 * @param mood ánimo de la mascota.
 * @returns `running`, `waiting`, `idle` o `error`.
 */
export function moodOf(mood: MascotState): Mood {
  return MOOD_OF[mood];
}

/**
 * Figura de un `kind` del manifiesto.
 *
 * @param kind identificador (`bitacora-malvavisco`, `bitacora-sonda`, `bitacora-fogata`).
 * @returns la figura; cualquier otro valor cae en el malvavisco.
 */
export function figureOf(kind: string | undefined): Figure {
  const name = (kind ?? '').replace(/^bitacora-/, '');
  return FIGURES.find((f) => f === name) ?? 'malvavisco';
}

/**
 * Estado inicial de una mascota, en reposo.
 *
 * @returns estado con el ánimo `idle` y los temporizadores sembrados al azar.
 */
export function newState(): State {
  return {
    t: Math.random() * 10, dt: 0, mood: '', w: { running: 0, waiting: 0, idle: 1, error: 0 }, e: { ...EXPR.idle }, look: { x: 0, y: 0 }, hov: 0,
    sq: 0, sqv: 0, hop: 0, hv: 0, sx: 1, sy: 1, blink: 0, bt: -1, nextBlink: rnd(MC.blink[0], MC.blink[1]), nextCrackle: rnd(MC.crackle[0], MC.crackle[1]),
    ev: { error: false, boop: false, swap: false, crackle: false },
  };
}

/**
 * Avanza los pesos de ánimo y la expresión mezclada.
 *
 * @param S estado a actualizar.
 * @param dt segundos del paso.
 * @param mood ánimo objetivo.
 * @param still `true` si no hay movimiento: los pesos saltan al objetivo.
 */
function blendMood(S: State, dt: number, mood: Mood, still: boolean): void {
  for (const m of MOODS) S.w[m] = still ? (m === mood ? 1 : 0) : damp(S.w[m], m === mood ? 1 : 0, MC.blend, dt);
  for (const f of Object.keys(EXPR.idle) as (keyof Expr)[]) S.e[f] = MOODS.reduce((a, m) => a + S.w[m] * EXPR[m][f], 0);
}

/**
 * Avanza el muelle de squash, el salto y la escala resultante.
 *
 * @param S estado a actualizar.
 * @param dt segundos del paso.
 */
function spring(S: State, dt: number): void {
  S.sqv += (-MC.boop.k * S.sq - MC.boop.c * S.sqv) * dt;
  S.sq += S.sqv * dt;
  if (S.hv !== 0 || S.hop > 0) {
    S.hv -= MC.boop.gravity * dt;
    S.hop += S.hv * dt;
    if (S.hop <= 0) {
      if (S.hv < -1.2) { S.sq = clamp(-S.hv * 0.14); S.sqv = 0; }
      S.hop = 0;
      S.hv = 0;
    }
  }
  S.sy = 1 - S.sq * 0.26 + clamp(S.hv * 0.012, -0.1, 0.14);
  S.sx = 1 / Math.sqrt(S.sy);
}

/**
 * Avanza el parpadeo y el temporizador de chisporroteo.
 *
 * @param S estado a actualizar.
 * @param dt segundos del paso.
 */
function blinkAndCrackle(S: State, dt: number): void {
  if (S.bt >= 0) {
    S.bt += dt;
    const p = S.bt / (MC.blinkMs / 1000);
    S.blink = Math.sin(clamp(p) * Math.PI);
    if (p >= 1) { S.bt = -1; S.blink = 0; S.nextBlink = Math.random() < 0.2 ? 0.18 : rnd(MC.blink[0], MC.blink[1]); }
  } else if ((S.nextBlink -= dt) <= 0) S.bt = 0;
  if ((S.nextCrackle -= dt) <= 0) { S.ev.crackle = true; S.nextCrackle = rnd(MC.crackle[0], MC.crackle[1]); }
}

/**
 * Avanza el estado un paso: pesos de ánimo, expresión, muelle de squash, salto, parpadeo, mirada y eventos.
 *
 * @param S estado a actualizar (se modifica).
 * @param dt segundos del paso (0 con movimiento nulo).
 * @param mood ánimo objetivo.
 * @param still `true` si la mascota está quieta: sin mirada, squash ni eventos.
 * @param input cursor, hover y clic pendiente (el clic se consume).
 * @param now marca de tiempo actual en ms (para saber si el cursor se movió hace poco).
 */
export function advance(S: State, dt: number, mood: Mood, still: boolean, input: Input, now: number): void {
  S.dt = dt;
  S.ev = { error: false, boop: false, swap: false, crackle: false };
  if (S.mood !== mood) {
    const first = S.mood === '';
    S.mood = mood;
    if (!first && !still) { S.ev.swap = true; S.ev.error = mood === 'error'; S.sq = MC.boop.swapSquash; S.sqv = 0; S.hv = MC.boop.swapHop; }
  }
  blendMood(S, dt, mood, still);
  if (still) { S.look.x = S.look.y = S.hov = S.sq = S.hop = S.blink = 0; S.sx = S.sy = 1; return; }
  if (input.boop) { input.boop = false; S.sq = MC.boop.squash; S.sqv = 0; S.hv = MC.boop.hop; S.ev.boop = true; }
  spring(S, dt);
  const recent = now - input.lastMove < MC.wanderAfter * 1000;
  S.look.x = damp(S.look.x, recent ? input.lx : Math.sin(S.t * 0.35) * 0.7, MC.lookRate, dt);
  S.look.y = damp(S.look.y, recent ? input.ly : Math.sin(S.t * 0.5 + 1) * 0.4, MC.lookRate, dt);
  S.hov = damp(S.hov, input.hover ? 1 : 0, MC.hoverRate, dt);
  blinkAndCrackle(S, dt);
}
