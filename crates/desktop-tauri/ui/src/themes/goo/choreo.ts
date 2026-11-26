import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Selectores de lo que entra en cada región durante el encendido. */
export const POWER_ON = {
  rail: '[data-region="rail"] .rail__btn',
  tree: '[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]',
  center: '[data-region="center"] [data-role="head"], [data-region="center"] .tabs',
  side: '[data-region="side"] section',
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
 * Coreografía de la piel Goo con anime.js (cargado bajo demanda): gelatina escalonada al encender las regiones y al cambiar
 * de vista, y caída con muelle de la tarjeta de permiso. Solo `transform` y `opacity`; cada animación se revierte al
 * terminar (sin estilos en línea que creen contextos de apilamiento) y todo se cancela al apagar la piel, al perder el
 * foco o con movimiento reducido. No toca nunca las filas virtualizadas del chat (se posicionan con `transform`).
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

  /** Entrada gelatinosa: cada pieza sube aplastada y se estira al asentarse. */
  const jelly = (targets: HTMLElement[], each: number, delay = 0): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger, spring } = anime;
    const J = M.jelly;
    track((done) =>
      animate(targets, {
        opacity: [0, 1],
        translateY: [J.y, 0],
        scaleY: [J.scaleY, 1],
        scaleX: [J.scaleX, 1],
        delay: stagger(each, { start: delay }),
        ease: spring(J.spring),
        onComplete: done,
      }),
    );
  };

  const powerOn = (): void => {
    const P = M.powerOn;
    jelly(pick(POWER_ON.rail), P.rail.each, P.rail.at);
    jelly(pick(POWER_ON.tree), P.tree.each, P.tree.at);
    jelly(pick(POWER_ON.center), P.center.each, P.center.at);
    jelly(pick(POWER_ON.side), P.side.each, P.side.at);
  };

  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"] > [data-view]');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute('data-role') !== 'feed') : [];
    jelly(items.slice(0, M.maxTargets), M.view.each);
  };

  const permitIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    const P = M.permit;
    track((done) => animate(card, { translateY: [P.y, 0], scaleY: [P.scaleY, 1], scaleX: [P.scaleX, 1], ease: spring(P.spring), onComplete: done }));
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
