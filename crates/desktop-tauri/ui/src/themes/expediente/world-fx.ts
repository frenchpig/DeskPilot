/**
 * Mundo 3D de la piel Expediente: la plaza de Martinaise bajo la llovizna, con un detective cansado y sus voces
 * interiores. Aquí vive la atmósfera (suelo adoquinado, cielo, ciudad, vida suelta y luz de la lámpara del despacho);
 * las torres (pilas de carpetas con un dado), los cables (hilos rojos con pistas), la raíz y las cubiertas de proyecto
 * están en sus módulos y se reexportan para el registro de `unix/world-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';
import { createCity } from './world-city.ts';
import { shared, type Kit } from './world-kit.ts';
import { createLife } from './world-life.ts';
import { EX } from './world-palette.ts';
import { createSky, type Layer } from './world-sky.ts';
import { cobbleTexture } from './world-tex.ts';

export { createExpedienteDeck } from './world-deck.ts';
export { createExpedienteRoot } from './world-root.ts';
export { createExpedienteTowerSkin } from './world-tower.ts';
export { createExpedienteWires } from './world-wires.ts';

/** Lado del suelo adoquinado: cubre el horizonte más allá de la niebla. */
const FLOOR_SIZE = 220;
/** Repeticiones del adoquín por lado. */
const FLOOR_REPEAT = 44;
/** Velocidad con la que el ambiente vira al vino en fallo (1/s). */
const ERROR_EASE = 2.5;
/** Tinte del adoquín a la luz del mundo (blanco azulado: deja ver la piedra sin lavarla). */
const FLOOR_TINT = 0xe4edf1;
/** Intensidad base de la luz de la lámpara del despacho. */
const LAMP_LIGHT = 14;

/**
 * Atmósfera de la piel: se crea una vez por escena.
 *
 * @param a three, escena, cámara, grupo del mundo, registro de recursos, paleta y suelo.
 * @returns animador por fotograma de la atmósfera.
 */
export function createExpedienteFx(a: WorldFxArgs): WorldFx {
  const { THREE, scene, camera, parent, own, pal, floor, grid } = a;
  grid.visible = false;
  const background = new THREE.Color(pal.clear);
  scene.background = background;
  floor.geometry = own(new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE));
  const cobble = shared('ex:cobble', () => cobbleTexture(THREE), own);
  cobble.repeat.set(FLOOR_REPEAT, FLOOR_REPEAT);
  const floorMat = own(new THREE.MeshLambertMaterial({ map: cobble, color: FLOOR_TINT }));
  floor.material = floorMat;

  const group = new THREE.Group();
  group.name = 'expediente-atmosfera';
  parent.add(group);
  const kit: Kit = { THREE, own, pal, root: group };
  const layers: Layer[] = [createSky(kit, camera), createCity(kit), createLife(kit)];

  const lamp = new THREE.PointLight(EX.amber, LAMP_LIGHT, 14, 1.6);
  lamp.position.set(-0.4, 1.3, 0.2);
  group.add(lamp);

  const fog = scene.fog as ThreeNs.Fog | null;
  const base = new THREE.Color(pal.clear);
  const wine = new THREE.Color(0x3a1620);
  const mix = new THREE.Color();
  const floorBase = new THREE.Color(FLOOR_TINT);
  const floorWine = new THREE.Color(0xc99a9a);
  let err = 0;

  return {
    frame(dt, t, ctx) {
      err += ((ctx.error ? 1 : 0) - err) * (1 - Math.exp(-dt * ERROR_EASE));
      mix.copy(base).lerp(wine, err);
      background.copy(mix);
      if (fog) fog.color.copy(mix);
      floorMat.color.copy(floorBase).lerp(floorWine, err);
      const flicker = ctx.error && Math.sin(t * 23) > 0.6 ? -0.35 : 0;
      lamp.intensity = LAMP_LIGHT * (ctx.calm ? 1 : 0.93 + 0.07 * Math.sin(t * 1.7) + flicker);
      lamp.color.setHex(ctx.error ? EX.red : EX.amber);
      for (const l of layers) l.frame(dt, t, ctx);
    },
  };
}
