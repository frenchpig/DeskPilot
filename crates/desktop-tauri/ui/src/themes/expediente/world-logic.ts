/**
 * Lógica pura y determinista del Mundo Expediente (sin three ni DOM): reparto de grosores de la pila de carpetas,
 * salto del dado que rueda y recorrido de los hilos. Es lo que se prueba en `world-logic.test.ts`.
 */
import { rand } from './world-kit.ts';

/**
 * Cortes acumulados de la pila: cada carpeta recibe un grosor distinto y todos suman 1.
 *
 * @param n número de carpetas (≥ 1).
 * @param seed semilla del reparto.
 * @returns `n + 1` valores crecientes de 0 a 1.
 */
export function stackCuts(n: number, seed: number): number[] {
  const w = Array.from({ length: n }, (_, i) => 0.6 + rand(seed * 1.37 + i * 3.1) * 1.1);
  const total = w.reduce((a, b) => a + b, 0);
  const cuts = [0];
  for (const x of w) cuts.push(cuts[cuts.length - 1] + x / total);
  cuts[n] = 1;
  return cuts;
}

/** Pose del dado: altura sobre su posición de reposo y giros (radianes). */
export interface DiePose {
  y: number;
  rz: number;
  ry: number;
}

/** Duración de un salto del dado, en segundos. */
export const HOP_PERIOD = 0.95;
/** Altura máxima del salto. */
export const HOP_HEIGHT = 0.5;

/**
 * Pose del dado que rueda: salta, gira un cuarto de vuelta por salto y cae siempre sobre una cara.
 *
 * @param t reloj en segundos.
 * @param seed desfase de la torre.
 * @param out pose reutilizable (sin asignar por fotograma).
 * @returns la misma pose, rellenada.
 */
export function dieHop(t: number, seed: number, out: DiePose): DiePose {
  const cycle = t / HOP_PERIOD + seed;
  const k = Math.floor(cycle);
  const p = cycle - k;
  const ease = p * p * (3 - 2 * p);
  out.y = 4 * p * (1 - p) * HOP_HEIGHT;
  out.rz = (k + ease) * (Math.PI / 2);
  out.ry = (k % 4) * 0.35 + ease * 0.2;
  return out;
}

/** Altura del sello de la cubierta en reposo, sobre el tampón. */
export const STAMP_UP = 0.1;

/**
 * Altura del sello en un instante del ciclo de estampado: baja rápido, se queda un momento y sube despacio.
 *
 * @param phase fase del ciclo en [0, 1).
 * @returns altura sobre el tampón, de 0 (apoyado) a `STAMP_UP`.
 */
export function stampHeight(phase: number): number {
  if (phase < 0.12) return STAMP_UP * (1 - phase / 0.12);
  if (phase < 0.2) return 0;
  if (phase < 0.6) return STAMP_UP * ((phase - 0.2) / 0.4);
  return STAMP_UP;
}

/**
 * Redondea las esquinas de un recorrido ortogonal con arcos cuadráticos (el hilo no hace ángulos duros).
 *
 * @param pts vértices [x, z] del trazado.
 * @param radius tramo máximo que se come cada esquina (se acota a la mitad de cada lado).
 * @param steps muestras por esquina.
 * @returns nuevos vértices [x, z]; los extremos se conservan.
 */
export function roundPath(pts: readonly (readonly [number, number])[], radius: number, steps: number): [number, number][] {
  if (pts.length < 3) return pts.map(([x, z]) => [x, z]);
  const out: [number, number][] = [[pts[0][0], pts[0][1]]];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const [px, pz] = pts[i];
    const inLen = Math.hypot(px - pts[i - 1][0], pz - pts[i - 1][1]);
    const outLen = Math.hypot(pts[i + 1][0] - px, pts[i + 1][1] - pz);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 1e-6) {
      out.push([px, pz]);
      continue;
    }
    const sx = px - ((px - pts[i - 1][0]) / inLen) * r;
    const sz = pz - ((pz - pts[i - 1][1]) / inLen) * r;
    const ex = px + ((pts[i + 1][0] - px) / outLen) * r;
    const ez = pz + ((pts[i + 1][1] - pz) / outLen) * r;
    for (let s = 0; s <= steps; s += 1) {
      const u = s / steps;
      const a = (1 - u) * (1 - u);
      const b = 2 * u * (1 - u);
      const c = u * u;
      out.push([a * sx + b * px + c * ex, a * sz + b * pz + c * ez]);
    }
  }
  out.push([pts[pts.length - 1][0], pts[pts.length - 1][1]]);
  return out;
}

/** Recorrido medido de un hilo: puntos, longitudes acumuladas y largo total. */
export interface Meter {
  pts: readonly (readonly [number, number])[];
  cum: number[];
  total: number;
}

/** Punto sobre un hilo y su rumbo (giro sobre Y). */
export interface Spot {
  x: number;
  z: number;
  yaw: number;
}

/**
 * Mide un recorrido poligonal.
 *
 * @param pts vértices [x, z] (al menos dos).
 * @returns el recorrido con sus longitudes acumuladas.
 */
export function measure(pts: readonly (readonly [number, number])[]): Meter {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, total: cum[cum.length - 1] };
}

/**
 * Punto del recorrido a la fracción `u` (se acota a [0, 1]).
 *
 * @param m recorrido medido.
 * @param u fracción de la longitud total.
 * @param out punto reutilizable.
 * @returns el mismo punto, rellenado con posición y rumbo del tramo.
 */
export function pointAt(m: Meter, u: number, out: Spot): Spot {
  const d = Math.min(1, Math.max(0, u)) * m.total;
  let i = 1;
  while (i < m.cum.length - 1 && m.cum[i] < d) i += 1;
  const span = m.cum[i] - m.cum[i - 1] || 1;
  const f = (d - m.cum[i - 1]) / span;
  const [x0, z0] = m.pts[i - 1];
  const [x1, z1] = m.pts[i];
  out.x = x0 + (x1 - x0) * f;
  out.z = z0 + (z1 - z0) * f;
  out.yaw = -Math.atan2(z1 - z0, x1 - x0);
  return out;
}
