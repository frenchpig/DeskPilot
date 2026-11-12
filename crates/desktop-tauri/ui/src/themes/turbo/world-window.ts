/**
 * Cara de una ventana de Turbo Vision dibujada en un lienzo de píxeles: marco doble, barra de título con cierre [■],
 * números de línea, código que se desplaza, selección, cursor parpadeante, barra de desplazamiento, barra de progreso
 * y esquina de redimensionado. Todo a pasos y solo con colores VGA. La usan las torres de sesión.
 */
import { VGA, dimmed, num2, rand, rect, text, textW } from './world-pix.ts';

/** Ancho del lienzo de una ventana en píxeles. */
export const WIN_W = 64;
/** Filas máximas del lienzo de una ventana. */
export const WIN_ROWS_MAX = 128;
/** Densidad de píxeles por unidad de mundo (ancho y alto). */
export const WIN_PX_PER_UNIT = 47.4;

const TITLES = ['MAIN.PAS', 'AGENTE', 'UNIT1', 'BUILD', 'TEST.PAS', 'RUN', 'DEBUG', 'IO.ASM'];
const LINE_H = 7;
const CODE_X = 13;
const CODE_END = WIN_W - 7;

/** Estado que decide cómo se dibuja una ventana. */
export interface WinState {
  seed: number;
  /** Paso de animación (8 por segundo; 0 en reposo forzado). */
  step: number;
  /** Filas útiles del lienzo. */
  rows: number;
  working: boolean;
  waiting: boolean;
  broken: boolean;
  active: boolean;
  dim: boolean;
}

let dimOn = false;

/** Color con la atenuación del dibujo en curso. */
function c(color: number): number {
  return dimOn ? dimmed(color) : color;
}

/** Título de una ventana según su semilla. */
export function titleOf(seed: number): string {
  return TITLES[Math.floor(Math.abs(seed) * 7) % TITLES.length];
}

/** Líneas de código seudoaleatorias: números de línea y fichas de colores (palabras clave, cadenas, comentarios). */
function drawCode(g: CanvasRenderingContext2D, s: WinState, y0: number, y1: number): void {
  const n = Math.floor((y1 - y0) / LINE_H);
  const scroll = s.working ? Math.floor(s.step / 3) : Math.floor(Math.abs(s.seed) * 3) % 40;
  const cur = s.working ? Math.floor(s.step / 2) % n : Math.min(n - 1, 2);
  for (let k = 0; k < n; k += 1) {
    const abs = scroll + k;
    const y = y0 + k * LINE_H;
    const hot = k === cur && (s.working || s.waiting);
    if (hot) rect(g, s.broken ? VGA.red : c(VGA.cyan), 11, y, CODE_END - 9, LINE_H - 1);
    num2(g, abs + 1, 4, y + 1, hot ? VGA.black : c(VGA.cyan));
    const kind = rand(s.seed * 31 + abs * 1.7);
    let x = CODE_X + Math.floor(rand(s.seed * 7 + abs) * 3) * 3;
    for (let w = 0; w < 4; w += 1) {
      const len = kind < 0.14 ? 30 : 3 + Math.floor(rand(s.seed * 13 + abs * 5 + w) * 9);
      if (x + len > CODE_END) break;
      const ink = kind < 0.14 ? VGA.lgreen : w === 0 && rand(abs + s.seed) < 0.55 ? VGA.yellow : w === 2 ? VGA.lcyan : VGA.white;
      rect(g, hot ? VGA.black : c(ink), x, y + 1, len, 3);
      x += len + 3;
      if (kind < 0.14) break;
    }
    if (k === cur && s.step % 4 < 2) rect(g, s.waiting ? VGA.yellow : c(VGA.white), x, y, 3, 5);
  }
}

/** Barra de desplazamiento vertical con flechas y cursor deslizante. */
function drawScroll(g: CanvasRenderingContext2D, s: WinState): void {
  const x = WIN_W - 4;
  rect(g, c(VGA.cyan), x, 8, 3, s.rows - 12);
  rect(g, c(VGA.white), x + 1, 8, 1, 1);
  rect(g, c(VGA.white), x, 9, 3, 1);
  rect(g, c(VGA.white), x + 1, s.rows - 5, 1, 1);
  rect(g, c(VGA.white), x, s.rows - 6, 3, 1);
  const pos = s.working ? (s.step % 40) / 40 : (Math.abs(s.seed) * 5) % 1;
  rect(g, c(VGA.white), x, 12 + Math.floor(pos * (s.rows - 28)), 3, 6);
}

/** Pie de la ventana: estado, barra de progreso o aviso de error. */
function drawFooter(g: CanvasRenderingContext2D, s: WinState): void {
  const y = s.rows - 10;
  if (s.broken) {
    rect(g, s.step % 2 === 0 ? VGA.white : VGA.lred, 5, y, textW('ERR 200') + 2, 7);
    text(g, 'ERR 200', 6, y + 1, VGA.red);
  } else if (s.working) {
    const w = WIN_W - 18;
    rect(g, c(VGA.white), 5, y + 1, w, 5);
    rect(g, VGA.blue, 6, y + 2, w - 2, 3);
    rect(g, c(VGA.lgreen), 6, y + 2, Math.floor((w - 2) * (((s.step * 2 + 3) % 25) / 24)), 3);
  } else if (s.waiting) {
    if (s.step % 4 < 3) text(g, 'WAIT?', 6, y + 1, VGA.yellow);
  } else {
    text(g, 'READY', 6, y + 1, c(VGA.lgreen));
  }
}

/** Marco doble (activa) o sencillo (inactiva) con barra de título, cierre y esquina de redimensionado. */
function drawFrame(g: CanvasRenderingContext2D, s: WinState): void {
  const r = s.rows;
  const f = s.broken ? (s.step % 2 === 0 ? VGA.lred : VGA.white) : s.active ? c(VGA.white) : c(VGA.gray);
  rect(g, f, 0, 0, WIN_W, 7);
  rect(g, f, 0, 7, 1, r - 7);
  rect(g, f, WIN_W - 1, 7, 1, r - 7);
  rect(g, f, 0, r - 1, WIN_W, 1);
  if (s.active) {
    rect(g, f, 2, 7, 1, r - 9);
    rect(g, f, 2, r - 3, WIN_W - 5, 1);
  }
  const t = titleOf(s.seed);
  text(g, t, Math.floor((WIN_W - textW(t)) / 2), 1, s.broken ? VGA.red : VGA.blue);
  rect(g, s.broken ? VGA.lred : VGA.green, 2, 1, 5, 5);
  rect(g, VGA.blue, 3, 2, 3, 3);
  text(g, '1', WIN_W - 9, 1, VGA.blue);
  rect(g, VGA.blue, WIN_W - 5, 4, 3, 1);
  rect(g, VGA.blue, WIN_W - 4, 3, 1, 1);
  rect(g, VGA.lgreen, WIN_W - 6, r - 2, 6, 1);
  rect(g, VGA.lgreen, WIN_W - 2, r - 6, 1, 6);
}

/**
 * Dibuja la ventana completa en el lienzo (esquina superior izquierda).
 *
 * @param g contexto 2D del lienzo (`WIN_W` x `WIN_ROWS_MAX`).
 * @param s estado y paso de animación.
 */
export function drawWindow(g: CanvasRenderingContext2D, s: WinState): void {
  dimOn = s.dim;
  g.clearRect(0, 0, WIN_W, WIN_ROWS_MAX);
  rect(g, s.broken ? VGA.red : c(VGA.blue), 0, 0, WIN_W, s.rows);
  drawCode(g, s, 9, s.rows - 12);
  if (s.broken) {
    for (let i = 0; i < 3; i += 1) {
      const gy = 9 + Math.floor(rand(s.step * 3 + i) * (s.rows - 24));
      rect(g, VGA.lred, Math.floor(rand(s.step + i * 9) * 20), gy, 18 + Math.floor(rand(i + s.step) * 22), 1);
    }
  }
  drawScroll(g, s);
  drawFooter(g, s);
  drawFrame(g, s);
}

/**
 * Cuadro de diálogo «Compilando»: marco blanco sobre gris, título, barra de progreso y porcentaje.
 *
 * @param g contexto 2D del lienzo (44 x 22).
 * @param step paso de animación.
 * @param broken pinta el diálogo en rojo con el aviso de fallo.
 */
export function drawCompileDialog(g: CanvasRenderingContext2D, step: number, broken: boolean): void {
  rect(g, VGA.gray, 0, 0, 44, 22);
  rect(g, VGA.white, 0, 0, 44, 1);
  rect(g, VGA.white, 0, 21, 44, 1);
  rect(g, VGA.white, 0, 0, 1, 22);
  rect(g, VGA.white, 43, 0, 1, 22);
  const pct = (step * 3) % 100;
  if (broken) {
    rect(g, VGA.red, 1, 1, 42, 7);
    text(g, 'ERROR', 4, 2, step % 2 === 0 ? VGA.white : VGA.lred);
    text(g, 'ABORT', 4, 12, VGA.red);
    return;
  }
  text(g, 'COMPILING', 4, 2, VGA.black);
  rect(g, VGA.dgray, 4, 9, 36, 4);
  rect(g, VGA.lgreen, 4, 9, Math.floor(36 * (pct / 100)), 4);
  num2(g, pct, 4, 15, VGA.black);
  text(g, '%', 13, 15, VGA.black);
  if (step % 4 < 2) rect(g, VGA.black, 32, 15, 3, 5);
}
