/**
 * Subagentes en el paisaje FSN de «unix»: cada uno es un bloque sobre una plaza delante de la torre activa. Módulo puro
 * (sin DOM ni three): lo comparten el paisaje WebGL, el plano SVG de reserva y las pruebas.
 *
 * Los bloques ocupan casillas fijas mientras viven (no saltan cuando otro termina); pasadas `MAX_AGENTS` el resto se
 * resume en un bloque agregado «+N».
 */
import type { SwarmEntry } from '../../lib/theme/swarm-state.svelte.ts';

/** Bloques individuales visibles como máximo; el resto va al bloque agregado. */
export const MAX_AGENTS = 24;
/** Casilla del bloque agregado «+N». */
export const MORE_SLOT = MAX_AGENTS;
/** Casillas totales (individuales más el agregado). */
export const SLOT_COUNT = MAX_AGENTS + 1;
export const AGENT_COLS = 6;
/** Separación entre casillas y distancia de la primera fila al centro de la torre (unidades de mundo). */
export const AGENT_PITCH = { x: 0.62, z: 0.64 } as const;
export const AGENT_Z0 = 2.0;
/** Fila fija del bloque agregado. */
const MORE_ROW = MAX_AGENTS / AGENT_COLS;

/** Estado visible de un subagente. */
export type AgentState = 'working' | 'waiting' | 'failed' | 'done' | 'stopped';

/** Subagente listo para dibujar. */
export interface SwarmDot {
  key: string;
  label: string;
  kind: string;
  state: AgentState;
  /** Acción en curso (edición, comando…); vacío si no hay. */
  tool: string;
}

/** Reparto de subagentes en casillas. */
export interface Assignment {
  /** Una entrada por casilla individual; `null` si está libre. */
  slots: (SwarmDot | null)[];
  /** Subagentes que no caben y van al bloque «+N». */
  overflow: number;
  /** Casilla de cada clave visible (se devuelve en la siguiente llamada para mantener las casillas). */
  map: Map<string, number>;
  /** Casilla del subagente activo más reciente, o -1 si no hay ninguno. */
  newest: number;
}

/** Reparto vacío (sin subagentes). */
export const EMPTY_ASSIGNMENT: Assignment = { slots: Array.from({ length: MAX_AGENTS }, () => null), overflow: 0, map: new Map(), newest: -1 };

/**
 * Estado visible de un subagente.
 *
 * @param done `null` si trabaja; si no, cómo terminó.
 * @param mood ánimo de la raíz: con `waiting` la sesión espera un permiso o una respuesta y sus subagentes en curso también.
 */
export function stateOf(done: string | null, mood: string): AgentState {
  if (done === null) return mood === 'waiting' ? 'waiting' : 'working';
  if (done === 'completed') return 'done';
  return done === 'failed' ? 'failed' : 'stopped';
}

/** `true` si el subagente sigue en curso o necesita atención (sube, brilla o parpadea). */
export function isLive(state: AgentState): boolean {
  return state === 'working' || state === 'waiting' || state === 'failed';
}

/**
 * Convierte las entradas de los paneles en bloques; sin lista pero con subagentes activos (los paneles aún no llegaron)
 * inventa uno anónimo por cada uno para que el paisaje no los pierda.
 *
 * @param entries subagentes de la ronda actual.
 * @param mood ánimo de la raíz.
 * @param subs subagentes activos que publica `data-subagents`.
 */
export function dotsOf(entries: readonly SwarmEntry[], mood: string, subs: number): SwarmDot[] {
  if (entries.length === 0) {
    return Array.from({ length: Math.max(0, subs) }, (_, i) => ({
      key: `anon-${i}`, label: `subagente ${i + 1}`, kind: 'agente', state: stateOf(null, mood), tool: '',
    }));
  }
  return entries.map((e) => ({ key: e.key, label: e.label, kind: e.kind, state: stateOf(e.done, mood), tool: e.tool }));
}

/**
 * Reparte los bloques en casillas conservando las que ya tenían. Si no caben todos, los terminados ceden su sitio a los
 * activos y el resto pasa al agregado.
 *
 * @param prev casillas del reparto anterior (`Assignment.map`).
 * @param dots subagentes en orden de aparición.
 * @returns el nuevo reparto.
 */
export function assignSlots(prev: ReadonlyMap<string, number>, dots: readonly SwarmDot[]): Assignment {
  const ranked = [...dots.filter((d) => isLive(d.state)), ...dots.filter((d) => !isLive(d.state))];
  const visible = ranked.slice(0, MAX_AGENTS);
  const slots: (SwarmDot | null)[] = Array.from({ length: MAX_AGENTS }, () => null);
  const map = new Map<string, number>();
  for (const d of visible) {
    const at = prev.get(d.key);
    if (at !== undefined && at < MAX_AGENTS && slots[at] === null) {
      slots[at] = d;
      map.set(d.key, at);
    }
  }
  let cursor = 0;
  for (const d of visible) {
    if (map.has(d.key)) continue;
    while (slots[cursor] !== null) cursor += 1;
    slots[cursor] = d;
    map.set(d.key, cursor);
  }
  const lastLive = [...dots].reverse().find((d) => isLive(d.state) && map.has(d.key));
  return { slots, overflow: Math.max(0, dots.length - visible.length), map, newest: lastLive ? (map.get(lastLive.key) ?? -1) : -1 };
}

/**
 * Posición de una casilla respecto al centro de la torre activa.
 *
 * @param slot casilla (0–23 individual, `MORE_SLOT` agregado).
 * @returns desplazamiento en x y z.
 */
export function slotOffset(slot: number): { dx: number; dz: number } {
  if (slot === MORE_SLOT) return { dx: 0, dz: AGENT_Z0 + MORE_ROW * AGENT_PITCH.z };
  const row = Math.floor(slot / AGENT_COLS);
  return { dx: ((slot % AGENT_COLS) - (AGENT_COLS - 1) / 2) * AGENT_PITCH.x, dz: AGENT_Z0 + row * AGENT_PITCH.z };
}

/**
 * Filas de la plaza que hay que dibujar.
 *
 * @param a reparto actual.
 * @returns 0 si no hay nada; si no, filas hasta la última casilla ocupada (más la del agregado si lo hay).
 */
export function plazaRows(a: Assignment): number {
  if (a.overflow > 0) return MORE_ROW + 1;
  const last = a.slots.reduce((acc, d, i) => (d ? i : acc), -1);
  return last < 0 ? 0 : Math.floor(last / AGENT_COLS) + 1;
}

/**
 * Huella del reparto: igual si y solo si no cambió nada que se dibuje.
 *
 * @param a reparto.
 */
export function assignmentSignature(a: Assignment): string {
  return `${a.overflow}|${a.slots.map((d) => (d ? `${d.key}:${d.state}:${d.tool}` : '-')).join(',')}`;
}

/**
 * Cuántos bloques individuales hay dibujados.
 *
 * @param a reparto.
 */
export function shownCount(a: Assignment): number {
  return a.slots.reduce((n, d) => n + (d ? 1 : 0), 0);
}
