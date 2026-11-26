import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountTable } from './table.ts';

/**
 * Capas de la piel Expediente: la viñeta roja del fracaso crítico (capa `fixed` aparte, nunca `transform` sobre
 * `.shell`), la mesa de dados (`table.ts`, three.js bajo demanda) y la coreografía con anime.js (`choreo.ts`, bajo
 * demanda). Todo corre solo con movimiento completo y la ventana con foco; solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas y detiene escenas, observadores y animaciones.
 */
export function mount(ctx: EffectContext): () => void {
  const vignette = document.createElement('div');
  vignette.className = 'fx-ex-vig';
  vignette.setAttribute('aria-hidden', 'true');
  document.body.append(vignette);

  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  const unmountTable = mountTable(ctx);

  return () => {
    unsubscribe();
    unmountTable();
    choreo?.stop();
    vignette.remove();
  };
}
