/**
 * Texturas procedurales del Mundo Goo, dibujadas una vez en lienzos: entorno de estudio (reflejos del mercurio y
 * cielo), piedra pulida (suelo y losas), cáusticas, grietas de arcilla, destellos de lente, brillos suaves,
 * haces de luz y estelas de flujo. Todo es determinista (sin `Math.random`).
 */
import type * as ThreeNs from 'three';

type Three = typeof ThreeNs;

/** Lienzo 2D del tamaño dado. */
function paint(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

/** Convierte un lienzo en textura sRGB, repetible si `repeat`. */
function toTex(THREE: Three, cv: HTMLCanvasElement, repeat: boolean): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Hash entero determinista en [0,1) de una celda. */
function ihash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Ruido de valor suave que se repite cada `period` celdas (la textura resultante encaja consigo misma). */
function noise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = ihash(x0, y0, seed) + (ihash(x1, y0, seed) - ihash(x0, y0, seed)) * sx;
  const b = ihash(x0, y1, seed) + (ihash(x1, y1, seed) - ihash(x0, y1, seed)) * sx;
  return a + (b - a) * sy;
}

/** Ruido fractal repetible: `u`,`v` en [0,1), `base` celdas por lado en la primera octava. */
function fbm(u: number, v: number, base: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = base;
  for (let o = 0; o < octaves; o += 1) {
    sum += amp * noise(u * freq, v * freq, freq, seed + o);
    amp *= 0.5;
    freq *= 2;
  }
  return sum;
}

/** Piedra pulida repetible: moteado, vetas finas y destellos de mica. `veins` 0..1 controla las vetas. */
function stoneCanvas(size: number, rgb: readonly [number, number, number], veins: number, seed: number): HTMLCanvasElement {
  const { cv, g } = paint(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      const mottle = fbm(u, v, 3, 4, seed);
      const warp = fbm(u, v, 2, 3, seed + 9) * 0.35;
      const ridge = 1 - Math.abs(2 * fbm(u + warp, v + warp, 2, 4, seed + 3) - 1);
      const vein = Math.pow(ridge, 14) * 0.5 * veins;
      const mica = ihash(x, y, seed + 5) > 0.9965 ? 0.45 : 0;
      const k = 0.7 + mottle * 0.7 + vein + mica;
      const at = (y * size + x) * 4;
      img.data[at] = Math.min(255, rgb[0] * k);
      img.data[at + 1] = Math.min(255, rgb[1] * k);
      img.data[at + 2] = Math.min(255, rgb[2] * k * (1 + vein * 0.6));
      img.data[at + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return cv;
}

/** Piedra de las losas y pedestales (repetible). */
export function stoneTexture(THREE: Three): ThreeNs.CanvasTexture {
  return toTex(THREE, stoneCanvas(256, [58, 58, 70], 1, 11), true);
}

/** Suelo de piedra pulida, más oscuro que las losas (repetible). */
export function floorTexture(THREE: Three, base: number): ThreeNs.CanvasTexture {
  const rgb: [number, number, number] = [(base >> 16) & 255, (base >> 8) & 255, base & 255];
  return toTex(THREE, stoneCanvas(512, [rgb[0] * 2.4, rgb[1] * 2.4, rgb[2] * 2.4], 0.7, 37), true);
}

/** Rectángulo con borde difuminado (varias pasadas de alfa creciente hacia el centro). */
function feather(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, alpha: number, passes: number): void {
  g.fillStyle = color;
  for (let i = passes; i >= 0; i -= 1) {
    const grow = i * 3;
    g.globalAlpha = alpha / (passes + 1) * 1.6;
    g.fillRect(x - grow, y - grow, w + grow * 2, h + grow * 2);
  }
  g.globalAlpha = 1;
}

/** Mancha circular difuminada. */
function blob(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, alpha: number): void {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = alpha;
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.globalAlpha = 1;
}

/**
 * Estudio equirectangular: horizonte frío, cajas de luz, tiras y focos de lente sobre un suelo oscuro. Lo usan el
 * mercurio (reflejos) y la cúpula del cielo, así lo que se ve en el fondo es lo que refleja la esfera.
 */
export function envTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(1024, 512);
  const grad = g.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#141a26');
  grad.addColorStop(0.3, '#2a3344');
  grad.addColorStop(0.46, '#566680');
  grad.addColorStop(0.495, '#8a9ab4');
  grad.addColorStop(0.5, `#${horizon.toString(16).padStart(6, '0')}`);
  grad.addColorStop(0.56, '#262e3c');
  grad.addColorStop(1, '#10131b');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 512);
  blob(g, 512, 400, 230, '#5a6a82', 0.6);
  blob(g, 150, 360, 150, '#46546a', 0.55);
  blob(g, 840, 380, 130, '#3d5a6a', 0.5);
  feather(g, 190, 112, 230, 110, '#f4f9ff', 1, 10);
  feather(g, 640, 80, 260, 22, '#bff4ff', 1, 6);
  feather(g, 900, 40, 56, 170, '#5addeb', 0.95, 6);
  feather(g, 420, 230, 110, 24, '#d6ecf2', 0.9, 5);
  feather(g, 760, 232, 90, 20, '#c8d8ff', 0.8, 5);
  feather(g, 30, 196, 70, 36, '#ffffff', 0.8, 5);
  g.fillStyle = 'rgba(3,3,6,0.85)';
  g.fillRect(330, 70, 38, 150);
  g.fillRect(700, 150, 28, 90);
  blob(g, 480, 150, 26, '#ffffff', 0.9);
  blob(g, 990, 90, 22, '#5addeb', 0.9);
  const tex = toTex(THREE, cv, false);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

/** Cáusticas repetibles: aristas brillantes de un teselado de Voronoi (luz que se tuerce al pasar por el mercurio). */
export function causticTexture(THREE: Three): ThreeNs.CanvasTexture {
  const size = 256;
  const cells = 6;
  const { cv, g } = paint(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const px = (x / size) * cells;
      const py = (y / size) * cells;
      const ci = Math.floor(px);
      const cj = Math.floor(py);
      let d1 = 9;
      let d2 = 9;
      for (let j = -1; j <= 1; j += 1) {
        for (let i = -1; i <= 1; i += 1) {
          const wx = (((ci + i) % cells) + cells) % cells;
          const wy = (((cj + j) % cells) + cells) % cells;
          const fx = ci + i + ihash(wx, wy, 3);
          const fy = cj + j + ihash(wx, wy, 8);
          const d = Math.hypot(px - fx, py - fy);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
        }
      }
      const edge = Math.max(0, 1 - (d2 - d1) * 3.4);
      const v = Math.round(Math.pow(edge, 3) * 255);
      const at = (y * size + x) * 4;
      img.data[at] = v;
      img.data[at + 1] = v;
      img.data[at + 2] = v;
      img.data[at + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return toTex(THREE, cv, true);
}

/** Camino quebrado y determinista de una grieta: `steps` tramos desde (`x0`, `y0`) con deriva hacia abajo. */
function crackPath(g: CanvasRenderingContext2D, x0: number, y0: number, steps: number, seed: number): void {
  let x = x0;
  let y = y0;
  g.beginPath();
  g.moveTo(x, y);
  for (let i = 0; i < steps; i += 1) {
    x += (ihash(i, seed, 1) - 0.5) * 26;
    y += 8 + ihash(i, seed, 2) * 14;
    g.lineTo(x, y);
  }
  g.stroke();
}

/** Grietas equirectangulares sobre fondo transparente: borde oscuro y filo de luz cálida, como las de la mascota. */
export function crackTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(512, 256);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let c = 0; c < 6; c += 1) {
    const x0 = 40 + c * 84;
    const y0 = 46 + ihash(c, 4, 7) * 40;
    g.strokeStyle = 'rgba(22,12,8,0.95)';
    g.lineWidth = 4.5;
    crackPath(g, x0, y0, 9, c + 1);
    crackPath(g, x0 + 30, y0 + 70, 4, c + 11);
    g.strokeStyle = 'rgba(255,214,160,0.9)';
    g.lineWidth = 1.1;
    crackPath(g, x0 + 1.5, y0 + 1, 9, c + 1);
  }
  return toTex(THREE, cv, false);
}

/** Resplandor radial (blanco al centro, negro en el borde) para mezcla aditiva. */
export function glowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.25, '#9a9a9a');
  grad.addColorStop(0.6, '#2a2a2a');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return toTex(THREE, cv, false);
}

/** Punto suave y pequeño para las motas de luz. */
export function dotTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(32, 32);
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.4, '#777');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  return toTex(THREE, cv, false);
}

/** Destello de lente: núcleo, anillo, rayos en estrella y estela anamórfica horizontal (mezcla aditiva). */
export function flareTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(256, 256);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'lighter';
  const streak = g.createLinearGradient(0, 0, 256, 0);
  streak.addColorStop(0, '#000');
  streak.addColorStop(0.5, '#cfeff4');
  streak.addColorStop(1, '#000');
  g.fillStyle = streak;
  g.fillRect(0, 125, 256, 6);
  g.strokeStyle = '#2d5a60';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(128, 128, 78, 0, Math.PI * 2);
  g.stroke();
  for (let r = 0; r < 3; r += 1) {
    g.save();
    g.translate(128, 128);
    g.rotate((r * Math.PI) / 3 + 0.2);
    const ray = g.createLinearGradient(-120, 0, 120, 0);
    ray.addColorStop(0, '#000');
    ray.addColorStop(0.5, '#6aa6ae');
    ray.addColorStop(1, '#000');
    g.fillStyle = ray;
    g.fillRect(-120, -1, 240, 2);
    g.restore();
  }
  const core = g.createRadialGradient(128, 128, 0, 128, 128, 60);
  core.addColorStop(0, '#fff');
  core.addColorStop(0.18, '#aef1f8');
  core.addColorStop(0.5, '#1d4c52');
  core.addColorStop(1, '#000');
  g.fillStyle = core;
  g.fillRect(0, 0, 256, 256);
  return toTex(THREE, cv, false);
}

/** Haz de luz vertical: intensa arriba y apagada abajo (mezcla aditiva). */
export function beamTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(4, 128);
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.5, '#3c3c3c');
  grad.addColorStop(1, '#000');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 128);
  return toTex(THREE, cv, false);
}

/** Estela de flujo repetible: dos destellos con cola larga a lo largo de la cinta. */
export function flowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const { cv, g } = paint(128, 8);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 128, 8);
  for (let s = 0; s < 2; s += 1) {
    const x = s * 64;
    const grad = g.createLinearGradient(x, 0, x + 56, 0);
    grad.addColorStop(0, '#000');
    grad.addColorStop(0.85, '#7fdde8');
    grad.addColorStop(1, '#fff');
    g.fillStyle = grad;
    g.fillRect(x, 2, 56, 4);
  }
  return toTex(THREE, cv, true);
}
