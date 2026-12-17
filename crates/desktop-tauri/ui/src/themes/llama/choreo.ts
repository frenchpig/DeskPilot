import type { EffectContext } from '../../lib/theme/types.ts';
import { enterOnce } from '../../lib/theme/dialog-entry.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Selectores de lo que entra en cada región durante la carga inicial de pista. */
const BOOT = {
  rail: '[data-region="rail"] .rail__btn',
  tree: '[data-slot="tree-body"] [data-role="row"], [data-slot="tree-body"] [data-role="proj"], [data-slot="tree-body"] [data-role="sec"]',
  center: '[data-region="center"] [data-role="head"], [data-region="center"] .tabs',
  side: '[data-region="side"] section',
} as const;

/** Clase de la capa fija del disco rayado y de cada franja (su aspecto vive en `effects.css`). */
const SKIP_LAYER_CLASS = 'fx-llama-skip';
const SKIP_BAND_CLASS = 'fx-llama-band';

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
 * Indica si el estado de sesión pasó a «error» (el disco rayado solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Desplazamiento horizontal (px) de la franja `index` del disco rayado: recorre `shake` en ciclo.
 *
 * @param index posición de la franja.
 * @returns desplazamiento en píxeles.
 */
export function bandShift(index: number): number {
  return M.skip.shake[index % M.skip.shake.length] ?? 0;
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

/** Control de la coreografía en marcha. */
export interface Choreo {
  /** Cancela lo que esté en marcha si el movimiento se redujo o la ventana perdió el foco. */
  refresh(): void;
  /** Apaga observadores, temporizadores, animaciones y capas. */
  stop(): void;
}

/**
 * Coreografía de la piel Llama con anime.js (cargado bajo demanda): carga de pista al encender, cascada al cambiar de vista,
 * entrada de la pista elegida en el árbol, caída con muelle de diálogos y de la tarjeta de permiso, y franjas de «disco
 * rayado» al entrar una sesión en error. Solo transform y opacity; cada animación se revierte al terminar (sin estilos en
 * línea que creen contextos de apilamiento) y todo se cancela al apagar la piel, al perder el foco o con movimiento reducido.
 * No toca nunca `.shell` ni anima filas virtualizadas durante el desplazamiento.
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
  const layers = new Set<HTMLElement>();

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

  const later = (ms: number, run: () => void): void => {
    const timer = window.setTimeout(() => {
      timers.delete(timer);
      run();
    }, ms);
    timers.add(timer);
  };

  const rise = (targets: HTMLElement[], y: number, ms: number, each: number, delay = 0): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) => animate(targets, { opacity: [0, 1], translateY: [y, 0], duration: ms, delay: stagger(each, { start: delay }), ease: M.load.ease, onComplete: done }));
  };

  const boot = (): void => {
    for (const region of ['rail', 'tree', 'center', 'side'] as const) rise(pick(BOOT[region]), M.load.y, M.load.ms, M.load.each, M.boot[region].at);
  };

  const swapView = (): void => {
    const view = document.querySelector('[data-region="center"][data-view]:not([data-view="chat"]) > :first-child');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement) : [];
    rise(items.slice(0, M.maxTargets), M.view.y, M.view.ms, M.view.each);
  };

  const dialogIn = (dialog: HTMLElement): void => {
    if (!anime || calm() || !enterOnce(dialog)) return;
    const { animate, spring } = anime;
    track((done) => animate(dialog, { translateY: [M.dialog.y, 0], opacity: [0, 1], duration: M.dialog.ms, ease: spring(M.dialog.spring), onComplete: done }));
  };

  const permitIn = (card: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) => animate(card, { translateY: [M.permit.y, 0], opacity: [0, 1], duration: M.permit.ms, ease: spring(M.permit.spring), onComplete: done }));
  };

  const trackIn = (row: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate } = anime;
    track((done) => animate(row, { translateX: [M.track.x, 0], opacity: [0.35, 1], duration: M.track.ms, ease: M.load.ease, onComplete: done }));
  };

  /** Franjas rojas y ámbar que saltan de lado a lado sobre la región central y se apagan: el disco rayado. */
  const skip = (): void => {
    const center = document.querySelector<HTMLElement>('[data-region="center"]');
    if (!anime || !center || calm()) return;
    const { createTimeline, stagger } = anime;
    const S = M.skip;
    const box = center.getBoundingClientRect();
    const layer = document.createElement('div');
    layer.className = SKIP_LAYER_CLASS;
    layer.setAttribute('aria-hidden', 'true');
    Object.assign(layer.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    const bands = Array.from({ length: S.bands }, () => {
      const band = document.createElement('i');
      band.className = SKIP_BAND_CLASS;
      layer.append(band);
      return band;
    });
    document.body.append(layer);
    layers.add(layer);
    const finish = (): void => {
      layers.delete(layer);
      layer.remove();
    };
    const timeline = createTimeline({ defaults: { ease: 'inOutQuart' }, onComplete: finish });
    bands.forEach((band, i) => {
      timeline.add(band, { opacity: [0, S.peak], translateX: [0, bandShift(i)], duration: S.in }, i * 20);
    });
    timeline.add(bands, { opacity: 0, translateX: 0, duration: S.out, delay: stagger(20) }, S.in + S.hold);
    running.add({ revert: () => { timeline.revert(); finish(); } });
  };

  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as HTMLElement).getAttribute('data-region') === 'center') later(M.view.settle, swapView);
      } else if (r.target instanceof HTMLElement && r.target.getAttribute('data-view') === 'chat') {
        for (const node of r.addedNodes) if (node instanceof HTMLElement && node.getAttribute('data-role') === 'perm') permitIn(node);
      }
    }
  };

  const onDialogs = (records: MutationRecord[]): void => {
    for (const r of records) {
      const target = r.target;
      if (r.type === 'attributes' && target instanceof HTMLDialogElement && target.hasAttribute('data-dialog') && target.open && r.oldValue === null) dialogIn(target);
      else if (r.type === 'childList') {
        for (const node of r.addedNodes) if (node instanceof HTMLDialogElement && node.hasAttribute('data-dialog') && node.open) dialogIn(node);
      }
    }
  };

  const onTree = (records: MutationRecord[]): void => {
    for (const r of records) {
      const row = r.target;
      if (row instanceof HTMLElement && row.classList.contains('sess') && row.getAttribute('aria-current') === 'true' && r.oldValue !== 'true') trackIn(row);
    }
  };

  const onState = (records: MutationRecord[]): void => {
    if (records.some((r) => enteredError(r.oldValue, ctx.root.getAttribute('data-st')))) skip();
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    const dialogs = new MutationObserver(onDialogs);
    dialogs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
    observers.push(dialogs);
    const state = new MutationObserver(onState);
    state.observe(ctx.root, { attributes: true, attributeOldValue: true, attributeFilter: ['data-st'] });
    observers.push(state);
    whenShell(ctx.root, (center) => {
      if (stopped) return;
      boot();
      const observer = new MutationObserver(onCenter);
      observer.observe(center, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-view'] });
      observers.push(observer);
      const tree = document.querySelector<HTMLElement>('[data-region="tree"]');
      if (tree) {
        const trackObserver = new MutationObserver(onTree);
        trackObserver.observe(tree, { subtree: true, attributes: true, attributeFilter: ['aria-current'], attributeOldValue: true });
        observers.push(trackObserver);
      }
    }, observers, timers);
  });

  const cancelAll = (): void => {
    running.forEach((h) => h.revert());
    running.clear();
    layers.forEach((l) => l.remove());
    layers.clear();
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
