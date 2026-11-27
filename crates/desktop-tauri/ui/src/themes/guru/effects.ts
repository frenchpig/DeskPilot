import type { EffectContext } from '../../lib/theme/types.ts';
import { startChoreo } from './choreo.ts';
import { MOTION } from './motion.config.ts';

/**
 * Indica si el estado de sesión pasó a «error» (el Guru solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Cuadros WAAPI del parpadeo del marco rojo: `blinks` ciclos de encendido (`on`) y apagado (`off`) en cortes secos.
 *
 * @returns los cuadros con su `offset` (solo `opacity`), terminando apagado.
 */
export function blinkFrames(): { frames: Keyframe[]; ms: number } {
  const { blinks, on, off } = MOTION.guru;
  const ms = blinks * (on + off);
  const frames: Keyframe[] = [];
  for (let i = 0; i < blinks; i++) {
    const t0 = i * (on + off);
    frames.push({ offset: t0 / ms, opacity: 1 }, { offset: (t0 + on) / ms, opacity: 1 }, { offset: (t0 + on) / ms, opacity: 0 });
  }
  frames.push({ offset: 1, opacity: 0 });
  return { frames, ms };
}

/**
 * Cuadros WAAPI del temblor del marco rojo (solo `transform`).
 *
 * @returns los cuadros con su `offset`, terminando en reposo.
 */
export function shakeFrames(): Keyframe[] {
  return [{ offset: 0, transform: 'none' }, ...MOTION.guru.shake.frames.map((f) => ({ offset: f.at, transform: `translateX(${f.x}px)` }))];
}

/**
 * Hace temblar y parpadear el marco rojo cuando la sesión visible entra en error. La capa es `fixed` y está aparte de
 * `.shell`, así que el golpe no crea contextos de apilamiento sobre la interfaz.
 *
 * @param frame capa del marco.
 * @param root raíz que publica `data-st`.
 * @param live devuelve `true` si hay movimiento completo y la ventana tiene foco.
 * @returns función que desconecta el observador y cancela lo que esté en marcha.
 */
function watchGuru(frame: HTMLElement, root: HTMLElement, live: () => boolean): () => void {
  const observer = new MutationObserver((records) => {
    const hit = records.some((r) => enteredError(r.oldValue, root.getAttribute('data-st')));
    if (!hit || !live() || typeof frame.animate !== 'function' || navigator.webdriver === true) return;
    const blink = blinkFrames();
    frame.animate(blink.frames, { duration: blink.ms, easing: 'linear' });
    frame.animate(shakeFrames(), { duration: MOTION.guru.shake.ms, easing: 'linear' });
  });
  observer.observe(root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
  return () => {
    observer.disconnect();
    frame.getAnimations?.().forEach((a) => a.cancel());
  };
}

/**
 * Crea una capa decorativa fija.
 *
 * @param className clase de la capa.
 * @returns el elemento, oculto a las tecnologías de apoyo.
 */
function layer(className: string): HTMLElement {
  const el = document.createElement('div');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}

/**
 * Capas de Gurú, todas fijas y aparte de `.shell`: el marco rojo del Guru Meditation (parpadea y tiembla al entrar en
 * error) y la capa copper de ocho franjas que cruzan la pantalla entre vistas. Tras ellas, la coreografía de anime.js
 * (`choreo.ts`, cargada bajo demanda). Todo corre solo con movimiento completo y la ventana con foco; solo se animan
 * `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas.
 */
export function mount(ctx: EffectContext): () => void {
  const frame = layer('fx-gu-frame');
  const copper = layer('fx-gu-copper');
  const bars = Array.from({ length: MOTION.copper.bars }, () => {
    const bar = document.createElement('i');
    bar.className = 'cb';
    copper.append(bar);
    return bar;
  });
  document.body.append(frame, copper);

  const live = (): boolean => ctx.motion() === 'full' && ctx.active();
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx, bars) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());
  const unguru = watchGuru(frame, ctx.root, live);

  return () => {
    unguru();
    unsubscribe();
    choreo?.stop();
    frame.remove();
    copper.remove();
  };
}
