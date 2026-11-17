/**
 * Pantallas de píxeles del Ship it de Turbo Azul: el diálogo de Turbo Vision (menú Compile, «Compilando», subida
 * ZMODEM, éxito, NO CARRIER y confirmación), el letrero ANSI de la BBS, el rótulo de los LED del módem, su placa y la
 * trama ░ del escritorio. Todo con la fuente 3x5 y la paleta VGA de `world-pix.ts`, sin antialias ni degradados.
 */
import { VGA, rand, rect, text, textW } from './world-pix.ts';

/** Lienzo del diálogo (proporción del panel 3D). */
export const DIALOG_PX = { w: 112, h: 72 } as const;
/** Lienzo del letrero de la BBS. */
export const SIGN_PX = { w: 96, h: 40 } as const;
/** Lienzo del rótulo de LED del módem. */
export const LEDS_PX = { w: 72, h: 7 } as const;
/** Lienzo de la cara del botón 3D. */
export const BUTTON_PX = { w: 32, h: 7 } as const;
/** Lienzo de la placa de la tapa del módem. */
export const BADGE_PX = { w: 56, h: 16 } as const;
/** Lienzo de la trama del escritorio. */
export const DESK_PX = { w: 34, h: 18 } as const;
/** Lienzo de la etiqueta del paquete final. */
export const ZIP_PX = { w: 48, h: 16 } as const;

/** Rótulos de los ocho LED del Smartmodem, de izquierda a derecha. */
export const LED_NAMES = ['HS', 'AA', 'CD', 'OH', 'RD', 'SD', 'TR', 'MR'] as const;

/** Qué enseña el diálogo. */
export type DialogMode = 'menu' | 'compile' | 'upload' | 'done' | 'fail' | 'ask';
/** Qué enseña el letrero de la BBS. */
export type SignMode = 'ring' | 'connect' | 'recv' | 'ok' | 'dead' | 'idle';

/** Magenta claro ANSI (fuera de la tabla común de `VGA`, pero de la paleta de 16 colores). */
const LMAGENTA = 0xff55ff;
const MAGENTA = 0xaa00aa;
const MENU_ITEMS = ['COMPILE   ALT-F9', 'MAKE          F9', 'BUILD', 'DESTINATION DISK', 'PRIMARY FILE...'];
const MAKE_ROW = 1;
const UNITS = ['AGENTE.PAS', 'UNIT1.PAS', 'CRT.TPU', 'DOS.TPU', 'IO.ASM', 'MUNDO.PAS'];
const ZIP_BYTES = 65536;

/** Marco doble de Turbo Vision dentro de un rectángulo. */
function doubleFrame(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: number): void {
  rect(g, color, x, y, w, 1);
  rect(g, color, x, y + h - 1, w, 1);
  rect(g, color, x, y, 1, h);
  rect(g, color, x + w - 1, y, 1, h);
  rect(g, color, x + 2, y + 2, w - 4, 1);
  rect(g, color, x + 2, y + h - 3, w - 4, 1);
  rect(g, color, x + 2, y + 2, 1, h - 4);
  rect(g, color, x + w - 3, y + 2, 1, h - 4);
}

/** Título centrado sobre el marco, con hueco del color de fondo. */
function title(g: CanvasRenderingContext2D, s: string, w: number, bg: number, ink: number): void {
  const x = Math.floor((w - textW(s)) / 2);
  rect(g, bg, x - 2, 0, textW(s) + 3, 7);
  text(g, s, x, 1, ink);
}

/** Cierre [■] verde de la esquina. */
function closeBox(g: CanvasRenderingContext2D, bg: number): void {
  rect(g, bg, 4, 0, 9, 7);
  rect(g, VGA.lgreen, 6, 1, 5, 5);
  rect(g, bg, 7, 2, 3, 3);
}

/** Trama ░ del escritorio de Turbo Vision. */
function desktop(g: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number): void {
  rect(g, VGA.blue, x0, y0, w, h);
  for (let y = y0; y < y0 + h; y += 2) for (let x = x0 + ((y - y0) % 4 === 0 ? 0 : 1); x < x0 + w; x += 2) rect(g, VGA.lblue, x, y, 1, 1);
}

/** Barra de progreso de bloques: relleno de `full` y hueco de trama. */
function blocks(g: CanvasRenderingContext2D, x: number, y: number, w: number, fill: number, full: number, empty: number): void {
  rect(g, empty, x, y, w, 5);
  for (let i = x; i < x + w; i += 2) rect(g, VGA.black, i, y + ((i - x) % 4 === 0 ? 1 : 3), 1, 1);
  rect(g, full, x, y, Math.floor(w * Math.min(1, Math.max(0, fill))), 5);
}

/** Línea de estado de abajo con teclas: tecla en rojo y orden en negro sobre gris. */
function statusLine(g: CanvasRenderingContext2D, keys: readonly (readonly [string, string])[]): void {
  const y = DIALOG_PX.h - 7;
  rect(g, VGA.gray, 0, y, DIALOG_PX.w, 7);
  let x = 3;
  for (const [k, label] of keys) {
    text(g, k, x, y + 1, VGA.red);
    x += textW(k) + 2;
    text(g, label, x, y + 1, VGA.black);
    x += textW(label) + 6;
  }
}

/**
 * Cara del botón 3D de Turbo Vision: verde, rótulo centrado y marcas ► ◄ cuando tiene el foco.
 *
 * @param g contexto del lienzo (`BUTTON_PX`).
 * @param label rótulo en mayúsculas.
 * @param focus pinta el foco (verde claro y marcas).
 */
export function drawButton(g: CanvasRenderingContext2D, label: string, focus: boolean): void {
  const { w, h } = BUTTON_PX;
  rect(g, focus ? VGA.lgreen : VGA.green, 0, 0, w, h);
  text(g, label, Math.floor((w - textW(label)) / 2), 1, focus ? VGA.black : VGA.white);
  if (!focus) return;
  rect(g, VGA.white, 1, 2, 1, 3);
  rect(g, VGA.white, 2, 3, 1, 1);
  rect(g, VGA.white, w - 2, 2, 1, 3);
  rect(g, VGA.white, w - 3, 3, 1, 1);
}

/** Menú Compile desplegado sobre el escritorio; la selección baja hasta MAKE. */
function drawMenu(g: CanvasRenderingContext2D, k: number): void {
  desktop(g, 0, 7, DIALOG_PX.w, DIALOG_PX.h - 14);
  rect(g, VGA.gray, 0, 0, DIALOG_PX.w, 7);
  const bar = ['FILE', 'EDIT', 'RUN', 'COMPILE', 'DEBUG'];
  let x = 3;
  for (const m of bar) {
    const on = m === 'COMPILE';
    if (on) rect(g, VGA.green, x - 2, 0, textW(m) + 3, 7);
    text(g, m, x, 1, VGA.black);
    text(g, m[0], x, 1, VGA.red);
    x += textW(m) + 6;
  }
  const mx = 44;
  const mw = 70;
  const mh = MENU_ITEMS.length * 7 + 6;
  rect(g, VGA.black, mx + 2, 9, mw, mh);
  rect(g, VGA.gray, mx, 7, mw, mh);
  rect(g, VGA.black, mx + 1, 8, mw - 2, 1);
  rect(g, VGA.black, mx + 1, 7 + mh - 2, mw - 2, 1);
  rect(g, VGA.black, mx + 1, 8, 1, mh - 2);
  rect(g, VGA.black, mx + mw - 2, 8, 1, mh - 2);
  const row = k < 4 ? 0 : MAKE_ROW;
  MENU_ITEMS.forEach((item, i) => {
    const y = 10 + i * 7;
    if (i === row) rect(g, VGA.green, mx + 2, y - 1, mw - 4, 7);
    text(g, item, mx + 4, y, VGA.black);
    text(g, item[0], mx + 4, y, VGA.red);
  });
  statusLine(g, [['F1', 'HELP'], ['F9', 'MAKE'], ['ALT-X', 'EXIT']]);
  if (k >= 3 && k % 4 < 2) rect(g, VGA.white, mx + mw - 10, 10 + MAKE_ROW * 7, 3, 5);
}

/** Diálogo «Compilando» con fichero en curso, contador de líneas y barra. */
function drawCompile(g: CanvasRenderingContext2D, k: number): void {
  const { w, h } = DIALOG_PX;
  rect(g, VGA.gray, 0, 0, w, h);
  doubleFrame(g, 0, 0, w, h - 7, VGA.white);
  title(g, 'COMPILANDO', w, VGA.gray, VGA.black);
  closeBox(g, VGA.gray);
  const lines = 1234 + k * 137;
  text(g, 'MAIN FILE:', 7, 9, VGA.black);
  text(g, 'AGENTE.PAS', 51, 9, VGA.blue);
  text(g, 'COMPILING:', 7, 16, VGA.black);
  text(g, UNITS[Math.floor(k / 3) % UNITS.length], 51, 16, VGA.blue);
  text(g, 'DESTINO:', 7, 23, VGA.black);
  text(g, 'DISK', 51, 23, VGA.blue);
  text(g, 'LINEAS:', 7, 30, VGA.black);
  text(g, String(lines), 51, 30, VGA.white);
  text(g, 'MEMORIA:', 7, 37, VGA.black);
  text(g, `${512 - (k % 40)}K`, 51, 37, VGA.white);
  blocks(g, 7, 46, w - 14, ((k * 3) % 100) / 100, VGA.lgreen, VGA.dgray);
  if (k % 4 < 3) text(g, 'COMPILANDO...', 7, 55, VGA.black);
  statusLine(g, [['CTRL-BREAK', 'ABORTA']]);
}

/** Subida ZMODEM: fichero, bytes, CPS, errores y barra de bloques. */
function drawUpload(g: CanvasRenderingContext2D, k: number): void {
  const { w, h } = DIALOG_PX;
  rect(g, VGA.blue, 0, 0, w, h);
  doubleFrame(g, 0, 0, w, h - 7, VGA.white);
  title(g, 'ZMODEM UPLOAD', w, VGA.blue, VGA.white);
  closeBox(g, VGA.blue);
  const fill = Math.min(0.97, k / 72);
  const bytes = Math.floor(ZIP_BYTES * fill);
  text(g, 'FICHERO:', 7, 9, VGA.lcyan);
  text(g, 'AGENTE.ZIP', 43, 9, VGA.yellow);
  text(g, 'BYTES:', 7, 16, VGA.lcyan);
  text(g, String(bytes), 43, 16, VGA.white);
  text(g, `/ ${ZIP_BYTES}`, 43 + textW(String(bytes)) + 4, 16, VGA.gray);
  text(g, 'CPS:', 7, 23, VGA.lcyan);
  text(g, String(228 + Math.floor(rand(k) * 14)), 43, 23, VGA.white);
  text(g, '2400 BPS', 63, 23, VGA.gray);
  text(g, 'ERRORES:', 7, 30, VGA.lcyan);
  text(g, '0', 43, 30, VGA.lgreen);
  text(g, 'BLOQUE:', 7, 37, VGA.lcyan);
  text(g, String(Math.floor(bytes / 1024)), 43, 37, VGA.white);
  blocks(g, 7, 46, w - 14, fill, VGA.lcyan, VGA.dblue);
  text(g, `${Math.floor(fill * 100)}%`, 7, 54, VGA.yellow);
  text(g, 'SD', 27, 54, VGA.gray);
  if (k % 2 === 0) rect(g, VGA.lgreen, 36, 54, 5, 5);
  text(g, 'RD', 45, 54, VGA.gray);
  if (k % 3 === 0) rect(g, VGA.yellow, 54, 54, 5, 5);
  statusLine(g, [['ESC', 'ABORTA'], ['ALT-H', 'COLGAR']]);
}

/** Éxito: rótulo grande, resumen y aviso de «pulse una tecla» parpadeante. */
function drawDone(g: CanvasRenderingContext2D, k: number): void {
  const { w, h } = DIALOG_PX;
  rect(g, VGA.blue, 0, 0, w, h);
  doubleFrame(g, 0, 0, w, h - 7, VGA.white);
  title(g, 'TRANSFERENCIA', w, VGA.blue, VGA.white);
  closeBox(g, VGA.blue);
  rect(g, VGA.green, 7, 9, w - 14, 14);
  text(g, 'ENVIO OK', Math.floor((w - textW('ENVIO OK', 2)) / 2), 11, k % 2 === 0 ? VGA.white : VGA.yellow, 2);
  text(g, 'AGENTE.ZIP', 7, 27, VGA.yellow);
  text(g, `${ZIP_BYTES} BYTES`, 51, 27, VGA.white);
  text(g, '0 ERRORES 0 AVISOS', 7, 34, VGA.lgreen);
  if (k % 4 < 3) text(g, 'EXITO: PULSE UNA TECLA', 7, 41, VGA.white);
  statusLine(g, [['ENTER', 'OK'], ['F10', 'MENU']]);
}

/** Fallo: NO CARRIER en rojo que parpadea, error 42 y ruido de línea. */
function drawFail(g: CanvasRenderingContext2D, k: number): void {
  const { w, h } = DIALOG_PX;
  const flash = k % 2 === 0;
  rect(g, VGA.red, 0, 0, w, h);
  doubleFrame(g, 0, 0, w, h - 7, flash ? VGA.white : VGA.lred);
  title(g, 'ERROR', w, VGA.red, flash ? VGA.white : VGA.yellow);
  text(g, 'NO CARRIER', Math.floor((w - textW('NO CARRIER', 2)) / 2), 11, flash ? VGA.white : VGA.yellow, 2);
  text(g, 'ERROR 42: SIN ENLACE', 7, 26, VGA.white);
  text(g, 'BLOQUE 23 CRC MAL', 7, 33, VGA.yellow);
  for (let i = 0; i < 4; i += 1) {
    const y = 40 + Math.floor(rand(k * 5 + i) * 18);
    rect(g, VGA.lred, 4 + Math.floor(rand(k + i * 3) * 30), y, 20 + Math.floor(rand(i * 7 + k) * 60), 1);
  }
  if (k % 4 < 3) text(g, 'PULSE ESC', 7, 50, VGA.white);
  statusLine(g, [['ESC', 'SALIR'], ['F1', 'AYUDA']]);
}

/** Confirmación: pregunta, cursor de bloque y los botones Sí/No. */
function drawAsk(g: CanvasRenderingContext2D, k: number): void {
  const { w, h } = DIALOG_PX;
  rect(g, VGA.gray, 0, 0, w, h);
  doubleFrame(g, 0, 0, w, h - 7, VGA.white);
  title(g, 'CONFIRMAR', w, VGA.gray, VGA.black);
  closeBox(g, VGA.gray);
  rect(g, VGA.yellow, 9, 11, 9, 11);
  text(g, '?', 11, 13, VGA.black, 1);
  text(g, 'ENVIAR AGENTE.ZIP', 23, 11, VGA.black);
  text(g, 'A LA BBS?', 23, 18, VGA.black);
  text(g, 'ESPERANDO TECLA...', 9, 29, VGA.blue);
  if (k % 4 < 2) rect(g, VGA.black, 9 + textW('ESPERANDO TECLA...') + 1, 29, 3, 5);
  statusLine(g, [['S', 'SI'], ['N', 'NO'], ['ESC', 'CANCELA']]);
}

/**
 * Pinta el diálogo en su modo.
 *
 * @param g contexto del lienzo (`DIALOG_PX`).
 * @param mode qué enseña.
 * @param k paso dentro de la fase (8 por segundo).
 */
export function drawDialog(g: CanvasRenderingContext2D, mode: DialogMode, k: number): void {
  g.clearRect(0, 0, DIALOG_PX.w, DIALOG_PX.h);
  if (mode === 'menu') drawMenu(g, k);
  else if (mode === 'compile') drawCompile(g, k);
  else if (mode === 'upload') drawUpload(g, k);
  else if (mode === 'done') drawDone(g, k);
  else if (mode === 'fail') drawFail(g, k);
  else drawAsk(g, k);
}

/** Cabecera ANSI de la BBS: bandas ▓▒░ en magenta y cian. */
function ansiBands(g: CanvasRenderingContext2D, w: number, k: number): void {
  for (let x = 0; x < w; x += 1) {
    const wave = (x + k) % 12;
    rect(g, wave < 4 ? LMAGENTA : wave < 8 ? MAGENTA : VGA.lcyan, x, 0, 1, x % 2 === 0 ? 3 : 2);
  }
}

/**
 * Pinta el letrero ANSI de la BBS de destino.
 *
 * @param g contexto del lienzo (`SIGN_PX`).
 * @param mode estado de la línea.
 * @param k paso (8 por segundo).
 */
export function drawSign(g: CanvasRenderingContext2D, mode: SignMode, k: number): void {
  const { w, h } = SIGN_PX;
  rect(g, VGA.black, 0, 0, w, h);
  if (mode === 'dead') {
    for (let i = 0; i < 40; i += 1) rect(g, rand(k * 41 + i) < 0.5 ? VGA.dgray : VGA.red, Math.floor(rand(i * 3 + k) * w), Math.floor(rand(i * 7 + k * 2) * h), 3, 1);
    text(g, 'NO CARRIER', Math.floor((w - textW('NO CARRIER')) / 2), 17, k % 2 === 0 ? VGA.lred : VGA.red);
    return;
  }
  ansiBands(g, w, mode === 'ok' || mode === 'recv' ? k : 0);
  doubleFrame(g, 0, 4, w, h - 4, mode === 'ok' && k % 2 === 0 ? VGA.lgreen : VGA.lcyan);
  const big = 'AGENT BBS';
  text(g, big, Math.floor((w - textW(big, 2)) / 2) + 1, 10, MAGENTA, 2);
  text(g, big, Math.floor((w - textW(big, 2)) / 2), 9, LMAGENTA, 2);
  const line = mode === 'ring' ? (k % 4 < 2 ? 'RING... RING...' : '')
    : mode === 'connect' ? 'CONNECT 2400'
      : mode === 'recv' ? 'RECIBIENDO...'
        : mode === 'ok' ? 'UPLOAD OK'
          : 'NODO 1 LIBRE';
  const ink = mode === 'ring' ? VGA.yellow : mode === 'ok' ? VGA.lgreen : mode === 'idle' ? VGA.gray : VGA.lcyan;
  text(g, line, Math.floor((w - textW(line)) / 2), 23, ink);
  text(g, 'NODO 1', 6, 31, VGA.gray);
  text(g, '2400 8N1', w - 6 - textW('2400 8N1'), 31, VGA.gray);
  if (mode === 'recv') rect(g, VGA.yellow, 6 + ((k * 4) % (w - 16)), 29, 4, 1);
}

/** Rótulo de los ocho LED del frontal (sobre negro). */
export function drawLedLabels(g: CanvasRenderingContext2D): void {
  rect(g, VGA.black, 0, 0, LEDS_PX.w, LEDS_PX.h);
  LED_NAMES.forEach((name, i) => text(g, name, 1 + i * 9, 1, VGA.gray));
}

/** Placa de la tapa: marca y modelo. */
export function drawBadge(g: CanvasRenderingContext2D): void {
  rect(g, VGA.dgray, 0, 0, BADGE_PX.w, BADGE_PX.h);
  rect(g, VGA.blue, 2, 2, BADGE_PX.w - 4, 12);
  text(g, 'TURBO', 5, 4, VGA.white);
  text(g, '2400', 30, 4, VGA.yellow);
  rect(g, VGA.lcyan, 5, 10, BADGE_PX.w - 10, 1);
}

/** Trama del escritorio sobre la que se monta el puesto. */
export function drawDesk(g: CanvasRenderingContext2D): void {
  desktop(g, 0, 0, DESK_PX.w, DESK_PX.h);
  rect(g, VGA.lcyan, 0, 0, DESK_PX.w, 1);
}

/** Etiqueta del paquete final que sube a la BBS. */
export function drawZip(g: CanvasRenderingContext2D): void {
  rect(g, VGA.yellow, 0, 0, ZIP_PX.w, ZIP_PX.h);
  rect(g, VGA.black, 0, 0, ZIP_PX.w, 1);
  rect(g, VGA.blue, 2, 2, 9, 12);
  rect(g, VGA.yellow, 4, 4, 5, 1);
  rect(g, VGA.yellow, 4, 7, 5, 1);
  rect(g, VGA.yellow, 4, 10, 5, 1);
  text(g, 'AGENTE', 14, 3, VGA.blue);
  text(g, '.ZIP', 14, 9, VGA.black);
}
