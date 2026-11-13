/**
 * Texturas procedurales del Mundo CRT: texto de terminal que desfila, viñeta con líneas de barrido, banda de refresco,
 * flujo de bits de los cables y paneles del mainframe. Los lienzos se dibujan una vez y se reutilizan.
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Líneas de texto del lienzo de pantalla. */
export const SCREEN_ROWS = 28;

const canvases = new Map<string, HTMLCanvasElement>();

/** Pseudoaleatorio determinista en [0,1). */
export function rand(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Lienzo 2D cacheado por nombre; `draw` solo se ejecuta la primera vez. */
function cached(name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const hit = canvases.get(name);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  draw(g);
  canvases.set(name, cv);
  return cv;
}

/** Textura sRGB propia (una por llamada) a partir de un lienzo cacheado. */
function tex(THREE: Three, cv: HTMLCanvasElement, repeat: boolean): ThreeNs.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}

const GLYPHS = '0123456789ABCDEF<>/{}$#=+-*';

/** Texto de terminal en blanco sobre negro (se tiñe con el color del material). */
export function screenTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('screen', 140, SCREEN_ROWS * 10, (g) => {
    g.fillStyle = '#050300';
    g.fillRect(0, 0, 140, SCREEN_ROWS * 10);
    g.font = '9px monospace';
    g.textBaseline = 'top';
    for (let r = 0; r < SCREEN_ROWS; r += 1) {
      const indent = Math.floor(rand(r * 3.1) * 4) * 2;
      const len = 6 + Math.floor(rand(r * 7.7) * 12);
      let line = rand(r * 1.9) > 0.7 ? '> ' : '  '.repeat(indent / 2);
      for (let c = 0; c < len; c += 1) line += rand(r * 40 + c) > 0.82 ? ' ' : GLYPHS[Math.floor(rand(r * 91 + c * 3.7) * GLYPHS.length)];
      g.fillStyle = rand(r * 5.3) > 0.8 ? '#ffffff' : '#b8b8b8';
      g.fillText(line, 3, r * 10);
    }
  });
  return tex(THREE, cv, true);
}

/** Viñeta oscura en las esquinas con líneas de barrido (alfa sobre el tubo). */
export function vignetteTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('vignette', 64, 128, (g) => {
    const grad = g.createRadialGradient(32, 64, 18, 32, 64, 78);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.7, 'rgba(0,0,0,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0.85)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 128);
    g.fillStyle = 'rgba(0,0,0,0.32)';
    for (let y = 0; y < 128; y += 3) g.fillRect(0, y, 64, 1);
  });
  return tex(THREE, cv, false);
}

/** Banda de refresco: degradado vertical blanco con pico central. */
export function bandTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('band', 4, 32, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.35)');
    grad.addColorStop(0.9, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 32);
  });
  return tex(THREE, cv, false);
}

/** Resplandor radial blanco (luz del tubo proyectada sobre el suelo). */
export function glowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('glow', 64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.25)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
  return tex(THREE, cv, false);
}

/** Flujo de bits (rectángulos de longitud variable) para los cables; repetible en U. */
export function flowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('flow', 128, 8, (g) => {
    g.clearRect(0, 0, 128, 8);
    let x = 0;
    for (let i = 0; x < 128; i += 1) {
      const w = 4 + Math.floor(rand(i * 2.3) * 14);
      if (rand(i * 8.1) > 0.35) {
        g.fillStyle = rand(i * 1.3) > 0.8 ? '#ffffff' : 'rgba(255,255,255,0.6)';
        g.fillRect(x, 1, Math.min(w, 128 - x), 6);
      }
      x += w + 3;
    }
  });
  return tex(THREE, cv, true);
}

/** Panel de consola del mainframe: filas de datos, barras y rejilla (blanco sobre negro). */
export function consoleTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('console', 128, 128, (g) => {
    g.fillStyle = '#050300';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#ffffff';
    g.font = '8px monospace';
    g.textBaseline = 'top';
    for (let r = 0; r < 8; r += 1) g.fillText(`R${r} ${(rand(r * 3) * 65535 | 0).toString(16).toUpperCase().padStart(4, '0')} ${'|'.repeat(1 + (rand(r) * 12 | 0))}`, 4, 4 + r * 10);
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.strokeRect(4, 88, 120, 34);
    for (let i = 0; i < 24; i += 1) g.fillRect(6 + i * 5, 120 - rand(i * 4.1) * 30, 3, rand(i * 4.1) * 30);
  });
  return tex(THREE, cv, true);
}
