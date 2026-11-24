import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

/** Clase del botón de la manivela (su aspecto vive en `effects.css`). */
export const CRANK_CLASS = 'mn-crank';

/** Grados que avanza la manivela en cada diente. */
const STEP = 360 / M.crank.ticks;

/** Botones de la aplicación que reintentan la conexión: la manivela atascada los acciona al darle cuerda. */
const RETRY = '.sbar__retry, [data-region="conn"] button';

/**
 * Diferencia angular más corta entre dos ángulos, en grados.
 *
 * @param from ángulo anterior (rad).
 * @param to ángulo nuevo (rad).
 * @returns grados en el intervalo (-180, 180].
 */
export function angleDelta(from: number, to: number): number {
  let d = ((to - from) * 180) / Math.PI;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Cuántos dientes caben en un recorrido acumulado de grados.
 *
 * @param degrees recorrido acumulado (con signo).
 * @returns dientes enteros hacia cero y el resto que sigue pendiente.
 */
export function teethOf(degrees: number): { teeth: number; rest: number } {
  const teeth = Math.trunc(degrees / STEP);
  return { teeth, rest: degrees - teeth * STEP };
}

/**
 * Crea el botón de la manivela: base circular y brazo que gira a saltos.
 *
 * @returns botón y brazo.
 */
function build(): { button: HTMLButtonElement; arm: HTMLElement } {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = CRANK_CLASS;
  button.setAttribute('aria-label', 'Manivela: dale cuerda');
  const base = document.createElement('span');
  base.className = `${CRANK_CLASS}__base`;
  const arm = document.createElement('span');
  arm.className = `${CRANK_CLASS}__arm`;
  arm.append(document.createElement('b'));
  button.append(base, arm);
  return { button, arm };
}

/**
 * Monta la manivela al pie del riel. Gira a saltos de 30°, se arrastra con el puntero o con el teclado; gira sola
 * mientras la sesión trabaja y se atasca (borde discontinuo) cuando falla: darle cuerda entonces reintenta la conexión.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que la quita y detiene sus temporizadores.
 */
export function mountCrank(ctx: EffectContext): () => void {
  let angle = 0;
  let jammed = false;
  let drag: { cx: number; cy: number; last: number; acc: number; moved: boolean } | null = null;
  let timer = 0;
  const { button, arm } = build();
  const observers: MutationObserver[] = [];
  const limits: number[] = [];

  const show = (): void => {
    arm.style.transform = `rotate(${angle}deg)`;
  };
  const shake = (): void => {
    if (ctx.motion() === 'none' || typeof button.animate !== 'function') return;
    const frames = M.crank.jam.map((x) => ({ transform: `translateX(${x}px)` }));
    button.animate(frames, { duration: 160, easing: 'steps(3)' });
  };
  const retry = (): void => {
    document.querySelector<HTMLButtonElement>(RETRY)?.click();
  };
  const turn = (teeth: number): void => {
    if (jammed) {
      shake();
      retry();
      return;
    }
    angle += teeth * STEP;
    show();
  };
  const setJam = (on: boolean): void => {
    jammed = on;
    button.classList.toggle('is-jam', on);
    button.setAttribute('aria-label', on ? 'Manivela atascada: dale cuerda para reintentar' : 'Manivela: dale cuerda');
  };
  const sync = (): void => {
    const st = ctx.root.dataset.st;
    setJam(st === 'error');
    window.clearInterval(timer);
    timer = 0;
    if (st === 'trabajando' && ctx.motion() === 'full' && ctx.active()) {
      timer = window.setInterval(() => {
        if (!jammed && !document.hidden) turn(1);
      }, 1000 / M.crank.auto / (M.crank.ticks / 4));
    }
  };

  button.addEventListener('keydown', (e) => {
    if (['ArrowRight', 'ArrowUp'].includes(e.key)) turn(1);
    else if (['ArrowLeft', 'ArrowDown'].includes(e.key)) turn(-1);
    else return;
    e.preventDefault();
  });
  button.addEventListener('click', (e) => {
    if (e.detail === 0) turn(1);
  });
  button.addEventListener('pointerdown', (e) => {
    const r = button.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    drag = { cx, cy, last: Math.atan2(e.clientY - cy, e.clientX - cx), acc: 0, moved: false };
    button.setPointerCapture?.(e.pointerId);
  });
  button.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const now = Math.atan2(e.clientY - drag.cy, e.clientX - drag.cx);
    drag.acc += angleDelta(drag.last, now);
    drag.last = now;
    const { teeth, rest } = teethOf(drag.acc);
    drag.acc = rest;
    if (teeth !== 0) {
      drag.moved = true;
      turn(teeth);
    }
  });
  button.addEventListener('pointerup', () => {
    if (drag && !drag.moved) turn(1);
    drag = null;
  });
  button.addEventListener('pointercancel', () => {
    drag = null;
  });

  const attach = (target: HTMLElement): void => {
    target.prepend(button);
    sync();
  };
  const found = document.querySelector<HTMLElement>('.rail__foot');
  if (found) attach(found);
  else {
    const watch = new MutationObserver(() => {
      const target = document.querySelector<HTMLElement>('.rail__foot');
      if (!target) return;
      watch.disconnect();
      attach(target);
    });
    watch.observe(ctx.root, { childList: true, subtree: true });
    observers.push(watch);
    limits.push(window.setTimeout(() => watch.disconnect(), M.shellWaitMs));
  }
  const state = new MutationObserver(sync);
  state.observe(ctx.root, { attributes: true, attributeFilter: ['data-st'] });
  observers.push(state);
  const unsubscribe = ctx.subscribe(sync);

  return () => {
    unsubscribe();
    observers.forEach((o) => o.disconnect());
    limits.forEach((t) => window.clearTimeout(t));
    window.clearInterval(timer);
    button.remove();
  };
}
