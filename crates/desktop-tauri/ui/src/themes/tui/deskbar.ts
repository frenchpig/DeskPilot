import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION } from './motion.config.ts';

/** Selector de la barra de estado de la interfaz (la pinta `StatusBar.svelte`). */
const STATUS_SELECTOR = '[data-region="status"]';
/** Idioma de la hora; el reloj sigue al resto de la interfaz. */
const CLOCK_LOCALE = 'es-CL';
const MOTION_LABEL: Record<MotionLevel, string> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };
/** Rótulo del chevron por estado de sesión (`data-st` de la raíz); lo no listado se muestra tal cual. */
const STATE_LABEL: Record<string, string> = {
  trabajando: 'TRABAJANDO',
  permiso: 'PERMISO',
  plan: 'PLAN',
  pregunta: 'PREGUNTA',
  vacio: 'LISTO',
  error: 'ERROR',
  terminada: 'TERMINADA',
  desconectado: 'SIN SERVICIO',
};

/**
 * Hora de la barra: con movimiento completo lleva segundos; sin él, solo minutos.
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
 * Rótulo de la piel y del movimiento activos («Apariencia: tui · Movimiento completo»).
 *
 * @param skin id de la piel (`data-skin` de la raíz).
 * @param motion nivel de movimiento efectivo.
 * @returns el rótulo.
 */
export function appearanceText(skin: string, motion: MotionLevel): string {
  return `Apariencia: ${skin} · ${MOTION_LABEL[motion]}`;
}

/**
 * Texto del chevron de modo según el estado de la sesión visible.
 *
 * @param state valor de `data-st` en la raíz, o `undefined` si aún no se publicó.
 * @returns el rótulo en mayúsculas.
 */
export function stateText(state: string | undefined): string {
  if (!state) return STATE_LABEL.vacio;
  return STATE_LABEL[state] ?? state.toUpperCase();
}

/**
 * Añade a la barra de estado el chevron de modo, el reloj y el rótulo de apariencia del prototipo. Los tres son
 * decorativos (la barra ya dice el estado y Apariencia el resto), así que van fuera del árbol de accesibilidad.
 * Si la barra aún no existe, espera a que se pinte. El reloj solo corre con la ventana activa.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira los elementos, el temporizador y los observadores.
 */
export function mountDeskbar(ctx: EffectContext): () => void {
  const mode = span('sbar__mode');
  const clock = span('sbar__item sbar__clock');
  const look = span('sbar__item sbar__look');
  let timer = 0;
  let waiting: MutationObserver | null = null;

  const paintState = (): void => {
    mode.textContent = stateText(ctx.root.dataset.st);
  };
  const paint = (): void => {
    clock.textContent = clockText(new Date(), ctx.motion());
    look.textContent = appearanceText(ctx.root.dataset.skin ?? 'tui', ctx.motion());
    paintState();
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.active()) timer = window.setInterval(paint, ctx.motion() === 'full' ? MOTION.clock.fullMs : MOTION.clock.calmMs);
  };
  const attach = (): boolean => {
    const bar = document.querySelector(STATUS_SELECTOR);
    if (!bar) return false;
    const world = bar.querySelector('.sbar__world');
    bar.insertBefore(look, world);
    bar.insertBefore(clock, look);
    bar.prepend(mode);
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
  const state = new MutationObserver(paintState);
  state.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });

  return () => {
    window.clearInterval(timer);
    waiting?.disconnect();
    state.disconnect();
    unsubscribe();
    mode.remove();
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
