/**
 * Controlador de las mascotas de mercurio de Goo: dibuja cada una sobre su lienzo con el shader compartido de `mercury.ts`,
 * la cara y los adornos de `draw.ts` y la simulación de `model.ts`. Se importa bajo demanda desde `Mascot.svelte`, así que ni
 * three.js ni la simulación entran en el JS inicial. Un solo `requestAnimationFrame` sirve a todas las mascotas y se detiene
 * cuando no queda ninguna.
 */
import type { MotionLevel } from '../../../lib/motion/engine.ts';
import { drawMercury, fitCanvas } from '../mercury.ts';
import { MOTION } from '../motion.config.ts';
import { accents, face, ground, notch } from './draw.ts';
import { MAX_PIECES, clamp, makeState, onMood, pieces, react, snapTo, step, type Kind, type Mood, type State } from './model.ts';

const C = MOTION.mascot;
/** Densidad máxima de dibujo de una mascota. */
const MAX_DPR = 2;

export interface MascotOptions {
  kind: Kind;
  mood: Mood;
  /** Versión grande: añade iris, mejillas, destellos y perlas amigas. */
  rich: boolean;
  /** Nivel de movimiento efectivo en este momento. */
  level: () => MotionLevel;
}

/** Mascota sobre un lienzo: lo que la interfaz necesita para cambiar su estado o soltarla. */
export interface MascotHandle {
  /** Lleva la mascota a otro estado con su gesto de entrada; sin movimiento cambia de golpe. */
  setMood(mood: Mood): void;
  /** Cambia de figura. */
  setKind(kind: Kind): void;
  /** Libera el bucle, los oyentes y el lienzo. */
  destroy(): void;
}

const pointer = { x: -1e4, y: -1e4, moved: 0 };
let pointerUsers = 0;

const onPointer = (e: PointerEvent): void => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.moved = performance.now();
};

interface Loop {
  canvas: HTMLCanvasElement;
  level: () => MotionLevel;
  last: number;
  visible: boolean;
  draw: (t: number, dt: number) => void;
}

const loops = new Set<Loop>();
let raf = 0;

/** Un único bucle para todas las mascotas: sin movimiento repinta a 1 fps, con movimiento sutil a la mitad. */
function pump(now: number): void {
  raf = loops.size > 0 ? requestAnimationFrame(pump) : 0;
  if (document.hidden) return;
  for (const l of loops) {
    const level = l.level();
    const fps = level === 'none' ? 1 : level === 'subtle' ? C.fps / 2 : C.fps;
    const gap = now - l.last;
    if (!l.visible || !l.canvas.isConnected || gap < 1000 / fps) continue;
    l.last = now;
    l.draw(now / 1000, Math.min(gap / 1000, 0.05));
  }
}

/**
 * Registra un bucle y empieza a escuchar el puntero si es el primero.
 *
 * @param l bucle con su lienzo y su función de dibujo.
 * @returns baja del bucle: suelta el puntero y el `requestAnimationFrame` si era el último.
 */
function addLoop(l: Loop): () => void {
  if (pointerUsers++ === 0) addEventListener('pointermove', onPointer, { passive: true });
  loops.add(l);
  if (raf === 0) raf = requestAnimationFrame(pump);
  const watch = typeof IntersectionObserver === 'function' ? new IntersectionObserver(([e]) => { l.visible = e?.isIntersecting ?? true; }) : null;
  watch?.observe(l.canvas);
  return () => {
    watch?.disconnect();
    loops.delete(l);
    if (--pointerUsers === 0) {
      removeEventListener('pointermove', onPointer);
      pointer.moved = 0;
    }
    if (loops.size === 0) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

/** Número de bucles vivos (para las pruebas). */
export const liveLoops = (): number => loops.size;

/**
 * Crea una mascota sobre un lienzo. El tamaño de dibujo sale del tamaño CSS del lienzo.
 *
 * @param canvas lienzo ya en el DOM.
 * @param opts figura, estado inicial, variante y nivel de movimiento.
 * @returns el control de la mascota.
 * @throws Error si el navegador no ofrece WebGL (la interfaz cae a la figura SVG).
 */
export function createMascot(canvas: HTMLCanvasElement, opts: MascotOptions): MascotHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('goo: sin contexto 2D');
  let kind = opts.kind;
  let mood = opts.mood;
  const st: State = makeState(mood, kind);
  let width = 0;
  let scale = 1;
  let rect: DOMRect | null = null;
  let rectAge = 99;
  let gl = true;

  const aim = (): void => {
    if (rectAge++ > 12 || !rect) {
      rect = canvas.getBoundingClientRect();
      rectAge = 0;
    }
    const d = Math.max(rect.width, 140) * 1.6;
    st.gt = [clamp((pointer.x - (rect.left + rect.width / 2)) / d, -1, 1), clamp((pointer.y - (rect.top + rect.height / 2)) / d, -1, 1)];
  };

  const draw = (t: number, dt: number, snap: boolean): void => {
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    if (!cw || !ch) return;
    if (cw !== width) {
      width = cw;
      scale = fitCanvas(canvas, cw, ch, MAX_DPR);
    }
    if (st.mood !== mood) {
      if (snap) {
        st.mood = mood;
      } else onMood(st, mood);
    }
    if (snap) snapTo(st, mood);
    else if (dt > 0) {
      aim();
      step(st, mood, t, dt, performance.now() - pointer.moved);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const blobs = pieces(st, t, dt, snap, opts.rich)
      .slice(0, MAX_PIECES)
      .map((b) => ({ x: b.x * cw * scale, y: b.y * cw * scale, r: b.r * cw * scale }));
    ground(ctx, st, t, cw, opts.rich);
    ctx.save();
    ctx.scale(1 / scale, 1 / scale);
    gl = drawMercury(ctx, blobs, { w: canvas.width, h: canvas.height, ox: st.ox, tone: st.tone, lens: [canvas.width * 0.2, -canvas.height * 0.3] });
    ctx.restore();
    if (st.kind === 'perilla') notch(ctx, st, t, cw);
    face(ctx, st, t, cw, opts.rich);
    accents(ctx, st, t, cw, opts.rich);
  };

  const still = (): void => draw(0.5, 0, true);
  const loop: Loop = {
    canvas,
    level: opts.level,
    last: 0,
    visible: true,
    draw: (t, dt) => {
      if (opts.level() === 'none') still();
      else {
        const gap = st.last ? clamp(t - st.last, 0, 0.05) : dt;
        st.last = t;
        draw(t, gap, false);
      }
    },
  };

  const calm = (): boolean => opts.level() === 'none';
  const onEnter = (): void => {
    st.hover = true;
    if (!calm()) react(st, C.hop.hover, C.awake.hover);
  };
  const onLeave = (): void => {
    st.hover = false;
  };
  const onClick = (): void => {
    if (!calm()) react(st, C.hop.click, C.awake.click, 5);
  };
  const host = canvas.closest('button') ?? canvas;
  canvas.addEventListener('pointerenter', onEnter);
  canvas.addEventListener('pointerleave', onLeave);
  host.addEventListener('click', onClick);

  still();
  if (!gl) throw new Error('goo: sin WebGL');
  const remove = addLoop(loop);

  return {
    setMood(next) {
      mood = next;
      if (calm()) still();
    },
    setKind(next) {
      if (next === kind) return;
      kind = next;
      st.kind = next;
      st.px = [];
      if (calm()) still();
    },
    destroy() {
      remove();
      canvas.removeEventListener('pointerenter', onEnter);
      canvas.removeEventListener('pointerleave', onLeave);
      host.removeEventListener('click', onClick);
      canvas.width = 0;
    },
  };
}
