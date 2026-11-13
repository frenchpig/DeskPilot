/**
 * Utilidades de píxel del Mundo Gurú: los cuatro colores del Workbench 1.3 (más el rojo del Guru), lienzos de píxeles
 * exactos, una fuente de 3x5 para rotular sin antialias, un umbral Bayer para tramar y el cielo, el suelo, la bola Boing
 * y las bandas rotuladas del horizonte. Todo determinista (sin `Math.random`) y sin dependencias de fuentes web.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Colores del mundo: azul, blanco, negro y naranja del Workbench; el rojo solo aparece en el error. */
export const GURU = {
  blue: 0x0055aa,
  white: 0xffffff,
  black: 0x000000,
  orange: 0xff8800,
  red: 0xff0000,
} as const;

/** Pasos por segundo de todo el movimiento (el Amiga redibujaba por cuadros; nada se interpola). */
export const STEPS_PER_SEC = 8;

/**
 * Pseudoaleatorio determinista en [0,1).
 *
 * @param i semilla numérica.
 * @returns valor reproducible para la misma semilla.
 */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const CSS_CACHE = new Map<number, string>();

/** Color numérico como cadena CSS (memoizada para no asignar en cada dibujo). */
export function css(hex: number): string {
  let s = CSS_CACHE.get(hex);
  if (!s) {
    s = `#${hex.toString(16).padStart(6, '0')}`;
    CSS_CACHE.set(hex, s);
  }
  return s;
}

/** Lienzo 2D de tamaño dado. */
export function canvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d') as CanvasRenderingContext2D };
}

/** Textura de píxeles exactos: sin filtrar ni mipmaps, color sRGB. */
export function crisp(THREE: Three, c: HTMLCanvasElement): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}

/** Rectángulo relleno del color dado. */
export function rect(g: CanvasRenderingContext2D, color: number, x: number, y: number, w: number, h: number): void {
  g.fillStyle = css(color);
  g.fillRect(x, y, w, h);
}

/** Contorno de un píxel de ancho de un rectángulo. */
export function border(g: CanvasRenderingContext2D, color: number, x: number, y: number, w: number, h: number, t = 1): void {
  rect(g, color, x, y, w, t);
  rect(g, color, x, y + h - t, w, t);
  rect(g, color, x, y, t, h);
  rect(g, color, x + w - t, y, t, h);
}

/** Glifos 3x5: carácter seguido de cinco dígitos octales (una fila de 3 bits cada uno). */
const FONT_DEF =
  '075557 126227 261247 361216 455711 574616 634757 771122 875757 975716 A25755 B65656 C34443 D65556 E74647 F74644 G34553 H55755 I72227 J11152 K55655 L44447 M57755 N65555 O25552 P65644 Q25573 R65655 S34216 T72222 U55557 V55552 W55775 X55255 Y55222 Z71247 ' +
  ':02020 .00002 -00700 =07070 /11244 <12421 >42124 [32223 ]62226 (12221 )42224 #57575 \'22000 _00007 ,00024 ;02024 ?61202 *52725 +02720 !22202 %51245 |22222';

const ROWS = new Uint8Array(128 * 5);

/** Rellena la tabla de glifos una sola vez al cargar el módulo. */
function parseFont(): void {
  for (const tok of FONT_DEF.split(' ')) {
    if (tok.length < 6) continue;
    const code = tok.charCodeAt(0);
    for (let r = 0; r < 5; r += 1) ROWS[code * 5 + r] = tok.charCodeAt(1 + r) - 48;
  }
}
parseFont();

/** Ancho en píxeles de una cadena con la fuente 3x5 (4 por carácter a escala 1). */
export function textW(s: string, scale = 1): number {
  return s.length * 4 * scale;
}

/**
 * Dibuja texto con la fuente 3x5 (las minúsculas se pasan a mayúsculas).
 *
 * @param g contexto del lienzo.
 * @param s cadena a dibujar.
 * @param x columna izquierda en píxeles.
 * @param y fila superior en píxeles.
 * @param color color de tinta.
 * @param scale tamaño del píxel.
 */
export function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, color: number, scale = 1): void {
  g.fillStyle = css(color);
  for (let i = 0; i < s.length; i += 1) {
    let c = s.charCodeAt(i);
    if (c >= 97 && c <= 122) c -= 32;
    if (c > 127) continue;
    const gx = x + i * 4 * scale;
    for (let r = 0; r < 5; r += 1) {
      const bits = ROWS[c * 5 + r];
      for (let b = 0; b < 3; b += 1) if (bits & (4 >> b)) g.fillRect(gx + b * scale, y + r * scale, scale, scale);
    }
  }
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * Umbral de tramado ordenado 4x4.
 *
 * @param x columna del píxel.
 * @param y fila del píxel.
 * @returns umbral en (0,1); un píxel se enciende si la densidad supera este valor.
 */
export function bayer(x: number, y: number): number {
  return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

/**
 * Cielo de pantalla: negro arriba que se trama hacia el azul del horizonte, con estrellas de un píxel.
 *
 * @returns textura del fondo de la escena.
 */
export function skyTexture(THREE: Three): ThreeNs.CanvasTexture {
  const w = 256;
  const h = 128;
  const { c, g } = canvas(w, h);
  for (let y = 0; y < h; y += 1) {
    const density = Math.min(1, Math.max(0, (y / (h - 1) - 0.18) / 0.62));
    for (let x = 0; x < w; x += 1) rect(g, bayer(x, y) < density ? GURU.blue : GURU.black, x, y, 1, 1);
  }
  for (let i = 0; i < 56; i += 1) {
    rect(g, i % 5 === 0 ? GURU.orange : GURU.white, Math.floor(rand(i + 1) * w), Math.floor(rand(i + 2) * h * 0.4), 1, 1);
  }
  return crisp(THREE, c);
}

/**
 * Suelo del escritorio: azul Workbench con una trama de puntos negros y chispas blancas, repetida a lo ancho.
 *
 * @param repeat repeticiones por lado del plano.
 * @returns textura repetible con mipmaps para que no brille a lo lejos.
 */
export function floorTexture(THREE: Three, repeat: number): ThreeNs.CanvasTexture {
  const n = 16;
  const { c, g } = canvas(n, n);
  rect(g, GURU.blue, 0, 0, n, n);
  rect(g, GURU.black, 0, 0, 2, 2);
  rect(g, GURU.black, n / 2, n / 2, 1, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

/**
 * Textura equirrectangular de la bola Boing: damero de 16 x 8 casillas de dos colores.
 *
 * @param a color de las casillas pares.
 * @param b color de las casillas impares.
 */
export function ballTexture(THREE: Three, a: number, b: number): ThreeNs.CanvasTexture {
  const { c, g } = canvas(128, 64);
  for (let j = 0; j < 8; j += 1) for (let i = 0; i < 16; i += 1) rect(g, (i + j) % 2 === 0 ? a : b, i * 8, j * 8, 8, 8);
  const tex = crisp(THREE, c);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/**
 * Franja rotulada del horizonte: texto en 3x5 ampliado sobre negro, con rayas de cobre arriba y abajo.
 *
 * @param s texto que recorre el anillo (se repite hasta cubrir el ancho).
 * @param ink color de la tinta y de las rayas.
 * @returns textura repetible en horizontal.
 */
export function bannerTexture(THREE: Three, s: string, ink: number): ThreeNs.CanvasTexture {
  const w = 1024;
  const h = 48;
  const { c, g } = canvas(w, h);
  rect(g, GURU.black, 0, 0, w, h);
  rect(g, ink, 0, 0, w, 3);
  rect(g, ink, 0, h - 3, w, 3);
  rect(g, GURU.white, 0, 5, w, 1);
  rect(g, GURU.white, 0, h - 6, w, 1);
  const unit = `${s}   `;
  const scale = 3;
  const step = textW(unit, scale);
  for (let x = 0; x < w; x += step) text(g, unit, x, 16, ink, scale);
  const tex = crisp(THREE, c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Número de pasos de reloj transcurridos (cero con movimiento reducido). */
export function stepOf(t: number, calm: boolean): number {
  return calm ? 0 : Math.floor(t * STEPS_PER_SEC);
}

/**
 * Posición en [0,1] de una onda triangular (sube y baja sin ramas).
 *
 * @param u fase en periodos (por ejemplo, el paso dividido por el periodo en pasos).
 */
export function tri(u: number): number {
  return 1 - Math.abs((((u % 2) + 2) % 2) - 1);
}
