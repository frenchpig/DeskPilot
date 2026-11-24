import type { EffectContext } from '../../lib/theme/types.ts';
import { mountDeskbar } from './deskbar.ts';
import { MOTION } from './motion.config.ts';

/**
 * Indica si el estado de sesión pasó a «error» (el tirón del marco solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Cuadros WAAPI del tirón de error: desplazamientos de celda de la capa del marco (solo `transform`).
 *
 * @returns los cuadros con su `offset`, terminando en reposo.
 */
export function hitFrames(): Keyframe[] {
  return [{ offset: 0, transform: 'none' }, ...MOTION.hit.shake.map((f) => ({ offset: f.at, transform: `translate(${f.x}px, ${f.y}px)` }))];
}

/**
 * Sacude la capa del marco cuando la sesión visible entra en error. La capa es `fixed` y está aparte de `.shell`,
 * así que el golpe no crea contextos de apilamiento sobre la interfaz.
 *
 * @param frame capa del marco.
 * @param root raíz que publica `data-st`.
 * @param live devuelve `true` si hay movimiento completo y la ventana tiene foco.
 * @returns función que desconecta el observador.
 */
function watchHit(frame: HTMLElement, root: HTMLElement, live: () => boolean): () => void {
  const observer = new MutationObserver((records) => {
    const hit = records.some((r) => enteredError(r.oldValue, root.getAttribute('data-st')));
    if (hit && live() && typeof frame.animate === 'function') frame.animate(hitFrames(), { duration: MOTION.hit.ms, easing: MOTION.hit.ease });
  });
  observer.observe(root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
  return () => observer.disconnect();
}

function layer(className: string): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * Monta el velo de arranque y lo retira al terminar.
 *
 * @returns cancelación que lo quita antes de tiempo.
 */
function startBoot(): () => void {
  const boot = layer('fx-tui-boot');
  document.body.append(boot);
  const timer = window.setTimeout(() => boot.remove(), MOTION.boot.ms + 120);
  return () => {
    window.clearTimeout(timer);
    boot.remove();
  };
}

/**
 * Capas de la TUI: el marco de la ventana (una sola capa `fixed` que se sacude al entrar en error y vira a rojo
 * mientras dura), el chevron de modo, el reloj y el rótulo de apariencia de la barra de estado (`deskbar.ts`) y el
 * velo de arranque. Todo corre solo con movimiento completo y la ventana con foco; solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas.
 */
export function mount(ctx: EffectContext): () => void {
  const frame = layer('fx-tui-frame');
  document.body.append(frame);
  const live = (): boolean => ctx.motion() === 'full' && ctx.active();

  const boot = live() ? startBoot() : null;
  const unhit = watchHit(frame, ctx.root, live);
  const undeskbar = mountDeskbar(ctx);

  return () => {
    unhit();
    undeskbar();
    boot?.();
    frame.remove();
  };
}
