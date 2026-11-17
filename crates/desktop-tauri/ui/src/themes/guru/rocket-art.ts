/**
 * Texturas de píxel del Ship it de Gurú: la pantalla del monitor 1084S (Workbench, DiskCopy, requesters y Guru
 * Meditation), la cara del disquete maestro «RELEASE», la etiqueta de la caja de disquetes, la placa del Amiga 500 y
 * las tramas de sombreado (el Amiga no sombreaba: tramaba dos colores). Todo con la fuente 3x5 de `world-tex.ts`.
 */
import type * as ThreeNs from 'three';
import { GURU, bayer, border, canvas, crisp, rect, text, textW } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Lo que muestra la pantalla del monitor. */
export type ScreenMode = 'wb' | 'read' | 'write' | 'done' | 'guru' | 'insert';

/** Pantalla pintable: la textura y su repintado (solo redibuja si cambia el estado). */
export interface ScreenPainter {
  readonly tex: ThreeNs.CanvasTexture;
  /**
   * Pinta un estado de la pantalla.
   *
   * @param mode escena del Workbench que se ve.
   * @param k avance: rectángulos del zoom (`wb`), bloques de pista (`read`/`write`, 0..16).
   * @param blink fase del parpadeo (0 o 1).
   */
  paint(mode: ScreenMode, k: number, blink: number): void;
}

/** Ancho y alto de la pantalla en píxeles (4:3, 40 columnas de la fuente 3x5). */
export const SCREEN_W = 160;
export const SCREEN_H = 120;
/** Bloques de la barra de progreso de DiskCopy (80 pistas, 5 por bloque). */
export const TRACK_BLOCKS = 16;

/** Texto centrado en una caja de ancho `w` que empieza en `x`. */
function centered(g: CanvasRenderingContext2D, s: string, x: number, w: number, y: number, color: number, scale = 1): void {
  text(g, s, Math.round(x + (w - textW(s, scale)) / 2), y, color, scale);
}

/** Barra de título del Workbench con los gadgets de profundidad. */
function titleBar(g: CanvasRenderingContext2D): void {
  rect(g, GURU.white, 0, 0, SCREEN_W, 9);
  text(g, 'WORKBENCH RELEASE. 412800 FREE MEMORY', 2, 2, GURU.blue);
  rect(g, GURU.blue, SCREEN_W - 17, 1, 7, 7);
  rect(g, GURU.white, SCREEN_W - 15, 3, 3, 3);
  border(g, GURU.blue, SCREEN_W - 9, 1, 7, 7);
}

/** Icono de disquete del escritorio con su nombre. */
function diskIcon(g: CanvasRenderingContext2D, x: number, y: number, name: string, hot: boolean): void {
  rect(g, hot ? GURU.orange : GURU.black, x, y, 14, 14);
  rect(g, GURU.white, x + 3, y, 8, 5);
  rect(g, GURU.black, x + 8, y + 1, 2, 3);
  rect(g, GURU.white, x + 2, y + 7, 10, 6);
  centered(g, name, x - 10, 34, y + 17, GURU.white);
}

/** Ventana del Workbench 1.3: borde blanco, barra de título blanca, gadget de cierre y de profundidad. */
function wbWindow(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, title: string): void {
  rect(g, GURU.blue, x, y, w, h);
  border(g, GURU.white, x, y, w, h, 2);
  rect(g, GURU.white, x, y, w, 9);
  rect(g, GURU.blue, x + 2, y + 2, 6, 5);
  rect(g, GURU.white, x + 4, y + 4, 2, 1);
  text(g, title, x + 11, y + 2, GURU.blue);
  border(g, GURU.blue, x + w - 9, y + 2, 7, 5);
  rect(g, GURU.blue, x + w - 7, y + 4, 3, 3);
}

/** Escritorio con los iconos y la barra de título (fondo de casi todas las escenas). */
function desktop(g: CanvasRenderingContext2D, hotDisk: boolean): void {
  rect(g, GURU.blue, 0, 0, SCREEN_W, SCREEN_H);
  titleBar(g);
  diskIcon(g, 8, 16, 'RELEASE', hotDisk);
  diskIcon(g, 8, 46, 'DF1:', false);
  rect(g, GURU.white, 10, 80, 10, 12);
  rect(g, GURU.black, 12, 82, 6, 4);
  centered(g, 'RAM', -2, 34, 95, GURU.white);
}

/** Ventana de DiskCopy con la pista en curso y la barra de bloques. */
function diskCopy(g: CanvasRenderingContext2D, writing: boolean, k: number, blink: number): void {
  wbWindow(g, 34, 22, 118, 76, 'DISKCOPY');
  text(g, 'DF0:  ->  DF1:', 44, 36, GURU.white);
  const track = Math.min(79, k * 5 + blink * 2);
  text(g, `${writing ? 'WRITING' : 'READING'} TRACK ${String(track).padStart(2, '0')}`, 44, 48, writing ? GURU.orange : GURU.white);
  border(g, GURU.white, 42, 60, 102, 12, 1);
  for (let i = 0; i < Math.min(TRACK_BLOCKS, k); i += 1) rect(g, GURU.orange, 44 + Math.round(i * 6.25), 62, 5, 8);
  rect(g, GURU.black, 42, 78, 102, 12);
  text(g, writing ? 'DO NOT REMOVE DISK' : 'PLEASE WAIT...', 46, 82, GURU.white);
}

/** Rectángulos del zoom del Workbench al abrir una ventana (de 1 a 4, del icono a la ventana). */
function zoomOutlines(g: CanvasRenderingContext2D, k: number): void {
  for (let i = 0; i < Math.min(4, k); i += 1) {
    const u = (i + 1) / 4;
    const r = (a: number, b: number): number => Math.round(a + (b - a) * u);
    border(g, GURU.orange, r(15, 34), r(23, 22), r(14, 118), r(14, 76), 1);
  }
}

/** Requester del sistema centrado con dos líneas y uno o dos botones (`hot` = botón resaltado). */
function requester(g: CanvasRenderingContext2D, title: string, lines: readonly string[], buttons: readonly string[], hot: number): void {
  const x = 22;
  const y = 34;
  const w = 124;
  const h = 56;
  rect(g, GURU.black, x + 4, y + 4, w, h);
  rect(g, GURU.blue, x, y, w, h);
  border(g, GURU.white, x, y, w, h, 2);
  rect(g, GURU.white, x, y, w, 9);
  text(g, title, x + 4, y + 2, GURU.blue);
  lines.forEach((s, i) => centered(g, s, x, w, y + 15 + i * 8, GURU.white));
  const bw = 40;
  buttons.forEach((label, i) => {
    const bx = buttons.length === 1 ? x + (w - bw) / 2 : x + 8 + i * (w - 16 - bw);
    const on = i === hot;
    if (on) rect(g, GURU.orange, bx, y + 38, bw, 12);
    border(g, GURU.white, bx, y + 38, bw, 12, 1);
    centered(g, label, bx, bw, y + 42, on ? GURU.black : GURU.white);
  });
}

/** Pantalla del Guru Meditation: negro con el recuadro rojo arriba (el borde parpadea). */
function guruScreen(g: CanvasRenderingContext2D, blink: number): void {
  rect(g, GURU.black, 0, 0, SCREEN_W, SCREEN_H);
  border(g, blink ? GURU.red : GURU.black, 2, 2, SCREEN_W - 4, 30, 3);
  centered(g, 'SOFTWARE FAILURE.', 0, SCREEN_W, 9, GURU.red);
  centered(g, 'PRESS LEFT MOUSE BUTTON', 0, SCREEN_W, 16, GURU.red);
  centered(g, 'GURU MEDITATION #0000DF0.5H1P17', 0, SCREEN_W, 23, GURU.red);
  text(g, 'DF0: READ/WRITE ERROR', 6, 46, GURU.red);
  text(g, 'TRACK 47 SECTOR 3', 6, 54, GURU.red);
  if (blink) rect(g, GURU.red, 6, 64, 4, 6);
}

/**
 * Crea la pantalla del monitor como lienzo vivo: cada `paint` redibuja solo si cambió el estado.
 *
 * @returns pintor con su textura de píxeles exactos.
 */
export function createScreen(THREE: Three): ScreenPainter {
  const { c, g } = canvas(SCREEN_W, SCREEN_H);
  const tex = crisp(THREE, c);
  let last = '';
  return {
    tex,
    paint(mode, k, blink) {
      const key = `${mode}:${k}:${blink}`;
      if (key === last) return;
      last = key;
      if (mode === 'guru') {
        guruScreen(g, blink);
      } else {
        desktop(g, mode !== 'wb' || k > 0);
        if (mode === 'wb') zoomOutlines(g, k);
        else if (mode === 'read' || mode === 'write') diskCopy(g, mode === 'write', k, blink);
        else if (mode === 'done') requester(g, 'DISKCOPY', ['RELEASE COPIED.', '8 COPIES SHIPPED'], ['OK'], blink ? 0 : -1);
        else requester(g, 'SYSTEM REQUEST', ['PLEASE INSERT VOLUME', 'RELEASE IN ANY DRIVE'], ['RETRY', 'CANCEL'], blink);
      }
      tex.needsUpdate = true;
    },
  };
}

/**
 * Cara del disquete maestro (128 casillas): ventanilla metálica, etiqueta blanca «RELEASE» y franja naranja (roja y
 * tachada en el fallo).
 *
 * @param broken pinta la etiqueta del fallo.
 */
export function releaseDiskTexture(THREE: Three, broken: boolean): ThreeNs.CanvasTexture {
  const { c, g } = canvas(128, 128);
  rect(g, GURU.black, 0, 0, 128, 128);
  rect(g, GURU.white, 34, 0, 60, 42);
  rect(g, GURU.black, 72, 6, 14, 30);
  rect(g, GURU.white, 6, 4, 8, 8);
  rect(g, GURU.white, 14, 60, 100, 64);
  rect(g, broken ? GURU.red : GURU.orange, 14, 60, 100, 14);
  centered(g, 'SHIP IT', 14, 100, 64, GURU.black, 2);
  centered(g, 'RELEASE', 14, 100, 82, GURU.black, 3);
  rect(g, GURU.black, 22, 104, 84, 2);
  text(g, 'DISK 1 OF 1', 22, 110, GURU.black, 1);
  if (broken) {
    rect(g, GURU.red, 18, 96, 92, 4);
    rect(g, GURU.red, 18, 86, 92, 2);
  }
  return crisp(THREE, c);
}

/** Etiqueta frontal de la caja de disquetes (128 x 48): «RELEASE DISKS 1-80» con franja naranja. */
export function boxLabelTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(128, 48);
  rect(g, GURU.black, 0, 0, 128, 48);
  rect(g, GURU.white, 10, 8, 108, 32);
  rect(g, GURU.orange, 10, 8, 108, 8);
  centered(g, 'DISK BOX', 10, 108, 10, GURU.black);
  centered(g, 'RELEASE DISKS', 10, 108, 20, GURU.black, 1);
  centered(g, '1 - 80', 10, 108, 29, GURU.black, 1);
  rect(g, GURU.white, 58, 42, 12, 4);
  return crisp(THREE, c);
}

/** Placa del Amiga 500 (96 x 12): «COMMODORE AMIGA» y los dos LED rotulados. */
export function badgeTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(96, 12);
  rect(g, GURU.white, 0, 0, 96, 12);
  text(g, 'COMMODORE', 3, 4, GURU.black);
  text(g, 'AMIGA', 43, 4, GURU.blue);
  text(g, '500', 66, 4, GURU.black);
  rect(g, GURU.black, 0, 11, 96, 1);
  return crisp(THREE, c);
}

/** Frontal del monitor bajo la pantalla (64 x 10): rótulo y rejilla del altavoz. */
export function bezelTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = canvas(64, 10);
  rect(g, GURU.white, 0, 0, 64, 10);
  text(g, 'C= 1084S', 3, 3, GURU.black);
  for (let i = 0; i < 6; i += 1) rect(g, GURU.black, 38 + i * 4, 3, 2, 5);
  return crisp(THREE, c);
}

/**
 * Trama ordenada de dos colores al 50 % (el sombreado de la época), repetible.
 *
 * @param a color de fondo.
 * @param b color de los puntos.
 * @param density fracción de puntos `b` (0..1).
 */
export function ditherTexture(THREE: Three, a: number, b: number, density = 0.5): ThreeNs.CanvasTexture {
  const { c, g } = canvas(8, 8);
  for (let y = 0; y < 8; y += 1) for (let x = 0; x < 8; x += 1) rect(g, bayer(x, y) < density ? b : a, x, y, 1, 1);
  const tex = crisp(THREE, c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 4);
  return tex;
}
