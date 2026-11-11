/**
 * Trazado del Mundo del Consejo: barrios repartidos de forma orgánica alrededor del Ayuntamiento. Cada proyecto es un
 * barrio con su parque y sus edificios (sesiones) en corro; la posición del barrio y la de cada edificio salen de un
 * hash de su nombre/id, así que parecen al azar pero son idénticas cada vez que se reconstruye la escena.
 * Módulo puro (sin DOM ni three): devuelve el mismo `Layout` que el árbol FSN, así que la escena no cambia.
 */
import { capSessions, heightOf, type FsnSession, type Layout, type Slab, type Tower, type Wire } from '../unix/layout.ts';

const ROOT_Z = -3.8;
/** Casillas de la cuadrícula de barrios (con holgura para la plaza de subagentes, que cae al sur de cada edificio). */
const CELL = { x: 8.2, z: 7.8 } as const;
const GRID_Z0 = 1.2;
/** Orden de ocupación de columnas: centro, izquierda, derecha, y así hacia fuera. */
const COLUMNS = [0, -1, 1, -2, 2] as const;
const JITTER = { x: 1.0, z: 0.6 } as const;
const PARK = { w: 1.7, d: 1.5 } as const;
/** Edificios por corro y radio de cada corro (x, z); el segundo corro rodea al primero. */
const RING_SIZE = 5;
const RING_R = [{ x: 2.7, z: 2.1 }, { x: 4.2, z: 3.3 }] as const;
const MIN_DX = 1.9;
const TOWER_JITTER = 0.45;

/**
 * Hash estable de un texto a [0,1): mismas entradas, mismo resultado en cualquier sesión.
 *
 * @param text texto base (nombre de proyecto o id de sesión).
 * @param salt separa varios valores del mismo texto.
 * @returns número en [0,1).
 */
export function hash01(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/**
 * Calcula los barrios, parques, edificios y calles de un conjunto de sesiones.
 *
 * @param all sesiones en el orden del árbol; se usan como máximo `MAX_TOWERS` (la activa siempre entra).
 * @returns raíz, parques, edificios, calles y semianchura.
 */
export function buildCityLayout(all: readonly FsnSession[]): Layout {
  const sessions = capSessions(all);
  const names = [...new Set(sessions.map((s) => s.project))];
  const projects: Slab[] = [];
  const towers: Tower[] = [];
  const wires: Wire[] = [];
  let extent = 3;

  names.forEach((name, i) => {
    const col = COLUMNS[i % COLUMNS.length];
    const row = Math.floor(i / COLUMNS.length);
    const px = round(col * CELL.x + (hash01(name, 1) - 0.5) * 2 * JITTER.x);
    const pz = round(GRID_Z0 + row * CELL.z + (hash01(name, 2) - 0.5) * 2 * JITTER.z);
    projects.push({ name, x: px, z: pz, w: PARK.w, d: PARK.d });

    const phase = hash01(name, 3) * Math.PI * 2;
    const own = sessions.filter((s) => s.project === name);
    const trunk = { left: px, right: px };
    own.forEach((s, j) => {
      const ring = Math.min(RING_R.length - 1, Math.floor(j / RING_SIZE));
      const count = Math.min(RING_SIZE, own.length - ring * RING_SIZE);
      const angle = phase + (((j % RING_SIZE) + (ring ? 0.5 : 0)) / Math.max(count, 3)) * Math.PI * 2;
      const dx = Math.cos(angle) * RING_R[ring].x + (hash01(s.id, 4) - 0.5) * 2 * TOWER_JITTER;
      const dz = Math.sin(angle) * RING_R[ring].z + (hash01(s.id, 5) - 0.5) * 2 * TOWER_JITTER;
      const sx = dx < 0 ? -1 : 1;
      const x = round(px + sx * Math.max(MIN_DX, Math.abs(dx)));
      const z = round(pz + dz);
      const endZ = z > pz ? z - 0.85 : z + 0.85;
      if (sx < 0) trunk.left = Math.min(trunk.left, x);
      else trunk.right = Math.max(trunk.right, x);
      wires.push({ pts: [[x, pz], [x, endZ]] });
      towers.push({ ...s, x, z, h: heightOf(s), path: [[0, ROOT_Z + 0.5], [0, pz], [px, pz], [x, pz], [x, endZ]] });
      extent = Math.max(extent, Math.abs(x) + 1.2);
    });
    wires.push({ pts: [[trunk.left, pz], [trunk.right, pz]] });
    wires.push({ pts: [[0, ROOT_Z + 0.55], [0, pz], [px, pz]] });
    extent = Math.max(extent, Math.abs(px) + PARK.w);
  });

  return { root: { x: 0, z: ROOT_Z }, projects, towers, wires, extent };
}

/** Redondea a centésimas para que el trazado sea idéntico entre plataformas. */
function round(n: number): number {
  return Math.round(n * 100) / 100;
}
