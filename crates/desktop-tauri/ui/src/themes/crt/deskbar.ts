import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';

/** Selector de la barra de estado de la interfaz (la pinta `StatusBar.svelte`). */
const STATUS_SELECTOR = '[data-region="status"]';
/** Idioma de la hora; el reloj sigue al resto de la interfaz. */
const CLOCK_LOCALE = 'es-CL';
const MOTION_LABEL: Record<MotionLevel, string> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };

/**
 * Hora de la barra: con movimiento completo lleva segundos; sin él, solo minutos (no hay nada que corra cada segundo).
 *
 * @param now instante a mostrar.
 * @param motion nivel de movimiento efectivo.
 * @returns hora lista para pintar.
 */
export function clockText(now: Date, motion: MotionLevel): string {
  const opts: Intl.DateTimeFormatOptions = motion === 'full' ? { hour: 'numeric', minute: '2-digit', second: '2-digit' } : { hour: 'numeric', minute: '2-digit' };
  return now.toLocaleTimeString(CLOCK_LOCALE, opts);
}

/**
 * Rótulo de la piel y del movimiento activos («Apariencia: crt · Movimiento completo»).
 *
 * @param skin id de la piel (`data-skin` de la raíz).
 * @param motion nivel de movimiento efectivo.
 * @returns el rótulo.
 */
export function appearanceText(skin: string, motion: MotionLevel): string {
  return `Apariencia: ${skin} · ${MOTION_LABEL[motion]}`;
}

/**
 * Añade a la barra de estado el reloj y el rótulo de apariencia del prototipo CRT. Los dos son decorativos (la barra ya
 * dice el estado y Apariencia el resto), así que van fuera del árbol de accesibilidad. Si la barra aún no existe, espera
 * a que se pinte. El reloj solo corre con la ventana activa.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira los elementos, el temporizador y el observador.
 */
export function mountDeskbar(ctx: EffectContext): () => void {
  const clock = span('sbar__item sbar__clock');
  const look = span('sbar__item sbar__look');
  let timer = 0;
  let waiting: MutationObserver | null = null;

  const paint = (): void => {
    clock.textContent = clockText(new Date(), ctx.motion());
    look.textContent = appearanceText(ctx.root.dataset.skin ?? 'crt', ctx.motion());
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.active()) timer = window.setInterval(paint, ctx.motion() === 'full' ? 1000 : 15_000);
  };
  const attach = (): boolean => {
    const bar = document.querySelector(STATUS_SELECTOR);
    if (!bar) return false;
    const world = bar.querySelector('.sbar__world');
    bar.insertBefore(look, world);
    bar.insertBefore(clock, look);
    return true;
  };

  if (!attach()) {
    waiting = new MutationObserver(() => {
      if (attach()) {
        waiting?.disconnect();
        waiting = null;
      }
    });
    waiting.observe(document.body, { childList: true, subtree: true });
  }
  schedule();
  const unsubscribe = ctx.subscribe(schedule);

  return () => {
    window.clearInterval(timer);
    waiting?.disconnect();
    unsubscribe();
    clock.remove();
    look.remove();
  };
}

function span(className: string): HTMLElement {
  const el = document.createElement('span');
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
}
