/**
 * Vida de las mascotas SGI de Unix (port de `Mx` en `prototypes/unix-revamp/mascots.js`): parpadeo, gestos espontáneos,
 * mirada que sigue al puntero y reacción al tocarlas. Todo el movimiento lo pone `mascot.css` sobre atributos que este
 * módulo conmuta (`data-blink`, `data-act`, `data-hover`, `data-poke`); las pupilas y el paralaje de la cara se desplazan
 * con `transform` inline. La mirada de todas las figuras comparte UN solo `pointermove` y UN solo `requestAnimationFrame`
 * pendiente como máximo (sin bucle continuo); un solo `IntersectionObserver` pausa lo que no se ve.
 * Cada instancia limpia sus temporizadores y escuchas en `stop()`.
 */
import { MOTION as M } from '../motion.config.ts';

const MOTION = M.mascot;

/** Gestos espontáneos que `mascot.css` sabe dibujar sobre `.m-hop` (`data-act`). */
export type Act = 'yawn' | 'hop' | 'wiggle';

/** Control de la vida de una figura. */
export interface Life {
  /** Quita temporizadores, escuchas y atributos. */
  stop(): void;
}

/**
 * Pausa aleatoria entre dos parpadeos o gestos.
 *
 * @param min mínimo en milisegundos.
 * @param max máximo en milisegundos.
 * @param random fuente de números en [0, 1).
 * @returns milisegundos hasta el siguiente evento.
 */
export function between(min: number, max: number, random: () => number = Math.random): number {
  return min + random() * (max - min);
}

/**
 * Vector de mirada, normalizado a [-1, 1] por eje, desde una figura hacia un punto de la pantalla.
 *
 * @param box caja de la figura en pantalla.
 * @param x coordenada horizontal del puntero (`null` si no hay).
 * @param y coordenada vertical del puntero (`null` si no hay).
 * @param reach distancia a la que la mirada llega al borde.
 * @returns el vector; (0, 0) si no hay puntero.
 */
export function gazeVector(box: { left: number; top: number; width: number; height: number }, x: number | null, y: number | null, reach: number): { x: number; y: number } {
  const clamp = (v: number): number => Math.max(-1, Math.min(1, v));
  return {
    x: x === null ? 0 : clamp((x - (box.left + box.width / 2)) / reach),
    y: y === null ? 0 : clamp((y - (box.top + box.height / 2)) / reach),
  };
}

/**
 * Hacia dónde mira la figura según su estado: trabajando lee abajo a la derecha, en error mira al frente y el resto
 * sigue al puntero; un vistazo espontáneo manda sobre todo.
 *
 * @param state valor de `data-state`.
 * @param nx mirada hacia el puntero en x.
 * @param ny mirada hacia el puntero en y.
 * @param glance vistazo espontáneo, si hay.
 * @returns el desplazamiento normalizado de las pupilas.
 */
export function gazeFor(state: string, nx: number, ny: number, glance: readonly [number, number] | null): readonly [number, number] {
  if (glance) return glance;
  if (state === 'running') return [0.3 * nx + 0.45, 0.25 * ny + 0.55];
  if (state === 'error' || state === 'killed') return [0, 0];
  return [nx, ny];
}

/** Una figura viva dentro del controlador compartido. */
interface Live {
  svg: SVGSVGElement;
  live: () => boolean;
  visible: boolean;
  glance: readonly [number, number] | null;
  apply(x: number, y: number): void;
  reset(): void;
}

const lives = new Set<Live>();
const byElement = new WeakMap<Element, Live>();
let observer: IntersectionObserver | null = null;
let pointer: { x: number; y: number } | null = null;
let frame = 0;
let listening = false;

/** Lee la caja de cada figura visible y orienta su mirada: un único fotograma por ráfaga de movimientos del puntero. */
function flushGaze(): void {
  frame = 0;
  const reads: Array<[Live, DOMRect]> = [];
  for (const f of lives) if (f.visible && f.live()) reads.push([f, f.svg.getBoundingClientRect()]);
  for (const [f, box] of reads) {
    const v = gazeVector(box, pointer?.x ?? null, pointer?.y ?? null, MOTION.reach);
    const [x, y] = gazeFor(f.svg.dataset.state ?? '', v.x, v.y, f.glance);
    f.apply(x, y);
  }
}

/** Pide un fotograma de mirada si no hay ya uno pendiente. */
function askGaze(): void {
  if (!frame) frame = requestAnimationFrame(flushGaze);
}

/**
 * Guarda la posición del puntero y pide el fotograma.
 *
 * @param e evento de movimiento.
 */
function onMove(e: PointerEvent): void {
  pointer = { x: e.clientX, y: e.clientY };
  askGaze();
}

/** El puntero salió de la ventana: todas las figuras vuelven a mirar al frente. */
function onLeave(): void {
  pointer = null;
  askGaze();
}

/** Engancha las escuchas globales al nacer la primera figura. */
function listen(): void {
  if (listening) return;
  listening = true;
  window.addEventListener('pointermove', onMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  if (typeof IntersectionObserver !== 'undefined') {
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const f = byElement.get(e.target);
        if (!f) continue;
        f.visible = e.isIntersecting;
        f.svg.dataset.vis = e.isIntersecting ? '1' : '0';
      }
    });
  }
}

/** Suelta las escuchas globales al morir la última figura. */
function unlisten(): void {
  if (!listening || lives.size > 0) return;
  listening = false;
  window.removeEventListener('pointermove', onMove);
  document.documentElement.removeEventListener('pointerleave', onLeave);
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  observer?.disconnect();
  observer = null;
  pointer = null;
}

/**
 * Da vida a una figura SVG: parpadea (`data-blink`), hace gestos según su estado (`data-act`), mira al puntero y reacciona
 * a pasar el ratón o el foco (`data-hover`) y al clic (`data-poke="click"`). Nada se mueve mientras `live()` sea falso
 * (movimiento reducido, ventana inactiva o sin uso reciente) ni mientras la figura esté fuera de vista.
 *
 * @param svg figura ya pintada (con `[data-state]` y las capas de `art.ts`).
 * @param live devuelve `true` si hay movimiento completo, la ventana activa y uso reciente.
 * @returns el control para detenerla.
 */
export function startLife(svg: SVGSVGElement, live: () => boolean): Life {
  const timers = new Set<number>();
  const gz = [...svg.querySelectorAll<SVGElement>('.gz')].map((el) => ({ el, g: Number(el.dataset.g) || 0 }));
  const par = [...svg.querySelectorAll<SVGElement>('[data-p]')].map((el) => ({ el, p: Number(el.dataset.p) || 0 }));
  const target: Element = svg.closest('button') ?? svg;
  const abort = new AbortController();

  const me: Live = {
    svg,
    live,
    visible: true,
    glance: null,
    apply(x, y) {
      for (const { el, g } of gz) el.style.transform = `translate(${(x * g).toFixed(2)}px, ${(y * g).toFixed(2)}px)`;
      for (const { el, p } of par) el.style.transform = `translate(${(x * p).toFixed(2)}px, ${(y * p * 0.6).toFixed(2)}px)`;
    },
    reset() {
      for (const { el } of gz) el.style.transform = '';
      for (const { el } of par) el.style.transform = '';
    },
  };

  const after = (ms: number, fn: () => void): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  const active = (): boolean => me.visible && live();
  const state = (): string => svg.dataset.state ?? '';

  const act = (name: Act, ms: number): void => {
    svg.dataset.act = name;
    after(ms, () => svg.removeAttribute('data-act'));
  };

  const blinkOnce = (): void => {
    if (state() === 'error' || state() === 'killed') return;
    svg.setAttribute('data-blink', '');
    after(MOTION.blink.ms, () => svg.removeAttribute('data-blink'));
  };
  const blinkLoop = (): void => {
    if (active()) {
      blinkOnce();
      if (Math.random() < MOTION.blink.double) after(MOTION.blink.ms * 1.8, blinkOnce);
    }
    after(between(MOTION.blink.min, MOTION.blink.max), blinkLoop);
  };

  /** Gesto espontáneo según el estado: bostezo o vistazo (reposo), rebote (trabajando), impaciencia (permiso). */
  const fidget = (): void => {
    const s = state();
    if (s === 'idle') {
      if (Math.random() < 0.5) {
        act('yawn', MOTION.yawn);
      } else {
        me.glance = [Math.random() < 0.5 ? -MOTION.glance.x : MOTION.glance.x, between(-0.4, 0.5)];
        askGaze();
        after(MOTION.glance.ms, () => {
          me.glance = null;
          askGaze();
        });
      }
    } else if (s === 'running') {
      act('hop', MOTION.fidget.act);
    } else if (s === 'waiting') {
      act('wiggle', MOTION.fidget.act);
    }
  };
  const fidgetLoop = (): void => {
    if (active()) fidget();
    after(between(MOTION.fidget.min, MOTION.fidget.max), fidgetLoop);
  };

  const on = (type: string, fn: () => void): void => target.addEventListener(type, fn, { signal: abort.signal });
  on('pointerenter', () => { if (live()) svg.setAttribute('data-hover', ''); });
  on('pointerleave', () => svg.removeAttribute('data-hover'));
  on('focus', () => { if (live()) svg.setAttribute('data-hover', ''); });
  on('blur', () => svg.removeAttribute('data-hover'));
  on('click', () => {
    if (!live()) return;
    svg.dataset.poke = 'click';
    after(MOTION.click.ms, () => svg.removeAttribute('data-poke'));
  });

  lives.add(me);
  byElement.set(svg, me);
  listen();
  observer?.observe(svg);
  after(between(MOTION.blink.min, MOTION.blink.max), blinkLoop);
  after(between(MOTION.fidget.min, MOTION.fidget.max), fidgetLoop);
  askGaze();

  return {
    stop: () => {
      timers.forEach((t) => window.clearTimeout(t));
      timers.clear();
      abort.abort();
      observer?.unobserve(svg);
      byElement.delete(svg);
      lives.delete(me);
      me.reset();
      for (const a of ['data-blink', 'data-act', 'data-hover', 'data-poke', 'data-vis']) svg.removeAttribute(a);
      unlisten();
    },
  };
}
