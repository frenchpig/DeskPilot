/**
 * Texturas procedurales del Mundo Golpe: suelo de escenario, cúpula con silueta de papel cortado, cartel de recortes
 * (letras de nota de rescate), máscara, tarjeta de aviso, cinta de cable, tablas de escenario, telón y haces de luz.
 * Los lienzos se dibujan una vez (caché por nombre) y cada llamada devuelve una textura propia.
 */
import type * as ThreeNs from 'three';
import { hex, rand, ransomWord } from './world-logic.ts';

type Three = typeof ThreeNs;

/** Colores de los tokens `--g-*` como cadenas CSS. */
export const C = {
  ink0: '#090707', ink1: '#141110', ink2: '#231e1e', ink3: '#352e2e',
  paper: '#f9f8f5', paper2: '#dfdeda', red: '#dd0011', redHot: '#ff6a65', redDeep: '#a90000', yellow: '#f9db38',
} as const;

const FONTS = [
  "900 {s}px Anton, Impact, 'Arial Narrow Bold', sans-serif",
  "bold {s}px Georgia, 'Times New Roman', serif",
  "bold {s}px 'Courier New', monospace",
  "900 {s}px 'Arial Black', Arial, sans-serif",
];

const cache = new Map<string, HTMLCanvasElement>();

/** Lienzo 2D nuevo del tamaño dado. */
function paint(w: number, h: number): { cv: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

/** Lienzo cacheado por nombre; `draw` solo se ejecuta la primera vez. */
export function cached(name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const hit = cache.get(name);
  if (hit) return hit;
  const { cv, g } = paint(w, h);
  draw(g);
  cache.set(name, cv);
  return cv;
}

/** Textura sRGB propia sobre un lienzo; repetible si `repeat`. */
export function toTex(THREE: Three, cv: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

/** Polígono relleno a partir de pares [x, y]. */
export function poly(g: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], fill: string): void {
  g.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

/**
 * Recorte de una letra: trozo de papel irregular, ligeramente girado, con su tipografía y colores.
 *
 * @param g contexto del lienzo.
 * @param x esquina izquierda del recorte.
 * @param y esquina superior del recorte.
 * @param w ancho de la celda.
 * @param h alto de la celda.
 * @param ch carácter.
 * @param seed semilla del aspecto.
 */
export function ransomTile(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, ch: string, seed: number): void {
  const bgs = [C.paper, C.ink0, C.red, C.paper2, C.paper, C.ink2];
  const bg = bgs[Math.floor(rand(seed * 3.1) * bgs.length)];
  const light = bg === C.paper || bg === C.paper2;
  const fg = light ? (rand(seed * 1.7) > 0.5 ? C.ink0 : C.red) : C.paper;
  const j = (k: number): number => (rand(seed * 9.3 + k) - 0.5) * Math.min(w, h) * 0.12;
  g.save();
  g.translate(x + w / 2, y + h / 2);
  g.rotate((rand(seed * 2.9) - 0.5) * 0.2);
  poly(g, [[-w / 2 + j(1), -h / 2 + j(2)], [w / 2 + j(3), -h / 2 + j(4)], [w / 2 + j(5), h / 2 + j(6)], [-w / 2 + j(7), h / 2 + j(8)]], bg);
  g.strokeStyle = 'rgba(0,0,0,0.45)';
  g.lineWidth = 1;
  g.stroke();
  const size = Math.min(h * 0.82, w * 1.15);
  g.font = FONTS[Math.floor(rand(seed * 4.4) * FONTS.length)].replace('{s}', String(Math.round(size)));
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = fg;
  g.fillText(ch, 0, h * 0.04);
  g.restore();
}

/** Una línea de recortes centrada en (cx, cy); cada celda mide `cw × ch`. */
export function ransomLine(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, cw: number, ch: number, seed: number): void {
  const chars = [...text];
  const x0 = cx - (chars.length * cw) / 2;
  chars.forEach((c, i) => {
    if (c !== ' ') ransomTile(g, x0 + i * cw, cy - ch / 2, cw - 1, ch, c, seed * 31 + i * 7.7);
  });
}

/** Fondo de pantalla: degradado casi negro con un fondo rojo oscuro hacia el horizonte. */
export function skyTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const { cv, g } = paint(4, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#0a0405');
  grad.addColorStop(0.6, '#13060a');
  grad.addColorStop(1, hex(horizon));
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 256);
  return toTex(THREE, cv);
}

/** Suelo de escenario repetible: negro con tramas diagonales rojas, puntos de trama y grano. */
export function floorTexture(THREE: Three, base: number): ThreeNs.CanvasTexture {
  const cv = cached(`floor${base}`, 256, 256, (g) => {
    g.fillStyle = hex(base);
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(150,10,22,0.2)';
    g.lineWidth = 3;
    for (let k = -256; k <= 256; k += 32) {
      g.beginPath();
      g.moveTo(k, 0);
      g.lineTo(k + 256, 256);
      g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 8; y < 256; y += 16) for (let x = 8; x < 256; x += 16) g.fillRect(x, y, 1.5, 1.5);
    for (let i = 0; i < 380; i += 1) {
      g.fillStyle = `rgba(${rand(i) > 0.7 ? '200,20,30' : '255,255,255'},${0.03 + rand(i + 5) * 0.06})`;
      g.fillRect(Math.floor(rand(i + 1) * 256), Math.floor(rand(i + 2) * 256), 2, 1);
    }
  });
  return toTex(THREE, cv, true);
}

/** Cúpula 2048×512: resplandor rojo, rayos, tramas y siluetas de paneles cortados con el cartel «GOLPE DE TEATRO». */
export function domeTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('dome', 2048, 512, (g) => {
    const sky = g.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#060303');
    sky.addColorStop(0.55, '#1a0509');
    sky.addColorStop(0.82, '#6a050e');
    sky.addColorStop(0.84, '#090707');
    sky.addColorStop(1, '#090707');
    g.fillStyle = sky;
    g.fillRect(0, 0, 2048, 512);
    for (let i = 0; i < 14; i += 1) {
      const x = rand(i + 11) * 2048;
      const w = 16 + rand(i + 12) * 60;
      poly(g, [[x, 427], [x + w, 427], [x + w + 190 + rand(i) * 260, 0], [x + 150, 0]], `rgba(221,0,17,${0.05 + rand(i + 13) * 0.08})`);
    }
    for (let y = 190; y < 420; y += 12) {
      const r = 4.2 * (1 - (420 - y) / 240 + 0.1) * (1 - (y - 190) / 260);
      g.fillStyle = 'rgba(221,0,17,0.34)';
      for (let x = (y / 12) % 2 ? 7 : 0; x < 2048; x += 14) {
        g.beginPath();
        g.arc(x, y, Math.max(0.4, r), 0, Math.PI * 2);
        g.fill();
      }
    }
    for (const [layer, color, rim] of [[0, '#1b080b', '#5a0a12'], [1, '#090707', '#dd0011']] as const) {
      let x = rand(layer + 40) * 60;
      for (let i = 0; x < 2048; i += 1) {
        const w = 50 + rand(i * 3 + layer) * 90;
        const hgt = (layer ? 36 : 70) + rand(i * 7 + layer) * (layer ? 120 : 150);
        const skew = (rand(i * 5 + layer) - 0.5) * 60;
        poly(g, [[x, 440], [x, 427 - hgt], [x + w, 427 - hgt + skew], [x + w, 440]], color);
        g.strokeStyle = rim;
        g.lineWidth = layer ? 3 : 2;
        g.beginPath();
        g.moveTo(x, 427 - hgt);
        g.lineTo(x + w, 427 - hgt + skew);
        g.stroke();
        x += w + 4;
      }
    }
    ransomLine(g, 'GOLPE DE TEATRO', 1024, 250, 18, 44, 3);
    ransomLine(g, 'TELON', 0, 280, 20, 48, 5);
    ransomLine(g, 'TELON', 2048, 280, 20, 48, 5);
    ransomLine(g, 'ACTO I', 512, 270, 20, 46, 8);
    ransomLine(g, 'AVISO', 1536, 270, 20, 46, 9);
  });
  const tex = toTex(THREE, cv, true);
  tex.repeat.x = -1;
  return tex;
}

/** Cartel de recortes 256×512: ocho filas de palabras de nota de rescate; `seed` cambia las palabras y los recortes. */
export function headlineTexture(THREE: Three, seed: number): ThreeNs.CanvasTexture {
  const cv = cached(`headline${seed}`, 256, 512, (g) => {
    g.fillStyle = C.ink0;
    g.fillRect(0, 0, 256, 512);
    for (let r = 0; r < 8; r += 1) {
      const word = ransomWord(seed, r);
      const cw = Math.min(64, Math.floor(252 / word.length));
      ransomLine(g, word, 128, r * 64 + 32, cw, 60, seed * 13 + r);
    }
  });
  return toTex(THREE, cv, true);
}

/** Número de variantes de cartel que se reparten entre las torres. */
export const HEADLINE_VARIANTS = 4;

/** Rostro de la máscara 256×320 (proyección frontal): papel blanco, ojos rasgados, trazos rojos y sonrisa. */
export function maskTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('mask', 256, 320, (g) => {
    const face = g.createRadialGradient(128, 140, 20, 128, 170, 210);
    face.addColorStop(0, '#ffffff');
    face.addColorStop(1, '#d4d0ca');
    g.fillStyle = face;
    g.fillRect(0, 0, 256, 320);
    const both = (pts: readonly (readonly [number, number])[], fill: string): void => {
      poly(g, pts, fill);
      poly(g, pts.map(([x, y]) => [256 - x, y] as const), fill);
    };
    both([[26, 104], [118, 136], [116, 146], [22, 114]], C.red);
    both([[32, 124], [116, 154], [108, 178], [44, 158]], C.ink0);
    both([[34, 166], [100, 190], [96, 200], [28, 176]], C.red);
    poly(g, [[128, 40], [146, 70], [128, 100], [110, 70]], C.red);
    g.strokeStyle = 'rgba(40,30,30,0.35)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(128, 150);
    g.lineTo(134, 222);
    g.lineTo(118, 226);
    g.stroke();
    g.strokeStyle = C.ink0;
    g.lineWidth = 5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(78, 262);
    g.quadraticCurveTo(128, 290, 178, 262);
    g.stroke();
    g.strokeStyle = C.red;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(58, 220);
    g.lineTo(84, 250);
    g.moveTo(198, 220);
    g.lineTo(172, 250);
    g.stroke();
  });
  return toTex(THREE, cv);
}

/** Brillo almendrado de un ojo de la máscara (blanco, tintado por el material). */
export function eyeTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('eye', 64, 32, (g) => {
    const grad = g.createRadialGradient(32, 16, 1, 32, 16, 30);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 32);
  });
  return toTex(THREE, cv);
}

/** Tarjeta de aviso 128×80: papel blanco con franja roja en diagonal, emblema de máscara y líneas de texto. */
export function cardTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('card', 128, 80, (g) => {
    g.fillStyle = C.paper;
    g.fillRect(0, 0, 128, 80);
    poly(g, [[0, 80], [34, 0], [74, 0], [40, 80]], C.red);
    poly(g, [[46, 80], [80, 0], [86, 0], [52, 80]], C.ink0);
    poly(g, [[92, 18], [118, 18], [114, 42], [105, 52], [96, 42]], C.ink0);
    poly(g, [[96, 27], [104, 31], [101, 34], [95, 31]], C.paper);
    poly(g, [[114, 27], [106, 31], [109, 34], [115, 31]], C.paper);
    g.fillStyle = C.ink0;
    g.fillRect(92, 60, 28, 4);
    g.fillRect(92, 68, 18, 3);
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.strokeRect(0.5, 0.5, 127, 79);
  });
  return toTex(THREE, cv);
}

/** Cinta de cable 128×16: negro con filos rojos y flechas oblicuas blancas y rojas (repetible en U). */
export function tapeTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('tape', 128, 16, (g) => {
    g.fillStyle = C.ink1;
    g.fillRect(0, 0, 128, 16);
    g.fillStyle = C.red;
    g.fillRect(0, 0, 128, 2);
    g.fillRect(0, 14, 128, 2);
    for (let i = 0; i < 4; i += 1) {
      const x = i * 32;
      poly(g, [[x + 4, 13], [x + 12, 3], [x + 22, 3], [x + 14, 13]], i % 2 ? C.redHot : C.paper);
    }
  });
  return toTex(THREE, cv, true);
}

/** Tablas de escenario 256×128 (3 × 1,5 unidades): madera negra, banda roja oblicua con trama y filete blanco. */
export function stageTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('stage', 256, 128, (g) => {
    for (let r = 0; r < 4; r += 1) {
      g.fillStyle = ['#17120f', '#1d1714', '#130f0e', '#1a1513'][r];
      g.fillRect(0, r * 32, 256, 32);
      g.fillStyle = 'rgba(0,0,0,0.7)';
      g.fillRect(0, r * 32, 256, 1.5);
      g.fillRect(Math.floor(rand(r + 20) * 256), r * 32, 1.5, 32);
    }
    poly(g, [[58, 128], [112, 0], [156, 0], [102, 128]], 'rgba(221,0,17,0.92)');
    poly(g, [[116, 128], [166, 0], [172, 0], [122, 128]], C.paper);
    g.fillStyle = 'rgba(221,0,17,0.55)';
    for (let y = 4; y < 128; y += 8) {
      for (let x = 190 + ((y / 8) % 2 ? 4 : 0) - (y * 0.4); x < 250; x += 8) {
        g.beginPath();
        g.arc(x, y, Math.max(0.5, 2.6 * (1 - (x - 180 + y * 0.4) / 80)), 0, Math.PI * 2);
        g.fill();
      }
    }
  });
  return toTex(THREE, cv, true);
}

/** Estrella de ocho puntas con aro rojo para la tapa del podio de la raíz (256×256). */
export function starTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('star', 256, 256, (g) => {
    g.fillStyle = C.ink0;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = C.red;
    g.lineWidth = 12;
    g.beginPath();
    g.arc(128, 128, 112, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    for (let i = 0; i < 16; i += 1) {
      const r = i % 2 ? 40 : 104;
      const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
      g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
    }
    g.closePath();
    g.fillStyle = C.paper;
    g.fill();
    g.beginPath();
    g.arc(128, 128, 26, 0, Math.PI * 2);
    g.fillStyle = C.red;
    g.fill();
  });
  return toTex(THREE, cv);
}

/** Pliegues de telón de terciopelo rojo 256×64 (repetible en U). */
export function curtainTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('curtain', 256, 64, (g) => {
    for (let x = 0; x < 256; x += 1) {
      const s = 0.5 + 0.5 * Math.cos((x / 256) * Math.PI * 2 * 8 + 0.6);
      g.fillStyle = `rgb(${Math.round(34 + 150 * s * s)},${Math.round(2 + 6 * s)},${Math.round(8 + 12 * s)})`;
      g.fillRect(x, 0, 1, 64);
    }
    const shade = g.createLinearGradient(0, 0, 0, 64);
    shade.addColorStop(0, 'rgba(0,0,0,0.75)');
    shade.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.fillStyle = shade;
    g.fillRect(0, 0, 256, 64);
  });
  return toTex(THREE, cv, true);
}

/** Degradado vertical de un haz de foco: intenso en el vértice (arriba del lienzo) y suave hacia la base. */
export function beamTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('beam', 4, 64, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0.08)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 64);
  });
  return toTex(THREE, cv);
}

/** Resplandor radial blanco (charco de luz sobre el suelo). */
export function glowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('glow', 64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 1, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.45, 'rgba(255,255,255,0.3)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
  return toTex(THREE, cv);
}
