import type { EffectContext } from '../../lib/theme/types.ts';
import { MOTION as M } from './motion.config.ts';

/** Tintas por defecto si la raíz aún no publica `--ink` / `--paper`. */
const DEFAULT_INK = '#15140e';
const DEFAULT_PAPER = '#f0e4ab';

/** Clase de la capa de fondo (su aspecto fijo vive en `effects.css`). */
export const WALLPAPER_CLASS = 'fx-mn-wall';

/** Color RGB de 0 a 255. */
export type Rgb = readonly [number, number, number];

/**
 * Umbral de Bayer 8×8 (0 a 1) de una celda del lienzo.
 *
 * @param x columna del píxel.
 * @param y fila del píxel.
 * @returns umbral en el intervalo abierto (0, 1).
 */
export function bayer8(x: number, y: number): number {
  const qx = ((x % 8) + 8) % 8;
  const qy = ((y % 8) + 8) % 8;
  const xy = qx ^ qy;
  const v = ((xy & 1) << 5) | ((qx & 1) << 4) | ((xy & 2) << 2) | ((qx & 2) << 1) | ((xy & 4) >> 1) | ((qx & 4) >> 2);
  return (v + 0.5) / 64;
}

/**
 * Lee un color hexadecimal (`#rgb` o `#rrggbb`).
 *
 * @param value texto de la variable CSS.
 * @param fallback color si el texto no es válido.
 * @returns componentes RGB.
 */
export function parseHex(value: string, fallback: string): Rgb {
  const text = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim())?.[1] ?? fallback.slice(1);
  const full = text.length === 3 ? [...text].map((c) => c + c).join('') : text;
  return [parseInt(full.slice(0, 2), 16), parseInt(full.slice(2, 4), 16), parseInt(full.slice(4, 6), 16)];
}

/** Ruido de valor determinista (0 a 1) sobre una rejilla entera. */
function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Ruido de valor suavizado en el plano. */
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const top = hash(ix, iy) + (hash(ix + 1, iy) - hash(ix, iy)) * ux;
  const bottom = hash(ix, iy + 1) + (hash(ix + 1, iy + 1) - hash(ix, iy + 1)) * ux;
  return top + (bottom - top) * uy;
}

/**
 * Luminosidad (0 a 1) del papel tramado en un punto: un degradado vertical con nubes que derivan despacio.
 *
 * @param u posición horizontal normalizada por la altura (`x / alto`).
 * @param v posición vertical (0 arriba, 1 abajo).
 * @param t tiempo en segundos.
 * @returns luminosidad a comparar con el umbral de Bayer.
 */
export function shade(u: number, v: number, t: number): number {
  const cloud = noise(u * 3 + t * 0.035, v * 3) * 0.6 + noise(u * 7 - t * 0.05, v * 7 - t * 0.01) * 0.3;
  const wave = 0.5 + 0.5 * Math.sin(u * 5 + t * 0.25 + cloud * 3);
  return 0.36 + (1 - v) * 0.46 + (cloud - 0.45) * 0.5 + (wave - 0.5) * 0.08;
}

/** Control del fondo tramado. */
export interface Wallpaper {
  /** Repinta con las tintas vigentes (por ejemplo, tras invertirlas el error). */
  redraw(): void;
  /** Quita el lienzo y detiene la animación. */
  stop(): void;
}

/**
 * Pinta un fotograma del papel tramado en un lienzo 2D de baja resolución.
 *
 * @param canvas lienzo de salida.
 * @param root raíz de la que leer las tintas.
 * @param t tiempo en segundos.
 */
function paint(canvas: HTMLCanvasElement, root: HTMLElement, t: number): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const style = getComputedStyle(root);
  const ink = parseHex(style.getPropertyValue('--ink'), DEFAULT_INK);
  const paper = parseHex(style.getPropertyValue('--paper'), DEFAULT_PAPER);
  const { width: w, height: h } = canvas;
  const image = g.createImageData(w, h);
  const data = image.data;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const c = shade(x / h, v, t) > bayer8(x, y) ? paper : ink;
      const i = (y * w + x) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
}

/**
 * Monta el papel tramado detrás de la interfaz. Con movimiento completo y ventana con foco deriva despacio
 * (pocos fotogramas por segundo); en cualquier otro caso queda en un fotograma fijo.
 *
 * @param ctx contexto del motor de temas.
 * @returns control con `redraw` y `stop`.
 */
export function mountWallpaper(ctx: EffectContext): Wallpaper {
  const canvas = document.createElement('canvas');
  canvas.className = WALLPAPER_CLASS;
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  ctx.root.dataset.mnWall = 'on';

  let time = 3;
  let last = 0;
  let frame = 0;
  let stopped = false;

  const fit = (): void => {
    canvas.width = Math.max(2, Math.ceil(window.innerWidth / M.wallpaper.scale));
    canvas.height = Math.max(2, Math.ceil(window.innerHeight / M.wallpaper.scale));
    paint(canvas, ctx.root, time);
  };
  const live = (): boolean => ctx.motion() !== 'none' && ctx.active() && !document.hidden && navigator.webdriver !== true;
  const loop = (now: number): void => {
    if (stopped) return;
    frame = requestAnimationFrame(loop);
    if (!live() || now - last < 1000 / M.wallpaper.fps) return;
    time += ((now - last) / 1000) * (ctx.motion() === 'subtle' ? M.wallpaper.subtle : M.wallpaper.drift);
    last = now;
    paint(canvas, ctx.root, time);
  };

  fit();
  window.addEventListener('resize', fit);
  frame = requestAnimationFrame(loop);

  return {
    redraw: () => paint(canvas, ctx.root, time),
    stop: () => {
      stopped = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', fit);
      canvas.remove();
      delete ctx.root.dataset.mnWall;
    },
  };
}
