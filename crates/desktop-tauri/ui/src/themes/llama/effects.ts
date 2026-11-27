import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountDeck } from './deck.ts';

/**
 * Efectos de la piel Llama: la coreografía con anime.js (`choreo.ts`, cargada bajo demanda) y la cubierta del reproductor
 * sobre el chat (`deck.ts`). Las capas que crean (franjas del disco rayado, cubierta) viven aparte de `.shell`; todo
 * corre solo con la ventana con foco y solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que apaga la coreografía y quita sus capas.
 */
export function mount(ctx: EffectContext): () => void {
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unmountDeck = mountDeck(ctx);
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  return () => {
    unsubscribe();
    unmountDeck();
    choreo?.stop();
  };
}
