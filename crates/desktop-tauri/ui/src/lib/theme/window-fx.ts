import type { WindowKind } from './types.ts';

/** Pide al núcleo el efecto de fondo de la ventana (`window_effect_set`); resuelve si el sistema lo aplicó. */
export type WindowEffectCall = (effect: WindowKind) => Promise<boolean>;

/** Valor de `data-window-fx` en `<html>` cuando el sistema pinta el fondo (Mica/Acrylic). */
export const NATIVE_FX = 'native';

/**
 * Aplica el efecto de ventana de una piel.
 *
 * @param call comando del núcleo.
 * @param kind efecto que declara el manifiesto de la piel.
 * @returns `true` si el sistema lo aplicó; un fallo del núcleo cuenta como «no aplicado» y la UI pinta su fondo.
 */
export async function applyWindowFx(call: WindowEffectCall, kind: WindowKind): Promise<boolean> {
  try {
    return (await call(kind)) === true;
  } catch {
    return false;
  }
}
