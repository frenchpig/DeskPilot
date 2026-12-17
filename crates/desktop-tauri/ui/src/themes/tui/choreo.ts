import type { EffectContext } from '../../lib/theme/types.ts';
import { CELL, MOTION as M } from './motion.config.ts';

type Anime = typeof import('animejs');
type Handle = { revert(): unknown };

/** Regiones que entran en el encendido, con lo que se anima en cada una y de qué lado llegan. */
const REGIONS = {
  rail: { selector: '[data-region="rail"] .rail__btn', dir: -1, plan: M.powerOn.rail },
  tree: { selector: '[data-slot="tree-body"] .tree__sec, [data-slot="tree-body"] .proj, [data-slot="tree-body"] .tree__wait', dir: -1, plan: M.powerOn.tree },
  center: { selector: '[data-region="center"] .tabs, [data-region="center"] [data-role="head"]', dir: 1, plan: M.powerOn.center },
  side: { selector: '[data-region="side"] .box, [data-region="side"] section', dir: 1, plan: M.powerOn.side },
  status: { selector: '[data-region="status"] .sbar__item', dir: 1, plan: M.powerOn.status },
} as const;

/** Qué regiones entran, con su retardo, el paso entre elementos y la duración (ms). */
export interface RegionPlan {
  name: keyof typeof REGIONS;
  delay: number;
  each: number;
  ms: number;
}

/**
 * Plan de entrada de todas las regiones, en el orden en que arrancan.
 *
 * @returns un plan por región, ordenado por retardo.
 */
export function powerOnPlan(): RegionPlan[] {
  return (Object.keys(REGIONS) as RegionPlan['name'][])
    .map((name) => {
      const [delay, each, ms] = REGIONS[name].plan;
      return { name, delay, each, ms };
    })
    .sort((a, b) => a.delay - b.delay);
}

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
  timers.add(window.setTimeout(() => observer.disconnect(), M.shellWaitMs));
}

/** Avisos de la coreografía a la capa de celdas (que vive en `effects.ts`): el repintado de toda la ventana o solo del centro. */
export interface ChoreoHooks {
  wipe(area: 'screen' | 'center', ms: number): void;
}

/** Control de la coreografía en marcha. */
export interface Choreo {
  /** Cancela lo que esté en marcha si el movimiento se redujo o la ventana perdió el foco. */
  refresh(): void;
  /** Sacudida de una celda de la cabecera del centro (la sesión visible entró en error). */
  hit(): void;
  /** Apaga observadores, temporizadores y animaciones. */
  stop(): void;
}

/**
 * Coreografía de la piel TUI con anime.js (cargado bajo demanda): encendido de las regiones por celdas (la opacidad sube
 * en escalones, como una línea que se repinta), cascada y repintado al cambiar de vista, caída con muelle de la tarjeta
 * de permiso y de los diálogos y tirón de la cabecera al fallar. Solo `transform` y `opacity`; cada animación se revierte
 * al terminar (sin estilos en línea que creen contextos de apilamiento), y todo se cancela al apagar la piel, al perder el
 * foco o con movimiento reducido. No toca las filas virtualizadas del chat (se posicionan con transform).
 *
 * @param ctx contexto del motor de temas.
 * @param hooks avisos a la capa de celdas (repintados).
 * @returns control con `refresh`, `hit` y `stop`.
 */
export function startChoreo(ctx: EffectContext, hooks: ChoreoHooks): Choreo {
  let stopped = false;
  let anime: Anime | null = null;
  const running = new Set<Handle>();
  const entering = new WeakSet<HTMLElement>();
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

  /** Entrada escalonada de un grupo: la opacidad sube en escalones y cada elemento avanza dos celdas hacia su sitio. */
  const repaint = (targets: HTMLElement[], dir: number, ms: number, each: number, delay: number): void => {
    if (!anime || targets.length === 0 || calm()) return;
    const { animate, stagger, steps } = anime;
    track((done) => animate(targets, { opacity: [0, 1], translateX: [dir * CELL * 2, 0], duration: ms, delay: stagger(each, { start: delay }), ease: steps(M.stagger.steps), onComplete: done }));
  };

  const powerOn = (): void => {
    if (!calm()) hooks.wipe('screen', M.powerOn.wipe);
    for (const { name, delay, each, ms } of powerOnPlan()) repaint(pick(REGIONS[name].selector), REGIONS[name].dir, ms, each, delay);
  };

  const swapView = (): void => {
    if (!calm()) hooks.wipe('center', M.view.wipe);
    const view = document.querySelector('[data-region="center"] > [data-view]');
    const items = view ? [...view.children].filter((c): c is HTMLElement => c instanceof HTMLElement && c.getAttribute('data-role') !== 'feed') : [];
    if (!anime || items.length === 0 || calm()) return;
    const { animate, stagger, steps } = anime;
    track((done) => animate(items.slice(0, M.maxTargets), { opacity: [0, 1], translateY: [CELL, 0], duration: M.view.ms, delay: stagger(M.view.each), ease: steps(M.stagger.steps), onComplete: done }));
  };

  /** Tarjeta de permiso: baja dos celdas con un muelle mientras la opacidad sube. */
  const permitIn = (dock: HTMLElement): void => {
    if (!anime || calm()) return;
    const { animate, spring } = anime;
    track((done) => animate(dock, { translateY: [-M.permit.drop, 0], opacity: [0, 1], duration: M.permit.ms, ease: spring(M.permit.spring), onComplete: done }));
  };

  /**
   * Diálogo: cae una celda con un muelle corto. Una segunda entrada sobre el mismo diálogo se ignora mientras la primera
   * corre: al revertir, la segunda restauraba el estilo a medias de la primera y lo dejaba invisible (opacity ≈ 0).
   */
  const dialogIn = (dialog: HTMLElement): void => {
    if (!anime || calm() || entering.has(dialog)) return;
    const { animate, spring } = anime;
    entering.add(dialog);
    track((done) => animate(dialog, {
      translateY: [-M.dialog.drop, 0],
      opacity: [0, 1],
      duration: M.dialog.ms,
      ease: spring(M.dialog.spring),
      onComplete: () => { entering.delete(dialog); done(); },
    }));
  };

  const hit = (): void => {
    const head = document.querySelector<HTMLElement>('[data-region="center"] [data-role="head"]');
    if (!anime || !head || calm()) return;
    const { animate } = anime;
    track((done) => animate(head, { translateX: M.error.head.map((k) => ({ ...k })), ease: 'linear', onComplete: done }));
  };

  /** Cambio de vista (`data-view` del centro) y tarjeta de permiso que llega al chat. */
  const onCenter = (records: MutationRecord[]): void => {
    for (const r of records) {
      if (r.type === 'attributes') {
        if ((r.target as HTMLElement).getAttribute('data-region') === 'center') swapView();
        continue;
      }
      for (const node of r.addedNodes) {
        if (node instanceof HTMLElement && node.classList.contains('chat__dock') && node.getAttribute('data-kind') === 'permission') permitIn(node);
      }
    }
  };

  /** Diálogos nativos de la app (`dialog[data-dialog]`): al abrirse con `open` o al insertarse ya abiertos. */
  const onDialogs = (records: MutationRecord[]): void => {
    for (const r of records) {
      const target = r.target;
      if (r.type === 'attributes' && target instanceof HTMLDialogElement && target.hasAttribute('data-dialog') && target.open && r.oldValue === null) dialogIn(target);
      else if (r.type === 'childList') {
        for (const node of r.addedNodes) if (node instanceof HTMLDialogElement && node.hasAttribute('data-dialog') && node.open) dialogIn(node);
      }
    }
  };

  void import('animejs').then((mod) => {
    if (stopped) return;
    anime = mod;
    const dialogs = new MutationObserver(onDialogs);
    dialogs.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'], attributeOldValue: true });
    observers.push(dialogs);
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
    refresh: () => {
      if (calm()) cancelAll();
    },
    hit,
    stop: () => {
      stopped = true;
      observers.forEach((o) => o.disconnect());
      timers.forEach((t) => window.clearTimeout(t));
      cancelAll();
    },
  };
}
