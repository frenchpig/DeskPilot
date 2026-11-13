/**
 * Mundo 3D de la piel Bitácora: un campamento de exploradores bajo un cielo estrellado. Este módulo compone la
 * atmósfera (suelo de campamento, cielo, paisaje) y expone los cuatro ganchos por elemento (torre, cables, raíz y
 * cubierta), que viven en sus propios módulos.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs, WorldFxCtx } from '../unix/world-fx.ts';
import { createBitacoraScenery } from './world-scenery.ts';
import { createBitacoraSky } from './world-sky.ts';
import { groundTexture } from './world-tex.ts';

export { createBitacoraDeck } from './world-deck.ts';
export { createBitacoraRoot } from './world-root.ts';
export { createBitacoraTowerSkin } from './world-tower.ts';
export { createBitacoraWires } from './world-wires.ts';

/** Repeticiones de la textura de suelo sobre la losa de 60 u (una cada ~5 u). */
const GROUND_REPEAT = 12;
const GROUND_TINT = 0xffffff;
const GROUND_TINT_ERROR = 0xffb0a8;

/**
 * Atmósfera de la piel (se crea una vez por escena): suelo de tierra con hierba, cielo y paisaje.
 *
 * @param args entradas de la escena.
 * @returns animador que avanza cielo y paisaje y tiñe el suelo según el estado.
 */
export function createBitacoraFx(args: WorldFxArgs): WorldFx {
  const { THREE, own, floor } = args;
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  const tex = own(groundTexture(THREE));
  tex.repeat.set(GROUND_REPEAT, GROUND_REPEAT);
  floorMat.map = tex;
  floorMat.color.setHex(GROUND_TINT);
  floorMat.needsUpdate = true;

  const sky = createBitacoraSky(args);
  const scenery = createBitacoraScenery(args);
  let lastError: boolean | null = null;

  return {
    frame(dt: number, t: number, ctx: WorldFxCtx): void {
      if (ctx.error !== lastError) {
        lastError = ctx.error;
        floorMat.color.setHex(ctx.error ? GROUND_TINT_ERROR : GROUND_TINT);
      }
      sky.frame(dt, t, ctx);
      scenery.frame(dt, t, ctx);
    },
  };
}
