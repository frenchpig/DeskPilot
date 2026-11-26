import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { mountDiario } from './diario.ts';
import { watchQuake } from './quake.ts';

/**
 * Crea una capa decorativa fija, fuera de `.shell` y del árbol de accesibilidad.
 *
 * @param className clase de la capa (su aspecto vive en `effects.css`).
 * @returns la capa, aún sin insertar.
 */
function layer(className: string): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * Efectos de la piel Consejo: el diario municipal bajo la cabecera del chat (titular, cintillo y ciudad en three.js,
 * cargada bajo demanda), la coreografía con anime.js (`choreo.ts`, cargada bajo demanda) y el marco que tiembla y destella
 * cuando la sesión entra en error (`quake.ts`). Todo corre solo con movimiento completo y la ventana con foco, y solo se
 * animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que apaga la coreografía y quita las capas.
 */
export function mount(ctx: EffectContext): () => void {
  const frame = layer('fx-cn-quake');
  document.body.append(frame);
  const live = (): boolean => ctx.motion() === 'full' && ctx.active();

  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unDiario = mountDiario(ctx, { stamp: (headline) => choreo?.stamp(headline) });
  const unQuake = watchQuake(frame, ctx.root, live);
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());

  return () => {
    unsubscribe();
    unQuake();
    unDiario();
    choreo?.stop();
    frame.remove();
  };
}
