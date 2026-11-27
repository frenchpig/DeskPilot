import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Selectores de lo que entra en cada región durante el encendido. */
const POWER_ON = {
  rail: '[data-region="rail"] .rail__btn',
  tree: '[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]',
  center: '[data-region="center"] [data-role="head"], [data-region="center"] .tabs',
  side: '[data-region="side"] section',
  status: '[data-region="status"] > *',
} as const;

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
 * Coreografía de Frutiger Aero con anime.js (cargado bajo demanda): las regiones rebotan hasta su sitio al arrancar,
 * el contenido de cada vista sube con `outBack`, la tarjeta de permiso cae con muelle y las opciones de los menús suben
 * una tras otra. Solo transform y opacity; cada animación se revierte al terminar (sin estilos en línea que creen
 * contextos de apilamiento) y todo se cancela al apagar la piel, al perder el foco o con movimiento reducido.
 * No toca nunca las filas virtualizadas del chat (se posicionan con transform) ni `.shell`.
 *
 * @param ctx contexto del motor de temas.
 * @returns control con `refresh` (reacción a cambios de movimiento o foco) y `stop` (limpieza total).
 */
export function startChoreo(ctx: EffectContext): Choreo {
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

  const powerOn = (): void => {
    const P = M.powerOn;
    rise(pick(POWER_ON.rail), { opacity: [0, 1], translateX: [P.rail.x, 0] }, P.rail.ms, P.rail.each, P.rail.at, P.ease);
    rise(pick(POWER_ON.tree), { opacity: [0, 1], translateX: [P.tree.x, 0] }, P.tree.ms, P.tree.each, P.tree.at, P.ease);
    rise(pick(POWER_ON.center), { opacity: [0, 1], translateY: [P.center.y, 0] }, P.center.ms, P.center.each, P.center.at, P.ease);
    rise(pick(POWER_ON.side), { opacity: [0, 1], translateX: [P.side.x, 0] }, P.side.ms, P.side.each, P.side.at, P.ease);
    rise(pick(POWER_ON.status), { opacity: [0, 1], translateY: [P.status.y, 0] }, P.status.ms, 0, P.status.at, P.ease);
  };

  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"] > [data-view]');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute('data-role') !== 'feed') : [];
    rise(items.slice(0, M.maxTargets), { opacity: [M.view.dim, 1], translateY: [M.view.rise, 0] }, M.view.ms, M.view.each);
  };

  const permitIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) => animate(card, { translateY: [M.permit.y, 0], scale: [M.permit.scale, 1], duration: M.permit.ms, ease: spring(M.permit.spring), onComplete: done }));
  };

  const menuIn = (list: HTMLElement): void => {
    rise([...list.querySelectorAll<HTMLElement>('.menu__item')].slice(0, M.maxTargets), { opacity: [0, 1], translateY: [M.menu.y, 0] }, M.menu.ms, M.menu.each, 0, M.menu.ease);
  };

  const onAdded = (node: Node): void => {
    if (!(node instanceof HTMLElement)) return;
    if (node.getAttribute('data-role') === 'perm') permitIn(node);
    else if (node.classList.contains('menu__list')) menuIn(node);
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
      } else {
        r.addedNodes.forEach(onAdded);
      }
    }
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    whenShell(ctx.root, (center) => {
      if (stopped) return;
      powerOn();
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
    /** Cancela lo que esté en marcha si el movimiento se redujo o la ventana perdió el foco. */
    refresh: () => {
      if (calm()) cancelAll();
    },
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
  /** Apaga observadores, temporizadores y animaciones. */
  stop(): void;
}
