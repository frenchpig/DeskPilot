import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Elementos que entran en el arranque, por región (las filas del chat son virtualizadas y no se tocan). */
const BOOT_TARGETS = '[data-region="rail"], [data-region="tree"], [data-region="center"], [data-region="side"]';
/** Cuántos elementos como máximo se animan a la vez. */
const MAX_TARGETS = M.drop.max;

/** Control de la coreografía en marcha. */
export interface Choreo {
  /** Estampa el titular del diario recién cambiado. */
  stamp(headline: HTMLElement): void;
  /** Cancela lo que corra si el movimiento se redujo o la ventana perdió el foco. */
  refresh(): void;
  /** Limpieza total. */
  stop(): void;
}

/**
 * Espera a que la interfaz pinte la región central (la piel puede montarse antes que la aplicación) y avisa una vez.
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
 * Coreografía del Consejo con anime.js (cargado bajo demanda): las cuatro ventanas del escritorio caen en su sitio al
 * arrancar, el contenido de la vista nueva cae en cascada, las licencias y los planes suben desde abajo, el asesor da un
 * salto al cambiar de estado y el titular del diario se estampa. Solo `transform` y `opacity`; cada animación se revierte
 * al terminar (sin estilos en línea) y todo se cancela al apagar la piel, al perder el foco o con movimiento reducido.
 *
 * @param ctx contexto del motor de temas.
 * @returns control con `stamp`, `refresh` y `stop`.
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

  const drop = (targets: HTMLElement[], from: Record<string, number | number[]>, ms: number, each: number, delay = 0, ease: string = M.drop.ease): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) => animate(targets, { ...from, duration: ms, delay: stagger(each, { start: delay }), ease, onComplete: done }));
  };

  const boot = (): void => {
    const regions = [...document.querySelectorAll<HTMLElement>(BOOT_TARGETS)];
    drop(regions, { opacity: [0, 1], translateY: [M.boot.y, 0] }, M.boot.ms, M.boot.each, M.boot.at);
  };

  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"] > [data-view]');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute('data-role') !== 'feed') : [];
    drop(items.slice(0, MAX_TARGETS), { opacity: [0, 1], translateY: [M.drop.y, 0] }, M.drop.ms, M.drop.each);
  };

  const windowIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate } = anime;
    track((done) => animate(card, { translateY: [M.window.y, 0], opacity: [0, 1], duration: M.window.ms, ease: M.window.ease, onComplete: done }));
  };

  const popMascot = (): void => {
    const foot = document.querySelector<HTMLElement>('[data-region="tree"] [data-role="tree-foot"]');
    if (!anime || !foot || calm()) return;
    const { animate, spring } = anime;
    track((done) =>
      animate(foot, {
        translateY: [
          { to: M.pop.lift, duration: M.pop.up },
          { to: 0, duration: M.pop.down, ease: spring({ ...M.pop.spring }) },
        ],
        onComplete: done,
      }),
    );
  };

  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as HTMLElement).getAttribute('data-region') !== 'center') continue;
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          swapView();
        }, M.settle);
        timers.add(timer);
      } else if (r.target instanceof HTMLElement && r.target.getAttribute('data-view') === 'chat') {
        for (const node of r.addedNodes) {
          if (node instanceof HTMLElement && ['perm', 'plan'].includes(node.getAttribute('data-role') ?? '')) windowIn(node);
        }
      }
    }
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    whenShell(ctx.root, (center) => {
      if (stopped) return;
      boot();
      const observer = new MutationObserver(onCenter);
      observer.observe(center, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-view'] });
      observers.push(observer);
      const state = new MutationObserver(popMascot);
      state.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
      observers.push(state);
    }, observers, timers);
  });

  const cancelAll = (): void => {
    running.forEach((h) => h.revert());
    running.clear();
  };

  return {
    stamp: (headline) => {
      if (!anime || calm()) return;
      const { animate } = anime;
      track((done) => animate(headline, { translateY: [M.headline.y, 0], opacity: [0, 1], duration: M.headline.ms, ease: M.headline.ease, onComplete: done }));
    },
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
