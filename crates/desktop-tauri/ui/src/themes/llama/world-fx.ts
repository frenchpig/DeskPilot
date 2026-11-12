/**
 * Atmósfera y tráfico animado del Mundo Llama: cielo/fondo, suelo, decorado en movimiento. Se crea una vez por escena
 * (modo Mundo) a través de `unix/world-fx.ts`.
 */
import type { WorldFx, WorldFxArgs } from '../unix/world-fx.ts';

/**
 * @param args contexto de escena (three, escena, grupo, own, paleta, suelo y rejilla).
 * @returns animador por fotograma.
 */
export function createLlamaFx(_args: WorldFxArgs): WorldFx {
  return { frame() {} };
}
