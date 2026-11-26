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
} as const;

/**
 * Elementos que casan con un selector, acotados por `maxTargets`.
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
  timers.add(window.setTimeout(() => observer.disconnect(), M.shellWaitMs));
}

/**
 * Coreografía de la piel Expediente con anime.js (cargado bajo demanda): las regiones se posan por turnos al encender,
 * el contenido de cada vista cae en cascada como una hoja y la tarjeta de permiso baja con muelle y un leve giro.
 * Solo transform y opacity; cada animación se revierte al terminar (sin estilos en línea que creen contextos de
 * apilamiento) y todo se cancela al apagar la piel, al perder el foco o con movimiento reducido. No toca nunca las filas
 * virtualizadas del chat (se posicionan con transform).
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

  const rise = (targets: HTMLElement[], ms: number, each: number, delay: number, y: number, ease: string): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) => animate(targets, { opacity: [0, 1], translateY: [y, 0], duration: ms, delay: stagger(each, { start: delay }), ease, onComplete: done }));
  };

  const powerOn = (): void => {
    const P = M.powerOn;
    for (const key of ['rail', 'tree', 'center', 'side'] as const) rise(pick(POWER_ON[key]), P[key].ms, P[key].each, P[key].at, P[key].y, P.ease);
  };

  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"] > [data-view]');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute('data-role') !== 'feed') : [];
    if (!anime || items.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) =>
      animate(items.slice(0, M.maxTargets), { opacity: [M.view.dim, 1], translateY: [M.view.rise, 0], duration: M.view.ms, delay: stagger(M.view.each), ease: M.view.ease, onComplete: done }),
    );
  };

  const permitIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) =>
      animate(card, { translateY: [M.permit.y, 0], rotate: [M.permit.tilt, 0], opacity: [0, 1], duration: M.permit.ms, ease: spring(M.permit.spring), onComplete: done }),
    );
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
    whenShell(
      ctx.root,
      (center) => {
        if (stopped) return;
        powerOn();
        const observer = new MutationObserver(onCenter);
        observer.observe(center, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-view'] });
        observers.push(observer);
      },
      observers,
      timers,
    );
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
