import type { EffectContext } from '../../lib/theme/types.ts';
import { enterOnce } from '../../lib/theme/dialog-entry.ts';
import { MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Selectores de lo que entra en cada región durante el primer encendido. */
const BOOT = {
  rail: '[data-region="rail"] .rail__btn',
  tree: '[data-slot="tree-body"] .tree__sec, [data-slot="tree-body"] .proj, [data-slot="tree-body"] .tree__wait',
  center: '[data-region="center"] .tabs, [data-region="center"] [data-role="head"]',
  side: '[data-region="side"] .box, [data-region="side"] section',
} as const;

/** Clases de las capas fijas de la coreografía (su aspecto vive en `effects.css`). */
const WIPE_CLASS = 'fx-vb-wipe';
const WIPE_COL_CLASS = 'fx-vb-wipe__col';
const FLASH_CLASS = 'fx-vb-flash';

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
 * Indica si el estado de sesión pasó a «error» (el naufragio solo salta en la transición, no mientras dura).
 *
 * @param before valor anterior de `data-st` en la raíz, o `null`.
 * @param after valor actual.
 * @returns `true` si acaba de entrar en error.
 */
export function enteredError(before: string | null, after: string | null): boolean {
  return after === 'error' && before !== 'error';
}

/**
 * Instantes (ms desde el inicio) en que el marco de error se enciende y se apaga: `blinks` parpadeos secos.
 *
 * @param blinks número de parpadeos.
 * @param on ms encendido.
 * @param off ms apagado.
 * @returns lista de `{ at, to }`, con `to` = opacidad final del corte.
 */
export function flashSteps(blinks: number, on: number, off: number): { at: number; to: 0 | 1 }[] {
  const steps: { at: number; to: 0 | 1 }[] = [];
  for (let i = 0; i < blinks; i++) {
    steps.push({ at: i * (on + off), to: 1 }, { at: i * (on + off) + on, to: 0 });
  }
  return steps;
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
  /** Apaga observadores, temporizadores, animaciones y capas. */
  stop(): void;
}

/**
 * Coreografía de la piel Verbos con anime.js (cargado bajo demanda): entrada por la izquierda de las regiones, cortina de
 * columnas pixeladas que se retira al cambiar de vista, caída de diálogos, muelle de la tarjeta de permiso y naufragio
 * (marco rojo que parpadea y cartel que se ladea) al entrar una sesión en error. Solo transform y opacity; cada animación
 * se revierte al terminar (sin estilos en línea que creen contextos de apilamiento) y todo se cancela al apagar la piel, al
 * perder el foco o con movimiento reducido. No toca nunca `.shell` ni las filas virtualizadas.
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

  /** Crea una capa fija sobre `box`, la registra y devuelve la función que la quita. */
  const layer = (className: string, box: DOMRect): { el: HTMLElement; drop: () => void } => {
    const el = document.createElement('div');
    el.className = className;
    el.setAttribute('aria-hidden', 'true');
    Object.assign(el.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    document.body.append(el);
    layers.add(el);
    return { el, drop: () => { layers.delete(el); el.remove(); } };
  };

  const cut = (targets: HTMLElement[], delay = 0): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger } = anime;
    track((done) => animate(targets, { opacity: [0, 1], translateX: [M.cut.x, 0], duration: M.cut.ms, delay: stagger(M.cut.each, { start: delay }), ease: M.cut.ease, onComplete: done }));
  };

  const boot = (): void => {
    for (const region of ['rail', 'tree', 'center', 'side'] as const) cut(pick(BOOT[region]), M.boot[region].at);
  };

  /** Cortina de columnas que se retira sobre la región central: la vista nueva ya está debajo. */
  const wipe = (): void => {
    const center = document.querySelector<HTMLElement>('[data-region="center"]');
    if (!anime || !center || calm()) return;
    const { animate, stagger } = anime;
    const W = M.wipe;
    const { el, drop } = layer(WIPE_CLASS, center.getBoundingClientRect());
    const cols = Array.from({ length: W.cols }, () => {
      const col = document.createElement('i');
      col.className = WIPE_COL_CLASS;
      el.append(col);
      return col;
    });
    const handle = animate(cols, { scaleY: [1, 0], duration: W.ms, delay: stagger(W.each, { start: W.hold, from: 'center' }), ease: W.ease, onComplete: () => { running.delete(wrapper); drop(); } });
    const wrapper: Handle = { revert: () => { handle.revert(); drop(); } };
    running.add(wrapper);
  };

  const dropIn = (node: HTMLElement): void => {
    if (!anime || calm() || !enterOnce(node)) return;
    const { animate } = anime;
    track((done) => animate(node, { translateY: [M.drop.y, 0], opacity: [0, 1], duration: M.drop.ms, ease: M.drop.ease, onComplete: done }));
  };

  /** Tarjeta de permiso: baja con un muelle y sus opciones llegan una a una. */
  const permitIn = (dock: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring, stagger } = anime;
    const P = M.permit;
    track((done) => animate(dock, { translateY: [P.y, 0], opacity: [0, 1], duration: P.ms, ease: spring(P.spring), onComplete: done }));
    const options = [...dock.querySelectorAll<HTMLElement>('.card__actions .btn')].slice(0, M.maxTargets);
    if (options.length === 0) return;
    track((done) => animate(options, { opacity: [0, 1], translateX: [P.optionX, 0], duration: P.optionMs, delay: stagger(P.optionEach, { start: P.optionStart }), ease: M.cut.ease, onComplete: done }));
  };

  /** Naufragio: marco rojo que parpadea en cortes secos y cartel de error que se ladea y se asienta. */
  const overboard = (): void => {
    if (!anime || calm()) return;
    const { animate, createTimeline } = anime;
    const { el, drop } = layer(FLASH_CLASS, new DOMRect(0, 0, window.innerWidth, window.innerHeight));
    const flash = createTimeline({ onComplete: () => { running.delete(wrapper); drop(); } });
    for (const step of flashSteps(M.flash.blinks, M.flash.on, M.flash.off)) flash.add(el, { opacity: step.to, duration: 1 }, step.at);
    const wrapper: Handle = { revert: () => { flash.revert(); drop(); } };
    running.add(wrapper);
    const card = document.querySelector<HTMLElement>('[data-region="center"] .chat__dock, [data-region="center"] .err');
    if (!card) return;
    const O = M.overboard;
    track((done) => animate(card, { translateY: [O.y, 0], rotate: [O.rot, 0], opacity: [0, 1], duration: O.ms, delay: O.delay, ease: O.ease, onComplete: done }));
  };

  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as HTMLElement).getAttribute('data-region') === 'center') wipe();
        continue;
      }
      for (const node of r.addedNodes) {
        if (node instanceof HTMLElement && node.classList.contains('chat__dock') && node.getAttribute('data-kind') === 'permission') permitIn(node);
      }
    }
  };

  const onDialogs = (records: MutationRecord[]): void => {
    for (const r of records) {
      const target = r.target;
      if (r.type === 'attributes' && target instanceof HTMLDialogElement && target.hasAttribute('data-dialog') && target.open && r.oldValue === null) dropIn(target);
      else if (r.type === 'childList') {
        for (const node of r.addedNodes) if (node instanceof HTMLDialogElement && node.hasAttribute('data-dialog') && node.open) dropIn(node);
      }
    }
  };

  const onState = (records: MutationRecord[]): void => {
    if (records.some((r) => enteredError(r.oldValue, ctx.root.getAttribute('data-st')))) overboard();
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
