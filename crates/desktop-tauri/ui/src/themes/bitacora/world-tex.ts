/**
 * Texturas procedurales del Mundo Bitácora (lienzos 2D, sin assets): cielo estrellado con vía láctea, aurora y
 * cordilleras, suelo de campamento, veta de madera, mapas de pergamino, luna, llama, resplandor, bruma, tablón de
 * registro con letra a mano y libro abierto. Los lienzos pesados se dibujan una vez y se reutilizan.
 */
import type * as ThreeNs from 'three';
import { rand } from './world-logic.ts';

type Three = typeof ThreeNs;

/** Lienzo y contexto 2D. */
export interface Paint {
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
}

const cache = new Map<string, HTMLCanvasElement>();

/**
 * Crea un lienzo 2D.
 *
 * @param w ancho en píxeles.
 * @param h alto en píxeles.
 * @returns lienzo y contexto.
 * @throws si el navegador no ofrece contexto 2D.
 */
export function paint(w: number, h: number): Paint {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (!g) throw new Error('canvas 2d no disponible');
  return { cv, g };
}

/** Lienzo cacheado por nombre: `draw` solo se ejecuta la primera vez. */
function cached(name: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const hit = cache.get(name);
  if (hit) return hit;
  const p = paint(w, h);
  draw(p.g);
  cache.set(name, p.cv);
  return p.cv;
}

/**
 * Convierte un lienzo en textura sRGB.
 *
 * @param THREE módulo three.
 * @param cv lienzo de origen.
 * @param repeat si la textura se repite en ambos ejes.
 * @returns textura (la registra quien la llama con `own`).
 */
export function toTex(THREE: Three, cv: HTMLCanvasElement, repeat = false): ThreeNs.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.anisotropy = 4;
  return tex;
}

const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

/** Dibuja `fn` en la posición y en sus copias desplazadas, para que el lienzo case al repetirse. */
function tiled(size: number, x: number, y: number, r: number, fn: (px: number, py: number) => void): void {
  const xs = [x];
  const ys = [y];
  if (x < r) xs.push(x + size);
  if (x > size - r) xs.push(x - size);
  if (y < r) ys.push(y + size);
  if (y > size - r) ys.push(y - size);
  for (const px of xs) for (const py of ys) fn(px, py);
}

/** Veta de madera en grises (se tiñe con el color por vértice): vetas largas en vertical y algunos nudos. */
export function woodTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('wood', 128, 128, (g) => {
    g.fillStyle = '#d6d6d6';
    g.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 1) {
      const k = 170 + Math.floor(rand(x * 1.7) * 70);
      g.fillStyle = `rgba(${k},${k},${k},${0.3 + rand(x + 4) * 0.4})`;
      g.fillRect(x, 0, 1, 128);
    }
    for (let i = 0; i < 46; i += 1) {
      const x = rand(i + 3) * 128;
      g.strokeStyle = `rgba(70,70,70,${0.1 + rand(i + 9) * 0.18})`;
      g.lineWidth = 0.6 + rand(i + 12) * 0.9;
      g.beginPath();
      g.moveTo(x, 0);
      for (let y = 8; y <= 128; y += 8) g.lineTo(x + Math.sin(y * 0.09 + i) * 2.2, y);
      g.stroke();
    }
    for (let i = 0; i < 3; i += 1) {
      g.strokeStyle = 'rgba(60,60,60,0.3)';
      g.lineWidth = 1;
      g.beginPath();
      g.ellipse(18 + i * 44, 24 + rand(i) * 80, 3.4, 6.5, 0, 0, Math.PI * 2);
      g.stroke();
    }
  });
  return toTex(THREE, cv, true);
}

/** Suelo de campamento repetible: tierra azulada con manchas, briznas de hierba, guijarros y rocío. */
export function groundTexture(THREE: Three): ThreeNs.CanvasTexture {
  const S = 512;
  const cv = cached('ground', S, S, (g) => {
    g.fillStyle = '#171c3c';
    g.fillRect(0, 0, S, S);
    const tones = ['rgba(40,46,92,', 'rgba(24,52,64,', 'rgba(52,40,84,', 'rgba(14,18,40,'];
    for (let i = 0; i < 70; i += 1) {
      const r = 26 + rand(i + 1) * 70;
      const c = tones[i % tones.length];
      tiled(S, rand(i + 2) * S, rand(i + 3) * S, r, (px, py) => {
        const grad = g.createRadialGradient(px, py, 0, px, py, r);
        grad.addColorStop(0, `${c}0.34)`);
        grad.addColorStop(1, `${c}0)`);
        g.fillStyle = grad;
        g.fillRect(px - r, py - r, r * 2, r * 2);
      });
    }
    const blades = ['#27405a', '#2a5560', '#3a3a70', '#1f3350'];
    for (let i = 0; i < 900; i += 1) {
      const x = rand(i * 1.3) * S;
      const y = rand(i * 2.7 + 5) * S;
      g.strokeStyle = blades[i % blades.length];
      g.globalAlpha = 0.35 + rand(i + 8) * 0.4;
      g.lineWidth = 1;
      tiled(S, x, y, 8, (px, py) => {
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + (rand(i + 30) - 0.5) * 5, py - 4 - rand(i + 31) * 5);
        g.stroke();
      });
    }
    g.globalAlpha = 1;
    for (let i = 0; i < 46; i += 1) {
      const x = rand(i + 70) * S;
      const y = rand(i + 71) * S;
      const rx = 2 + rand(i + 72) * 3.6;
      tiled(S, x, y, rx * 2, (px, py) => {
        g.fillStyle = 'rgba(110,112,150,0.5)';
        g.beginPath();
        g.ellipse(px, py, rx, rx * 0.65, 0, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = 'rgba(8,10,28,0.5)';
        g.beginPath();
        g.ellipse(px + 1, py + rx * 0.45, rx, rx * 0.4, 0, 0, Math.PI * 2);
        g.fill();
      });
    }
    for (let i = 0; i < 70; i += 1) {
      g.fillStyle = `rgba(200,220,255,${0.12 + rand(i + 90) * 0.2})`;
      g.fillRect(Math.floor(rand(i + 91) * S), Math.floor(rand(i + 92) * S), 1, 1);
    }
  });
  return toTex(THREE, cv, true);
}

/** Cordillera de silueta, periódica en horizontal para que case en la costura de la esfera. */
function ridge(g: CanvasRenderingContext2D, W: number, base: number, amp: number, color: string, seed: number): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, base + 80);
  for (let x = 0; x <= W; x += 6) {
    const a = x / W;
    const n = Math.sin(a * Math.PI * 2 * 3 + seed) + 0.6 * Math.sin(a * Math.PI * 2 * 7 + seed * 2) + 0.35 * Math.sin(a * Math.PI * 2 * 17 + seed * 3);
    const j = (rand(Math.floor(x / 6) + seed * 100) - 0.5) * 0.35;
    g.lineTo(x, base - amp * (0.55 + 0.3 * n + j));
  }
  g.lineTo(W, base + 80);
  g.closePath();
  g.fill();
}

/** Cielo equirrectangular de 2048x1024: degradado índigo, vía láctea, aurora y dos cordilleras. */
export function skyTexture(THREE: Three, horizon: number): ThreeNs.CanvasTexture {
  const W = 2048;
  const H = 1024;
  const cv = cached('sky', W, H, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, H / 2);
    grad.addColorStop(0, '#04030e');
    grad.addColorStop(0.45, '#0a0a28');
    grad.addColorStop(0.82, '#1a1648');
    grad.addColorStop(1, css(horizon));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H / 2);
    g.fillStyle = css(horizon);
    g.fillRect(0, H / 2, W, H / 2);
    for (let i = 0; i < 14; i += 1) {
      const cx = rand(i + 5) * W;
      const cy = 120 + rand(i + 6) * 240;
      const r = 120 + rand(i + 7) * 200;
      const rg = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      rg.addColorStop(0, i % 3 === 0 ? 'rgba(70,170,180,0.07)' : 'rgba(120,90,200,0.07)');
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = rg;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    for (let i = 0; i < 3600; i += 1) {
      const x = rand(i * 1.9) * W;
      const centre = 230 + 90 * Math.sin((x / W) * Math.PI * 2 + 1);
      const y = centre + (rand(i * 3.1 + 1) + rand(i * 4.3 + 2) - 1) * 120;
      const warm = rand(i + 77) > 0.6;
      g.fillStyle = warm ? `rgba(246,238,216,${0.06 + rand(i + 3) * 0.3})` : `rgba(170,170,255,${0.05 + rand(i + 4) * 0.25})`;
      g.fillRect(x, y, 0.8 + rand(i + 5) * 1.4, 0.8 + rand(i + 6) * 1.2);
    }
    for (let x = 200; x < 1250; x += 3) {
      const top = 250 + 40 * Math.sin(x * 0.01) + 25 * Math.sin(x * 0.027);
      const len = 90 + 70 * (0.5 + 0.5 * Math.sin(x * 0.019 + 2));
      const ag = g.createLinearGradient(0, top, 0, top + len);
      ag.addColorStop(0, 'rgba(101,210,210,0)');
      ag.addColorStop(0.25, 'rgba(101,210,210,0.12)');
      ag.addColorStop(0.7, 'rgba(106,216,149,0.07)');
      ag.addColorStop(1, 'rgba(106,216,149,0)');
      g.fillStyle = ag;
      g.fillRect(x, top, 3, len);
    }
    ridge(g, W, H / 2 + 4, 62, '#1c1948', 1.3);
    ridge(g, W, H / 2 + 8, 40, '#100e2e', 4.1);
  });
  return toTex(THREE, cv);
}

/** Luna creciente con halo, en un lienzo de 256. */
export function moonTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('moon', 256, 256, (g) => {
    const halo = g.createRadialGradient(128, 128, 20, 128, 128, 128);
    halo.addColorStop(0, 'rgba(246,238,216,0.55)');
    halo.addColorStop(0.35, 'rgba(190,200,255,0.16)');
    halo.addColorStop(1, 'rgba(190,200,255,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, 256, 256);
    g.save();
    g.beginPath();
    g.arc(128, 128, 54, 0, Math.PI * 2);
    g.clip();
    g.fillStyle = '#f6eed8';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = 'rgba(160,150,120,0.35)';
    for (const [x, y, r] of [[110, 108, 9], [140, 130, 12], [118, 146, 7], [150, 100, 6]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.arc(152, 116, 48, 0, Math.PI * 2);
    g.fill();
    g.restore();
  });
  return toTex(THREE, cv);
}

/** Resplandor radial blanco (se tiñe con el color del material). */
export function glowTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('glow', 128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
  return toTex(THREE, cv);
}

/** Lengua de llama en blanco con degradado de opacidad (se tiñe con el color del material). */
export function flameTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('flame', 64, 128, (g) => {
    const grad = g.createLinearGradient(0, 128, 0, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.7)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(32, 2);
    g.bezierCurveTo(46, 40, 62, 62, 56, 96);
    g.bezierCurveTo(52, 122, 12, 122, 8, 96);
    g.bezierCurveTo(2, 64, 24, 46, 32, 2);
    g.fill();
  });
  return toTex(THREE, cv);
}

/** Bruma baja: manchas suaves blancas sobre transparente. */
export function mistTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('mist', 128, 128, (g) => {
    for (let i = 0; i < 16; i += 1) {
      const cx = 24 + rand(i + 1) * 80;
      const cy = 24 + rand(i + 2) * 80;
      const r = 20 + rand(i + 3) * 30;
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, 'rgba(255,255,255,0.22)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 128, 128);
    }
    const edge = g.createRadialGradient(64, 64, 20, 64, 64, 64);
    edge.addColorStop(0, 'rgba(0,0,0,0)');
    edge.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = edge;
    g.fillRect(0, 0, 128, 128);
  });
  return toTex(THREE, cv);
}

/** Traza una línea escrita a mano: pequeñas ondulaciones y una inclinación leve. */
function scribble(g: CanvasRenderingContext2D, x: number, y: number, len: number, seed: number): void {
  g.beginPath();
  g.moveTo(x, y);
  for (let s = 2; s <= len; s += 2) g.lineTo(x + s, y + Math.sin(s * 0.7 + seed) * 1.1 + (rand(seed + s) - 0.5) * 0.7);
  g.stroke();
}

/** Estado que decide el contenido del tablón de registro. */
export interface LogPaint {
  look: 'error' | 'working' | 'waiting' | 'idle';
  /** Paso de animación (la escritura avanza una línea cada 5 pasos). */
  step: number;
  seed: number;
  /** Color del signo de interrogación (acento del estado). */
  accent: string;
}

/**
 * Pinta el tablón de registro de una torre: líneas escritas a mano que se llenan al trabajar, un signo de
 * interrogación al esperar, tachones rojos y borde rasgado al fallar, y letra apagada en reposo.
 *
 * @param g contexto del lienzo de 64x80.
 * @param s estado a dibujar.
 */
export function paintLog(g: CanvasRenderingContext2D, s: LogPaint): void {
  const W = 64;
  const H = 80;
  g.clearRect(0, 0, W, H);
  g.fillStyle = '#4a3020';
  g.fillRect(0, 0, W, H);
  g.fillStyle = s.look === 'error' ? '#e6cfae' : '#efe0b4';
  g.fillRect(3, 3, W - 6, H - 6);
  g.fillStyle = 'rgba(120,80,40,0.13)';
  g.fillRect(3, 3, W - 6, 9);
  g.lineWidth = 1.3;
  g.lineCap = 'round';
  g.strokeStyle = s.look === 'error' ? '#8c2318' : '#33241a';
  g.globalAlpha = s.look === 'idle' ? 0.5 : 1;
  const written = Math.floor(s.step / 5);
  const frac = (s.step % 5) / 5;
  for (let r = 0; r < 7; r += 1) {
    const idx = s.look === 'working' ? written - 6 + r : r;
    const full = 18 + Math.floor(rand(s.seed * 7 + idx * 1.7) * 30);
    const last = s.look === 'working' && r === 6;
    const len = last ? Math.floor(full * frac) : full;
    if (len > 1) scribble(g, 8, 16 + r * 9, len, s.seed + idx);
    if (last) {
      g.fillStyle = '#d2691e';
      g.fillRect(8 + len, 14 + r * 9, 2, 4);
    }
  }
  g.globalAlpha = 1;
  if (s.look === 'waiting') {
    g.fillStyle = 'rgba(239,224,180,0.82)';
    g.beginPath();
    g.arc(32, 42, 21, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = s.accent;
    g.font = 'bold 40px serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('?', 32, 44);
  }
  if (s.look === 'error') {
    g.strokeStyle = '#b3261a';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(12, 20);
    g.lineTo(52, 62);
    g.moveTo(52, 20);
    g.lineTo(12, 62);
    g.stroke();
    g.globalCompositeOperation = 'destination-out';
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) g.lineTo(x, H - 3 - rand(x + s.seed) * 7);
    g.lineTo(W, H);
    g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  if (s.look === 'idle') {
    g.fillStyle = 'rgba(180,120,40,0.55)';
    g.beginPath();
    for (let k = 0; k < 10; k += 1) {
      const a = (k * Math.PI) / 5 - Math.PI / 2;
      const rad = k % 2 === 0 ? 5 : 2;
      g.lineTo(52 + Math.cos(a) * rad, 66 + Math.sin(a) * rad);
    }
    g.fill();
  }
}

/** Hoja de mapa de pergamino de 256x224: papel, manchas, curvas de nivel, ruta de puntos, brújula y marcas. */
export function sheetTexture(THREE: Three, variant: number): ThreeNs.CanvasTexture {
  const cv = cached(`sheet${variant}`, 256, 224, (g) => {
    drawSheet(g, variant);
  });
  return toTex(THREE, cv);
}

/** Contenido de una hoja de mapa (ver `sheetTexture`). */
function drawSheet(g: CanvasRenderingContext2D, v: number): void {
  const W = 256;
  const H = 224;
  const base = g.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, 170);
  base.addColorStop(0, '#f1e3b6');
  base.addColorStop(1, '#d9c28a');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 5; i += 1) {
    const x = rand(v * 9 + i) * W;
    const y = rand(v * 9 + i + 40) * H;
    const rg = g.createRadialGradient(x, y, 0, x, y, 40);
    rg.addColorStop(0, 'rgba(140,90,40,0.12)');
    rg.addColorStop(1, 'rgba(140,90,40,0)');
    g.fillStyle = rg;
    g.fillRect(x - 40, y - 40, 80, 80);
  }
  g.strokeStyle = 'rgba(120,80,40,0.12)';
  g.lineWidth = 0.6;
  for (let i = 0; i < 160; i += 1) {
    const x = rand(i + v) * W;
    const y = rand(i + 70 + v) * H;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand(i + 5) - 0.5) * 9, y + (rand(i + 6) - 0.5) * 9);
    g.stroke();
  }
  g.strokeStyle = 'rgba(110,70,35,0.5)';
  g.lineWidth = 1;
  for (let isle = 0; isle < 2; isle += 1) {
    const cx = 70 + isle * 100 + rand(v + isle) * 30;
    const cy = 90 + rand(v + isle + 9) * 40;
    for (let ring = 0; ring < 4; ring += 1) {
      const r = 34 - ring * 8 - isle * 6;
      if (r < 5) continue;
      g.beginPath();
      for (let a = 0; a <= 24; a += 1) {
        const ang = (a / 24) * Math.PI * 2;
        const rr = r * (1 + (rand(a * 3 + isle * 17 + v * 5 + ring) - 0.5) * 0.28);
        const px = cx + Math.cos(ang) * rr * 1.25;
        const py = cy + Math.sin(ang) * rr;
        if (a === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.stroke();
    }
  }
  g.strokeStyle = 'rgba(60,90,120,0.28)';
  for (let k = 0; k < 6; k += 1) {
    g.beginPath();
    g.moveTo(8, 18 + k * 6);
    g.quadraticCurveTo(30, 12 + k * 6, 50, 20 + k * 6);
    g.stroke();
  }
  g.fillStyle = 'rgba(70,50,30,0.7)';
  for (let k = 0; k < 9; k += 1) {
    const x = 20 + rand(k + v * 4) * 200;
    const y = 30 + rand(k + 20 + v) * 150;
    g.beginPath();
    g.moveTo(x - 4, y + 3);
    g.lineTo(x, y - 5);
    g.lineTo(x + 4, y + 3);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = '#a8321e';
  g.lineWidth = 1.6;
  g.setLineDash([5, 4]);
  const sx = 24 + rand(v + 2) * 24;
  const ex = 190 + rand(v + 3) * 36;
  g.beginPath();
  g.moveTo(sx, 170);
  g.bezierCurveTo(sx + 60, 40 + rand(v) * 60, ex - 70, 200, ex, 62 + rand(v + 8) * 30);
  g.stroke();
  g.setLineDash([]);
  g.lineWidth = 2.6;
  const ey = 62 + rand(v + 8) * 30;
  g.beginPath();
  g.moveTo(ex - 6, ey - 6);
  g.lineTo(ex + 6, ey + 6);
  g.moveTo(ex + 6, ey - 6);
  g.lineTo(ex - 6, ey + 6);
  g.stroke();
  g.save();
  g.translate(222, 190);
  g.strokeStyle = 'rgba(70,45,25,0.85)';
  g.fillStyle = 'rgba(70,45,25,0.85)';
  g.lineWidth = 1;
  g.beginPath();
  g.arc(0, 0, 15, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  for (let k = 0; k < 8; k += 1) {
    const a = (k * Math.PI) / 4;
    const r = k % 2 === 0 ? 15 : 5;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.fill();
  g.restore();
  g.strokeStyle = 'rgba(90,60,30,0.6)';
  g.lineWidth = 2;
  g.strokeRect(5, 5, W - 10, H - 10);
  g.lineWidth = 0.8;
  g.strokeRect(9, 9, W - 18, H - 18);
}

/** Libro abierto de 128x64: dos páginas con líneas de letra y un lazo de lectura. */
export function bookTexture(THREE: Three): ThreeNs.CanvasTexture {
  const cv = cached('book', 128, 64, (g) => {
    g.fillStyle = '#f3e6bd';
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = 'rgba(100,60,20,0.25)';
    g.fillRect(62, 0, 4, 64);
    g.strokeStyle = '#33241a';
    g.lineWidth = 1;
    for (let page = 0; page < 2; page += 1) {
      for (let r = 0; r < 8; r += 1) {
        const len = 22 + Math.floor(rand(page * 13 + r) * 24);
        scribble(g, 8 + page * 66, 9 + r * 6.4, len, page * 5 + r);
      }
    }
    g.fillStyle = '#d2691e';
    g.fillRect(100, 0, 3, 28);
  });
  return toTex(THREE, cv);
}
