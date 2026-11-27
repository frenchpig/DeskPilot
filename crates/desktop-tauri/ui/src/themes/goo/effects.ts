import type { EffectContext } from '../../lib/theme/types.ts';
import { mountBead } from './bead.ts';
import { startChoreo } from './choreo.ts';
import type { Background } from './bg.ts';
import { mountDeskbar } from './deskbar.ts';
import { MOTION } from './motion.config.ts';
import { installStone, removeStone } from './stone.ts';

/** Lado de la luz de lente en píxeles; debe coincidir con `.fx-goo-lens` en effects.css. */
export const LENS_SIZE = 760;

/**
 * Siguiente posición de la luz de lente: se acerca a la del cursor una fracción por fotograma.
 *
 * @param pos posición actual.
 * @param target posición del cursor.
 * @param follow fracción del recorrido (0..1).
 * @returns la nueva posición.
 */
export function easeToward(pos: { x: number; y: number }, target: { x: number; y: number }, follow: number): { x: number; y: number } {
  return { x: pos.x + (target.x - pos.x) * follow, y: pos.y + (target.y - pos.y) * follow };
}

/**
 * Luz de lente: un resplandor frío fijo que sigue al cursor (solo `transform`, un rAF mientras haya movimiento completo
 * y ventana activa; si no, queda quieta). Su color lo toma de `--lens` en la raíz, que cambia con el estado de la sesión.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita la capa y el bucle.
 */
function mountLens(ctx: EffectContext): () => void {
  const lens = document.createElement('div');
  lens.className = 'fx-goo-lens';
  lens.setAttribute('aria-hidden', 'true');
  document.body.append(lens);

  let pos = { x: innerWidth * 0.7, y: innerHeight * 0.4 };
  const target = { ...pos };
  let raf = 0;
  const paint = (): void => {
    lens.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  };
  const frame = (): void => {
    pos = easeToward(pos, target, MOTION.lens.follow);
    paint();
    raf = live() ? requestAnimationFrame(frame) : 0;
  };
  const live = (): boolean => ctx.motion() === 'full' && ctx.active();
  const sync = (): void => {
    lens.dataset.on = String(live());
    if (live() && raf === 0) raf = requestAnimationFrame(frame);
  };
  const onMove = (e: PointerEvent): void => {
    target.x = e.clientX;
    target.y = e.clientY;
  };
  addEventListener('pointermove', onMove, { passive: true });
  paint();
  sync();
  const unsubscribe = ctx.subscribe(sync);

  return () => {
    unsubscribe();
    removeEventListener('pointermove', onMove);
    cancelAnimationFrame(raf);
    lens.remove();
  };
}

/**
 * Arranca el fondo de mercurio cuando termina de cargar three.js. Sigue el estado de la sesión (`data-st`), el cursor y
 * la actividad de la ventana; con movimiento reducido o ninguno deja un fotograma estático.
 *
 * @param ctx contexto del motor de temas.
 * @returns control para detenerlo aunque todavía no haya cargado.
 */
function mountBackground(ctx: EffectContext): () => void {
  let bg: Background | null = null;
  let stopped = false;
  const live = (): boolean => ctx.motion() === 'full' && ctx.active() && navigator.webdriver !== true;
  const apply = (): void => bg?.setLive(live());
  const onMove = (e: PointerEvent): void => bg?.pointer(e.clientX, e.clientY);
  const observer = new MutationObserver(() => bg?.setSt(ctx.root.getAttribute('data-st')));

  void Promise.all([import('./mercury.ts'), import('./bg.ts')]).then(([merc, mod]) => {
    if (stopped) return;
    bg = mod.createBackground(merc);
    if (!bg) return;
    bg.setSt(ctx.root.getAttribute('data-st'));
    apply();
    addEventListener('pointermove', onMove, { passive: true });
    observer.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  });
  const unsubscribe = ctx.subscribe(apply);

  return () => {
    stopped = true;
    unsubscribe();
    observer.disconnect();
    removeEventListener('pointermove', onMove);
    bg?.stop();
    bg = null;
  };
}

/**
 * Capas de Goo: la piedra pulida procedural (variables `--stone*` en la raíz), el fondo de mercurio, la luz de lente que
 * sigue al cursor, la perla de selección del árbol y la gelatina de anime.js (`choreo.ts`, cargada bajo demanda). Todo el
 * movimiento corre solo con movimiento completo y la ventana con foco; solo se animan `opacity` y `transform`.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que quita las capas y las variables.
 */
export function mount(ctx: EffectContext): () => void {
  installStone(ctx.root);
  const unlens = mountLens(ctx);
  const unbg = mountBackground(ctx);
  const unbead = mountBead(ctx);
  const undesk = mountDeskbar(ctx);
  const choreo = typeof matchMedia === 'function' ? startChoreo(ctx) : null;
  const unsubscribe = ctx.subscribe(() => choreo?.refresh());

  return () => {
    unsubscribe();
    choreo?.stop();
    undesk();
    unbead();
    unbg();
    unlens();
    removeStone(ctx.root);
  };
}

/** Libera el contexto WebGL compartido de las capas y de las mascotas al dejar la piel. */
export function dispose(): void {
  void import('./mercury.ts').then((m) => m.disposeMercury());
}
