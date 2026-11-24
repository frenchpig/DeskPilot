import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';

/** Selector de la barra de estado de la interfaz (la pinta `StatusBar.svelte`). */
const STATUS_SELECTOR = '[data-region="status"]';
/** Idioma de la hora; el reloj sigue al resto de la interfaz. */
const CLOCK_LOCALE = 'es-CL';
/** Barras del medidor de actividad. */
export const SPARK_BARS = 14;
/** Rótulo del sello por estado de sesión (`data-st` de la raíz); lo no listado se muestra tal cual. */
const STATE_LABEL: Readonly<Record<string, string>> = {
  trabajando: 'Trabajando',
  permiso: 'Permiso',
  plan: 'Plan',
  pregunta: 'Pregunta',
  vacio: 'Listo',
  error: 'Error',
  terminada: 'Terminada',
  desconectado: 'Sin servicio',
};
const MOTION_LABEL: Readonly<Record<MotionLevel, string>> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };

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
 * Rótulo de la piel y del movimiento activos («Apariencia: goo · Movimiento completo»).
 *
 * @param skin id de la piel (`data-skin` de la raíz).
 * @param motion nivel de movimiento efectivo.
 * @returns el rótulo.
 */
export function appearanceText(skin: string, motion: MotionLevel): string {
  return `Apariencia: ${skin} · ${MOTION_LABEL[motion]}`;
}

/**
 * Texto del sello de modo según el estado de la sesión visible.
 *
 * @param state valor de `data-st` en la raíz, o `undefined` si aún no se publicó.
 * @returns el rótulo (el CSS lo pone en mayúsculas).
 */
export function stateText(state: string | undefined): string {
  if (!state) return STATE_LABEL.vacio!;
  return STATE_LABEL[state] ?? state;
}

/**
 * Alturas (0..1) del medidor de actividad: deterministas, más altas y vivas mientras el agente trabaja.
 *
 * @param state valor de `data-st`.
 * @param pass número de pasada (cambia la forma entre actualizaciones).
 * @returns `SPARK_BARS` alturas.
 */
export function sparkLevels(state: string | undefined, pass: number): number[] {
  const busy = state === 'trabajando';
  const [lo, hi] = busy ? [0.25, 1] : [0.12, 0.4];
  return Array.from({ length: SPARK_BARS }, (_, i) => {
    const n = Math.sin(i * 127.1 + pass * 311.7) * 43758.5453;
    return lo + (n - Math.floor(n)) * (hi - lo);
  });
}

function el(tag: string, className: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.setAttribute('aria-hidden', 'true');
  return node;
}

/**
 * Añade a la barra de estado el sello de modo, el medidor de actividad, el reloj y el rótulo de apariencia del prototipo.
 * Todo es decorativo (la barra ya dice el estado y Apariencia el resto), así que va fuera del árbol de accesibilidad. Si la
 * barra aún no existe, espera a que se pinte. El reloj y el medidor solo corren con la ventana activa; sin movimiento
 * completo el medidor queda quieto.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira los elementos, los temporizadores y los observadores.
 */
export function mountDeskbar(ctx: EffectContext): () => void {
  const mode = el('span', 'sbar__mode');
  const spark = el('span', 'sbar__item sbar__spark');
  const bars = Array.from({ length: SPARK_BARS }, () => spark.appendChild(document.createElement('i')) as HTMLElement);
  const clock = el('span', 'sbar__item sbar__clock');
  const look = el('span', 'sbar__item sbar__look');
  let timer = 0;
  let pass = 0;
  let waiting: MutationObserver | null = null;

  const paintSpark = (): void => {
    const levels = sparkLevels(ctx.root.dataset.st, pass);
    bars.forEach((b, i) => b.style.setProperty('--h', String(levels[i])));
  };
  const paint = (): void => {
    clock.textContent = clockText(new Date(), ctx.motion());
    look.textContent = appearanceText(ctx.root.dataset.skin ?? 'goo', ctx.motion());
    mode.textContent = stateText(ctx.root.dataset.st);
    if (ctx.motion() === 'full') pass += 1;
    paintSpark();
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.active()) timer = window.setInterval(paint, ctx.motion() === 'full' ? 1200 : 15_000);
  };
  const attach = (): boolean => {
    const bar = document.querySelector(STATUS_SELECTOR);
    if (!bar) return false;
    const world = bar.querySelector('.sbar__world');
    bar.insertBefore(look, world);
    bar.insertBefore(clock, look);
    bar.insertBefore(spark, clock);
    bar.insertBefore(mode, bar.firstChild);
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
  const state = new MutationObserver(paint);
  state.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });

  return () => {
    window.clearInterval(timer);
    waiting?.disconnect();
    state.disconnect();
    unsubscribe();
    mode.remove();
    spark.remove();
    clock.remove();
    look.remove();
  };
}
