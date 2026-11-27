import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountSky } from './sky.ts';

/**
 * Capas de Bitácora: el cielo estrellado (canvas 2D detrás de la interfaz, `sky.ts`) y la coreografía con anime.js
 * (`choreo.ts`, cargada bajo demanda). El cielo siempre se pinta; solo se anima con movimiento completo y la ventana con foco.
 * Solo se animan `opacity` y `transform` en el DOM; el canvas no toca `.shell`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas y detiene los bucles.
 */
export function mount(ctx: EffectContext): () => void {
  const live = (): boolean => ctx.motion() === 'full' && ctx.active() && navigator.webdriver !== true;
  const sky = mountSky(ctx.root, live);
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const apply = (): void => {
    sky.sync();
    choreo?.refresh();
  };
  const unsubscribe = ctx.subscribe(apply);
  return () => {
    unsubscribe();
    choreo?.stop();
    sky.stop();
  };
}
