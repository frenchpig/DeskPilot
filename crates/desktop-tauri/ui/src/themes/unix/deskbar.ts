import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { el } from './chest.ts';
import { MOTION } from './motion.config.ts';

/** Selector de la barra de estado de la interfaz (la pinta `StatusBar.svelte`). */
const STATUS_SELECTOR = '[data-region="status"]';
const MOTION_LABEL: Record<MotionLevel, string> = { full: 'Movimiento completo', subtle: 'Movimiento sutil', none: 'Sin movimiento' };
/** Texto del chip de estado por `data-st` (como el del prototipo: mayúsculas de consola). */
const ST_LABEL: Record<string, string> = {
  trabajando: 'TRABAJANDO', permiso: 'PERMISO', plan: 'PLAN', pregunta: 'PREGUNTA', vacio: 'EN REPOSO', terminada: 'TERMINADA', error: 'ERROR', desconectado: 'SIN SERVICIO',
};

/**
 * Rótulo de la piel y del movimiento activos («apariencia: unix · Movimiento completo»).
 *
 * @param skin id de la piel (`data-skin` de la raíz).
 * @param motion nivel de movimiento efectivo.
 * @returns el rótulo.
 */
export function appearanceText(skin: string, motion: MotionLevel): string {
  return `apariencia: ${skin} · ${MOTION_LABEL[motion]}`;
}

/**
 * Texto del chip de estado de la barra.
 *
 * @param st valor de `data-st` de la raíz, o `undefined`.
 * @returns el rótulo en mayúsculas; «EN REPOSO» si no hay estado conocido.
 */
export function stateText(st: string | undefined): string {
  return (st && ST_LABEL[st]) || ST_LABEL.vacio;
}

/**
 * Siguiente altura de una barra del sparkline: con la sesión trabajando salta alto, en reposo apenas respira.
 *
 * @param running si la sesión visible está trabajando.
 * @param random número en [0, 1) (inyectable para probar).
 * @returns altura relativa en [`floor`, 1].
 */
export function nextSpark(running: boolean, random: number): number {
  const { floor, idle } = MOTION.spark;
  const value = running ? 0.25 + random * 0.75 : random * idle;
  return Math.max(floor, Math.min(1, value));
}

/**
 * Añade a la barra de estado el chip de estado, el sparkline gr_osview y el rótulo de apariencia del prototipo Unix. Los tres
 * son decorativos (la barra ya dice el estado y Apariencia el resto), así que van fuera del árbol de accesibilidad. Si la
 * barra aún no existe, espera a que se pinte. El sparkline solo corre con movimiento completo y la ventana activa; las
 * alturas se aplican con `scaleY` (solo transform).
 *
 * @param ctx contexto del motor de temas.
 * @returns función que retira los elementos, el temporizador y los observadores.
 */
export function mountDeskbar(ctx: EffectContext): () => void {
  const chip = el('span', 'sbar__item sbar__st');
  const spark = el('span', 'sbar__item sbar__spark');
  const look = el('span', 'sbar__item sbar__look');
  for (const node of [chip, spark, look]) node.setAttribute('aria-hidden', 'true');
  const bars = Array.from({ length: MOTION.spark.bars }, () => document.createElement('i'));
  spark.append(...bars);
  const heights = bars.map(() => nextSpark(false, Math.random()));
  let timer = 0;
  let waiting: MutationObserver | null = null;

  const drawBars = (): void => bars.forEach((bar, i) => (bar.style.transform = `scaleY(${heights[i]})`));
  const paint = (): void => {
    chip.textContent = stateText(ctx.root.dataset.st);
    chip.dataset.st = ctx.root.dataset.st ?? 'vacio';
    look.textContent = appearanceText(ctx.root.dataset.skin ?? 'unix', ctx.motion());
  };
  const tick = (): void => {
    heights.shift();
    heights.push(nextSpark(ctx.root.dataset.st === 'trabajando', Math.random()));
    drawBars();
  };
  const schedule = (): void => {
    window.clearInterval(timer);
    timer = 0;
    paint();
    if (ctx.motion() === 'full' && ctx.active()) timer = window.setInterval(tick, MOTION.spark.ms);
  };
  const attach = (): boolean => {
    const bar = document.querySelector(STATUS_SELECTOR);
    if (!bar) return false;
    bar.prepend(chip);
    bar.querySelector('.sbar__grow')?.after(spark);
    bar.insertBefore(look, bar.querySelector('.sbar__world'));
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
  drawBars();
  schedule();
  const stObserver = new MutationObserver(paint);
  stObserver.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  const unsubscribe = ctx.subscribe(schedule);

  return () => {
    window.clearInterval(timer);
    waiting?.disconnect();
    stObserver.disconnect();
    unsubscribe();
    chip.remove();
    spark.remove();
    look.remove();
  };
}
