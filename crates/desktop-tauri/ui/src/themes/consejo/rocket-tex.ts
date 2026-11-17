/**
 * Texturas del Ship it del Consejo, pintadas píxel a píxel en `DataTexture` (sin lienzo: funcionan sin DOM): letra de
 * 5×7 a lo SimCity 2000, rótulo LED «SHIP IT» del tejado, pancarta «¡INAUGURADO!» del dirigible, cartel de obra con
 * la barra de título azul marino del Consejo, banda «PARALIZADA» y fachada con ventanas apagadas o encendidas.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;
type Rgb = readonly [number, number, number];

/** Glifos de 5×7 (de arriba abajo); solo los que usan los rótulos. */
const GLYPHS: Record<string, readonly string[]> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '#..#.', '#..#.', '.##..'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
  '¡': ['..#..', '.....', '..#..', '..#..', '..#..', '..#..', '..#..'],
  '·': ['.....', '.....', '.....', '..#..', '.....', '.....', '.....'],
};

/** Ancho en celdas de un texto (5 por glifo y 1 de separación). */
export function textCells(text: string): number {
  return text.length * 6 - 1;
}

/** Lienzo de píxeles con el origen arriba a la izquierda (la `DataTexture` lo guarda de abajo arriba). */
interface Pixels {
  w: number;
  h: number;
  data: Uint8Array<ArrayBuffer>;
  set(x: number, y: number, rgb: Rgb): void;
  rect(x: number, y: number, w: number, h: number, rgb: Rgb): void;
}

/** Crea un lienzo de `w`×`h` píxeles opacos. */
function pixels(w: number, h: number): Pixels {
  const data = new Uint8Array(w * h * 4);
  const set = (x: number, y: number, rgb: Rgb): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    data.set([rgb[0], rgb[1], rgb[2], 255], ((h - 1 - y) * w + x) * 4);
  };
  const rect = (x: number, y: number, rw: number, rh: number, rgb: Rgb): void => {
    for (let j = 0; j < rh; j += 1) for (let i = 0; i < rw; i += 1) set(x + i, y + j, rgb);
  };
  return { w, h, data, set, rect };
}

/**
 * Pinta un texto con la letra de 5×7.
 *
 * @param px lienzo.
 * @param x esquina izquierda.
 * @param y esquina superior.
 * @param text texto en mayúsculas (los glifos que falten quedan en blanco).
 * @param rgb color de la tinta.
 * @param dot tamaño de cada punto en píxeles.
 * @param pitch paso entre puntos (mayor que `dot` deja la rejilla de un panel LED).
 */
function paintText(px: Pixels, x: number, y: number, text: string, rgb: Rgb, dot = 1, pitch = dot): void {
  [...text].forEach((ch, n) => {
    const rows = GLYPHS[ch];
    if (!rows) return;
    rows.forEach((row, j) => {
      for (let i = 0; i < 5; i += 1) if (row[i] === '#') px.rect(x + (n * 6 + i) * pitch, y + j * pitch, dot, dot, rgb);
    });
  });
}

/** Convierte el lienzo en textura (vecino más próximo para conservar el píxel, o lineal con mipmaps). */
function toTexture(THREE: Three, px: Pixels, pixelated: boolean): ThreeNs.DataTexture {
  const tex = new THREE.DataTexture(px.data, px.w, px.h);
  tex.magFilter = pixelated ? THREE.NearestFilter : THREE.LinearFilter;
  tex.minFilter = pixelated ? THREE.NearestFilter : THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = !pixelated;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const INK: Rgb = [10, 13, 18];
const NAVY: Rgb = [21, 46, 116];
const WHITE: Rgb = [255, 255, 255];
const GRAY: Rgb = [190, 193, 196];
const GRAY_HI: Rgb = [246, 247, 248];
const GRAY_LO: Rgb = [92, 96, 104];
const PAPER: Rgb = [246, 237, 207];
const RED: Rgb = [192, 40, 30];

/**
 * Panel LED del tejado: puntos blancos sobre negro con la rejilla apagada (el material le da el color).
 *
 * @returns textura de proporción ~5:1.
 */
export function ledSignTexture(THREE: Three, text: string): ThreeNs.DataTexture {
  const pitch = 3;
  const cols = textCells(text) + 4;
  const px = pixels(cols * pitch, 11 * pitch);
  px.rect(0, 0, px.w, px.h, [14, 16, 22]);
  for (let j = 0; j < 11; j += 1) for (let i = 0; i < cols; i += 1) px.rect(i * pitch, j * pitch, 2, 2, [46, 48, 56]);
  paintText(px, 2 * pitch, 2 * pitch, text, WHITE, 2, pitch);
  return toTexture(THREE, px, true);
}

/**
 * Pancarta de papel de periódico con orla azul marino que remolca el dirigible.
 *
 * @returns textura de la pancarta.
 */
export function bannerTexture(THREE: Three, text: string): ThreeNs.DataTexture {
  const dot = 2;
  const px = pixels((textCells(text) + 8) * dot, 15 * dot);
  px.rect(0, 0, px.w, px.h, PAPER);
  px.rect(0, 0, px.w, dot, NAVY);
  px.rect(0, px.h - dot, px.w, dot, NAVY);
  px.rect(0, 2 * dot, px.w, 1, NAVY);
  px.rect(0, px.h - 2 * dot - 1, px.w, 1, NAVY);
  paintText(px, 4 * dot, 4 * dot, text, NAVY, dot);
  return toTexture(THREE, px, true);
}

/**
 * Cartel de obra como una ventana del Consejo: bisel gris, barra de título azul marino y dos líneas de texto.
 *
 * @param title texto blanco de la barra.
 * @param lines líneas del cuerpo (la última en azul marino).
 * @returns textura del cartel.
 */
export function boardTexture(THREE: Three, title: string, lines: readonly string[]): ThreeNs.DataTexture {
  const cols = Math.max(textCells(title), ...lines.map(textCells)) + 8;
  const h = 13 + lines.length * 10 + 4;
  const px = pixels(cols, h);
  px.rect(0, 0, cols, h, GRAY);
  px.rect(0, 0, cols, 1, GRAY_HI);
  px.rect(0, 0, 1, h, GRAY_HI);
  px.rect(0, h - 1, cols, 1, GRAY_LO);
  px.rect(cols - 1, 0, 1, h, GRAY_LO);
  px.rect(2, 2, cols - 4, 10, NAVY);
  paintText(px, Math.round((cols - textCells(title)) / 2), 4, title, WHITE);
  px.rect(3, 14, cols - 6, lines.length * 10, GRAY_HI);
  lines.forEach((line, i) => {
    paintText(px, Math.round((cols - textCells(line)) / 2), 16 + i * 10, line, i === lines.length - 1 ? NAVY : INK);
  });
  return toTexture(THREE, px, true);
}

/** Banda roja de «obra paralizada» con letras blancas. */
export function stripTexture(THREE: Three, text: string): ThreeNs.DataTexture {
  const px = pixels(textCells(text) + 6, 11);
  px.rect(0, 0, px.w, px.h, RED);
  px.rect(0, 1, px.w, 1, WHITE);
  px.rect(0, px.h - 2, px.w, 1, WHITE);
  paintText(px, 3, 2, text, WHITE);
  return toTexture(THREE, px, true);
}

/**
 * Raya discontinua de zonificación (azul de zona comercial y blanco), repetible a lo largo del borde del solar.
 *
 * @returns textura de 8×1 px con repetición horizontal.
 */
export function dashTexture(THREE: Three): ThreeNs.DataTexture {
  const px = pixels(8, 1);
  for (let x = 0; x < 8; x += 1) px.set(x, 0, x < 5 ? [47, 95, 208] : [246, 247, 248]);
  const tex = toTexture(THREE, px, true);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** Celdas de ventana por planta en cada fachada y píxeles por celda. */
const CELL = 8;
const WINDOWS = 4;

/**
 * Fachada de una planta: muro crema con cuatro ventanas de marco oscuro, cristal con reflejo o luz cálida.
 *
 * @param lit ventanas encendidas (inauguración).
 * @returns textura de 32×16 px (una planta).
 */
export function facadeTexture(THREE: Three, lit: boolean): ThreeNs.DataTexture {
  const px = pixels(CELL * WINDOWS, 16);
  for (let y = 0; y < 16; y += 1) {
    for (let x = 0; x < CELL * WINDOWS; x += 1) {
      const cx = x % CELL;
      const inWin = cx >= 1 && cx <= 6 && y >= 3 && y <= 12;
      const shade = y === 13 ? 0.78 : y <= 1 ? 0.88 : 1;
      let rgb: Rgb = [238 * shade, 228 * shade, 204 * shade];
      if (inWin) {
        const frame = cx === 1 || cx === 6 || y === 3 || y === 12 || y === 7;
        const k = (y - 3) / 9;
        const glint = !lit && cx + y < 9 ? 30 : 0;
        if (frame) rgb = lit ? [128, 92, 44] : [44, 56, 84];
        else rgb = lit ? [255, 228 - k * 50, 140 - k * 50] : [62 + glint - k * 16, 92 + glint - k * 20, 146 + glint - k * 24];
      }
      px.set(x, y, rgb);
    }
  }
  return toTexture(THREE, px, false);
}
