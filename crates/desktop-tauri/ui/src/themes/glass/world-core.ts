/**
 * Utilidades comunes del Mundo Glass: colores de la marca, pseudoaleatorio determinista, lienzos, geometría de losas
 * con esquinas redondeadas, texturas de brillo suave y mezcla de estados. Nada aquí asigna memoria por fotograma.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Colores del Mundo (de `tokens.css` y de la paleta del 3D). */
export const G = {
  blue: 0x4242ff,
  blue700: 0x2525c8,
  blue300: 0x6e6eff,
  lilac: 0xd8d8ff,
  lime: 0x3bff00,
  beige: 0xf8fad7,
  beigeAlt: 0xedefdd,
  paper: 0xf4f3ee,
  white: 0xfffffc,
  ink: 0x292929,
  amber: 0xf0a01a,
  red: 0xe0463c,
  green: 0x2bb55a,
} as const;

/** Estado que modula el aspecto de un elemento. */
export type Mood = 'idle' | 'busy' | 'waiting' | 'error';

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Color numérico como cadena CSS `rgba(...)` (solo para dibujar texturas al construir). */
export function css(hex: number, alpha = 1): string {
  return `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${alpha})`;
}

/**
 * Crea un lienzo 2D.
 *
 * @param w ancho en píxeles.
 * @param h alto en píxeles.
 * @returns lienzo y su contexto.
 */
export function makeCanvas(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { c, g };
}

/**
 * Convierte un lienzo en textura sRGB con filtrado suave.
 *
 * @param THREE módulo three.
 * @param c lienzo origen.
 * @param repeat si es `true`, la textura se repite en S y T.
 * @returns textura lista para usar.
 */
export function toTexture(THREE: Three, c: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Textura de brillo: blanco opaco en el centro que se desvanece al borde (se tiñe con el color del material). */
export function glowTexture(THREE: Three, falloff = 1): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35 / falloff, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return toTexture(THREE, c);
}

/**
 * Contorno redondeado centrado en el origen (plano XY).
 *
 * @param w ancho.
 * @param h alto.
 * @param r radio de esquina (se limita a la mitad del lado menor).
 * @returns forma cerrada.
 */
export function roundedShape(THREE: Three, w: number, h: number, r: number): ThreeNs.Shape {
  const rr = Math.min(r, w / 2, h / 2);
  const x = -w / 2;
  const y = -h / 2;
  const s = new THREE.Shape();
  s.moveTo(x + rr, y);
  s.lineTo(x + w - rr, y);
  s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + h - rr);
  s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  s.lineTo(x + rr, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - rr);
  s.lineTo(x, y + rr);
  s.quadraticCurveTo(x, y, x + rr, y);
  return s;
}

/**
 * Losa redondeada tumbada: huella `w` × `d` en XZ, alto `h` en Y, centrada en el origen.
 *
 * @param w ancho (X).
 * @param d fondo (Z).
 * @param r radio de las esquinas.
 * @param h alto (Y).
 * @param bevel redondeo de las aristas (0 = canto vivo).
 * @returns geometría extruida.
 */
export function slabGeometry(THREE: Three, w: number, d: number, r: number, h: number, bevel = 0): ThreeNs.ExtrudeGeometry {
  const depth = Math.max(0.001, h - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(roundedShape(THREE, w - bevel * 2, d - bevel * 2, Math.max(0.01, r - bevel)), {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -depth / 2, 0);
  return geo;
}

/**
 * Mezcla dos colores 0xRRGGBB.
 *
 * @param a color en t=0.
 * @param b color en t=1.
 * @param t mezcla en [0,1].
 * @returns color mezclado.
 */
export function mixHex(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, t));
  const ch = (shift: number): number => Math.round(((a >> shift) & 255) * (1 - k) + ((b >> shift) & 255) * k);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/**
 * Estado dominante a partir de lo que reporta una torre o el mundo.
 *
 * @param error fallo.
 * @param working trabajando.
 * @param waiting esperando.
 * @returns estado visual.
 */
export function moodOf(error: boolean, working: boolean, waiting: boolean): Mood {
  if (error) return 'error';
  if (waiting) return 'waiting';
  return working ? 'busy' : 'idle';
}

/** Color de acento de cada estado (lima = acción, ámbar = espera, rojo = fallo, azul = reposo). */
export const MOOD_COLOR: Readonly<Record<Mood, number>> = { idle: G.blue300, busy: G.lime, waiting: G.amber, error: G.red };

/** Ajuste suave exponencial de `cur` hacia `target` con tasa `k` por segundo. */
export function approach(cur: number, target: number, k: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-k * dt));
}
