/**
 * Sprites de las mascotas de Turbo Azul (port de `prototypes/turbo-revamp/mascots.js`): rejilla de casillas de 4 unidades
 * en SVG plano. Bicho (el bug del depurador), Diálogo (una ventana de Turbo Vision con cara) y Cursor (el bloque del editor
 * con su código) comparten rostro y cambian de ánimo por `data-state`; `mascot.css` muestra y mueve las partes con `steps()`.
 * Todo el marcado sale de constantes de este archivo (nunca de texto del usuario), así que es seguro para `{@html}`.
 */

/** Lado de una casilla del sprite, en unidades del `viewBox`. */
const C = 4;

/** Lado del `viewBox` cuadrado de las tres figuras. */
export const VIEW = 128;

/** Figuras del catálogo, en el orden del selector. */
export const FIGURES = ['bicho', 'dialogo', 'cursor'] as const;
export type Figure = (typeof FIGURES)[number];

/**
 * Sprite de píxeles: una ruta por letra de paleta (clase `p-x`); `.` es transparente. Coordenadas absolutas, sin transform.
 *
 * @param rows filas del sprite; cada carácter es una casilla.
 * @param col columna de origen (en casillas).
 * @param row fila de origen (en casillas).
 * @param part valor de `data-part` del grupo, si lleva.
 * @param extra atributos adicionales ya serializados.
 * @returns el grupo SVG.
 */
export function sprite(rows: readonly string[], col: number, row: number, part = '', extra = ''): string {
  const byColor: Record<string, string[]> = {};
  rows.forEach((line, y) =>
    [...line].forEach((ch, x) => {
      if (ch !== '.') (byColor[ch] ??= []).push(`M${(col + x) * C} ${(row + y) * C}h${C}v${C}h-${C}z`);
    }),
  );
  const paths = Object.entries(byColor)
    .map(([ch, d]) => `<path class="p-${ch}" d="${d.join('')}"/>`)
    .join('');
  return `<g${part ? ` data-part="${part}"` : ''}${extra ? ` ${extra}` : ''}>${paths}</g>`;
}

/**
 * Espeja un sprite horizontalmente.
 *
 * @param rows filas del sprite.
 * @returns las filas invertidas.
 */
export const flip = (rows: readonly string[]): string[] => rows.map((r) => [...r].reverse().join(''));

const rect = (x: number, y: number, w: number, h: number, cls: string): string => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
const group = (part: string, inner: string, extra = ''): string => `<g data-part="${part}"${extra ? ` ${extra}` : ''}>${inner}</g>`;

/**
 * Trama de casillas en tablero de ajedrez sobre un rectángulo de la rejilla (da profundidad al cuerpo).
 *
 * @param col columna de origen.
 * @param row fila de origen.
 * @param cols ancho en casillas.
 * @param rows alto en casillas.
 * @returns la ruta sombreada.
 */
export function dither(col: number, row: number, cols: number, rows: number): string {
  const d: string[] = [];
  for (let r = 0; r < rows; r++) for (let c = r % 2; c < cols; c += 2) d.push(`M${(col + c) * C} ${(row + r) * C}h${C}v${C}h-${C}z`);
  return `<path class="p-s" d="${d.join('')}" opacity=".5"/>`;
}

const SCLERA = ['.kkkkk.', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', 'kwwwwwk', '.kkkkk.'];
const PUPIL = ['kk', 'kk'];
const LID = ['kkkkkkk'];
const HAPPY = ['..kkk..', '.k...k.', 'k.....k'];
const CROSS = ['kk...kk', '.kk.kk.', '..kkk..', '..kkk..', '.kk.kk.', 'kk...kk'];
const BROW_RUN = ['kkk....', '..kkkkk'];
const BROW_ERR = ['....kkk', 'kkkk...'];
const BROW_WAIT = ['.kkkkk.'];
const MOUTH_RUN_A = ['kkkkkk'];
const MOUTH_RUN_B = ['kkkkkk', '.krrk.'];
const MOUTH_WAIT = ['.kk.', 'k..k', '.kk.'];
const MOUTH_IDLE = ['kkkkkkkk', 'kwwwwwwk', '.krrrrk.', '..kkkk..'];
const MOUTH_ERR = ['kkkkkkkk', 'kwkwkwkk', 'kkkkkkkk'];
const QUESTION = ['.yyy.', 'y...y', '....y', '..yy.', '..y..', '.....', '..y..'];
const OK_BADGE = ['gggggggggg', 'gggggggwwg', 'ggggggwwgg', 'gwwggwwggg', 'ggwwwwgggg', 'gggwwggggg', 'gggggggggg', 'gggggggggg'];
const DIGIT: Record<number, string[]> = { 2: ['XXX', '..X', 'XXX', 'X..', 'XXX'], 0: ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'] };
const SPARK = ['.y.', 'yyy', '.y.'];
const SWEAT = ['.q.', 'qqq', 'qqq', '.q.'];
const PUFF = ['.aa.', 'aaaa', '.aa.'];
const CRACK = ['.k.', 'k..', '.k.', '..k', '.k.'];

/** Posiciones (en casillas) de los elementos del rostro compartido. */
interface FaceSpot { lx: number; rx: number; ey: number; mx: number; my: number }

/**
 * Rostro compartido: ojos con mirada (`gaze` > `pupils`), párpado, ojos feliz/aspa, cejas, bocas y rubor por ánimo.
 *
 * @param spot posiciones de ojos y boca.
 * @returns las partes del rostro; `mascot.css` decide cuáles se ven.
 */
function face({ lx, rx, ey, mx, my }: FaceSpot): string {
  const eye = (x: number): string => sprite(SCLERA, x, ey);
  const lid = (x: number): string => sprite(LID, x, ey + 4);
  const pup = (x: number): string => sprite(PUPIL, x + 3, ey + 3);
  return [
    group('eyes', eye(lx) + eye(rx) + group('gaze', group('pupils', pup(lx) + pup(rx)))),
    group('lid', lid(lx) + lid(rx)),
    group('eye-happy', sprite(HAPPY, lx, ey + 3) + sprite(HAPPY, rx, ey + 3)),
    group('eye-x', sprite(CROSS, lx, ey + 1) + sprite(CROSS, rx, ey + 1)),
    group('brow-run', sprite(BROW_RUN, lx, ey - 2) + sprite(flip(BROW_RUN), rx, ey - 2)),
    group('brow-wait', sprite(BROW_WAIT, lx, ey - 3) + sprite(BROW_WAIT, rx, ey - 3)),
    group('brow-err', sprite(BROW_ERR, lx, ey - 2) + sprite(flip(BROW_ERR), rx, ey - 2)),
    group('mouth-run-a', sprite(MOUTH_RUN_A, mx + 1, my + 1)),
    group('mouth-run-b', sprite(MOUTH_RUN_B, mx + 1, my + 1)),
    group('mouth-wait', sprite(MOUTH_WAIT, mx + 2, my)),
    group('mouth-idle', sprite(MOUTH_IDLE, mx, my)),
    group('mouth-err', sprite(MOUTH_ERR, mx, my + 1)),
  ].join('');
}

/** Posiciones de las marcas de estado. */
interface MarkSpot { qx: number; qy: number; ex: number; ey: number }

/**
 * Marcas de estado sueltas del cuerpo: `?` de permiso, check de terminada y banner «200» de error.
 *
 * @param spot posiciones de la marca y del banner.
 * @returns las tres marcas con su sombra dura.
 */
function marks({ qx, qy, ex, ey }: MarkSpot): string {
  const digits = [2, 0, 0].map((n, i) => sprite(DIGIT[n].map((r) => r.replace(/X/g, 'w')), ex + 2 + i * 4, ey + 1)).join('');
  return [
    group('mark-waiting', sprite(QUESTION.map((r) => r.replace(/y/g, 'k')), qx + 1, qy + 1) + sprite(QUESTION, qx, qy)),
    group('mark-ok', sprite(OK_BADGE.map((r) => r.replace(/[gw]/g, 'k')), qx + 1, qy + 1) + sprite(OK_BADGE, qx, qy)),
    group('mark-error', rect((ex + 1) * C, (ey + 1) * C, 56, 28, 'p-k') + rect(ex * C, ey * C, 56, 28, 'p-er') + digits),
  ].join('');
}

/** Posiciones de los elementos de ambiente. */
interface AmbientSpot { sx: number; sy: number; px: number; py: number; kx: number; ky: number }

/**
 * Elementos de ambiente: sudor al trabajar, humo al fallar, chispas en reposo y al tocar.
 *
 * @param spot posiciones del sudor, las chispas y el humo.
 * @returns las partes de ambiente.
 */
function ambient({ sx, sy, px, py, kx, ky }: AmbientSpot): string {
  return [
    group('sweat', sprite(SWEAT, sx, sy)),
    group('smoke-a', sprite(PUFF, kx, ky)) + group('smoke-b', sprite(PUFF, kx + 6, ky + 1)),
    group('spark', sprite(SPARK, px, py, 'spark-a') + sprite(SPARK, 0, 6, 'spark-b') + sprite(SPARK, 30, 20, 'spark-c')),
  ].join('');
}

/** Barra de progreso de «compilando» bajo la figura. */
const barRun = (x: number, y: number, w: number): string =>
  group('mark-run', rect(x, y, w, 8, 'p-n') + `<rect class="p-line" x="${x}" y="${y}" width="${w}" height="8" fill="none" stroke-width="2"/>` + group('run-fill', rect(x + 4, y + 2, w - 8, 4, 'p-c')));

/**
 * Bicho: el bug del depurador, un insecto de píxeles con antenas, seis patas y la cara compartida.
 *
 * @param big `true` en el tamaño grande, que añade detalles del caparazón.
 * @returns el marcado interior del SVG.
 */
function bicho(big: boolean): string {
  const antL = ['yy....', 'yy....', '.k....', '.k....', '..k...', '..k...', '...k..', '...k..'];
  const leg = ['..kkk', '.kk..', 'kk...'];
  const body = ['....kkkkkkkk', '..kkchhcccck', '.kcchhccccck', '.kchcccsssck', 'kcccccsssssk', 'kccccccsssck', 'kcccccccccck', 'kccsscccccck', 'kcsssscccsck', 'kccssccccssk', 'kcccccccsssk', '.kccccccccck', '.kcsccccccck', '..kkccccccck', '....kkkkkkkk'];
  const full = body.map((r) => r + [...r].reverse().join(''));
  const extra = big ? group('detail', sprite(['rr', 'rr'], 8, 15) + sprite(['h.h', '.h.'], 12, 13) + sprite(['..k..', 'k.k.k'], 14, 12)) : '';
  return [
    group('rig', group('figure',
      group('antennae', group('ant-l', sprite(antL, 8, 4)) + group('ant-r', sprite(flip(antL), 18, 4))) +
      group('leg-a', sprite(leg, 0, 15) + sprite(flip(leg), 27, 19) + sprite(leg, 0, 23)) +
      group('leg-b', sprite(flip(leg), 27, 15) + sprite(leg, 0, 19) + sprite(flip(leg), 27, 23)) +
      group('body', sprite(full, 4, 12) + dither(8, 15, 16, 10)) + extra +
      face({ lx: 7, rx: 18, ey: 14, mx: 12, my: 22 }) +
      group('crack', sprite(CRACK, 15, 12) + sprite(CRACK, 14, 16)))),
    ambient({ sx: 27, sy: 13, px: 26, py: 6, kx: 8, ky: 6 }),
    barRun(16, 116, 96),
    marks({ qx: 24, qy: 0, ex: 17, ey: 0 }),
  ].join('');
}

/**
 * Diálogo: una ventana de Turbo Vision con cara; su barra de progreso hace de boca al trabajar.
 *
 * @param big `true` en el tamaño grande, que añade el scroll y las esquinas.
 * @returns el marcado interior del SVG.
 */
function dialogo(big: boolean): string {
  const detail = big
    ? group('detail', rect(104, 52, 8, 48, 'p-sd') + rect(105, 53, 6, 6, 'p-k') + rect(105, 93, 6, 6, 'p-k') + rect(105, 62, 6, 6, 'p-k') + rect(100, 100, 12, 8, 'p-w') + rect(40, 42, 12, 2, 'p-w') + rect(76, 42, 12, 2, 'p-w'))
    : '';
  const prog = group('mouth-prog', rect(36, 92, 56, 8, 'p-k') + rect(37, 93, 54, 6, 'p-n') + group('run-fill', rect(38, 94, 52, 4, 'p-g')));
  return [
    group('rig', group('figure',
      rect(12, 36, 112, 80, 'p-k') +
      group('win', rect(8, 32, 112, 80, 'p-a') + '<rect class="p-fr" x="13" y="37" width="102" height="70" fill="none" stroke-width="2"/>' + rect(20, 40, 88, 8, 'p-c') + dither(5, 10, 22, 2) + rect(24, 42, 4, 4, 'p-w') + rect(30, 42, 2, 4, 'p-w') + rect(96, 42, 4, 4, 'p-w') + rect(60, 43, 8, 2, 'p-w')) +
      detail +
      face({ lx: 7, rx: 18, ey: 14, mx: 12, my: 22 }) +
      prog +
      group('crack', sprite(CRACK, 15, 8) + sprite(CRACK, 14, 12)))),
    ambient({ sx: 26, sy: 12, px: 26, py: 0, kx: 8, ky: 3 }),
    marks({ qx: 24, qy: 0, ex: 17, ey: 0 }),
  ].join('');
}

/**
 * Cursor: el bloque del editor con su código; el texto se escribe a su paso al compilar.
 *
 * @param big `true` en el tamaño grande, que añade la franja de selección.
 * @returns el marcado interior del SVG.
 */
function cursor(big: boolean): string {
  const lines = ([[1, 8], [3, 7], [1, 6], [3, 7]] as const).map(([c, w], i) => group('line', rect(c * C, (10 + i * 4) * C, w * C, 4, 'p-c'), `data-i="${i}"`)).join('');
  const gutter = big ? rect(0, 68, 44, 12, 'p-sel') : '';
  return [
    rect(0, 116, 120, 4, 'p-c base'),
    group('rig', group('figure',
      group('text', gutter + lines) +
      group('block', rect(52, 36, 72, 80, 'p-k') + rect(48, 32, 72, 80, 'p-c') + rect(48, 32, 72, 4, 'p-h') + rect(48, 32, 4, 80, 'p-h') + rect(116, 36, 4, 76, 'p-s') + rect(52, 108, 68, 4, 'p-s') + dither(13, 10, 17, 18)) +
      face({ lx: 13, rx: 22, ey: 11, mx: 17, my: 21 }) +
      group('crack', sprite(CRACK, 20, 9) + sprite(CRACK, 19, 13)))),
    ambient({ sx: 30, sy: 14, px: 28, py: 2, kx: 14, ky: 3 }),
    marks({ qx: 25, qy: 0, ex: 17, ey: 0 }),
  ].join('');
}

const BUILD: Record<Figure, (big: boolean) => string> = { bicho, dialogo, cursor };

/**
 * Marcado interior del SVG de una figura.
 *
 * @param figure figura del catálogo.
 * @param big `true` para el tamaño grande (pie del árbol), con sus detalles.
 * @returns las partes del sprite; vacío no ocurre (las tres figuras existen).
 */
export function figureMarkup(figure: Figure, big: boolean): string {
  return BUILD[figure](big);
}
