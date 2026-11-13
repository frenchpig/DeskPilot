/**
 * Lógica pura (sin DOM ni three) del Mundo Golpe: pseudoaleatorio determinista, modo visual de una torre, muestreo de
 * caminos para los avisos que viajan por los cables, brillo de las bombillas en cadena y pliegues del telón.
 */

/** Modo visual de una torre. */
export type TowerMode = 'error' | 'working' | 'waiting' | 'idle';

/** Punto y dirección unitaria sobre un camino. */
export interface PathSample {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Color numérico a `#rrggbb`. */
export const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Resuelve el modo de una torre: el fallo manda sobre el trabajo y éste sobre la espera. */
export function towerMode(p: { working: boolean; waiting: boolean; broken: boolean }): TowerMode {
  if (p.broken) return 'error';
  if (p.working) return 'working';
  return p.waiting ? 'waiting' : 'idle';
}

/**
 * Longitudes acumuladas de un camino.
 *
 * @param pts vértices [x, z].
 * @returns `cum[i]` = distancia desde el primer vértice hasta el i-ésimo (`cum[0] = 0`).
 */
export function cumulative(pts: readonly (readonly [number, number])[]): number[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  return cum;
}

/**
 * Punto a distancia `s` del inicio de un camino (se acota a sus extremos). Escribe en `out` sin asignar.
 *
 * @param pts vértices [x, z] (al menos dos).
 * @param cum longitudes acumuladas de `cumulative(pts)`.
 * @param s distancia recorrida.
 * @param out destino reutilizable.
 * @returns `out`, con la posición y la dirección unitaria del tramo.
 */
export function sampleAlong(pts: readonly (readonly [number, number])[], cum: readonly number[], s: number, out: PathSample): PathSample {
  const last = pts.length - 1;
  const d = Math.min(Math.max(s, 0), cum[last]);
  let i = 0;
  while (i < last - 1 && cum[i + 1] < d) i += 1;
  const len = cum[i + 1] - cum[i];
  const u = len > 1e-9 ? (d - cum[i]) / len : 0;
  out.x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * u;
  out.z = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * u;
  out.dx = len > 1e-9 ? (pts[i + 1][0] - pts[i][0]) / len : 1;
  out.dz = len > 1e-9 ? (pts[i + 1][1] - pts[i][1]) / len : 0;
  return out;
}

/**
 * Brillo (0–1) de la bombilla `i` de una cadena de `n` que corre como un letrero de teatro.
 *
 * @param i posición de la bombilla.
 * @param n bombillas de la cadena.
 * @param t tiempo en segundos.
 * @param speed bombillas por segundo.
 * @param tail longitud de la estela en bombillas.
 */
export function chaseLevel(i: number, n: number, t: number, speed: number, tail: number): number {
  const head = (t * speed) % n;
  const behind = (((head - i) % n) + n) % n;
  return behind < tail ? 1 - behind / tail : 0;
}

/**
 * Pliegue de un telón: desplazamiento en profundidad y sombreado según la posición horizontal.
 *
 * @param u posición normalizada a lo ancho (0–1).
 * @param folds número de pliegues.
 * @param sway fase del vaivén (radianes).
 * @returns `z` en unidades de mundo (amplitud 1) y `shade` en [0,1] (1 = cresta iluminada).
 */
export function curtainFold(u: number, folds: number, sway: number): { z: number; shade: number } {
  const a = u * folds * Math.PI * 2 + sway;
  const wave = Math.sin(a);
  return { z: wave, shade: 0.5 + 0.5 * Math.cos(a + 0.6) };
}

/** Palabras de nota de rescate (mayúsculas, sin tildes: las fuentes de recortes no siempre las traen). */
export const RANSOM_WORDS: readonly string[] = [
  'ACTO', 'TELON', 'AVISO', 'ROBO', 'LUZ', 'SHOW', 'BIS', 'FIN', 'GOLPE', 'TOMA', 'CODA', 'SALA', 'ESCENA', 'ENTRA', 'MASCARA', 'SOLO',
];

/** Palabra de la fila `row` para una semilla (determinista). */
export function ransomWord(seed: number, row: number): string {
  return RANSOM_WORDS[Math.floor(rand(seed * 17.3 + row * 5.1) * RANSOM_WORDS.length)];
}
