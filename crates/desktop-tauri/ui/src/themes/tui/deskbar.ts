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

/** Barras del sparkline, de la más baja a la más alta. */
const TICKS = '▁▂▃▄▅▆▇█';

/**
 * Ruido determinista en [0, 1) para una posición y una pasada.
 *
 * @param i posición dentro del sparkline.
 * @param k número de pasada.
 * @returns valor estable para la misma entrada.
 */
function noise(i: number, k: number): number {
  const n = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Rango de actividad del sparkline para un estado de sesión: sube con el agente trabajando y se aquieta en el resto.
 *
 * @param state valor de `data-st` en la raíz, o `undefined`.
 * @returns mínimo y máximo de la muestra, de 0 a 1.
 */
export function sparkRange(state: string | undefined): readonly [number, number] {
  return state === 'trabajando' ? MOTION.spark.busy : MOTION.spark.quiet;
}

/**
 * Muestras iniciales del sparkline, deterministas (la barra se ve igual de una carga a otra y sin movimiento no cambia).
 *
 * @param state valor de `data-st`.
 * @returns `MOTION.spark.size` muestras dentro del rango del estado.
 */
export function sparkSeed(state: string | undefined): number[] {
  const [lo, hi] = sparkRange(state);
  return Array.from({ length: MOTION.spark.size }, (_, i) => lo + noise(i, 1) * (hi - lo));
}

/**
 * Desplaza el sparkline una muestra: la más antigua sale y entra una nueva dentro del rango del estado.
 *
 * @param samples muestras actuales.
 * @param state valor de `data-st`.
 * @param rand fuente de números en [0, 1) (inyectable para las pruebas).
 * @returns las muestras nuevas, con la misma longitud.
 */
export function sparkStep(samples: readonly number[], state: string | undefined, rand: () => number = Math.random): number[] {
  const [lo, hi] = sparkRange(state);
  return [...samples.slice(1), lo + rand() * (hi - lo)];
}

/**
 * Texto del sparkline: una barra por muestra.
 *
 * @param samples muestras de 0 a 1.
 * @returns cadena de barras de la misma longitud.
 */
export function sparkText(samples: readonly number[]): string {
  return samples.map((v) => TICKS[Math.max(0, Math.min(TICKS.length - 1, Math.round(v * (TICKS.length - 1))))]).join('');
}

/**
 * Añade a la barra de estado el chevron de modo, el sparkline de actividad, el reloj y el rótulo de apariencia del
 * prototipo. Todo es decorativo (la barra ya dice el estado y Apariencia el resto), así que va fuera del árbol de
 * accesibilidad. Si la barra aún no existe, espera a que se pinte. El reloj y el sparkline solo corren con la ventana
 * activa; el sparkline avanza con movimiento completo o sutil (más lento) y sin movimiento queda quieto.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira los elementos, los temporizadores y los observadores.
 */
export function mountDeskbar(ctx: EffectContext): () => void {
  const mode = span('sbar__mode');
  const spark = span('sbar__item sbar__spark');
  const clock = span('sbar__item sbar__clock');
  const look = span('sbar__item sbar__look');
  let timer = 0;
  let sparkTimer = 0;
  let samples = sparkSeed(ctx.root.dataset.st);
  let waiting: MutationObserver | null = null;

  const paintSpark = (): void => {
    spark.textContent = sparkText(samples);
  };
  const paintState = (): void => {
    mode.textContent = stateText(ctx.root.dataset.st);
    if (sparkTimer === 0) samples = sparkSeed(ctx.root.dataset.st);
    paintSpark();
  };
  const paint = (): void => {
    clock.textContent = clockText(new Date(), ctx.motion());
    look.textContent = appearanceText(ctx.root.dataset.skin ?? 'tui', ctx.motion());
    paintState();
  };
  const tickSpark = (): void => {
    samples = sparkStep(samples, ctx.root.dataset.st);
    paintSpark();
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    window.clearInterval(sparkTimer);
    timer = 0;
    sparkTimer = 0;
    paint();
    if (!ctx.active()) return;
    timer = window.setInterval(paint, ctx.motion() === 'full' ? MOTION.clock.fullMs : MOTION.clock.calmMs);
    if (ctx.motion() !== 'none') sparkTimer = window.setInterval(tickSpark, ctx.motion() === 'full' ? MOTION.spark.fullMs : MOTION.spark.subtleMs);
  };
  const attach = (): boolean => {
    const bar = document.querySelector(STATUS_SELECTOR);
    if (!bar) return false;
    const world = bar.querySelector('.sbar__world');
    bar.insertBefore(look, world);
    bar.insertBefore(clock, look);
    bar.insertBefore(spark, clock);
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
    window.clearInterval(sparkTimer);
    waiting?.disconnect();
    state.disconnect();
    unsubscribe();
    mode.remove();
    spark.remove();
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
