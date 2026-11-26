import type { EffectContext } from '../../lib/theme/types.ts';
import type { DiceOptions, DiceScene, RoundedBoxCtor } from './dice.ts';
import { MOTION as M } from './motion.config.ts';

/** Caras de la tirada de aviso del permiso y de las fases de Ship it. */
const PERM_FACES = [3, 2];
const SHIP_WON = [6, 6];
const SHIP_IDLE = [3, 4];
const VERDICT = 'Una sola tirada: no se puede repetir.';

let loading: Promise<{ T: typeof import('three'); RoundedBox: RoundedBoxCtor; make: typeof import('./dice.ts').createDiceScene }> | null = null;

/** Carga three, la geometría redondeada y la escena una sola vez, y bajo demanda. */
function loadEngine(): NonNullable<typeof loading> {
  loading ??= Promise.all([import('three'), import('three/addons/geometries/RoundedBoxGeometry.js'), import('./dice.ts')]).then(([T, geometry, dice]) => ({
    T,
    RoundedBox: geometry.RoundedBoxGeometry as unknown as RoundedBoxCtor,
    make: dice.createDiceScene,
  }));
  return loading;
}

/**
 * Crea un elemento con clase y atributos.
 *
 * @param tag etiqueta.
 * @param className clase CSS.
 * @param attrs atributos opcionales.
 * @returns el elemento.
 */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

/**
 * Mesas de dados de la piel Expediente sobre la interfaz real, sin tocar sus componentes: una en la tarjeta de permiso
 * («una sola tirada»), otra dentro del panel de Ship it (rueda mientras el despliegue sigue y cae en seis y seis al
 * terminar) y una tercera fija, que se rompe en esquirlas cuando la sesión entra en error. Las escenas three.js se crean
 * al aparecer cada sitio, se pausan sin foco o con la ventana oculta y se liberan al desaparecer o al apagar la piel.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que desmonta todo (observadores, temporizadores, escenas y capas).
 */
export function mountTable(ctx: EffectContext): () => void {
  let stopped = false;
  const scenes = new Map<HTMLCanvasElement, DiceScene>();
  const timers = new Set<number>();
  let panic: HTMLElement | null = null;

  const calm = (): boolean => ctx.motion() !== 'full' || navigator.webdriver === true || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const live = (): boolean => ctx.active() && !document.hidden;
  const wait = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!stopped) fn();
    }, ms);
    timers.add(id);
  };

  /**
   * Crea la escena de un canvas en cuanto el motor carga; si el canvas ya no está en el documento, no hace nada.
   *
   * @param canvas lienzo ya insertado.
   * @param opt opciones de la escena.
   * @param ready recibe la escena lista.
   */
  const attach = (canvas: HTMLCanvasElement, opt: Omit<DiceOptions, 'calm'>, ready: (scene: DiceScene) => void): void => {
    void loadEngine()
      .then(({ T, RoundedBox, make }) => {
        if (stopped || !canvas.isConnected) return;
        const scene = make(T, RoundedBox, canvas, { ...opt, calm });
        scenes.set(canvas, scene);
        scene.setActive(live());
        ready(scene);
      })
      .catch(() => canvas.setAttribute('data-nogl', ''));
  };

  const release = (canvas: HTMLCanvasElement): void => {
    scenes.get(canvas)?.dispose();
    scenes.delete(canvas);
  };

  /** Libera las escenas cuyo lienzo ya salió del documento. */
  const sweep = (): void => {
    for (const canvas of [...scenes.keys()]) if (!canvas.isConnected) release(canvas);
  };

  const mountPerm = (card: HTMLElement): void => {
    if (card.querySelector(':scope > .perm-dice')) return;
    const head = card.querySelector(':scope > .card__head');
    if (!head) return;
    const box = el('div', 'perm-dice');
    const canvas = el('canvas', '', { width: '464', height: '240', role: 'img', 'aria-label': 'Dos dados sobre la mesa' });
    const verdict = el('p', 'verdict');
    verdict.textContent = VERDICT;
    box.append(canvas, verdict);
    head.after(box);
    attach(canvas, { camera: [0, 3.1, 4.1] }, (scene) => {
      scene.pose(PERM_FACES);
      wait(() => scene.roll(PERM_FACES), 260);
    });
  };

  /**
   * Decide qué hace la mesa de Ship it en cada fase del despliegue.
   *
   * @param scene escena del panel.
   * @param phase fase publicada en `data-phase`.
   * @param alive indica si la mesa sigue en el documento y en la misma fase.
   */
  const shipPhase = (scene: DiceScene, phase: string, alive: () => boolean): void => {
    if (phase === 'checking' || phase === 'deploying') {
      const again = (): void => {
        if (!alive()) return;
        scene.roll([1 + Math.floor(Math.random() * 6), 1 + Math.floor(Math.random() * 6)], M.ship.rollMs);
        wait(again, M.ship.againMs);
      };
      again();
    } else if (phase === 'success') scene.roll(SHIP_WON, M.ship.rollMs);
    else if (phase === 'failure') scene.crash();
    else scene.pose(SHIP_IDLE);
  };

  const mountShip = (panel: HTMLElement): void => {
    const stage = panel.querySelector<HTMLElement>('.ship__scene');
    if (!stage || stage.querySelector('canvas')) return;
    const canvas = el('canvas', 'ex-ship-cv', { width: '640', height: '300', role: 'img', 'aria-label': 'Dos dados que caen en seis y seis' });
    stage.append(canvas);
    stage.setAttribute('data-dice', '');
    attach(canvas, { ship: true, camera: [0, 3.4, 4.4] }, (scene) => {
      let phase = panel.getAttribute('data-phase') ?? '';
      const alive = (mine: string) => (): boolean => canvas.isConnected && panel.getAttribute('data-phase') === mine;
      shipPhase(scene, phase, alive(phase));
      const watch = new MutationObserver(() => {
        const next = panel.getAttribute('data-phase') ?? '';
        if (next === phase) return;
        phase = next;
        scene.reset();
        shipPhase(scene, phase, alive(phase));
      });
      watch.observe(panel, { attributes: true, attributeFilter: ['data-phase'] });
      wait(function poll(): void {
        if (canvas.isConnected) return wait(poll, 400);
        watch.disconnect();
      }, 400);
    });
  };

  const showPanic = (): void => {
    if (panic) return;
    const box = el('div', 'fx-ex-panic');
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', 'Los dados se rompen: fracaso crítico');
    const canvas = el('canvas', '', { width: '368', height: '286' });
    const seal = el('span', 'fx-ex-seal');
    seal.textContent = 'Fracaso crítico';
    box.append(canvas, seal);
    document.body.append(box);
    panic = box;
    attach(canvas, { camera: [0, 3.4, 4.4] }, (scene) => {
      scene.crash(() => box.setAttribute('data-hit', ''));
      wait(hidePanic, M.panic.holdMs);
    });
  };

  function hidePanic(): void {
    if (!panic) return;
    const canvas = panic.querySelector('canvas');
    panic.remove();
    panic = null;
    if (canvas) release(canvas);
  }

  const scan = (node: Node): void => {
    if (!(node instanceof HTMLElement)) return;
    if (node.matches('[data-role="perm"]')) mountPerm(node);
    else if (node.matches('.ship__panel')) mountShip(node);
    else if (node.childElementCount > 0) {
      node.querySelectorAll<HTMLElement>('[data-role="perm"]').forEach(mountPerm);
      node.querySelectorAll<HTMLElement>('.ship__panel').forEach(mountShip);
    }
  };

  const observer = new MutationObserver((records) => {
    for (const r of records) r.addedNodes.forEach(scan);
    sweep();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  scan(document.body);

  const stError = new MutationObserver(() => (ctx.root.getAttribute('data-st') === 'error' ? showPanic() : hidePanic()));
  stError.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  if (ctx.root.getAttribute('data-st') === 'error') showPanic();

  const onVisibility = (): void => scenes.forEach((s) => s.setActive(live()));
  const unsubscribe = ctx.subscribe(onVisibility);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    stopped = true;
    observer.disconnect();
    stError.disconnect();
    unsubscribe();
    document.removeEventListener('visibilitychange', onVisibility);
    timers.forEach((t) => window.clearTimeout(t));
    timers.clear();
    panic?.remove();
    panic = null;
    scenes.forEach((s) => s.dispose());
    scenes.clear();
    document.querySelectorAll('.perm-dice, .ex-ship-cv').forEach((n) => n.remove());
    document.querySelectorAll('.ship__scene[data-dice]').forEach((n) => n.removeAttribute('data-dice'));
  };
}
