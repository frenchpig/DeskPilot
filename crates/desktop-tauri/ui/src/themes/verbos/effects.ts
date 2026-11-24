import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountNarrator } from './narrator.ts';
import { mountScene } from './scene.ts';
import { mountVerbs } from './verbs.ts';

/**
 * Efectos de la piel Verbos: la escena de píxeles de la cabecera del chat (`scene.ts`), la coreografía con anime.js
 * (`choreo.ts`, cargada bajo demanda), el bocadillo del narrador (`narrator.ts`) y la línea de frase con el panel de nueve
 * verbos del compositor (`verbs.ts`). Las capas que crean (escena, cortina, marco de error, bocadillo) son `fixed`, sin
 * puntero ni lector de pantalla, y viven aparte de `.shell`; el panel de verbos son botones reales dentro del compositor.
 * El bucle de la escena corre solo con movimiento completo y la ventana con foco (si no, pinta un único fotograma) y en el
 * DOM solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que apaga todo y quita sus capas y elementos.
 */
export function mount(ctx: EffectContext): () => void {
  const scene = mountScene(ctx.root, () => ctx.motion() === 'full' && ctx.active() && navigator.webdriver !== true);
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const narrator = mountNarrator(ctx);
  const verbs = mountVerbs(narrator.say);
  const unsubscribe = ctx.subscribe(() => {
    scene.sync();
    choreo?.refresh();
  });
  return () => {
    unsubscribe();
    verbs.stop();
    narrator.stop();
    choreo?.stop();
    scene.stop();
  };
}
