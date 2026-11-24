import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Selectores de lo que llega al arrancar. */
const BOOT = {
  windows: '[data-region="tree"], [data-region="center"], [data-region="side"]',
  rail: '[data-region="rail"] .rail__btn',
} as const;

/** Tarjetas del chat que bajan con muelle al aparecer (permiso y plan). */
const DOCK_CARDS = '[data-role="perm"], [data-role="plan"]';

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
 * Primer elemento que casa con `selector`: el propio nodo o, si no, un descendiente suyo.
 *
 * @param node nodo añadido al DOM.
 * @param selector selector CSS.
 * @returns el elemento o `null` si el nodo no es un elemento o no contiene ninguno.
 */
export function firstMatch(node: Node, selector: string): HTMLElement | null {
  if (!(node instanceof HTMLElement)) return null;
  return node.matches(selector) ? node : node.querySelector<HTMLElement>(selector);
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
  timers.add(window.setTimeout(() => observer.disconnect(), M.shellWaitMs));
}

/**
 * Coreografía de la piel Pestaña con anime.js (cargado bajo demanda): las ventanas llegan con zoom desde su pestaña al
 * arrancar, la pestaña de sesión recién activada se asienta, la vista nueva sube al centro, el permiso baja con muelle, el
 * error desprende la tarjeta y los diálogos y avisos entran con zoom y corte. Solo transform y opacity; cada animación se
 * revierte al terminar (el reposo lo fija el CSS) y todo se cancela al apagar la piel, al perder el foco o con movimiento
 * reducido. Nunca se anima `.shell` ni las filas virtualizadas del chat (se posicionan con transform).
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

  const zoom = (targets: HTMLElement[]): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    for (const t of targets) t.style.transformOrigin = '0 0';
    track((done) => animate(targets, { opacity: [0, 1], scale: [M.zoom.from, 1], duration: M.zoom.ms, delay: stagger(M.zoom.each), ease: M.zoom.ease, onComplete: done }));
  };

  const cut = (targets: HTMLElement[], delay = 0): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) =>
      animate(targets, { opacity: [0, 1], translateX: [M.cut.x, 0], duration: M.cut.ms, delay: stagger(M.cut.each, { start: delay }), ease: M.cut.ease, onComplete: done }),
    );
  };

  const tabIn = (tab: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) => animate(tab, { translateY: [M.tab.y, 0], duration: M.tab.ms, ease: spring(M.tab.spring), onComplete: done }));
  };

  const viewIn = (view: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate } = anime;
    track((done) => animate(view, { opacity: [0, 1], translateY: [M.view.y, 0], duration: M.view.ms, ease: M.view.ease, onComplete: done }));
  };

  const permitIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) => animate(card, { translateY: [M.permit.y, 0], opacity: [0, 1], duration: M.permit.ms, ease: spring(M.permit.spring), onComplete: done }));
  };

  const detach = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    const D = M.detach;
    track((done) =>
      animate(card, {
        translateX: [D.from.x, D.x],
        translateY: [D.from.y, D.y],
        rotate: [D.from.rot, D.rot],
        opacity: [0, 1],
        duration: D.ms,
        ease: spring(D.spring),
        onComplete: done,
      }),
    );
  };

  const boot = (): void => {
    zoom(pick(BOOT.windows));
    cut(pick(BOOT.rail), M.zoom.ms / 2);
  };

  const later = (fn: () => void, ms: number): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
  };

  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        const target = r.target as HTMLElement;
        if (r.attributeName === 'data-view' && target.getAttribute('data-region') === 'center') {
          later(() => {
            const view = document.querySelector<HTMLElement>('[data-region="center"] > [data-view]');
            if (view) viewIn(view);
          }, 60);
        } else if (r.attributeName === 'data-active' && target.getAttribute('data-role') === 'tab' && target.getAttribute('data-active') === 'true') tabIn(target);
        continue;
      }
      for (const node of r.addedNodes) {
        const card = firstMatch(node, DOCK_CARDS);
        if (card) permitIn(card);
        const err = firstMatch(node, '.err');
        if (err) detach(err);
      }
    }
  };

  const onDialogs = (records: MutationRecord[]): void => {
    for (const r of records) {
      const target = r.target as HTMLElement;
      if (target instanceof HTMLDialogElement && target.hasAttribute('open')) zoom([target]);
    }
  };

  const onNotices = (records: MutationRecord[]): void => {
    for (const r of records) for (const node of r.addedNodes) if (node instanceof HTMLElement) cut([node]);
  };

  const watch = (target: Element, callback: MutationCallback, init: MutationObserverInit): void => {
    const observer = new MutationObserver(callback);
    observer.observe(target, init);
    observers.push(observer);
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    whenShell(ctx.root, (center) => {
      if (stopped) return;
      boot();
      watch(center, onCenter, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-view', 'data-active'] });
      watch(document.body, onDialogs, { subtree: true, attributes: true, attributeFilter: ['open'] });
      const notices = document.querySelector('[data-region="notices"]');
      if (notices) watch(notices, onNotices, { childList: true });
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
