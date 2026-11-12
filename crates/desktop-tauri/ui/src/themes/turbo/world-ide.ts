/**
 * Pantallas vivas del IDE Turbo Pascal del Mundo: ventana de edición con barra de menú, código real, barra de estado
 * con teclas F; ventanas auxiliares (Watch y Output) y paneles de proyecto estilo Norton Commander. Cada función
 * pinta en un lienzo a un paso dado (8 pasos por segundo) y respeta el fallo (rojo VGA) y el reposo.
 */
import { VGA, num2, rand, rect, text, textW } from './world-pix.ts';
import type { LiveCtx } from './world-live.ts';

/** Tamaño del lienzo del editor principal. */
export const IDE_PX = { w: 256, h: 144 } as const;
/** Tamaño del lienzo de la ventana Watch. */
export const WATCH_PX = { w: 96, h: 72 } as const;
/** Tamaño del lienzo de la ventana Output. */
export const OUTPUT_PX = { w: 104, h: 72 } as const;
/** Filas del lienzo de un panel de proyecto. */
export const PANEL_ROWS = 44;
/** Píxeles por unidad de mundo de un panel de proyecto. */
export const PANEL_PX_PER_UNIT = 56;

const MENU = ['FILE', 'EDIT', 'SEARCH', 'RUN', 'COMPILE', 'DEBUG', 'TOOLS', 'OPTIONS', 'HELP'];
const KEYS: readonly [string, string][] = [['F1', 'HELP'], ['F2', 'SAVE'], ['F3', 'OPEN'], ['ALT-F9', 'COMPILE'], ['F10', 'MENU']];
const SRC = [
  'PROGRAM AGENTES;', 'USES CRT, DOS;', '{ MUNDO TURBO 7.0 }', 'VAR N, I: INTEGER;', '    OK: BOOLEAN;',
  'PROCEDURE RUN(S: STRING);', 'BEGIN', "  WRITELN('SESION ', S);", '  FOR I := 1 TO 99 DO', '    IF KEYPRESSED THEN',
  '      EXIT;', 'END;', 'BEGIN', '  CLRSCR;', '  N := 0;', '  REPEAT', '    INC(N);', "    RUN('TORRE');",
  '    DELAY(100);', '  UNTIL N > 42;', '  READLN;', 'END.',
];
const KEYWORDS = new Set(['PROGRAM', 'USES', 'VAR', 'PROCEDURE', 'BEGIN', 'END', 'FOR', 'TO', 'DO', 'IF', 'THEN', 'REPEAT', 'UNTIL']);
const OUTPUT = ['C:\\>TURBO RUN', 'MAIN.PAS', 'COMPILING...', 'LINKING...', '1234 LINES', 'OK 0 ERRORS', 'RUNNING...', 'SESION OK'];
const PANEL_NAMES = ['SRC', 'LIB', 'DOCS', 'MAIN.PAS', 'UNIT1', 'TEST', 'README', 'BUILD', 'IO.ASM', 'DATA', 'TMP', 'X.EXE'];
const PANEL_TITLES = ['C:\\SRC', 'D:\\PROJ', 'C:\\WORK', 'E:\\APPS'];

interface Tok {
  col: number;
  text: string;
  color: number;
}

/** Trocea una línea de Pascal en fichas coloreadas con su columna. */
function tokenize(line: string): Tok[] {
  const out: Tok[] = [];
  let col = 0;
  for (const m of line.matchAll(/\s+|'[^']*'|\{[^}]*\}|\w+|./g)) {
    const t = m[0];
    const color = t[0] === '{' ? VGA.lgreen : t[0] === "'" ? VGA.lcyan : KEYWORDS.has(t) ? VGA.yellow : /^\d/.test(t) ? VGA.lcyan : VGA.white;
    if (t.trim()) out.push({ col, text: t, color });
    col += t.length;
  }
  return out;
}

const CODE = SRC.map(tokenize);

/** Barra de título de una ventana auxiliar (blanca, con cierre y número). */
function titleBar(g: CanvasRenderingContext2D, w: number, title: string, bad: boolean, step: number): void {
  const f = bad && step % 2 === 0 ? VGA.lred : VGA.white;
  rect(g, f, 0, 0, w, 7);
  text(g, title, Math.floor((w - textW(title)) / 2), 1, bad ? VGA.red : VGA.blue);
  rect(g, VGA.green, 2, 1, 5, 5);
  rect(g, VGA.blue, 3, 2, 3, 3);
}

/** Marco doble blanco bajo la barra de título. */
function doubleFrame(g: CanvasRenderingContext2D, w: number, h: number, color: number): void {
  rect(g, color, 0, 7, 1, h - 7);
  rect(g, color, w - 1, 7, 1, h - 7);
  rect(g, color, 0, h - 1, w, 1);
  rect(g, color, 2, 7, 1, h - 9);
  rect(g, color, 2, h - 3, w - 5, 1);
}

/** Barra de menú superior con la opción activa en negro sobre verde. */
function drawMenu(g: CanvasRenderingContext2D, step: number, ctx: LiveCtx): void {
  rect(g, VGA.gray, 0, 0, IDE_PX.w, 9);
  const sel = Math.floor(step / 8) % MENU.length;
  let x = 6;
  MENU.forEach((item, i) => {
    if (ctx.busy === 0 && !ctx.error) {
      if (i === sel && step > 0) rect(g, VGA.green, x - 2, 0, textW(item) + 3, 9);
    }
    text(g, item, x, 2, VGA.black);
    text(g, item[0], x, 2, VGA.red);
    x += textW(item) + 8;
  });
  if (ctx.busy > 0) text(g, '|/-\\'[step % 4], IDE_PX.w - 10, 2, VGA.black);
}

/** Barra de estado con las teclas F, o el aviso de error en rojo. */
function drawStatus(g: CanvasRenderingContext2D, step: number, ctx: LiveCtx): void {
  const y = IDE_PX.h - 9;
  rect(g, ctx.error ? VGA.red : VGA.gray, 0, y, IDE_PX.w, 9);
  if (ctx.error) {
    if (step % 4 < 3) text(g, 'ERROR 200: DIVISION BY ZERO', 8, y + 2, VGA.white);
    return;
  }
  let x = 6;
  for (const [key, label] of KEYS) {
    text(g, key, x, y + 2, VGA.red);
    text(g, label, x + textW(key) + 4, y + 2, VGA.black);
    x += textW(key) + textW(label) + 12;
  }
  text(g, '640K', IDE_PX.w - 24, y + 2, VGA.black);
}

/** Código fuente con números de línea, línea actual resaltada y cursor de bloque. */
function drawEditor(g: CanvasRenderingContext2D, step: number, ctx: LiveCtx, top: number, bottom: number): void {
  const n = Math.floor((bottom - top) / 7);
  const scroll = ctx.busy > 0 ? Math.floor(step / 4) : 0;
  const cur = Math.floor(step / 8) % n;
  for (let k = 0; k < n; k += 1) {
    const abs = (scroll + k) % CODE.length;
    const y = top + k * 7;
    if (k === cur && ctx.busy > 0) rect(g, VGA.cyan, 14, y - 1, IDE_PX.w - 28, 7);
    num2(g, scroll + k + 1, 6, y, VGA.cyan);
    for (const tk of CODE[abs]) text(g, tk.text, 20 + tk.col * 4, y, k === cur && ctx.busy > 0 ? VGA.black : tk.color);
    if (k === cur && step % 4 < 2) rect(g, ctx.error ? VGA.lred : VGA.white, 20 + SRC[abs].length * 4, y - 1, 3, 7);
  }
  rect(g, VGA.cyan, IDE_PX.w - 7, 16, 3, bottom - 14 - top + 8);
  rect(g, VGA.white, IDE_PX.w - 7, 20 + Math.floor(((step / 2) % 20) * 4), 3, 7);
  num2(g, scroll + cur + 1, 6, bottom + 2, VGA.white);
  text(g, ':', 15, bottom + 2, VGA.white);
  num2(g, 5 + (step % 6), 19, bottom + 2, VGA.white);
}

/**
 * Editor principal: menú, ventana TURBO.PAS con código y barra de estado.
 *
 * @param g contexto del lienzo `IDE_PX`.
 * @param step paso de animación.
 * @param ctx estado del mundo.
 */
export function drawIde(g: CanvasRenderingContext2D, step: number, ctx: LiveCtx): void {
  rect(g, ctx.error ? VGA.red : VGA.blue, 0, 0, IDE_PX.w, IDE_PX.h);
  const frame = ctx.error ? (step % 2 === 0 ? VGA.lred : VGA.white) : VGA.white;
  g.save();
  g.translate(0, 9);
  titleBar(g, IDE_PX.w, 'TURBO.PAS', ctx.error, step);
  doubleFrame(g, IDE_PX.w, IDE_PX.h - 18, frame);
  text(g, '1', IDE_PX.w - 12, 1, VGA.blue);
  g.restore();
  drawEditor(g, step, ctx, 18, IDE_PX.h - 24);
  drawMenu(g, step, ctx);
  drawStatus(g, step, ctx);
}

/** Ventana Watch: variables con valores que cambian y barras de montón. */
export function drawWatch(g: CanvasRenderingContext2D, step: number, ctx: LiveCtx): void {
  rect(g, ctx.error ? VGA.red : VGA.blue, 0, 0, WATCH_PX.w, WATCH_PX.h);
  titleBar(g, WATCH_PX.w, 'WATCH', ctx.error, step);
  doubleFrame(g, WATCH_PX.w, WATCH_PX.h, VGA.white);
  const names = ['N', 'I', 'OK', 'S'];
  names.forEach((nm, k) => {
    const y = 11 + k * 7;
    text(g, nm, 6, y, VGA.yellow);
    text(g, '=', 6 + textW(nm), y, VGA.white);
    num2(g, ctx.busy > 0 ? step * (k + 1) * 3 : k * 17 + 4, 26, y, VGA.lcyan);
  });
  for (let i = 0; i < 12; i += 1) {
    const h = 2 + Math.floor(rand(i + Math.floor(step / 2) * 17) * 14);
    rect(g, ctx.error ? VGA.lred : i % 2 === 0 ? VGA.lcyan : VGA.lblue, 6 + i * 6, WATCH_PX.h - 6 - h, 4, h);
  }
}

/** Ventana Output: consola DOS negra con salida que sube línea a línea y prompt parpadeante. */
export function drawOutput(g: CanvasRenderingContext2D, step: number, ctx: LiveCtx): void {
  rect(g, VGA.black, 0, 0, OUTPUT_PX.w, OUTPUT_PX.h);
  titleBar(g, OUTPUT_PX.w, 'OUTPUT', ctx.error, step);
  doubleFrame(g, OUTPUT_PX.w, OUTPUT_PX.h, VGA.white);
  const first = ctx.busy > 0 ? Math.floor(step / 6) : 0;
  for (let k = 0; k < 7; k += 1) {
    const line = OUTPUT[(first + k) % OUTPUT.length];
    const bad = ctx.error && k === 6;
    text(g, bad ? 'RUNTIME ERROR 200' : line, 6, 10 + k * 7, bad ? VGA.lred : line.startsWith('OK') ? VGA.lgreen : VGA.gray);
  }
  if (step % 4 < 2) rect(g, VGA.gray, 6, OUTPUT_PX.h - 8, 3, 5);
}

/**
 * Panel de proyecto estilo Norton Commander: dos columnas de ficheros con barra de selección que baja cada segundo.
 *
 * @param g contexto del lienzo del panel.
 * @param w ancho del lienzo.
 * @param step paso de animación.
 * @param ctx estado del mundo.
 * @param seed semilla del panel (reparte nombres y título).
 */
export function drawPanel(g: CanvasRenderingContext2D, w: number, step: number, ctx: LiveCtx, seed: number): void {
  const frame = ctx.error ? VGA.lred : VGA.cyan;
  rect(g, ctx.error ? VGA.red : VGA.blue, 0, 0, w, PANEL_ROWS);
  rect(g, frame, 0, 0, w, 7);
  const title = PANEL_TITLES[Math.floor(Math.abs(seed)) % PANEL_TITLES.length];
  text(g, title, Math.floor((w - textW(title)) / 2), 1, VGA.black);
  rect(g, frame, 0, 7, 1, PANEL_ROWS - 7);
  rect(g, frame, w - 1, 7, 1, PANEL_ROWS - 7);
  rect(g, frame, 0, PANEL_ROWS - 1, w, 1);
  rect(g, frame, 2, 7, 1, PANEL_ROWS - 9);
  rect(g, frame, w - 3, 7, 1, PANEL_ROWS - 9);
  rect(g, frame, 2, PANEL_ROWS - 9, w - 5, 1);
  const half = Math.floor(w / 2);
  rect(g, frame, half, 7, 1, PANEL_ROWS - 16);
  const chars = Math.max(3, Math.floor((half - 8) / 4));
  const sel = Math.floor(step / 8) % 8;
  for (let i = 0; i < 8; i += 1) {
    const x = i < 4 ? 5 : half + 4;
    const y = 9 + (i % 4) * 6;
    const name = PANEL_NAMES[(Math.floor(Math.abs(seed) * 3) + i * 5) % PANEL_NAMES.length].slice(0, chars);
    if (i === sel) rect(g, VGA.cyan, x - 1, y - 1, half - 7, 7);
    text(g, name, x, y, i === sel ? VGA.black : i % 3 === 0 ? VGA.yellow : VGA.lcyan);
  }
  num2(g, 8, 5, PANEL_ROWS - 7, VGA.white);
  text(g, 'FILES', 14, PANEL_ROWS - 7, VGA.white);
}
