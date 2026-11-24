/**
 * Modelo puro de la mascota de Neo Wiwo (sin three.js ni DOM): poses por estado, traducción del ánimo de la interfaz y
 * mirada de reposo. Lo usan `controller.ts` y las pruebas.
 */
import type { MascotState } from '../../../features/shell/mascot.ts';
import { MOTION } from '../motion.config.ts';

/** Estados que dibuja el orbe (el ánimo `ok` descansa y `killed` se rompe como un error). */
export type OrbMood = 'running' | 'waiting' | 'idle' | 'error';
/** Variante visual de la mascota. */
export type OrbKind = 'orb' | 'prism' | 'lens';

/** Pose objetivo de un estado: cuerpo, anillos, cara y gestos. */
export interface Pose {
  err: number; glow: number; speed: number; wobble: number; jit: number; fracture: number;
  ring: number; ringSpeed: number; ask: number; scale: number; dust: number;
  lid: number; size: number; happy: number; open: number; brow: number; tilt: number;
  bulb: number; bulbRate: number; dots: number; qm: number; zz: number; stars: number; spark: number;
}

export const PRESETS: Readonly<Record<OrbMood, Pose>> = {
  running: { err: 0, glow: 0.9, speed: 1.7, wobble: 1, jit: 0, fracture: 0, ring: 1, ringSpeed: 1.8, ask: 0, scale: 1, dust: 1, lid: 0.28, size: 1, happy: 0.12, open: 0, brow: -0.25, tilt: 0.04, bulb: 1, bulbRate: 6, dots: 1, qm: 0, zz: 0, stars: 0, spark: 1 },
  waiting: { err: 0, glow: 1, speed: 0.7, wobble: 0.55, jit: 0, fracture: 0, ring: 0.85, ringSpeed: 0.6, ask: 1, scale: 1.05, dust: 0.55, lid: 0, size: 1.28, happy: -0.08, open: 0.7, brow: 1, tilt: 0.22, bulb: 1, bulbRate: 2.6, dots: 0, qm: 1, zz: 0, stars: 0, spark: 0.6 },
  idle: { err: 0, glow: 0.32, speed: 0.35, wobble: 0.3, jit: 0, fracture: 0, ring: 0.4, ringSpeed: 0.22, ask: 0, scale: 0.92, dust: 0.25, lid: 0.12, size: 0.95, happy: 0.9, open: 0, brow: 0, tilt: -0.04, bulb: 0.35, bulbRate: 0.8, dots: 0, qm: 0, zz: 1, stars: 0, spark: 0.55 },
  error: { err: 1, glow: 0.45, speed: 2.6, wobble: 2.2, jit: 1, fracture: 0.22, ring: 0.18, ringSpeed: 0.12, ask: 0, scale: 0.94, dust: 0.08, lid: 0, size: 1, happy: -1, open: 0, brow: 0.5, tilt: -0.2, bulb: 0.9, bulbRate: 15, dots: 0, qm: 0, zz: 0, stars: 1, spark: 0 },
};

const MOOD_OF: Readonly<Record<MascotState, OrbMood>> = { running: 'running', waiting: 'waiting', idle: 'idle', ok: 'idle', error: 'error', killed: 'error' };

/**
 * Estado del orbe para el ánimo de la interfaz.
 *
 * @param mood ánimo de la mascota.
 * @returns `running`, `waiting`, `idle` o `error`.
 */
export function orbMoodOf(mood: MascotState): OrbMood {
  return MOOD_OF[mood];
}

/**
 * Variante del orbe a partir de un `kind` cualquiera.
 *
 * @param kind identificador de mascota.
 * @returns `prism`, `lens` o, para cualquier otro valor, `orb`.
 */
export function orbKindOf(kind: string | undefined): OrbKind {
  return kind === 'prism' || kind === 'lens' ? kind : 'orb';
}

/** Recorrido de la mirada mientras trabaja y nadie mueve el cursor. */
const SCAN = [-0.85, 0.4, -0.35, 0.85, 0.05] as const;

/**
 * Hacia dónde mira el orbe: al cursor si estuvo activo hace poco; si no, el gesto de su estado (leer, esperar, dormir o
 * temblar). Las coordenadas van de -1 a 1.
 *
 * @param mood estado del orbe.
 * @param t tiempo propio de la mascota, en segundos.
 * @param awake `true` si el cursor se movió dentro de `look.wake` segundos.
 * @param toPointer dirección normalizada hacia el cursor (-1..1 en cada eje, y hacia arriba positivo).
 * @returns objetivo `[x, y]` de la mirada.
 */
export function lookGoal(mood: OrbMood, t: number, awake: boolean, toPointer: readonly [number, number]): [number, number] {
  if (mood === 'running' && !awake) {
    const step = Math.max(0, Math.floor(t / MOTION.mascot.look.scan));
    return [SCAN[step % SCAN.length], -0.22 + (step % 2) * 0.1];
  }
  if (mood === 'error') return [Math.sin(t * 17) * 0.35, Math.cos(t * 23) * 0.25];
  if (mood === 'waiting' && !awake) return [0, 0.12];
  if (mood === 'idle' && !awake) return [0, -0.3];
  return [toPointer[0], toPointer[1]];
}

/**
 * Vector hacia el cursor acotado a longitud 1.
 *
 * @param dx distancia horizontal al centro de la mascota, en píxeles.
 * @param dy distancia vertical (positiva hacia abajo), en píxeles.
 * @returns `[x, y]` con y positiva hacia arriba.
 */
export function pointerVector(dx: number, dy: number): [number, number] {
  const range = MOTION.mascot.look.range;
  const nx = dx / range;
  const ny = dy / range;
  const len = Math.hypot(nx, ny) || 1;
  const k = Math.min(1, len) / len;
  return [nx * k, -ny * k];
}

/**
 * Instante del siguiente parpadeo.
 *
 * @param t instante actual, en segundos.
 * @param double `true` si toca un parpadeo doble (el segundo llega enseguida).
 * @param rnd número aleatorio en [0, 1).
 * @returns instante del próximo parpadeo.
 */
export function nextBlinkAt(t: number, double: boolean, rnd: number): number {
  const [lo, hi] = MOTION.mascot.blink.every;
  return t + (double ? 0.12 : lo + rnd * (hi - lo));
}

/** Tamaños de la mascota: ancho del orbe y del lienzo (CSS) y de render (píxeles) por figura y hueco. */
export const SIZE_PX = {
  orb: { md: 64, sm: 40, xs: 28 },
  prism: { md: 80, sm: 52, xs: 36 },
  lens: { md: 48, sm: 32, xs: 24 },
} as const;

/** Lienzo respecto al orbe: el cuerpo ocupa la mitad central y el resto deja sitio a anillos, antena y gestos. */
export const CANVAS_SCALE = 2;
/** Píxeles de render por píxel CSS del lienzo. */
export const RENDER_RATIO = 1.5;
