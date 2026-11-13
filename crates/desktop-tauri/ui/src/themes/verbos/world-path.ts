/**
 * Lógica pura de los cabos del Mundo Verbos: longitud acumulada de un trazado [x, z] y punto a una distancia dada
 * (para que monedas y botellas viajen por él), más el reparto determinista de objetos a lo largo del cabo.
 * Sin three ni DOM.
 */

/** Trazado medido: puntos y longitud acumulada hasta cada vértice. */
export interface MeasuredPath {
  pts: readonly (readonly [number, number])[];
  cum: readonly number[];
  total: number;
}

/** Punto de un trazado y dirección unitaria del tramo (se escribe en un objeto reutilizable). */
export interface PathSample {
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/**
 * Mide un trazado.
 *
 * @param pts vértices [x, z].
 * @returns puntos, longitudes acumuladas y largo total (0 con menos de dos puntos).
 */
export function measurePath(pts: readonly (readonly [number, number])[]): MeasuredPath {
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, total: cum[cum.length - 1] ?? 0 };
}

/**
 * Muestrea el trazado a una distancia desde su inicio; el recorrido es cíclico.
 *
 * @param path trazado medido (con al menos un tramo de largo no nulo).
 * @param s distancia desde el inicio (cualquier valor; se reduce módulo el largo total).
 * @param out destino reutilizable.
 * @returns el mismo `out`.
 */
export function samplePath(path: MeasuredPath, s: number, out: PathSample): PathSample {
  if (path.total <= 1e-9) {
    const p = path.pts[0] ?? [0, 0];
    return Object.assign(out, { x: p[0], z: p[1], dx: 1, dz: 0 });
  }
  const d = ((s % path.total) + path.total) % path.total;
  let i = 1;
  while (i < path.cum.length - 1 && path.cum[i] < d) i += 1;
  const a = path.pts[i - 1];
  const b = path.pts[i];
  const len = path.cum[i] - path.cum[i - 1];
  const k = len > 1e-9 ? (d - path.cum[i - 1]) / len : 0;
  const ux = len > 1e-9 ? (b[0] - a[0]) / len : 1;
  const uz = len > 1e-9 ? (b[1] - a[1]) / len : 0;
  out.x = a[0] + (b[0] - a[0]) * k;
  out.z = a[1] + (b[1] - a[1]) * k;
  out.dx = ux;
  out.dz = uz;
  return out;
}

/**
 * Reparte objetos a lo largo de un cabo con una fase determinista por semilla.
 *
 * @param total largo del cabo.
 * @param spacing separación objetivo entre objetos.
 * @param seed semilla del cabo (cambia la fase de salida).
 * @returns distancias iniciales (vacío si el cabo no tiene largo).
 */
export function spreadOffsets(total: number, spacing: number, seed: number): number[] {
  if (total <= 1e-9 || spacing <= 0) return [];
  const n = Math.max(1, Math.round(total / spacing));
  const phase = ((Math.sin(seed * 12.9898 + 78.233) * 43758.5453) % 1 + 1) % 1;
  return Array.from({ length: n }, (_, i) => ((i + phase) / n) * total);
}
