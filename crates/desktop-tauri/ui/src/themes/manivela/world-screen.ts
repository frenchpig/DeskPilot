/**
 * Pantallas de 1 bit del Mundo Manivela: lienzo diminuto con tramado Bayer, textura sin filtrado y un cuadro por paso.
 * Solo dos colores (tinta y papel); no hay grises ni degradados suaves.
 */
import type * as ThreeNs from 'three';
import type { Own, Three } from './world-bits.ts';
import { rand } from './world-bits.ts';

export const SCREEN_W = 48;
export const SCREEN_H = 28;

export type ScreenMode = 'work' | 'wait' | 'broken' | 'idle' | 'dim' | 'root';

/** Pantalla pintable: la textura se actualiza al llamar a `paint`. */
export interface ScreenPainter {
  texture: ThreeNs.CanvasTexture;
  paint(mode: ScreenMode, tick: number, seed: number): void;
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const GLYPH_Q = ['01110', '10001', '00001', '00110', '00100', '00000', '00100'];
const GLYPH_X = ['10001', '01010', '00100', '01010', '10001'];
const RING: readonly (readonly [number, number])[] = [[0, -5], [4, -4], [5, 0], [4, 4], [0, 5], [-4, 4], [-5, 0], [-4, -4]];

/** Convierte un color 0xRRGGBB en el entero RGBA (little-endian) del lienzo. */
function rgba(hex: number): number {
  return (0xff000000 | ((hex & 0xff) << 16) | (hex & 0xff00) | ((hex >> 16) & 0xff)) >>> 0;
}

/**
 * Crea una pantalla de 1 bit.
 *
 * @param own registro de recursos para liberar la textura.
 * @param ink color de tinta 0xRRGGBB.
 * @param paper color de papel 0xRRGGBB.
 * @returns pintor con textura `NearestFilter`.
 */
export function createScreen(THREE: Three, own: Own, ink: number, paper: number): ScreenPainter {
  const canvas = document.createElement('canvas');
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const ctx = canvas.getContext('2d');
  const img = new ImageData(SCREEN_W, SCREEN_H);
  const px = new Uint32Array(img.data.buffer);
  const INK = rgba(ink);
  const PAPER = rgba(paper);
  const texture = own(new THREE.CanvasTexture(canvas));
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.NoColorSpace;
  let flip = false;

  const dot = (x: number, y: number, on: boolean): void => {
    if (x < 0 || y < 0 || x >= SCREEN_W || y >= SCREEN_H) return;
    px[y * SCREEN_W + x] = on !== flip ? INK : PAPER;
  };
  const rect = (x: number, y: number, w: number, h: number, on: boolean): void => {
    for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) dot(x + i, y + j, on);
  };
  const frame = (x: number, y: number, w: number, h: number): void => {
    rect(x, y, w, h, false);
    rect(x, y, w, 1, true);
    rect(x, y + h - 1, w, 1, true);
    rect(x, y, 1, h, true);
    rect(x + w - 1, y, 1, h, true);
  };
  const shade = (v: number, x: number, y: number): boolean => v * 16 <= BAYER[(y & 3) * 4 + (x & 3)];
  const glyph = (rows: readonly string[], x: number, y: number, s: number, on: boolean): void => {
    for (let j = 0; j < rows.length; j += 1) {
      for (let i = 0; i < rows[j].length; i += 1) if (rows[j][i] === '1') rect(x + i * s, y + j * s, s, s, on);
    }
  };
  const fill = (fn: (x: number, y: number) => number): void => {
    for (let y = 0; y < SCREEN_H; y += 1) for (let x = 0; x < SCREEN_W; x += 1) dot(x, y, shade(fn(x, y), x, y));
  };

  const paintWork = (tick: number): void => {
    fill((x, y) => 0.5 + 0.5 * Math.sin(x * 0.4 - tick * 0.9 + Math.sin(y * 0.45 + tick * 0.3) * 1.3));
    frame(14, 4, 20, 14);
    for (let i = 0; i < RING.length; i += 1) {
      const lit = (tick + 8 - i) % 8 < 3;
      rect(23 + RING[i][0], 10 + Math.round(RING[i][1] * 0.6), lit ? 2 : 1, lit ? 2 : 1, true);
    }
    frame(6, 21, 36, 5);
    rect(8, 23, ((tick * 2) % 33) + 1, 1, true);
  };
  const paintWait = (tick: number): void => {
    fill((_x, y) => (y > 21 ? 0.35 : 0.94));
    const on = tick % 2 === 0;
    rect(16, 2, 16, 24, on);
    glyph(GLYPH_Q, 18, 3, 3, !on);
  };
  const paintBroken = (tick: number): void => {
    for (let y = 0; y < SCREEN_H; y += 1) {
      const shift = rand(y + tick * 7) > 0.8 ? Math.floor(rand(y * 3 + tick) * 8) : 0;
      for (let x = 0; x < SCREEN_W; x += 1) {
        dot(x, y, (Math.imul(x + shift, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(tick, 83492791)) % 7 < 3);
      }
    }
    frame(10, 4, 28, 20);
    glyph(GLYPH_X, 14, 8, 2, true);
    glyph(GLYPH_X, 28, 8, 2, true);
    rect(17, 19, 14, 2, true);
  };
  const paintIdle = (tick: number, root: boolean): void => {
    fill((_x, y) => (y < 20 ? 0.12 + (y / 20) * 0.8 : 0));
    const sx = root ? 34 : 36;
    for (let j = -5; j <= 5; j += 1) {
      for (let i = -5; i <= 5; i += 1) {
        const d = i * i + j * j;
        if (d <= 25) dot(sx + i, 9 + j, d > 14);
      }
    }
    const cx = ((tick * (root ? 2 : 1)) % (SCREEN_W + 12)) - 8;
    rect(cx, 6, 8, 3, false);
    rect(cx + 1, 5, 5, 1, false);
    rect(cx, 9, 8, 1, true);
    rect(0, 20, SCREEN_W, 1, true);
    for (let x = 0; x < SCREEN_W; x += 4) rect(x + ((tick * 2) % 4), 23, 2, 1, false);
    if (root) {
      const bx = ((tick * 3) % (SCREEN_W + 6)) - 3;
      rect(bx, 12 + (tick % 2), 2, 1, true);
      rect(bx + 2, 11 + (tick % 2), 2, 1, true);
    } else if (tick % 14 < 12) {
      rect(14, 12, 2, 2, true);
      rect(22, 12, 2, 2, true);
      rect(15, 16, 8, 1, true);
    } else {
      rect(14, 13, 3, 1, true);
      rect(22, 13, 3, 1, true);
    }
  };

  const paint = (mode: ScreenMode, tick: number, seed: number): void => {
    if (!ctx) return;
    flip = mode === 'broken' && tick % 3 === 0;
    if (mode === 'work') paintWork(tick + Math.floor(seed));
    else if (mode === 'wait') paintWait(tick);
    else if (mode === 'broken') paintBroken(tick);
    else if (mode === 'dim') fill((x, y) => ((x + y) & 1 ? 0.2 : 0.8));
    else paintIdle(tick, mode === 'root');
    ctx.putImageData(img, 0, 0);
    texture.needsUpdate = true;
  };
  return { texture, paint };
}
