/** Mundo 3D de la piel Golpe: atmósfera, torres, cables, raíz y cubiertas de proyecto. Pendiente de rework (stub). */
import type { DeckArgs, RootArgs, SkinAnimator, TowerSkin, TowerSkinArgs, WiresArgs, WiresFx, WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

/** Atmósfera de la piel (se crea una vez por escena). */
export function createGolpeFx(_a: WorldFxArgs): WorldFx {
  return { frame() {} };
}

/** Piel animada de cada torre, o `null` para dejar la torre base. */
export function createGolpeTowerSkin(_a: TowerSkinArgs): TowerSkin | null {
  return null;
}

/** Cables propios, o `null` para los base. */
export function createGolpeWires(_a: WiresArgs): WiresFx | null {
  return null;
}

/** Modelo de la raíz del árbol, o `null` para la losa base. */
export function createGolpeRoot(_a: RootArgs): SkinAnimator | null {
  return null;
}

/** Decorado de la cubierta de un proyecto, o `null` para la losa base. */
export function createGolpeDeck(_a: DeckArgs): SkinAnimator | null {
  return null;
}
