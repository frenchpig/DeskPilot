/**
 * Trazado del navegador de archivos FSN de «unix»: raíz → proyectos → sesiones, con cables en el suelo.
 * Módulo puro (sin DOM ni three): lo comparten el paisaje WebGL y el plano isométrico de reserva.
 */

/** Sesión tal como la ve el paisaje (se lee del árbol de la interfaz). */
export interface FsnSession {
  id: string;
  project: string;
  label: string;
  /** `SessionStatus` de la sesión: busy, waiting, idle, ended, interrupted o starting. */
  status: string;
  active: boolean;
  /** Subagentes en curso de la sesión. */
  subs: number;
}

/** Torre de una sesión, ya colocada. */
export interface Tower extends FsnSession {
  x: number;
  z: number;
  /** Altura de mundo según estado (más 0,35 si es la activa). */
  h: number;
  /** Camino raíz → proyecto → torre, en pares [x, z]. */
  path: [number, number][];
}

/** Losa de un proyecto. */
export interface Slab {
  name: string;
  x: number;
  z: number;
  w: number;
  d: number;
}

/** Cable: polilínea en el suelo. */
export interface Wire {
  pts: [number, number][];
}

/** Resultado de `buildLayout`. */
export interface Layout {
  root: { x: number; z: number };
  projects: Slab[];
  towers: Tower[];
  wires: Wire[];
  /** Mitad de la anchura total, para alejar la cámara cuando hay muchas torres. */
  extent: number;
}

/** Separación entre torres y posiciones de las tres filas del árbol (unidades de mundo). */
export const SPACING = 1.9;
export const ROW_Z = { root: -3.8, project: 0, session: 3.4 } as const;
const PROJECT_GAP = 1.1;
/** Más allá de estas torres no se dibuja nada: el panel es pequeño y el resto no se distinguiría. */
export const MAX_TOWERS = 18;

/** Altura de torre por estado de sesión. */
export const TOWER_H: Readonly<Record<string, number>> = { busy: 1.5, waiting: 1.2, idle: 0.9, ended: 1.0, interrupted: 0.8, starting: 0.9 };

/**
 * Calcula el árbol de un conjunto de sesiones.
 *
 * @param all sesiones en el orden del árbol de la interfaz; se usan como máximo `MAX_TOWERS` (la activa siempre entra).
 * @returns raíz, losas de proyecto, torres, cables y anchura.
 */
export function buildLayout(all: readonly FsnSession[]): Layout {
  const sessions = capSessions(all);
  const names = [...new Set(sessions.map((s) => s.project))];
  const widths = names.map((n) => sessions.filter((s) => s.project === n).length * SPACING);
  const total = widths.reduce((a, b) => a + b, 0) + PROJECT_GAP * Math.max(0, names.length - 1);
  let cursor = -total / 2;
  const projects: Slab[] = [];
  const towers: Tower[] = [];
  const wires: Wire[] = [];
  names.forEach((name, i) => {
    const px = cursor + widths[i] / 2;
    cursor += widths[i] + PROJECT_GAP;
    projects.push({ name, x: px, z: ROW_Z.project, w: widths[i] - 0.3, d: 1.5 });
    const own = sessions.filter((s) => s.project === name);
    const down: [number, number][] = [[0, ROW_Z.root + 0.5], [0, -1.9], [px, -1.9], [px, ROW_Z.project - 0.75]];
    wires.push({ pts: down });
    own.forEach((s, j) => {
      const x = px + (j - (own.length - 1) / 2) * SPACING;
      const pts: [number, number][] = [[px, ROW_Z.project + 0.75], [px, 1.7], [x, 1.7], [x, ROW_Z.session - 0.85]];
      towers.push({ ...s, x, z: ROW_Z.session, h: heightOf(s), path: [...down, ...pts] });
      wires.push({ pts });
    });
  });
  return { root: { x: 0, z: ROW_Z.root }, projects, towers, wires, extent: total / 2 };
}

/**
 * Altura de la torre de una sesión.
 *
 * @param s sesión.
 * @returns la altura del estado, más 0,35 si es la activa.
 */
export function heightOf(s: Pick<FsnSession, 'status' | 'active'>): number {
  return (TOWER_H[s.status] ?? 0.9) + (s.active ? 0.35 : 0);
}

/**
 * Limita las sesiones a `MAX_TOWERS` conservando el orden y la sesión activa.
 *
 * @param sessions todas las sesiones.
 * @returns como mucho `MAX_TOWERS`; si la activa quedaba fuera, sustituye a la última.
 */
export function capSessions(sessions: readonly FsnSession[]): FsnSession[] {
  if (sessions.length <= MAX_TOWERS) return [...sessions];
  const head = sessions.slice(0, MAX_TOWERS);
  const active = sessions.find((s) => s.active);
  if (active && !head.includes(active)) head[MAX_TOWERS - 1] = active;
  return head;
}

/**
 * Acorta una etiqueta con puntos suspensivos.
 *
 * @param label texto original.
 * @param n longitud máxima.
 * @returns el texto, o sus primeros `n - 1` caracteres más «…».
 */
export function shorten(label: string, n: number): string {
  return label.length > n ? `${label.slice(0, n - 1)}…` : label;
}
