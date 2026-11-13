/**
 * Mundo 3D de la piel Pestaña Amarilla: el escritorio de BeOS visto desde arriba. La raíz es la BeBox, cada proyecto una
 * ventana del Tracker tendida sobre el escritorio, cada sesión una ventana de pie con su pestaña amarilla y los cables son
 * hilos (threads) por los que corren cuentas. La atmósfera pone cielo y suelo de escritorio azul con tramado, un anillo de
 * ventanas lejanas, columnas de LED estilo Pulse, un puntero gigante, iconos del Tracker que ascienden y motas de polvo.
 * Se crea una vez por escena a través de `unix/world-fx.ts`.
 */
import type * as ThreeNs from 'three';
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';
import { createCursor, createFarWindows, createPulseRing } from './world-backdrop.ts';
import { createFloatingIcons, createMotes } from './world-motes.ts';
import { deskTexture, skyTexture } from './world-tex.ts';

export { createPestanaDeck } from './world-deck.ts';
export { createPestanaRoot } from './world-root.ts';
export { createPestanaTowerSkin } from './world-tower.ts';
export { createPestanaWires } from './world-wires.ts';

/** Repeticiones del tramado del escritorio sobre el suelo de 60 unidades. */
const DESK_REPEAT = 30;
const GRID_OPACITY = 0.38;

/**
 * Atmósfera de la piel: cielo, suelo, telón de fondo y vida ambiente.
 *
 * @param args contexto de escena (three, escena, cámara, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma que respeta `calm` (reposo) y `error`.
 */
export function createPestanaFx({ THREE, scene, camera, parent, own, floor, grid }: WorldFxArgs): WorldFx {
  scene.background = own(skyTexture(THREE));
  const floorMat = floor.material as ThreeNs.MeshBasicMaterial;
  const desk = own(deskTexture(THREE));
  desk.repeat.set(DESK_REPEAT, DESK_REPEAT);
  floorMat.map = desk;
  floorMat.color.setHex(0xffffff);
  floorMat.needsUpdate = true;
  const gridMat = grid.material as ThreeNs.LineBasicMaterial;
  gridMat.transparent = true;
  gridMat.opacity = GRID_OPACITY;

  const root = new THREE.Group();
  parent.add(root);
  const args = { THREE, own, parent: root, camera };
  const parts = [createFarWindows(args), createPulseRing(args), createCursor(args), createFloatingIcons(args), createMotes(args)];

  return {
    frame(dt, t, ctx) {
      for (const part of parts) part.frame(dt, t, ctx);
    },
  };
}
