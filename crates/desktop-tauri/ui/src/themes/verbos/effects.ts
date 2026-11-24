import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountScene } from './scene.ts';

/**
 * Efectos de la piel Verbos: la escena de píxeles de la cabecera del chat (`scene.ts`) y la coreografía con anime.js
 * (`choreo.ts`, cargada bajo demanda). Las capas que crean (escena, cortina, marco de error) son `fixed`, sin puntero ni
 * lector de pantalla, y viven aparte de `.shell`; el bucle de la escena corre solo con movimiento completo y la ventana con
 * foco (si no, pinta un único fotograma) y en el DOM solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que apaga la coreografía y la escena y quita sus capas.
 */
export function mount(ctx: EffectContext): () => void {
  const scene = mountScene(ctx.root, () => ctx.motion() === 'full' && ctx.active() && navigator.webdriver !== true);
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unsubscribe = ctx.subscribe(() => {
    scene.sync();
    choreo?.refresh();
  });
  return () => {
    unsubscribe();
    choreo?.stop();
    scene.stop();
  };
}
