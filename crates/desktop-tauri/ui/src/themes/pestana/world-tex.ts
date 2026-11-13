/**
 * Texturas procedurales del Mundo Pestana (BeOS): cielo, suelo de escritorio, pestaña de título, registro de texto,
 * paneles de la BeBox, iconos del Tracker, hilos con cuentas y diálogos de alerta. Cada lienzo se dibuja una vez y se
 * cachea por nombre; cada llamada a `*Texture` crea una textura propia (para poder moverle el desplazamiento).
 * Las texturas «tintables» se dibujan en grises claros para que el color del material fije el tono final.
 */
import type * as ThreeNs from 'three';
import { BE } from './world-palette.ts';
import { rand } from './world-tone.ts';

type Three = typeof ThreeNs;
type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

/** Opciones al convertir un lienzo en textura. */
export interface TexOpts {
  /** Repetible en ambos ejes. */
  repeat?: boolean;
  /** Píxeles nítidos al ampliar (aspecto de interfaz de los noventa). */
  pixel?: boolean;
}

/** Píxeles por unidad de mundo del registro de texto de las ventanas. */
export const LOG_PX_PER_UNIT = 86;
/** Alto en píxeles del lienzo de registro. */
export const LOG_PX_H = 256;
/** Proporción de la pestaña de título (ancho / alto) usada para pintar su textura. */
export const TAB_ASPECT = 3.4;

const CACHE = new Map<string, HTMLCanvasElement>();

/** Convierte un número hexadecimal en cadena CSS. */
export const css = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/**
 * Lienzo 2D cacheado por nombre; `draw` solo se ejecuta la primera vez.
 *
 * @param name clave de caché.
 * @param w ancho en píxeles.
 * @param h alto en píxeles.
 * @param draw pintor.
 * @returns el lienzo dibujado.
 * @throws Error si el navegador no ofrece contexto 2d.
 */
function cached(name: string, w: number, h: number, draw: Draw): HTMLCanvasElement {
  const hit = CACHE.get(name);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  draw(g, w, h);
  CACHE.set(name, cv);
  return cv;
}

/**
 * Textura sRGB propia a partir de un lienzo.
 *
 * @param THREE módulo three.
 * @param cv lienzo origen.
 * @param opts repetición y filtrado.
 * @returns textura lista para usar (hay que registrarla con `own`).
 */
export function makeTexture(THREE: Three, cv: HTMLCanvasElement, opts: TexOpts = {}): ThreeNs.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  if (opts.pixel) t.magFilter = THREE.NearestFilter;
  return t;
}

/** Rellena un rectángulo con color CSS. */
function box(g: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

/** Marco con bisel de 1 px: luz arriba-izquierda y sombra abajo-derecha (relieve) o al revés (hundido). */
function bevel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, raised: boolean): void {
  const hi = raised ? '#ffffff' : '#555555';
  const lo = raised ? '#707070' : '#ffffff';
  box(g, hi, x, y, w, 1);
  box(g, hi, x, y, 1, h);
  box(g, lo, x, y + h - 1, w, 1);
  box(g, lo, x + w - 1, y, 1, h);
}

/** Cielo del escritorio: degradado de azul profundo a azul de escritorio, con vetas muy finas. */
function skyCanvas(): HTMLCanvasElement {
  return cached('sky', 4, 256, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#0b1d35');
    grad.addColorStop(0.45, css(BE.sky));
    grad.addColorStop(0.8, '#2f5f92');
    grad.addColorStop(1, '#5d93c4');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 6) box(g, 'rgba(255,255,255,0.035)', 0, y, w, 1);
  });
}

/** Suelo del escritorio azul con tramado ordenado y motas de ruido. */
function deskCanvas(): HTMLCanvasElement {
  return cached('desk', 128, 128, (g, w, h) => {
    box(g, css(BE.desk), 0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      for (let x = (y / 4) % 2 === 0 ? 0 : 2; x < w; x += 4) box(g, 'rgba(255,255,255,0.045)', x, y, 1, 1);
    }
    for (let i = 0; i < 160; i += 1) {
      const dark = rand(i + 7) > 0.5;
      box(g, dark ? 'rgba(0,20,60,0.10)' : 'rgba(255,255,255,0.07)', Math.floor(rand(i) * w), Math.floor(rand(i + 40) * h), 1 + (i % 3 === 0 ? 1 : 0), 1);
    }
    box(g, 'rgba(255,255,255,0.05)', 0, 0, w, 1);
    box(g, 'rgba(255,255,255,0.05)', 0, 0, 1, h);
  });
}

/** Polígono de la pestaña de título (en píxeles) dentro de un lienzo `w` × `h`. */
function tabPath(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.beginPath();
  g.moveTo(0.5, h - 0.5);
  g.lineTo(w - 0.5, h - 0.5);
  g.lineTo(w * 0.86, 0.5);
  g.lineTo(w * 0.08, 0.5);
  g.lineTo(0.5, h * 0.22);
  g.closePath();
}

/** Pestaña de título en grises claros: caja de zoom a la izquierda y tres líneas de título. Se tiñe con el material. */
function tabCanvas(): HTMLCanvasElement {
  return cached('tab', 136, 40, (g, w, h) => {
    tabPath(g, w, h);
    g.fillStyle = '#e8e8e8';
    g.fill();
    g.save();
    tabPath(g, w, h);
    g.clip();
    box(g, '#ffffff', 1, 1, w, 3);
    box(g, '#f6f6f6', 1, 4, w, 8);
    box(g, '#c4c4c4', 1, h - 6, w, 5);
    g.restore();
    box(g, '#0b0b0b', 11, 13, 20, 20);
    box(g, '#bdbdbd', 12, 14, 18, 18);
    box(g, '#0b0b0b', 17, 19, 8, 8);
    for (let i = 0; i < 3; i += 1) box(g, '#303030', 42, 12 + i * 8, 52 - i * 7, 3);
    tabPath(g, w, h);
    g.lineWidth = 1.6;
    g.strokeStyle = '#0b0b0b';
    g.stroke();
  });
}

/** Rótulo grande de la raíz: pestaña con el logotipo «Be» (grises claros; el material pone el amarillo). */
function signCanvas(): HTMLCanvasElement {
  return cached('sign', 256, 90, (g, w, h) => {
    tabPath(g, w, h);
    g.fillStyle = '#e8e8e8';
    g.fill();
    g.save();
    tabPath(g, w, h);
    g.clip();
    box(g, '#ffffff', 1, 1, w, 5);
    box(g, '#f4f4f4', 1, 6, w, 14);
    box(g, '#bdbdbd', 1, h - 10, w, 9);
    g.restore();
    g.fillStyle = '#0b0b0b';
    g.font = 'italic 900 62px "Helvetica Neue", Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillText('Be', 22, h * 0.5 + 3);
    box(g, '#0b0b0b', 128, 24, 90, 6);
    box(g, '#0b0b0b', 128, 40, 74, 6);
    box(g, '#0b0b0b', 128, 56, 82, 6);
    tabPath(g, w, h);
    g.lineWidth = 3;
    g.strokeStyle = '#0b0b0b';
    g.stroke();
  });
}

/** Registro de texto de un terminal de agente: marcadores de hilo a la izquierda y líneas de texto de longitud variable. */
function logCanvas(): HTMLCanvasElement {
  return cached('log', 64, LOG_PX_H, (g, w, h) => {
    box(g, '#ffffff', 0, 0, w, h);
    const marks = [BE.blue, BE.ledOn, BE.ledWarn, BE.shade];
    for (let r = 0; r < h / 8; r += 1) {
      const y = r * 8 + 2;
      const kind = rand(r * 3.7);
      if (kind < 0.12) continue;
      if (kind > 0.9) box(g, '#e9edf3', 0, y - 2, w, 8);
      box(g, css(marks[Math.floor(rand(r + 11) * marks.length)]), 3, y, 4, 4);
      let x = 11 + Math.floor(rand(r * 1.3) * 3) * 3;
      for (let k = 0; k < 3; k += 1) {
        const len = 5 + Math.floor(rand(r * 9 + k * 4) * 17);
        if (x + len > w - 3) break;
        box(g, k === 1 && rand(r + k) > 0.55 ? css(BE.blue) : '#454545', x, y, len, 4);
        x += len + 4;
      }
    }
  });
}

/** Bandas diagonales de una barra de estado (se desplazan para dar sensación de avance). */
function stripeCanvas(): HTMLCanvasElement {
  return cached('stripe', 32, 8, (g, w, h) => {
    box(g, '#3e6fb0', 0, 0, w, h);
    g.fillStyle = '#9cc0ee';
    for (let k = -1; k < 5; k += 1) {
      g.beginPath();
      g.moveTo(k * 8, h);
      g.lineTo(k * 8 + 4, h);
      g.lineTo(k * 8 + 4 + h, 0);
      g.lineTo(k * 8 + h, 0);
      g.closePath();
      g.fill();
    }
    box(g, 'rgba(255,255,255,0.35)', 0, 0, w, 1);
  });
}

/** Mancha de sombra suave bajo ventanas y cubiertas. */
function shadowCanvas(): HTMLCanvasElement {
  return cached('shadow', 64, 64, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(4,18,44,0.62)');
    grad.addColorStop(0.55, 'rgba(4,18,44,0.34)');
    grad.addColorStop(1, 'rgba(4,18,44,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
  });
}

/** Asa de redimensionado de una ventana: diagonales en relieve. */
function gripCanvas(): HTMLCanvasElement {
  return cached('grip', 16, 16, (g, w, h) => {
    box(g, '#cfcfcf', 0, 0, w, h);
    for (let k = 0; k < 4; k += 1) {
      const o = 4 + k * 4;
      g.fillStyle = '#6a6a6a';
      g.fillRect(w - o, h - 1, o, 1);
      g.fillRect(w - 1, h - o, 1, o);
      g.strokeStyle = '#6a6a6a';
      g.beginPath();
      g.moveTo(w - o + 0.5, h - 0.5);
      g.lineTo(w - 0.5, h - o + 0.5);
      g.stroke();
      g.strokeStyle = '#ffffff';
      g.beginPath();
      g.moveTo(w - o + 1.5, h - 0.5);
      g.lineTo(w - 0.5, h - o + 1.5);
      g.stroke();
    }
  });
}

/** Diálogos de alerta de BeOS apilados: arriba la pregunta (signo amarillo) y abajo el fallo (octógono rojo). */
function alertCanvas(): HTMLCanvasElement {
  return cached('alert', 120, 160, (g, w) => {
    for (let k = 0; k < 2; k += 1) {
      const y0 = k * 80;
      box(g, '#0b0b0b', 0, y0, w, 80);
      box(g, '#d8d8d8', 1, y0 + 1, w - 2, 78);
      bevel(g, 1, y0 + 1, w - 2, 78, true);
      box(g, k === 0 ? css(BE.yellow) : css(BE.red), 4, y0 + 4, w - 8, 12);
      box(g, '#0b0b0b', 8, y0 + 7, 6, 6);
      box(g, 'rgba(0,0,0,0.75)', 20, y0 + 8, 56, 3);
      box(g, '#a6a6a6', 5, y0 + 20, 26, 40);
      for (let s = 0; s < 6; s += 1) box(g, '#8b8b8b', 5, y0 + 22 + s * 7, 26, 2);
      g.beginPath();
      if (k === 0) {
        g.arc(18, y0 + 40, 11, 0, Math.PI * 2);
        g.fillStyle = css(BE.yellow);
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#0b0b0b';
        g.stroke();
        g.fillStyle = '#0b0b0b';
        g.font = '900 17px Arial, sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('?', 18, y0 + 41);
      } else {
        for (let a = 0; a < 8; a += 1) g.lineTo(18 + Math.cos((a + 0.5) * 0.7854) * 12, y0 + 40 + Math.sin((a + 0.5) * 0.7854) * 12);
        g.closePath();
        g.fillStyle = css(BE.redHi);
        g.fill();
        g.lineWidth = 2;
        g.strokeStyle = '#0b0b0b';
        g.stroke();
        g.strokeStyle = '#ffffff';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(13, y0 + 35);
        g.lineTo(23, y0 + 45);
        g.moveTo(23, y0 + 35);
        g.lineTo(13, y0 + 45);
        g.stroke();
      }
      g.textAlign = 'left';
      for (let i = 0; i < 3; i += 1) box(g, '#2a2a2a', 38, y0 + 24 + i * 9, 70 - i * 14, 3);
      box(g, '#0b0b0b', 70, y0 + 62, 44, 15);
      box(g, k === 0 ? css(BE.yellow) : '#e8e8e8', 71, y0 + 63, 42, 13);
      bevel(g, 71, y0 + 63, 42, 13, true);
      box(g, '#0b0b0b', 80, y0 + 68, 24, 3);
    }
  });
}

/** Frontal de la BeBox: dos pozos de LED, bahías de disquete y CD, rejilla de ventilación y etiqueta amarilla «Be». */
function boxFrontCanvas(): HTMLCanvasElement {
  return cached('boxfront', 256, 128, (g, w, h) => {
    box(g, '#cfcfcf', 0, 0, w, h);
    box(g, '#dcdcdc', 0, 0, w, 6);
    bevel(g, 0, 0, w, h, true);
    for (let k = 0; k < 2; k += 1) {
      box(g, '#0b0b0b', 14 + k * 24, 12, 18, 98);
      box(g, '#15181c', 15 + k * 24, 13, 16, 96);
    }
    box(g, '#b2b2b2', 66, 14, 92, 38);
    bevel(g, 66, 14, 92, 38, false);
    box(g, '#0b0b0b', 76, 31, 72, 4);
    box(g, '#7a7a7a', 120, 40, 28, 7);
    box(g, '#b2b2b2', 66, 62, 92, 22);
    bevel(g, 66, 62, 92, 22, false);
    box(g, '#0b0b0b', 78, 71, 52, 3);
    box(g, '#6e6e6e', 138, 68, 12, 8);
    for (let i = 0; i < 14; i += 1) box(g, '#8f8f8f', 176, 14 + i * 4, 66, 2);
    box(g, css(BE.yellow), 166, 84, 80, 34);
    bevel(g, 166, 84, 80, 34, true);
    g.fillStyle = '#0b0b0b';
    g.font = 'italic 900 28px "Helvetica Neue", Arial, sans-serif';
    g.textBaseline = 'middle';
    g.fillText('Be', 174, 102);
    box(g, '#0b0b0b', 206, 92, 30, 3);
    box(g, '#0b0b0b', 206, 100, 24, 3);
    box(g, '#0b0b0b', 206, 108, 28, 3);
    g.beginPath();
    g.arc(86, 104, 9, 0, Math.PI * 2);
    g.fillStyle = '#9a9a9a';
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = '#0b0b0b';
    g.stroke();
    box(g, css(BE.ledOn), 84, 102, 4, 4);
  });
}

/** Iconos del Tracker de 32 px: carpeta, documento y disquete. */
function iconCanvas(kind: 'folder' | 'doc' | 'disk'): HTMLCanvasElement {
  return cached(`icon-${kind}`, 32, 32, (g) => {
    if (kind === 'folder') {
      box(g, '#0b0b0b', 3, 7, 12, 5);
      box(g, '#8fb4e8', 4, 8, 10, 4);
      box(g, '#0b0b0b', 2, 11, 28, 18);
      box(g, '#5d8fd0', 3, 12, 26, 16);
      box(g, '#a9c8f2', 3, 12, 26, 3);
      box(g, '#3c6bb0', 3, 25, 26, 3);
    } else if (kind === 'doc') {
      box(g, '#0b0b0b', 7, 2, 18, 28);
      box(g, '#ffffff', 8, 3, 16, 26);
      box(g, '#c9d3e4', 18, 3, 6, 6);
      for (let i = 0; i < 5; i += 1) box(g, i % 2 ? '#7b8aa6' : '#3c4a68', 11, 11 + i * 4, 10 - (i % 3) * 2, 2);
    } else {
      box(g, '#0b0b0b', 3, 3, 26, 26);
      box(g, '#2d4a86', 4, 4, 24, 24);
      box(g, '#c8ced8', 9, 4, 14, 9);
      box(g, '#4a4f58', 18, 5, 3, 6);
      box(g, '#f4f4f4', 8, 17, 16, 10);
      box(g, '#8a98b8', 10, 20, 12, 2);
    }
  });
}

/** Panel de ventana lejana: marco gris, zona de cliente clara con líneas de texto y barra de desplazamiento. */
function farWindowCanvas(): HTMLCanvasElement {
  return cached('farwin', 64, 64, (g, w, h) => {
    box(g, '#0b0b0b', 0, 0, w, h);
    box(g, '#d4d4d4', 1, 1, w - 2, h - 2);
    bevel(g, 1, 1, w - 2, h - 2, true);
    box(g, '#0b0b0b', 5, 5, w - 18, h - 14);
    box(g, '#ffffff', 6, 6, w - 20, h - 16);
    for (let r = 0; r < 9; r += 1) box(g, r % 3 === 0 ? css(BE.blue) : '#555555', 9, 9 + r * 5, 8 + Math.floor(rand(r + 3) * 28), 2);
    box(g, '#b8b8b8', w - 11, 5, 7, h - 14);
    box(g, '#7a7a7a', w - 10, 14, 5, 16);
    box(g, '#a8a8a8', 5, h - 7, w - 18, 4);
  });
}

/** Cuentas amarillas de un hilo: una grande de pestaña y una pequeña crema por cada 0,5 unidades. */
function beadCanvas(): HTMLCanvasElement {
  return cached('bead', 64, 16, (g) => {
    g.fillStyle = '#0b0b0b';
    g.beginPath();
    g.roundRect(4, 2, 22, 12, 4);
    g.fill();
    g.fillStyle = css(BE.yellow);
    g.beginPath();
    g.roundRect(5, 3, 20, 10, 3);
    g.fill();
    box(g, '#fff3a8', 7, 4, 15, 2);
    box(g, css(BE.yellowLo), 7, 10, 15, 2);
    box(g, '#0b0b0b', 40, 5, 6, 6);
    box(g, '#f6efc8', 41, 6, 4, 4);
  });
}

/** Línea base del hilo: banda crema con filetes oscuros. */
function threadCanvas(): HTMLCanvasElement {
  return cached('thread', 8, 16, (g, w) => {
    box(g, 'rgba(8,30,66,0.55)', 0, 5, w, 1);
    box(g, 'rgba(8,30,66,0.55)', 0, 10, w, 1);
    box(g, '#f4ecc4', 0, 6, w, 4);
    box(g, '#ffffff', 0, 6, w, 1);
  });
}

/** Campo de una cubierta del Tracker: blanco roto con filas alternas y puntos de rejilla. Se repite. */
function deckFieldCanvas(): HTMLCanvasElement {
  return cached('deckfield', 64, 64, (g, w, h) => {
    box(g, '#fafafa', 0, 0, w, h);
    box(g, '#eef1f6', 0, 0, w, 32);
    for (let y = 0; y < h; y += 16) {
      for (let x = 0; x < w; x += 16) box(g, 'rgba(60,90,140,0.16)', x + 7, y + 7, 2, 2);
    }
  });
}

/** Cabecera de lista del Tracker: botón gris con separadores de columna. Se repite en horizontal. */
function deckHeaderCanvas(): HTMLCanvasElement {
  return cached('deckheader', 128, 16, (g, w, h) => {
    box(g, '#d0d0d0', 0, 0, w, h);
    box(g, '#ffffff', 0, 0, w, 1);
    box(g, '#7a7a7a', 0, h - 1, w, 1);
    for (let c = 0; c < 2; c += 1) {
      box(g, '#808080', c * 64 + 63, 2, 1, h - 4);
      box(g, '#ffffff', c * 64, 2, 1, h - 4);
      box(g, '#2a2a2a', c * 64 + 6, 6, c === 0 ? 26 : 16, 3);
    }
  });
}

/** Cielo del escritorio como fondo de la escena. */
export function skyTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, skyCanvas());
}

/** Suelo del escritorio (repetible). */
export function deskTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, deskCanvas(), { repeat: true });
}

/** Pestaña de título tintable. */
export function tabTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, tabCanvas());
}

/** Rótulo «Be» tintable de la raíz. */
export function signTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, signCanvas());
}

/** Registro de texto desplazable de una ventana. */
export function logTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, logCanvas(), { repeat: true, pixel: true });
}

/** Bandas de la barra de estado (repetibles). */
export function stripeTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, stripeCanvas(), { repeat: true, pixel: true });
}

/** Sombra suave. */
export function shadowTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, shadowCanvas());
}

/** Asa de redimensionado. */
export function gripTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, gripCanvas(), { pixel: true });
}

/** Diálogos de alerta (arriba pregunta, abajo fallo). */
export function alertTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, alertCanvas(), { pixel: true });
}

/** Frontal de la BeBox. */
export function boxFrontTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, boxFrontCanvas());
}

/** Icono del Tracker. */
export function iconTexture(THREE: Three, kind: 'folder' | 'doc' | 'disk'): ThreeNs.CanvasTexture {
  return makeTexture(THREE, iconCanvas(kind), { pixel: true });
}

/** Ventana lejana del horizonte. */
export function farWindowTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, farWindowCanvas());
}

/** Cuentas que viajan por los hilos (repetibles en el sentido del hilo). */
export function beadTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, beadCanvas(), { repeat: true });
}

/** Línea base de los hilos (repetible). */
export function threadTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, threadCanvas(), { repeat: true });
}

/** Campo de la cubierta del Tracker (repetible). */
export function deckFieldTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, deckFieldCanvas(), { repeat: true });
}

/** Cabecera de lista del Tracker (repetible). */
export function deckHeaderTexture(THREE: Three): ThreeNs.CanvasTexture {
  return makeTexture(THREE, deckHeaderCanvas(), { repeat: true });
}
