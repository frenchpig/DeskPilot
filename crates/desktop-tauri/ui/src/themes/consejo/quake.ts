import { MOTION as M } from './motion.config.ts';

/** Estado de sesión que dispara el desastre. */
const ERROR_STATE = 'error';

/**
 * Indica si la sesión pasó a «error» (el temblor solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === ERROR_STATE && before !== ERROR_STATE;
}

/**
 * Indica si la sesión salió del error hacia otro estado (la ciudad se reconstruye y el destello es verde).
 *
 * @param before valor anterior de `data-st`, o `null`.
 * @param after valor actual.
 * @returns `true` si dejó de estar en error.
 */
export function leftError(before: string | null, after: string | null): boolean {
  return before === ERROR_STATE && after !== ERROR_STATE;
}

/**
 * Cuadros WAAPI de la sacudida del marco: solo `transform`, terminando en reposo.
 *
 * @returns los cuadros con su `offset`.
 */
export function shakeFrames(): Keyframe[] {
  return [{ offset: 0, transform: 'none' }, ...M.quake.shake.map((f) => ({ offset: f.at, transform: `translateX(${f.x}px)` }))];
}

/**
 * Cuadros WAAPI del destello: la opacidad sube al pico y cae a cero.
 *
 * @param peak opacidad máxima.
 * @returns los cuadros con su `offset`.
 */
export function flashFrames(peak: number): Keyframe[] {
  return [
    { offset: 0, opacity: 0 },
    { offset: 0.12, opacity: peak },
    { offset: 1, opacity: 0 },
  ];
}

/**
 * Vigila `data-st`: al entrar en error sacude el marco y lo destella en rojo; al salir lo destella en verde (reconstrucción).
 * La capa es `fixed` y está aparte de `.shell`, de modo que ni el temblor ni el destello crean contextos de apilamiento
 * sobre la interfaz.
 *
 * @param layer capa del marco.
 * @param root raíz que publica `data-st`.
 * @param live devuelve `true` si hay movimiento completo y la ventana tiene foco.
 * @returns función que desconecta el observador y cancela lo que corra.
 */
export function watchQuake(layer: HTMLElement, root: HTMLElement, live: () => boolean): () => void {
  const running: Animation[] = [];
  const play = (tone: 'bad' | 'ok'): void => {
    if (!live() || typeof layer.animate !== 'function') return;
    layer.dataset.tone = tone;
    running.push(layer.animate(flashFrames(M.quake.flashPeak), { duration: M.quake.flash, easing: 'ease-out' }));
    if (tone === 'bad') running.push(layer.animate(shakeFrames(), { duration: M.quake.ms, easing: M.quake.ease }));
  };
  const observer = new MutationObserver((records) => {
    for (const r of records) {
      const now = root.getAttribute('data-st');
      if (enteredError(r.oldValue, now)) play('bad');
      else if (leftError(r.oldValue, now)) play('ok');
    }
  });
  observer.observe(root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
  return () => {
    observer.disconnect();
    running.forEach((a) => a.cancel());
  };
}
