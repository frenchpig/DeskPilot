import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Región de la interfaz que se abre como una ventana 4Dwm y el retardo con que lo hace. */
const WINDOWS = ['rail', 'tree', 'center', 'side'] as const;

/**
 * Elementos que casan con un selector, acotados por `M.maxTargets`.
 *
 * @param selector selector CSS.
 * @returns hasta `maxTargets` elementos.
 */
function pick(selector: string): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].slice(0, M.maxTargets);
}

/**
 * Espera a que la interfaz pinte la región central (la piel puede montarse antes que la aplicación) y avisa una sola vez.
 *
 * @param root raíz observada mientras llega la interfaz.
 * @param ready recibe la región central en cuanto existe.
 * @param observers lista donde se registra el observador para poder desconectarlo.
 * @param timers lista donde se registra el límite de espera.
 */
function whenShell(root: HTMLElement, ready: (center: HTMLElement) => void, observers: MutationObserver[], timers: Set<number>): void {
  const find = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-region="center"]');
  const now = find();
  if (now) return ready(now);
  const observer = new MutationObserver(() => {
    const center = find();
    if (!center) return;
    observer.disconnect();
    ready(center);
  });
  observer.observe(root, { childList: true, subtree: true });
  observers.push(observer);
  const limit = window.setTimeout(() => observer.disconnect(), M.shellWaitMs);
  timers.add(limit);
}

/**
 * Coreografía de la piel Unix con anime.js (cargado bajo demanda): las cuatro ventanas del escritorio se abren una tras
 * otra como en 4Dwm, el contenido de la vista nueva cae en cascada y la tarjeta de permiso se planta con un muelle. Solo
 * transform y opacity; cada animación se revierte al terminar (sin estilos en línea que creen contextos de apilamiento) y
 * todo se cancela al apagar la piel, al perder el foco o con movimiento reducido. Nunca toca `.shell` ni las filas
 * virtualizadas del chat (se posicionan con transform).
 *
 * @param ctx contexto del motor de temas.
 * @param opened si `false`, no abre las ventanas (otro módulo, como el arranque de consola, ya se encarga).
 * @returns control con `refresh` (reacción a cambios de movimiento o foco), `openWindows` y `stop` (limpieza total).
 */
export function startChoreo(ctx: EffectContext, opened = true): Choreo {
  let stopped = false;
  let anime: Anime | null = null;
  const running = new Set<Handle>();
  const timers = new Set<number>();
  const observers: MutationObserver[] = [];

  const calm = (): boolean =>
    stopped || ctx.motion() !== 'full' || !ctx.active() || navigator.webdriver === true || matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Registra una animación y la revierte cuando termina. */
  const track = (make: (done: () => void) => Handle): void => {
    const done = (): void => {
      running.delete(handle);
      handle.revert();
    };
    const handle = make(done);
    running.add(handle);
  };

  const rise = (targets: HTMLElement[], from: Record<string, number | number[]>, ms: number, each: number, delay = 0, ease: string = M.view.ease): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) => animate(targets, { ...from, duration: ms, delay: stagger(each, { start: delay }), ease, onComplete: done }));
  };

  const openWindows = (): void => {
    for (const name of WINDOWS) {
      const region = pick(`[data-region="${name}"]`);
      rise(region, { opacity: [0, 1], scale: [M.open.from, 1] }, M.open.ms, M.open.each, M.open.at[name], M.open.ease);
    }
  };

  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"] > [data-view]');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute('data-role') !== 'feed') : [];
    rise(items.slice(0, M.maxTargets), { opacity: [M.view.dim, 1], translateY: [M.view.rise, 0] }, M.view.ms, M.view.each);
  };

  const permitIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) => animate(card, { scale: [M.permit.scale, 1], duration: M.permit.ms, ease: spring(M.permit.spring), onComplete: done }));
  };

  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as HTMLElement).getAttribute('data-region') !== 'center') continue;
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          swapView();
        }, M.view.settle);
        timers.add(timer);
      } else if (r.target instanceof HTMLElement && r.target.getAttribute('data-view') === 'chat') {
        for (const node of r.addedNodes) if (node instanceof HTMLElement && node.getAttribute('data-role') === 'perm') permitIn(node);
      }
    }
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    whenShell(ctx.root, (center) => {
      if (stopped) return;
      if (opened) openWindows();
      const observer = new MutationObserver(onCenter);
      observer.observe(center, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-view'] });
      observers.push(observer);
    }, observers, timers);
  });

  const cancelAll = (): void => {
    running.forEach((h) => h.revert());
    running.clear();
  };

  return {
    refresh: () => {
      if (calm()) cancelAll();
    },
    openWindows,
    stop: () => {
      stopped = true;
      observers.forEach((o) => o.disconnect());
      timers.forEach((t) => window.clearTimeout(t));
      cancelAll();
    },
  };
}

/** Control de la coreografía en marcha. */
export interface Choreo {
  /** Cancela lo que esté en marcha si el movimiento se redujo o la ventana perdió el foco. */
  refresh(): void;
  /** Abre las cuatro ventanas del escritorio (tras el arranque de consola). */
  openWindows(): void;
  /** Apaga observadores, temporizadores y animaciones. */
  stop(): void;
}
