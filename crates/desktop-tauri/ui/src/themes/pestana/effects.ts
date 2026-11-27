import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';

/**
 * Efectos de Pestaña: la coreografía de anime.js (`choreo.ts`, cargada bajo demanda). La piel no añade capas propias: el
 * marco y los temblores del error viven en el CSS de `.center > .tabs`, no en `.shell`. Todo corre solo con movimiento
 * completo y la ventana con foco; solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que apaga observadores y cancela las animaciones en marcha.
 */
export function mount(ctx: EffectContext): () => void {
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  return () => {
    unsubscribe();
    choreo?.stop();
  };
}
