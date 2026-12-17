import type { EffectContext } from '../../lib/theme/types.ts';
import { enterOnce } from '../../lib/theme/dialog-entry.ts';
import { MOTION as M } from './motion.config.ts';
import { WALLPAPER_CLASS } from './wallpaper.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Selectores de lo que se «reparte» en cada región durante la carga inicial. */
const DEAL = {
  rail: '[data-region="rail"] .rail__btn',
  tree: '[data-region="tree"] .proj, [data-region="tree"] .sess, [data-region="tree"] .navbtn',
  center: '[data-region="center"] .abar, [data-region="center"] .tabs',
  side: '[data-region="side"] .box',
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
 * Indica si el estado de sesión pasó a «error» (la sacudida solo ocurre en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Tramos de la sacudida de error: cada uno desplaza la capa `x`, `y` px durante `ms` ms.
 *
 * @returns lista de tramos para encadenar.
 */
export function shakeSteps(): { x: number; y: number; ms: number }[] {
  const S = M.shake;
  return S.ms.map((ms, i) => ({ x: S.x[i] ?? 0, y: S.y[i] ?? 0, ms }));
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

/** Control de la coreografía en marcha. */
export interface Choreo {
  /** Cancela lo que esté en marcha si el movimiento se redujo o la ventana perdió el foco. */
  refresh(): void;
  /** Apaga observadores, temporizadores y animaciones. */
  stop(): void;
}

/**
 * Coreografía de la piel Manivela con anime.js (cargado bajo demanda): reparto escalonado de las regiones al arrancar,
 * cascada al cambiar de vista, caída de la tarjeta de permiso y de los diálogos, entrada de la sesión elegida y sacudida
 * de la capa de fondo al entrar en error. Todo va a saltos (`steps`), solo con transform y opacity; cada animación se
 * revierte al terminar y se cancela al apagar la piel, perder el foco o reducir el movimiento. Nunca toca `.shell`.
 *
 * @param ctx contexto del motor de temas.
 * @returns control con `refresh` y `stop`.
 */
export function startChoreo(ctx: EffectContext): Choreo {
  let stopped = false;
  let anime: Anime | null = null;
  const running = new Set<Handle>();
  const timers = new Set<number>();
  const observers: MutationObserver[] = [];

  const calm = (): boolean =>
    stopped || ctx.motion() !== 'full' || !ctx.active() || navigator.webdriver === true || matchMedia('(prefers-reduced-motion: reduce)').matches;

  const track = (make: (done: () => void) => Handle): void => {
    const done = (): void => {
      running.delete(handle);
      handle.revert();
    };
    const handle = make(done);
    running.add(handle);
  };
  const later = (ms: number, run: () => void): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };

  const deal = (targets: HTMLElement[], y: number, ms: number, nSteps: number, each: number, delay = 0, x = 0): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger, steps } = anime;
    track((done) =>
      animate(targets, { opacity: [0, 1], translateY: [y, 0], translateX: [x, 0], duration: ms, delay: stagger(each, { start: delay }), ease: steps(nSteps), onComplete: done }),
    );
  };
  const boot = (): void => {
    const D = M.deal;
    for (const region of ['rail', 'tree', 'center', 'side'] as const) deal(pick(DEAL[region]), D.y, D.ms, D.steps, D.each, D.at[region]);
  };
  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"][data-view]:not([data-view="chat"]) > :first-child');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement) : [];
    deal(items.slice(0, M.maxTargets), M.view.y, M.view.ms, M.view.steps, M.view.each);
  };
  const popIn = (el: HTMLElement): void => { if (enterOnce(el)) deal([el], M.pop.y, M.pop.ms, M.pop.steps, 0); };
  const pickIn = (row: HTMLElement): void => deal([row], 0, M.pick.ms, M.pick.steps, 0, 0, M.pick.x);

  /** Sacude la capa fija del fondo (el papel tramado) en cuatro tramos: el golpe del engranaje atascado. */
  const shake = (): void => {
    const layer = document.querySelector<HTMLElement>(`.${WALLPAPER_CLASS}`);
    if (!anime || !layer || calm()) return;
    const { createTimeline, steps } = anime;
    const timeline = createTimeline({ defaults: { ease: steps(2) }, onComplete: () => timeline.revert() });
    for (const s of shakeSteps()) timeline.add(layer, { translateX: s.x, translateY: s.y, duration: s.ms });
    running.add({ revert: () => timeline.revert() });
  };

  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as HTMLElement).getAttribute('data-region') === 'center') later(M.view.settle, swapView);
      } else if (r.target instanceof HTMLElement && r.target.getAttribute('data-view') === 'chat') {
        for (const node of r.addedNodes) if (node instanceof HTMLElement && node.getAttribute('data-role') === 'perm') popIn(node);
      }
    }
  };
  const onDialogs = (records: MutationRecord[]): void => {
    for (const r of records) {
      const target = r.target;
      if (r.type === 'attributes' && target instanceof HTMLDialogElement && target.hasAttribute('data-dialog') && target.open && r.oldValue === null) popIn(target);
      else if (r.type === 'childList') {
        for (const node of r.addedNodes) if (node instanceof HTMLDialogElement && node.hasAttribute('data-dialog') && node.open) popIn(node);
      }
    }
  };
  const onTree = (records: MutationRecord[]): void => {
    for (const r of records) {
      const row = r.target;
      if (row instanceof HTMLElement && row.classList.contains('sess') && row.getAttribute('aria-current') === 'true' && r.oldValue !== 'true') pickIn(row);
    }
  };
  const onState = (records: MutationRecord[]): void => {
    if (records.some((r) => enteredError(r.oldValue, ctx.root.getAttribute('data-st')))) shake();
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    const dialogs = new MutationObserver(onDialogs);
    dialogs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
    const state = new MutationObserver(onState);
    state.observe(ctx.root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
    observers.push(dialogs, state);
    whenShell(
      ctx.root,
      (center) => {
        if (stopped) return;
        boot();
        const view = new MutationObserver(onCenter);
        view.observe(center, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-view'] });
        observers.push(view);
        const tree = document.querySelector<HTMLElement>('[data-region="tree"]');
        if (!tree) return;
        const picks = new MutationObserver(onTree);
        picks.observe(tree, { subtree: true, attributes: true, attributeFilter: ['aria-current'], attributeOldValue: true });
        observers.push(picks);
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
