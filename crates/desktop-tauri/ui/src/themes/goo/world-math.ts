/**
 * Matemática pura del Mundo Goo (sin three ni DOM): azar determinista, perfil de la columna de mercurio de cada
 * torre, muestreo de caminos para el tráfico de los cables y niveles de los pilotos del pedestal.
 */

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Limita `v` al intervalo [0,1]. */
export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Interpolación lineal. */
export function lerp(a: number, b: number, k: number): number {
  return a + (b - a) * k;
}

/** Parte fraccionaria positiva (el resultado queda siempre en [0,1)). */
export function fract(v: number): number {
  return v - Math.floor(v);
}

/** Forma de la columna de mercurio de una torre: pie ancho, cuello fino, copa y ondas que suben. */
export interface ColumnSpec {
  /** Altura del tallo hasta el borde de la copa. */
  len: number;
  neck: number;
  foot: number;
  cup: number;
  /** Amplitud relativa de la onda (0 = liso). */
  amp: number;
  /** Número de onda (rad por unidad de altura). */
  k: number;
  /** Fase de la onda; al crecer, las crestas suben. */
  phase: number;
}

/** Caída del pie y de la copa (unidades de mundo): cuánto se tarda en pasar del radio ancho al del cuello. */
const FOOT_DECAY = 0.14;
const CUP_DECAY = 0.1;
/** Profundidad del menisco cóncavo que cierra la copa. */
const DISH_DEPTH = 0.05;

/**
 * Radio de la columna a la altura `y`.
 *
 * @param y altura sobre el pedestal, en [0, len].
 * @param s forma de la columna.
 * @returns radio en unidades de mundo (nunca negativo).
 */
export function columnRadius(y: number, s: ColumnSpec): number {
  const u = clamp01(y / s.len);
  const base = s.neck + (s.foot - s.neck) * Math.exp(-y / FOOT_DECAY) + (s.cup - s.neck) * Math.exp(-(s.len - y) / CUP_DECAY);
  return Math.max(0.01, base * (1 + s.amp * Math.sin(Math.PI * u) * Math.sin(y * s.k - s.phase)));
}

/**
 * Rellena el perfil (radio, altura) de la columna: `rings` anillos a lo largo del tallo, con más densidad en los
 * extremos, y `dish` anillos que cierran la copa con un menisco cóncavo.
 *
 * @param s forma de la columna.
 * @param rings anillos del tallo (≥ 2).
 * @param dish anillos del menisco (≥ 1).
 * @param rr salida: radios (longitud `rings + dish`).
 * @param yy salida: alturas (longitud `rings + dish`).
 */
export function columnProfile(s: ColumnSpec, rings: number, dish: number, rr: Float32Array, yy: Float32Array): void {
  for (let k = 0; k < rings; k += 1) {
    const u = k / (rings - 1);
    const y = s.len * (0.5 - 0.5 * Math.cos(Math.PI * u));
    rr[k] = columnRadius(y, s);
    yy[k] = y;
  }
  const rim = rr[rings - 1];
  for (let j = 1; j <= dish; j += 1) {
    const f = j / dish;
    rr[rings - 1 + j] = rim * (1 - f);
    yy[rings - 1 + j] = s.len - DISH_DEPTH * f * (2 - f);
  }
}

/**
 * Normales (radial, vertical) de cada anillo de un perfil, por diferencias centrales.
 *
 * @param rr radios del perfil.
 * @param yy alturas del perfil.
 * @param count número de anillos válidos.
 * @param nr salida: componente radial (unitaria junto a `ny`).
 * @param ny salida: componente vertical.
 */
export function profileNormals(rr: Float32Array, yy: Float32Array, count: number, nr: Float32Array, ny: Float32Array): void {
  for (let k = 0; k < count; k += 1) {
    const a = Math.max(0, k - 1);
    const b = Math.min(count - 1, k + 1);
    const tr = rr[b] - rr[a];
    const ty = yy[b] - yy[a];
    const l = Math.hypot(tr, ty) || 1;
    nr[k] = ty / l;
    ny[k] = -tr / l;
  }
}

/** Camino con longitudes acumuladas. */
export interface PathMetric {
  pts: readonly (readonly [number, number])[];
  /** Longitud acumulada hasta cada vértice (`cum[0] = 0`). */
  cum: number[];
  total: number;
}

/**
 * Mide un camino [x, z].
 *
 * @param pts vértices del camino.
 * @returns el camino con sus longitudes acumuladas.
 */
export function measurePath(pts: readonly (readonly [number, number])[]): PathMetric {
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, total: cum[cum.length - 1] };
}

/**
 * Punto del camino a la distancia `d` del inicio (acotada a [0, total]).
 *
 * @param m camino medido.
 * @param d distancia recorrida.
 * @param out salida: posición [x, z] (se reutiliza).
 */
export function samplePath(m: PathMetric, d: number, out: { x: number; z: number }): void {
  const n = m.pts.length;
  if (n === 0) return;
  if (n === 1 || m.total <= 0) {
    out.x = m.pts[0][0];
    out.z = m.pts[0][1];
    return;
  }
  const at = Math.min(Math.max(d, 0), m.total);
  let i = 1;
  while (i < n - 1 && m.cum[i] < at) i += 1;
  const seg = m.cum[i] - m.cum[i - 1];
  const f = seg > 0 ? (at - m.cum[i - 1]) / seg : 0;
  out.x = lerp(m.pts[i - 1][0], m.pts[i][0], f);
  out.z = lerp(m.pts[i - 1][1], m.pts[i][1], f);
}

/** Estado suavizado de una torre que modula los pilotos del pedestal. */
export interface TickState {
  work: number;
  wait: number;
  err: number;
  active: number;
}

/**
 * Brillo [0,1] del piloto `i` de `n` en el anillo del pedestal: persecución al trabajar, pulso al esperar, parpadeo
 * al fallar y respiración en reposo.
 *
 * @param i índice del piloto.
 * @param n número de pilotos.
 * @param t reloj en segundos.
 * @param s estado suavizado de la torre.
 * @param seed desfase propio de la torre.
 * @returns brillo del piloto.
 */
export function tickLevel(i: number, n: number, t: number, s: TickState, seed: number): number {
  const chase = Math.pow(Math.max(0, Math.cos((i / n - fract(t * 0.45 + seed)) * Math.PI * 2)), 6);
  const pulse = Math.sin(t * 3 + seed) > 0 ? 1 : 0.3;
  const flick = rand(i * 7 + Math.floor(t * 14) + seed) > 0.4 ? 1 : 0.15;
  const rest = 0.2 + 0.12 * Math.sin(t * 1.1 + (i * Math.PI * 2) / n + seed);
  const calmLevel = lerp(rest, chase, s.work);
  const level = lerp(lerp(calmLevel, pulse * 0.8, s.wait), flick, s.err);
  return clamp01(level + s.active * 0.2);
}
