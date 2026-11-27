import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';

/**
 * Efectos de la piel Golpe: la coreografía con anime.js (`choreo.ts`, cargada bajo demanda). Las capas que crea (tiras del
 * golpe de error) son `fixed` y viven aparte de `.shell`; todo corre solo con movimiento completo y la ventana con foco, y
 * solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que apaga la coreografía y quita sus capas.
 */
export function mount(ctx: EffectContext): () => void {
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  return () => {
    unsubscribe();
    choreo?.stop();
  };
}
