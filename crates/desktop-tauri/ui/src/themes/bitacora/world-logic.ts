/**
 * Lógica pura del Mundo Bitácora (sin DOM ni three): ruido determinista, estado visual de una torre, brillo de
 * farolillos y muestreo de senderos. La comparten la atmósfera, las torres, los cables y las cubiertas; vive aparte
 * para poder probarla sin escena.
 */

/**
 * Pseudoaleatorio determinista en [0, 1).
 *
 * @param i semilla numérica (cualquier real).
 * @returns el mismo valor siempre para la misma semilla.
 */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Ruido de valor suave y periódico en el tiempo: base de las llamas y los farolillos.
 *
 * @param t tiempo en segundos.
 * @param seed desfase propio de cada llama.
 * @returns valor en [0, 1] sin saltos bruscos.
 */
export function smoothNoise(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return rand(i + seed * 17.3) * (1 - u) + rand(i + 1 + seed * 17.3) * u;
}

/** Estado visual de una torre (de más a menos prioritario). */
export type TowerLook = 'error' | 'working' | 'waiting' | 'idle';

/** Subconjunto de `TowerPulse` que decide el aspecto. */
export interface LookInput {
  working: boolean;
  waiting: boolean;
  broken: boolean;
  active: boolean;
  dim: boolean;
}

/**
 * Resume el pulso de una torre en un único estado visual.
 *
 * @param p estado de la torre.
 * @returns `error` si falla, `working` si trabaja, `waiting` si espera, `idle` en otro caso.
 */
export function towerLook(p: Pick<LookInput, 'working' | 'waiting' | 'broken'>): TowerLook {
  if (p.broken) return 'error';
  if (p.working) return 'working';
  if (p.waiting) return 'waiting';
  return 'idle';
}

/**
 * Brillo del farol de una torre según su estado.
 *
 * @param p estado de la torre.
 * @param t tiempo en segundos.
 * @param seed desfase propio de la torre.
 * @param calm movimiento reducido: el farol queda fijo.
 * @returns intensidad en [0.05, 1.5]; `dim` lo atenúa y `active` lo realza.
 */
export function lanternLevel(p: LookInput, t: number, seed: number, calm: boolean): number {
  const look = towerLook(p);
  let level: number;
  if (calm) level = look === 'idle' ? 0.5 : 0.85;
  else if (look === 'working') level = 0.82 + 0.22 * smoothNoise(t * 7, seed) + 0.1 * Math.sin(t * 19 + seed);
  else if (look === 'waiting') level = 0.5 + 0.5 * (0.5 + 0.5 * Math.sin(t * 2.6 + seed));
  else if (look === 'error') level = rand(Math.floor(t * 13) + seed * 5) > 0.4 ? 1 : 0.2;
  else level = 0.42 + 0.14 * Math.sin(t * 1.1 + seed);
  if (p.active) level *= 1.2;
  if (p.dim) level *= 0.4;
  return Math.min(1.5, Math.max(0.05, level));
}

/** Sendero con longitudes acumuladas para muestrear posiciones por distancia. */
export interface Trail {
  pts: readonly (readonly [number, number])[];
  /** Distancia acumulada hasta cada vértice (`cum[0] = 0`). */
  cum: readonly number[];
  /** Longitud total. */
  len: number;
}

/**
 * Prepara un sendero para muestrearlo.
 *
 * @param pts vértices [x, z] del trazado.
 * @returns el sendero con distancias acumuladas.
 */
export function makeTrail(pts: readonly (readonly [number, number])[]): Trail {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] ?? 0 };
}

/**
 * Posición y rumbo en una distancia del sendero (sin crear objetos: escribe en `out`).
 *
 * @param trail sendero preparado con `makeTrail`.
 * @param dist distancia desde el inicio; se envuelve en `[0, len)`.
 * @param out recibe `[x, z, yaw]` con `yaw` en el sentido de `Object3D.rotation.y`.
 */
export function sampleTrail(trail: Trail, dist: number, out: Float32Array | number[]): void {
  const { pts, cum, len } = trail;
  if (pts.length < 2 || len <= 0) {
    out[0] = pts[0]?.[0] ?? 0;
    out[1] = pts[0]?.[1] ?? 0;
    out[2] = 0;
    return;
  }
  const s = ((dist % len) + len) % len;
  let k = 1;
  while (k < cum.length - 1 && cum[k] < s) k += 1;
  const [x0, z0] = pts[k - 1];
  const [x1, z1] = pts[k];
  const seg = cum[k] - cum[k - 1] || 1;
  const u = (s - cum[k - 1]) / seg;
  out[0] = x0 + (x1 - x0) * u;
  out[1] = z0 + (z1 - z0) * u;
  out[2] = -Math.atan2(z1 - z0, x1 - x0);
}

/**
 * Fase de un ciclo con tramos (aparecer, mantener, desvanecer, descansar): se usa en las constelaciones.
 *
 * @param t tiempo en segundos.
 * @param period duración total del ciclo.
 * @param offset desfase del ciclo.
 * @param parts proporciones [aparecer, mantener, desvanecer] del ciclo (el resto es descanso).
 * @returns `draw` (0..1 trazado), `alpha` (0..1 opacidad).
 */
export function cyclePhase(t: number, period: number, offset: number, parts: readonly [number, number, number]): { draw: number; alpha: number } {
  const u = (((t + offset) % period) + period) % period / period;
  const [a, h, f] = parts;
  if (u < a) return { draw: u / a, alpha: 1 };
  if (u < a + h) return { draw: 1, alpha: 1 };
  if (u < a + h + f) return { draw: 1, alpha: 1 - (u - a - h) / f };
  return { draw: 0, alpha: 0 };
}
