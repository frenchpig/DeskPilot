/**
 * Texturas procedurales (CanvasTexture) del Mundo Glass: cielo con nubes, suelo de papel cuadriculado, ventanas de
 * cristal flotantes con burbujas de chat, flujo de burbujas del núcleo de las torres, remolino del Thinking Orb y
 * dial de la raíz. Todo determinista (`rand`) y dibujado una sola vez al construir.
 */
import type * as ThreeNs from 'three';
import { G, css, makeCanvas, rand, toTexture } from './world-core.ts';

type Three = typeof ThreeNs;

/** Filas de burbujas por repetición de la textura del núcleo. */
export const CORE_ROWS = 16;
/** Alto en mundo de una fila de burbujas del núcleo. */
export const CORE_ROW_H = 0.075;

/**
 * Cielo en degradado (cenit periwinkle → horizonte beige) con nubes suaves y un resplandor lima en el horizonte.
 *
 * @param horizon color del horizonte (el mismo de la niebla para que el suelo se funda).
 * @returns textura equirrectangular 1024×256 (la mitad superior es el cielo visible).
 */
export function skyTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(1024, 256);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, css(0xaeb2ff));
  grad.addColorStop(0.35, css(0xcdd0ff));
  grad.addColorStop(0.72, css(0xe6e8f0));
  grad.addColorStop(1, css(horizon));
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = css(horizon);
  g.fillRect(0, 128, 1024, 128);
  const glow = (x: number, y: number, rx: number, ry: number, color: number, a: number): void => {
    for (const dx of [-1024, 0, 1024]) {
      g.save();
      g.translate(x + dx, y);
      g.scale(rx / ry, 1);
      const rg = g.createRadialGradient(0, 0, 0, 0, 0, ry);
      rg.addColorStop(0, css(color, a));
      rg.addColorStop(1, css(color, 0));
      g.fillStyle = rg;
      g.fillRect(-ry * 3, -ry, ry * 6, ry * 2);
      g.restore();
    }
  };
  for (let i = 0; i < 26; i += 1) {
    glow(rand(i * 3 + 1) * 1024, 34 + rand(i * 3 + 2) * 70, 70 + rand(i * 3 + 3) * 110, 12 + rand(i + 40) * 16, G.white, 0.34);
  }
  glow(180, 118, 260, 34, G.lime, 0.13);
  glow(640, 112, 300, 26, G.blue300, 0.1);
  return toTexture(THREE, c);
}

/**
 * Suelo de papel cuadriculado: baldosa de 4×4 unidades con rejilla fina, marca cada cuatro y puntos en los cruces.
 *
 * @returns textura repetible (256×256).
 */
export function floorTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(256, 256);
  const bg = g.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, css(0xeeede4));
  bg.addColorStop(1, css(0xe6e8d6));
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 520; i += 1) {
    g.fillStyle = css(rand(i + 5) > 0.5 ? G.ink : G.blue, 0.035);
    g.fillRect(Math.floor(rand(i * 2 + 7) * 256), Math.floor(rand(i * 2 + 8) * 256), 1, 1);
  }
  g.lineWidth = 1;
  for (let k = 0; k <= 4; k += 1) {
    const p = k * 64 + 0.5;
    g.strokeStyle = css(G.blue, k % 4 === 0 ? 0.26 : 0.1);
    g.beginPath();
    g.moveTo(p, 0);
    g.lineTo(p, 256);
    g.moveTo(0, p);
    g.lineTo(256, p);
    g.stroke();
  }
  g.fillStyle = css(G.blue, 0.2);
  for (let a = 0; a < 4; a += 1) for (let b = 0; b < 4; b += 1) g.fillRect(a * 64 - 1, b * 64 - 1, 3, 3);
  return toTexture(THREE, c, true);
}

/** Dibuja una burbuja de chat redondeada. */
function bubble(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  g.fillStyle = fill;
  g.beginPath();
  g.roundRect(x, y, w, h, h * 0.45);
  g.fill();
}

/**
 * Ventana de cristal flotante: barra de título con tres puntos, burbujas de chat alternadas y botón lima.
 *
 * @param seed variante (cambia anchos y disposición).
 * @returns textura 256×176 con esquinas transparentes.
 */
export function cardTexture(THREE: Three, seed: number): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(256, 176);
  g.fillStyle = css(G.white, 0.78);
  g.beginPath();
  g.roundRect(3, 3, 250, 170, 20);
  g.fill();
  g.strokeStyle = css(G.blue, 0.4);
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = css(G.lilac, 0.7);
  g.beginPath();
  g.roundRect(3, 3, 250, 30, [20, 20, 0, 0]);
  g.fill();
  [G.blue300, G.lime, G.blue700].forEach((col, i) => {
    g.fillStyle = css(col);
    g.beginPath();
    g.arc(22 + i * 16, 18, 5, 0, Math.PI * 2);
    g.fill();
  });
  bubble(g, 150, 11, 80, 14, css(G.blue, 0.18));
  let y = 46;
  for (let r = 0; r < 4; r += 1) {
    const mine = rand(seed * 7 + r) > 0.5;
    const w = 70 + Math.floor(rand(seed * 11 + r * 3) * 90);
    bubble(g, mine ? 236 - w : 20, y, w, 18, mine ? css(G.blue, 0.85) : css(G.beige));
    bubble(g, mine ? 236 - w * 0.6 : 20 + w * 0.5, y + 6, w * 0.4, 6, mine ? css(G.white, 0.7) : css(G.blue, 0.3));
    y += 26;
  }
  bubble(g, 176, 146, 60, 18, css(G.lime));
  bubble(g, 188, 152, 36, 6, css(G.ink, 0.7));
  return toTexture(THREE, c);
}

/**
 * Flujo de burbujas para el núcleo de las torres: fondo azul profundo con filas de burbujas lima, lila y beige.
 *
 * @returns textura repetible en vertical (64 × `CORE_ROWS`·16 px).
 */
export function coreTexture(THREE: Three): ThreeNs.CanvasTexture {
  const rowPx = 16;
  const { c, g } = makeCanvas(64, CORE_ROWS * rowPx);
  const bg = g.createLinearGradient(0, 0, 64, 0);
  bg.addColorStop(0, css(0x1a1aa8));
  bg.addColorStop(0.5, css(G.blue700));
  bg.addColorStop(1, css(0x1a1aa8));
  g.fillStyle = bg;
  g.fillRect(0, 0, 64, CORE_ROWS * rowPx);
  const inks = [G.lime, G.lilac, G.beige, G.blue300, G.lime];
  for (let r = 0; r < CORE_ROWS; r += 1) {
    const w = 18 + Math.floor(rand(r * 5 + 3) * 36);
    const x = rand(r * 9 + 1) > 0.5 ? 6 : 58 - w;
    bubble(g, x, r * rowPx + 3, w, 9, css(inks[Math.floor(rand(r * 13 + 2) * inks.length)], 0.92));
  }
  return toTexture(THREE, c, true);
}

/**
 * Remolino del Thinking Orb: manchas azules, lima y lilas desenfocadas sobre azul (el orbe de Neo Wiwo es un campo de luz).
 *
 * @returns textura equirrectangular 256×128 que cierra en el meridiano.
 */
export function swirlTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(256, 128);
  const bg = g.createLinearGradient(0, 0, 0, 128);
  bg.addColorStop(0, css(G.blue300));
  bg.addColorStop(0.5, css(G.blue));
  bg.addColorStop(1, css(G.blue700));
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 128);
  const inks = [G.lime, G.lilac, G.white, G.blue300, G.lime, G.beige];
  for (let i = 0; i < 16; i += 1) {
    const x = rand(i * 3 + 11) * 256;
    const y = 14 + rand(i * 3 + 12) * 100;
    const r = 22 + rand(i * 3 + 13) * 30;
    const col = inks[i % inks.length];
    for (const dx of [-256, 0, 256]) {
      const rg = g.createRadialGradient(x + dx, y, 0, x + dx, y, r);
      rg.addColorStop(0, css(col, col === G.lime ? 0.95 : 0.8));
      rg.addColorStop(1, css(col, 0));
      g.fillStyle = rg;
      g.fillRect(x + dx - r, y - r, r * 2, r * 2);
    }
  }
  return toTexture(THREE, c, true);
}

/**
 * Dial de la raíz: anillos concéntricos, marcas de graduación y cuatro puntos lima en los cardinales.
 *
 * @returns textura 512×512 con fondo lila translúcido.
 */
export function dialTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(512, 512);
  const bg = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  bg.addColorStop(0, css(0xeeeeff));
  bg.addColorStop(0.7, css(0xdcdcff));
  bg.addColorStop(1, css(0xc4c5fb));
  g.fillStyle = bg;
  g.beginPath();
  g.arc(256, 256, 254, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = css(G.blue, 0.55);
  for (const [r, w] of [[250, 4], [214, 1.5], [150, 1.5], [96, 1], [52, 2]] as const) {
    g.lineWidth = w;
    g.beginPath();
    g.arc(256, 256, r, 0, Math.PI * 2);
    g.stroke();
  }
  for (let i = 0; i < 72; i += 1) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 214 : 228;
    g.lineWidth = major ? 3 : 1.5;
    g.beginPath();
    g.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0);
    g.lineTo(256 + Math.cos(a) * 244, 256 + Math.sin(a) * 244);
    g.stroke();
  }
  g.fillStyle = css(G.lime);
  g.strokeStyle = css(G.ink, 0.6);
  g.lineWidth = 2;
  for (let q = 0; q < 4; q += 1) {
    const a = (q / 4) * Math.PI * 2;
    g.beginPath();
    g.arc(256 + Math.cos(a) * 182, 256 + Math.sin(a) * 182, 9, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  return toTexture(THREE, c);
}

/**
 * Barrido del dial: cuña con degradado angular construida con rebanadas (sin `createConicGradient`).
 *
 * @returns textura 256×256 (blanco con alfa que decae hacia atrás; se tiñe con el material).
 */
export function sweepTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(256, 256);
  const slices = 40;
  for (let i = 0; i < slices; i += 1) {
    const a0 = -(i / slices) * 1.5;
    const a1 = -((i + 1.4) / slices) * 1.5;
    g.fillStyle = css(0xffffff, (1 - i / slices) ** 2 * 0.9);
    g.beginPath();
    g.moveTo(128, 128);
    g.arc(128, 128, 126, a0, a1, true);
    g.closePath();
    g.fill();
  }
  return toTexture(THREE, c);
}

/**
 * Haz de luz: columna blanca cuyo alfa se desvanece hacia arriba (se tiñe con el color del material).
 *
 * @returns textura 8×128.
 */
export function beamTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(8, 128);
  const grad = g.createLinearGradient(0, 128, 0, 0);
  grad.addColorStop(0, 'rgba(255,255,255,0.75)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 8, 128);
  return toTexture(THREE, c);
}

/**
 * Superficie de cubierta de proyecto: cristal lila con puntos de rejilla y un reflejo diagonal.
 *
 * @returns textura 256×256 repetible.
 */
export function deckTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { c, g } = makeCanvas(256, 256);
  const bg = g.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, css(0xe8e8ff));
  bg.addColorStop(1, css(0xd4d5fb));
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = css(G.blue, 0.22);
  for (let a = 0; a < 8; a += 1) for (let b = 0; b < 8; b += 1) g.fillRect(a * 32 + 15, b * 32 + 15, 2, 2);
  g.fillStyle = css(G.white, 0.22);
  g.beginPath();
  g.moveTo(0, 190);
  g.lineTo(190, 0);
  g.lineTo(256, 0);
  g.lineTo(0, 256);
  g.closePath();
  g.fill();
  return toTexture(THREE, c, true);
}
