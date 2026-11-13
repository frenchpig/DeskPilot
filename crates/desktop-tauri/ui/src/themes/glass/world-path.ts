/**
 * Recorridos sobre polilíneas del suelo (módulo puro, sin three): longitud acumulada y punto a una fracción del
 * camino. Los cables de Glass lo usan para mover los paquetes de luz sin asignar memoria por fotograma.
 */

/** Camino del trazado en pares [x, z]. */
export type Path = readonly (readonly [number, number])[];

/** Camino con las longitudes acumuladas precalculadas. */
export interface Trail {
  pts: Path;
  /** Longitud acumulada al inicio de cada vértice (`cum[0] = 0`). */
  cum: number[];
  /** Longitud total. */
  len: number;
}

/** Punto sobre un camino y rumbo (radianes sobre el plano XZ, `atan2(dz, dx)`) del tramo. */
export interface TrailPoint {
  x: number;
  z: number;
  heading: number;
}

/**
 * Precalcula las longitudes de un camino.
 *
 * @param pts vértices [x, z] (al menos uno).
 * @returns camino con longitudes acumuladas.
 */
export function trailOf(pts: Path): Trail {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  return { pts, cum, len: cum[cum.length - 1] };
}

/**
 * Fracción en [0,1) de un valor cualquiera (envuelve los negativos).
 *
 * @param u valor.
 * @returns `u` módulo 1.
 */
export function wrap01(u: number): number {
  return u - Math.floor(u);
}

/**
 * Punto del camino a una fracción de su longitud.
 *
 * @param tr camino precalculado.
 * @param u fracción en [0,1]; se limita a ese rango.
 * @param out punto donde escribir (se reutiliza).
 * @returns `out` rellenado; un camino sin longitud devuelve su primer vértice con rumbo 0.
 */
export function pointOnTrail(tr: Trail, u: number, out: TrailPoint): TrailPoint {
  const { pts, cum } = tr;
  if (pts.length === 0) {
    out.x = 0;
    out.z = 0;
    out.heading = 0;
    return out;
  }
  if (tr.len <= 0 || pts.length === 1) {
    out.x = pts[0][0];
    out.z = pts[0][1];
    out.heading = 0;
    return out;
  }
  const at = Math.max(0, Math.min(1, u)) * tr.len;
  let i = 1;
  while (i < pts.length - 1 && cum[i] < at) i += 1;
  const span = cum[i] - cum[i - 1];
  const k = span > 0 ? (at - cum[i - 1]) / span : 0;
  const [x0, z0] = pts[i - 1];
  const [x1, z1] = pts[i];
  out.x = x0 + (x1 - x0) * k;
  out.z = z0 + (z1 - z0) * k;
  out.heading = Math.atan2(z1 - z0, x1 - x0);
  return out;
}
