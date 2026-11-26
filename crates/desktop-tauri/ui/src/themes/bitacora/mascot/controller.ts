/**
 * Controlador de las mascotas de la bitácora en three.js. Un renderizador offscreen por resolución (como mucho
 * `MOTION.mascot.maxContexts` contextos WebGL) lo comparten todas las mascotas de ese hueco: cada una pinta su figura y copia
 * el resultado en su propio canvas 2D. Un único `requestAnimationFrame` mueve a todas, a `MOTION.mascot.fps`, solo las visibles.
 * Al irse la última mascota de una resolución se libera su contexto. Se importa bajo demanda desde `Mascot.svelte`.
 */
import * as THREE from 'three';
import type { MotionLevel } from '../../../lib/motion/engine.ts';
import type { MascotState } from '../../../features/shell/mascot.ts';
import { MOTION } from '../motion.config.ts';
import { fogata } from './fogata.ts';
import { malvavisco } from './malvavisco.ts';
import { advance, clamp, figureOf, moodOf, newState } from './model.ts';
import type { Figure, Input, Mood, State } from './model.ts';
import { disposeScene, disposeShared } from './parts.ts';
import type { Rig } from './parts.ts';
import { sonda } from './sonda.ts';

const MC = MOTION.mascot;
const BUILD: Readonly<Record<Figure, (big: boolean) => Rig>> = { malvavisco, sonda, fogata };
/** Holgura del temporizador de fotogramas para no caer a un tercio del ritmo por redondeo. */
const FRAME_SLACK = 0.004;
/** Distancia (px) a la que la mirada llega al borde. */
const LOOK_RANGE = 300;

/** Opciones de una mascota. */
export interface MascotOpts {
  size: 'md' | 'sm';
  getMood: () => MascotState;
  getKind: () => string;
  getLevel: () => MotionLevel;
  /** Se llama si el contexto WebGL compartido se pierde (la mascota debe pasar al respaldo). */
  onLost?: () => void;
}
/** Asa de una mascota viva. */
export interface MascotHandle { destroy(): void }

interface Shared { r: THREE.WebGLRenderer; users: number; lost: Set<() => void> }
interface Loop {
  canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; res: number; big: boolean; opts: MascotOpts; S: State; input: Input;
  kind: Figure | ''; rig: Rig | null; visible: boolean; dirty: boolean; shown: Mood | ''; shownLevel: MotionLevel;
}

const shared = new Map<number, Shared>();
const loops = new Set<Loop>();
const pointer = { x: 0, y: 0, at: -1e9 };
let raf = 0, last = 0, acc = 0, pointerUsers = 0;

/**
 * Número de contextos WebGL abiertos por las mascotas de esta piel.
 *
 * @returns contextos vivos.
 */
export function contextCount(): number {
  return shared.size;
}

/**
 * Indica si el usuario pidió menos movimiento.
 *
 * @returns `true` con `prefers-reduced-motion` o `data-motion="none"`.
 */
function calm(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'none';
}

/** Guarda la posición del cursor para calcular la mirada de cada mascota en su fotograma. */
function onPointer(e: PointerEvent): void {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.at = performance.now();
}

/**
 * Toma el renderizador compartido de una resolución, creándolo si hace falta.
 *
 * @param res lado en píxeles del render.
 * @returns el renderizador compartido con una referencia más.
 * @throws Error si ya hay `maxContexts` contextos o el navegador no ofrece WebGL.
 */
function acquire(res: number): Shared {
  const have = shared.get(res);
  if (have) { have.users++; return have; }
  if (shared.size >= MC.maxContexts) throw new Error('Sin contextos WebGL libres para otra mascota');
  const r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(res, res, false);
  r.setClearColor(0x000000, 0);
  const s: Shared = { r, users: 1, lost: new Set() };
  r.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); s.lost.forEach((f) => f()); });
  shared.set(res, s);
  return s;
}

/**
 * Suelta una referencia al renderizador de una resolución; con la última libera su contexto.
 *
 * @param res resolución del renderizador.
 */
function release(res: number): void {
  const s = shared.get(res);
  if (!s || --s.users > 0) return;
  s.r.dispose();
  s.r.forceContextLoss();
  shared.delete(res);
  if (shared.size === 0) disposeShared();
}

/**
 * Reconstruye la figura si el `kind` pedido cambió.
 *
 * @param L mascota.
 */
function syncFigure(L: Loop): void {
  const kind = figureOf(L.opts.getKind());
  if (kind === L.kind) return;
  if (L.rig) disposeScene(L.rig.scene);
  L.rig = BUILD[kind](L.big);
  L.kind = kind;
  L.dirty = true;
}

/**
 * Mirada normalizada hacia el cursor desde el centro del canvas de la mascota.
 *
 * @param L mascota.
 */
function aim(L: Loop): void {
  if (pointer.at === L.input.lastMove) return;
  const b = L.canvas.getBoundingClientRect();
  L.input.lx = clamp((pointer.x - (b.left + b.width / 2)) / LOOK_RANGE, -1, 1);
  L.input.ly = clamp(-(pointer.y - (b.top + b.height / 2)) / LOOK_RANGE, -1, 1);
  L.input.lastMove = pointer.at;
}

/**
 * Avanza y pinta una mascota un fotograma.
 *
 * @param L mascota.
 * @param step segundos desde el último fotograma pintado.
 * @param still `true` si no hay movimiento: solo se repinta al cambiar de ánimo, de figura o de nivel.
 */
function tick(L: Loop, step: number, still: boolean): void {
  const level = L.opts.getLevel(), mood = moodOf(L.opts.getMood());
  syncFigure(L);
  if (still && !L.dirty && mood === L.shown && level === L.shownLevel) return;
  const rig = L.rig, sh = shared.get(L.res);
  if (!rig || !sh) return;
  if (!still) aim(L);
  const dt = still ? 0 : step;
  L.S.t += dt * (level === 'subtle' ? 0.5 : 1);
  advance(L.S, dt, mood, still, L.input, performance.now());
  rig.update(L.S);
  rig.cam.aspect = 1;
  rig.cam.updateProjectionMatrix();
  sh.r.render(rig.scene, rig.cam);
  L.ctx.clearRect(0, 0, L.canvas.width, L.canvas.height);
  L.ctx.drawImage(sh.r.domElement, 0, 0, L.canvas.width, L.canvas.height);
  L.dirty = false;
  L.shown = mood;
  L.shownLevel = level;
}

/**
 * Bomba única: se pide con rAF mientras haya mascotas y pinta las visibles a `MC.fps`.
 *
 * @param now marca de tiempo de `requestAnimationFrame` (ms).
 */
function pump(now: number): void {
  raf = requestAnimationFrame(pump);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (document.hidden) return;
  acc += dt;
  if (acc < 1 / MC.fps - FRAME_SLACK) return;
  const step = acc, rest = calm();
  acc = 0;
  for (const L of loops) {
    if (!L.visible) continue;
    tick(L, step, rest || L.opts.getLevel() === 'none');
  }
}

/** Enciende la bomba y la escucha del cursor al llegar la primera mascota. */
function start(): void {
  if (loops.size === 1) { last = performance.now(); acc = 0; raf = requestAnimationFrame(pump); }
  if (pointerUsers++ === 0) addEventListener('pointermove', onPointer, { passive: true });
}

/** Apaga la bomba y la escucha del cursor al irse la última mascota. */
function stop(): void {
  if (loops.size === 0) { cancelAnimationFrame(raf); raf = 0; }
  if (--pointerUsers === 0) removeEventListener('pointermove', onPointer);
}

/**
 * Crea una mascota sobre un canvas 2D. Cada figura reacciona al cursor (mirada), al hover/foco y al clic.
 *
 * @param canvas destino 2D (ancho y alto = píxeles del render de ese hueco).
 * @param opts hueco, lectores del ánimo, figura y nivel de movimiento, y aviso de contexto perdido.
 * @returns asa con `destroy`, que suelta oyentes, escena y contexto.
 * @throws Error si el navegador no ofrece WebGL, el canvas no da contexto 2D o no quedan contextos libres.
 */
export function createMascot(canvas: HTMLCanvasElement, opts: MascotOpts): MascotHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('El canvas no ofrece contexto 2D');
  const res = MC.res[opts.size], sh = acquire(res);
  const L: Loop = {
    canvas, ctx, res, big: opts.size === 'md', opts, S: newState(), input: { lx: 0, ly: 0, hover: false, boop: false, lastMove: -1e9 },
    kind: '', rig: null, visible: true, dirty: true, shown: '', shownLevel: 'full',
  };
  const host = canvas.closest('button') ?? canvas;
  const on = (v: boolean) => () => { L.input.hover = v; };
  const [enter, leave] = [on(true), on(false)], boop = () => { L.input.boop = true; };
  const io = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([e]) => { L.visible = e.isIntersecting; });
  io?.observe(canvas);
  const events: [string, () => void][] = [['pointerenter', enter], ['pointerleave', leave], ['focusin', enter], ['focusout', leave], ['click', boop]];
  for (const [n, f] of events) host.addEventListener(n, f);
  if (opts.onLost) sh.lost.add(opts.onLost);
  loops.add(L);
  start();
  return {
    destroy() {
      if (!loops.delete(L)) return;
      stop();
      io?.disconnect();
      for (const [n, f] of events) host.removeEventListener(n, f);
      if (opts.onLost) sh.lost.delete(opts.onLost);
      if (L.rig) disposeScene(L.rig.scene);
      L.rig = null;
      release(res);
    },
  };
}
