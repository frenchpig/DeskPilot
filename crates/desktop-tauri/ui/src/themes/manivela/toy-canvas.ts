/**
 * Juguetes de cuerda de «manivela» en canvas 2D (pato, gato y robot de píxeles en dos tintas con tramado). Tamaño `md`:
 * 48 x 44 celdas con escenario; `sm`: 32 x 32. El lazo dibuja pocos fotogramas por segundo, salta con squash & stretch al
 * cambiar de ánimo y se queda quieto sin foco, sin uso o con movimiento nulo. `Mascot.svelte` lo carga con el SVG como respaldo.
 */
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { MascotState } from '../../features/shell/mascot.ts';
import { MOTION } from './motion.config.ts';
import { Grid, hash, inkOn } from './toy-grid.ts';
import { drawFigure, stage, type ToyKind, type ToyMood } from './toy-figures.ts';

/** Tamaños con dibujo en canvas. */
export type ToySize = 'md' | 'sm';

/** Lado en celdas por tamaño: ancho x alto de la rejilla. */
export const TOY_GRID: Readonly<Record<ToySize, readonly [number, number]>> = { md: [48, 44], sm: [32, 32] };

/** Píxeles CSS por celda: dos, como el resto de la piel. */
export const TOY_PX = 2;

const KINDS: readonly ToyKind[] = ['pato', 'gato', 'robot'];

/** Tintas de respaldo si la hoja de estilos aún no define `--ink` / `--paper`. */
const FALLBACK_INK = '#15140e';
const FALLBACK_PAPER = '#f0e4ab';

/**
 * Reduce los seis estados de la app a los cuatro ánimos de los sprites: «ok» descansa y «killed» queda como error.
 *
 * @param state estado de la mascota.
 * @returns ánimo del sprite.
 */
export function toyMood(state: MascotState): ToyMood {
  if (state === 'ok') return 'idle';
  return state === 'killed' ? 'error' : state;
}

/**
 * Resuelve la figura del `kind` de la mascota (`manivela-pato`, `manivela-gato`, `manivela-robot`).
 *
 * @param kind identificador de la mascota; cualquier otro valor cae en el pato.
 * @returns figura del sprite.
 */
export function toyKind(kind: string | undefined): ToyKind {
  const name = kind?.replace(/^manivela-/, '');
  return KINDS.find((k) => k === name) ?? 'pato';
}

/** Deformación de un fotograma de la transición: salto vertical en celdas y escala horizontal y vertical. */
export interface Squash { dy: number; sx: number; sy: number; early: boolean }

/**
 * Squash & stretch del salto al cambiar de ánimo: se agacha, salta estirado y cae asentándose.
 *
 * @param tr avance de la transición entre 0 y 1.
 * @returns deformación y si todavía se dibuja el ánimo anterior (`early`, los primeros 35 %).
 */
export function squash(tr: number): Squash {
  const early = tr < 0.35;
  if (tr < 0.2) {
    const u = tr / 0.2;
    return { dy: 0, sx: 1 + 0.14 * u, sy: 1 - 0.2 * u, early };
  }
  if (tr < 0.55) {
    const u = (tr - 0.2) / 0.35;
    const sy = 0.8 + 0.4 * Math.sin(Math.PI * Math.min(1, u * 1.2));
    return { dy: -MOTION.toy.hop * Math.sin(Math.PI * u), sx: 1 / sy, sy, early };
  }
  if (tr < 0.8) {
    const u = (tr - 0.55) / 0.25;
    return { dy: 0, sx: 1 + 0.12 * (1 - u), sy: 0.85 + 0.15 * u, early };
  }
  return { dy: 0, sx: 1, sy: 1, early };
}

/**
 * Compone el fotograma de un juguete en una rejilla nueva.
 *
 * @param size tamaño: el grande lleva escenario y se desplaza 8 x 6 celdas.
 * @param kind figura.
 * @param mood ánimo.
 * @param t fotograma (0 en reposo).
 * @param shake si es `true` y el ánimo es error, tiembla un píxel (solo con movimiento).
 * @returns rejilla dibujada.
 */
export function composeToy(size: ToySize, kind: ToyKind, mood: ToyMood, t: number, shake: boolean): Grid {
  const [w, h] = TOY_GRID[size];
  const s = new Grid(w, h);
  const big = size === 'md';
  if (big) { stage(s, mood, t); s.ox = 8; s.oy = 6; }
  if (shake && mood === 'error') { s.ox += (hash(t) % 3) - 1; s.oy += (hash(t, 3) % 3) - 1; }
  drawFigure(s, kind, mood, t);
  if (!big) for (let x = 5; x < 27; x++) if (!s.get(x, h - 1)) s.cells[h - 1]?.fill(3, x, x + 1);
  return s;
}

/** Cómo está el lazo ahora: lo que el componente le dice en cada revisión. */
export interface ToyOptions {
  size: ToySize;
  getState: () => MascotState;
  getKind: () => string | undefined;
  getLevel: () => MotionLevel;
}

/** Asa para liberar el lazo. */
export interface ToyHandle { destroy(): void }

/** Pinta la rejilla en el lienzo de trabajo con las tintas vigentes. */
function raster(work: HTMLCanvasElement, g: Grid, ink: string, paper: string): void {
  const b = work.getContext('2d');
  if (!b) return;
  b.clearRect(0, 0, g.w, g.h);
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const v = g.get(x, y);
      if (!v) continue;
      b.fillStyle = inkOn(v, x, y) ? ink : paper;
      b.fillRect(x, y, 1, 1);
    }
  }
}

/**
 * Arranca el lazo de un juguete en un lienzo. Pone el tamaño de la rejilla en el lienzo (el tamaño en pantalla lo da el CSS),
 * dibuja de inmediato y revisa a `MOTION.toy.draw` Hz; no repinta si nada cambió y se detiene con la pestaña oculta.
 *
 * @param canvas lienzo del juguete.
 * @param opts tamaño y lectores del estado vivo (estado, figura, nivel de movimiento).
 * @returns asa con `destroy`, o `null` si el navegador no ofrece contexto 2D (el componente usa entonces el SVG).
 */
export function createToy(canvas: HTMLCanvasElement, opts: ToyOptions): ToyHandle | null {
  const [w, h] = TOY_GRID[opts.size];
  canvas.width = w;
  canvas.height = h;
  const out = canvas.getContext('2d');
  const work = document.createElement('canvas');
  work.width = w;
  work.height = h;
  if (!out || !work.getContext('2d')) return null;

  const t0 = performance.now();
  let cur = toyMood(opts.getState());
  let prev = cur;
  let since = -Infinity;
  let sig = '';

  const frame = (now: number): void => {
    const level = opts.getLevel();
    const state = opts.getState();
    const calm = level === 'none' || state === 'killed';
    const fps = MOTION.toy.fps * (level === 'subtle' ? MOTION.toy.subtle : 1);
    const t = calm ? 0 : Math.floor((now - t0) / (1000 / fps));
    const next = toyMood(state);
    if (next !== cur) { prev = cur; cur = next; since = now; }
    const elapsed = now - since;
    const tr = calm || elapsed >= MOTION.toy.swapMs ? null : elapsed / MOTION.toy.swapMs;
    const jump = tr === null ? { dy: 0, sx: 1, sy: 1, early: false } : squash(tr);
    const mood = jump.early ? prev : cur;
    const kind = toyKind(opts.getKind());
    const tint = `${document.documentElement.dataset.mood ?? ''}|${document.documentElement.dataset.skin ?? ''}`;
    const key = `${t}|${mood}|${tr === null ? 0 : Math.round(tr * 30)}|${kind}|${tint}`;
    if (key === sig) return;
    sig = key;

    const style = getComputedStyle(canvas);
    const ink = style.getPropertyValue('--ink').trim() || FALLBACK_INK;
    const paper = style.getPropertyValue('--paper').trim() || FALLBACK_PAPER;
    raster(work, composeToy(opts.size, kind, mood, t, !calm), ink, paper);
    const floor = h - 2;
    out.imageSmoothingEnabled = false;
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.clearRect(0, 0, w, h);
    out.translate(w / 2, floor + jump.dy);
    out.scale(jump.sx, jump.sy);
    out.translate(-w / 2, -floor);
    out.drawImage(work, 0, 0);
  };

  frame(performance.now());
  const timer = window.setInterval(() => { if (!document.hidden) frame(performance.now()); }, 1000 / MOTION.toy.draw);
  return { destroy: () => window.clearInterval(timer) };
}
