/**
 * Trazado del Mundo del Consejo: una gran avenida baja del Ayuntamiento y cada proyecto es una calle que la cruza, con su
 * parque al norte y sus edificios (sesiones) repartidos a ambos lados, alternando izquierda y derecha desde la avenida.
 * Módulo puro (sin DOM ni three): devuelve el mismo `Layout` que el árbol FSN, así que la escena no cambia.
 */
import { capSessions, heightOf, type FsnSession, type Layout, type Slab, type Tower, type Wire } from '../unix/layout.ts';

const ROOT_Z = -3.8;
/** Primera calle y hueco entre calles consecutivas (deja sitio a la plaza de subagentes de los edificios). */
const FIRST_STREET_Z = -0.6;
const STREET_PITCH = 6.4;
/** Distancia de la avenida al parque y al primer edificio de cada lado. */
const PARK_X = 2.2;
const TOWER_X0 = 2.6;
/** Separación entre edificios de un mismo lado: más ancha que en el árbol FSN para que no se pisen los rótulos. */
const TOWER_GAP = 2.7;
/** Edificios al sur de la calle y parque al norte. */
const TOWER_DZ = 1.9;
const PARK_DZ = -1.25;
const PARK_SIZE = { w: 1.7, d: 1.5 } as const;

/**
 * Calcula la avenida, las calles, los parques y los edificios de un conjunto de sesiones.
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
  let lastStreet = FIRST_STREET_Z;

  names.forEach((name, i) => {
    const zs = FIRST_STREET_Z + i * STREET_PITCH;
    lastStreet = zs;
    const own = sessions.filter((s) => s.project === name);
    projects.push({ name, x: -PARK_X, z: zs + PARK_DZ, w: PARK_SIZE.w, d: PARK_SIZE.d });

    const reach = [0, 0];
    own.forEach((s, j) => {
      const side = j % 2 === 0 ? -1 : 1;
      const x = side * (TOWER_X0 + Math.floor(j / 2) * TOWER_GAP);
      const z = zs + TOWER_DZ;
      reach[side < 0 ? 0 : 1] = Math.max(reach[side < 0 ? 0 : 1], Math.abs(x));
      wires.push({ pts: [[x, zs], [x, z - 0.85]] });
      towers.push({ ...s, x, z, h: heightOf(s), path: [[0, ROOT_Z + 0.5], [0, zs], [x, zs], [x, z - 0.85]] });
    });
    wires.push({ pts: [[-Math.max(reach[0], PARK_X), zs], [Math.max(reach[1], 0), zs]] });
    extent = Math.max(extent, reach[0] + 1.2, reach[1] + 1.2);
  });

  wires.unshift({ pts: [[0, ROOT_Z + 0.55], [0, lastStreet]] });
  return { root: { x: 0, z: ROOT_Z }, projects, towers, wires, extent };
}
