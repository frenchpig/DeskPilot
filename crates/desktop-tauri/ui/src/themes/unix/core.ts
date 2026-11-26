import type { EffectContext } from '../../lib/theme/types.ts';
import { el } from './chest.ts';
import { MOTION } from './motion.config.ts';

/** Clase de la capa del marco de error; su aspecto vive en `effects.css`. */
export const CORE_CLASS = 'fx-ux-core';

/**
 * Indica si el estado de sesión pasó a «error» (el golpe solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Cuadros WAAPI del «core dumped»: el marco rojo se enciende a saltos y se apaga (solo `opacity`).
 *
 * @returns los cuadros, terminando en reposo.
 */
export function coreFrames(): Keyframe[] {
  return [
    { offset: 0, opacity: 0 },
    { offset: 0.12, opacity: MOTION.core.peak },
    { offset: 0.28, opacity: 0.15 },
    { offset: 0.44, opacity: MOTION.core.peak * 0.7 },
    { offset: 0.7, opacity: 0.1 },
    { offset: 1, opacity: 0 },
  ];
}

/**
 * Monta la capa fija del marco de error y la enciende un instante cuando la sesión visible entra en error (con movimiento
 * completo y la ventana activa). Es una capa aparte de `.shell`: nunca hay `transform` sobre la interfaz.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita la capa y el observador.
 */
export function mountCore(ctx: EffectContext): () => void {
  const layer = el('div', CORE_CLASS);
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  const observer = new MutationObserver((records) => {
    const hit = records.some((r) => enteredError(r.oldValue, ctx.root.getAttribute('data-st')));
    if (hit && ctx.motion() === 'full' && ctx.active() && typeof layer.animate === 'function') layer.animate(coreFrames(), { duration: MOTION.core.ms, easing: MOTION.core.ease });
  });
  observer.observe(ctx.root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
  return () => {
    observer.disconnect();
    layer.remove();
  };
}
