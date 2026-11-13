/**
 * Utilidades de píxel del Mundo Turbo: paleta VGA de 16 colores, lienzos de píxeles exactos y una fuente de 3x5 para
 * rotular ventanas, menús y líneas de código sin antialias. Todo determinista y sin asignaciones al dibujar.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Colores VGA usados por el Mundo. */
export const VGA = {
  black: 0x000000,
  blue: 0x0000aa,
  dblue: 0x000070,
  lblue: 0x5555ff,
  cyan: 0x00aaaa,
  lcyan: 0x55ffff,
  green: 0x00aa00,
  lgreen: 0x55ff55,
  red: 0xaa0000,
  lred: 0xff5555,
  brown: 0xaa5500,
  yellow: 0xffff55,
  gray: 0xaaaaaa,
  dgray: 0x555555,
  white: 0xffffff,
} as const;

/** Pasos por segundo de todo el movimiento (nada se interpola). */
export const STEPS_PER_SEC = 8;

/** Pseudoaleatorio determinista en [0,1). */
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

/** Textura de píxeles exactos: sin filtrar al ampliar, color sRGB. */
export function crisp(THREE: Three, c: HTMLCanvasElement): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  return tex;
}

/** Rectángulo relleno del color dado. */
export function rect(g: CanvasRenderingContext2D, color: number, x: number, y: number, w: number, h: number): void {
  g.fillStyle = css(color);
  g.fillRect(x, y, w, h);
}

/** Glifos 3x5: carácter seguido de cinco dígitos octales (una fila de 3 bits cada uno). */
const FONT_DEF =
  "075557 126227 261247 361216 455711 574616 634757 771122 875757 975716 A25755 B65656 C34443 D65556 E74647 F74644 G34553 H55755 I72227 J11152 K55655 L44447 M57755 N65555 O25552 P65644 Q25573 R65655 S34216 T72222 U55557 V55552 W55775 X55255 Y55222 Z71247 " +
  ":02020 .00002 -00700 =07070 /11244 <12421 >42124 [32223 ]62226 (12221 )42224 #57575 '22000 _00007 ,00024 ;02024 ?61202 *52725 +02720 !22202 %51245 {32623 }62326 \\44211 |22222";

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

/** Ancho en píxeles de una cadena (4 por carácter a escala 1). */
export function textW(s: string, scale = 1): number {
  return s.length * 4 * scale;
}

/**
 * Dibuja texto con la fuente 3x5 (mayúsculas; las minúsculas se pasan a mayúsculas).
 *
 * @param g contexto del lienzo.
 * @param s cadena a dibujar.
 * @param x columna izquierda en píxeles.
 * @param y fila superior en píxeles.
 * @param color color VGA.
 * @param scale tamaño del píxel (1 o 2).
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

/** Dibuja un entero de 0 a 99 con dos dígitos (sin crear cadenas). */
export function num2(g: CanvasRenderingContext2D, n: number, x: number, y: number, color: number): void {
  const v = Math.abs(Math.floor(n)) % 100;
  g.fillStyle = css(color);
  for (let d = 0; d < 2; d += 1) {
    const digit = d === 0 ? Math.floor(v / 10) : v % 10;
    const gx = x + d * 4;
    for (let r = 0; r < 5; r += 1) {
      const bits = ROWS[(48 + digit) * 5 + r];
      for (let b = 0; b < 3; b += 1) if (bits & (4 >> b)) g.fillRect(gx + b, y + r, 1, 1);
    }
  }
}

/**
 * Versión atenuada de un color VGA para torres sin foco (sigue siendo VGA, sin grises nuevos).
 *
 * @param color color VGA.
 * @returns su equivalente oscuro de la paleta.
 */
export function dimmed(color: number): number {
  switch (color) {
    case VGA.white: return VGA.gray;
    case VGA.gray: return VGA.dgray;
    case VGA.yellow: return VGA.brown;
    case VGA.lcyan: return VGA.cyan;
    case VGA.lgreen: return VGA.green;
    case VGA.lred: return VGA.red;
    case VGA.lblue: return VGA.blue;
    default: return color;
  }
}
