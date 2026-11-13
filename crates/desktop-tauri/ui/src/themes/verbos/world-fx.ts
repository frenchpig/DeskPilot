/**
 * Mundo 3D de la piel Verbos: una bahía nocturna de piratas con taberna (la raíz), galeones (las cubiertas de proyecto),
 * faros (las torres) y cabos de amarre con doblones y botellas. Este módulo compone la atmósfera (cielo, mar, vida y la
 * luz cálida de la taberna) y reexporta los modelos de cada pieza.
 */
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';
import { createLife } from './world-life.ts';
import { createSky } from './world-sky.ts';

export { createVerbosDeck } from './world-deck.ts';
export { createVerbosRoot } from './world-root.ts';
export { createVerbosTowerSkin } from './world-tower.ts';
export { createVerbosWires } from './world-wires.ts';

/** Posición de la luz de la taberna (junto a la puerta) y su intensidad base. */
const TAVERN_LIGHT = { x: 0, y: 1.0, z: -3.0, intensity: 14, distance: 9 } as const;

/**
 * Atmósfera de la piel (se crea una vez por escena).
 *
 * @param args contexto de la escena.
 * @returns animador por fotograma.
 */
export function createVerbosFx(args: WorldFxArgs): WorldFx {
  const { THREE, parent } = args;
  const sky = createSky(args);
  const life = createLife(args);
  const lamp = new THREE.PointLight(0xffb866, TAVERN_LIGHT.intensity, TAVERN_LIGHT.distance, 2);
  lamp.position.set(TAVERN_LIGHT.x, TAVERN_LIGHT.y, TAVERN_LIGHT.z);
  parent.add(lamp);
  const warm = new THREE.Color(0xffb866);
  const ember = new THREE.Color(0xff4a2a);

  return {
    frame(dt, t, ctx) {
      sky.frame(dt, t, ctx);
      life.frame(dt, t, ctx);
      const flicker = ctx.calm ? 1 : 0.88 + 0.07 * Math.sin(t * 9) + 0.05 * Math.sin(t * 23.7);
      lamp.intensity = TAVERN_LIGHT.intensity * flicker * (ctx.error ? 0.7 : 1);
      lamp.color.copy(ctx.error ? ember : warm);
    },
  };
}
