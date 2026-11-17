/**
 * Lienzos del grabador de CD del Ship it de Llama: metal cepillado, cara de datos del CD-R (tinte verde azulado con
 * irisación), barra de marca, pantalla LCD frontal, fondo del visualizador de la tapa y placa de latón del disco de
 * oro. Sin DOM (vitest en Node) no se crea ningún lienzo y las piezas quedan con su color plano.
 */
import type * as ThreeNs from 'three';
import { AMBER, LCD_GREEN, WARN, css, rand } from './world-tex.ts';

type Three = typeof ThreeNs;

/** Lienzo vivo con su textura (las pantallas que se repintan). */
export interface Painter {
  g: CanvasRenderingContext2D;
  tex: ThreeNs.CanvasTexture;
  w: number;
  h: number;
}

/** Tinta de una pantalla según el estado. */
export type Ink = 'ok' | 'warn' | 'error' | 'gold';

const INK: Record<Ink, number> = { ok: LCD_GREEN, warn: AMBER, error: WARN, gold: 0xffd65a };
const BANDS = ['60', '170', '310', '600', '1K', '3K', '6K', '12K', '14K', '16K'];

/** Hay DOM para pintar lienzos. */
export function canPaint(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

/** Lienzo 2D, o `null` sin DOM o sin contexto. */
function sheet(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } | null {
  if (!canPaint()) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  return g ? { c, g } : null;
}

/** Textura sRGB a partir de un lienzo. */
function toTexture(THREE: Three, c: HTMLCanvasElement): ThreeNs.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Metal cepillado claro (se tiñe con el color del material). */
export function brushedTexture(THREE: Three): ThreeNs.CanvasTexture | null {
  const s = sheet(64, 64);
  if (!s) return null;
  const { c, g } = s;
  g.fillStyle = '#d6dce2';
  g.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 1) {
    g.fillStyle = rand(y + 31) > 0.5 ? `rgba(20,30,40,${0.05 + rand(y + 7) * 0.16})` : `rgba(255,255,255,${0.05 + rand(y + 11) * 0.14})`;
    g.fillRect(0, y, 64, 1);
  }
  return toTexture(THREE, c);
}

/**
 * Cara de datos de un CD-R: tinte cian verdoso, surcos finos, dos lóbulos irisados y el anillo transparente del centro.
 *
 * @returns textura para la tapa superior del cilindro, o `null` sin DOM.
 */
export function discTexture(THREE: Three): ThreeNs.CanvasTexture | null {
  const s = sheet(256, 256);
  if (!s) return null;
  const { c, g } = s;
  const grad = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  grad.addColorStop(0, '#cfe9e4');
  grad.addColorStop(0.45, '#7fd0c0');
  grad.addColorStop(0.8, '#5fb8b0');
  grad.addColorStop(1, '#9fe0d8');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(128, 128, 127, 0, Math.PI * 2);
  g.fill();
  const hues = ['rgba(255,90,140,0.35)', 'rgba(255,220,80,0.35)', 'rgba(90,248,127,0.35)', 'rgba(80,160,255,0.35)', 'rgba(190,90,255,0.35)'];
  for (const base of [-0.35, Math.PI - 0.35]) {
    hues.forEach((h, i) => {
      g.fillStyle = h;
      g.beginPath();
      g.moveTo(128, 128);
      g.arc(128, 128, 126, base + i * 0.09, base + i * 0.09 + 0.12);
      g.fill();
    });
  }
  g.strokeStyle = 'rgba(10,40,40,0.14)';
  for (let r = 36; r < 126; r += 3) {
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = 'rgba(220,235,240,0.85)';
  g.beginPath();
  g.arc(128, 128, 34, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(120,140,150,0.9)';
  g.lineWidth = 2;
  for (const r of [34, 24]) {
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = '#5a6870';
  g.font = 'bold 9px monospace';
  g.textAlign = 'center';
  g.fillText('CD-R 74', 128, 112);
  return toTexture(THREE, c);
}

/** Barra de marca del grabador: degradado verde azulado como la barra de título del reproductor. */
export function brandTexture(THREE: Three, label: string): ThreeNs.CanvasTexture | null {
  const s = sheet(512, 24);
  if (!s) return null;
  const { c, g } = s;
  const grad = g.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#0d4a52');
  grad.addColorStop(1, '#1a8a7a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 24);
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.fillRect(0, 0, 512, 1);
  g.fillStyle = '#c8f5e0';
  g.font = 'bold 15px monospace';
  g.textBaseline = 'middle';
  g.fillText(label, 10, 13);
  for (let i = 0; i < 3; i += 1) g.fillRect(468 + i * 13, 7, 9, 9);
  return toTexture(THREE, c);
}

/** Pantalla que se repinta por estado; `null` sin DOM. */
export function painter(THREE: Three, w: number, h: number): Painter | null {
  const s = sheet(w, h);
  if (!s) return null;
  return { g: s.g, tex: toTexture(THREE, s.c), w, h };
}

/**
 * Pinta la LCD frontal: mensaje grande, velocidad, contador de pistas y barra de progreso por bloques.
 *
 * @param p pantalla.
 * @param text mensaje principal.
 * @param progress 0–1 de la grabación (negativo = sin barra).
 * @param ink tinta del estado.
 * @param lit si el texto está encendido (parpadeo a golpes).
 */
export function paintFrontLcd(p: Painter, text: string, progress: number, ink: Ink, lit: boolean): void {
  const { g, w, h } = p;
  const color = css(INK[ink]);
  g.fillStyle = ink === 'error' ? '#1c0604' : '#02100a';
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
  g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 6;
  g.textBaseline = 'middle';
  g.font = 'bold 26px monospace';
  if (lit) g.fillText(text, 10, h * 0.36);
  g.font = 'bold 15px monospace';
  g.fillText('4X  44.1kHz', w - 128, h * 0.3);
  g.shadowBlur = 0;
  if (progress < 0) return;
  const blocks = 24;
  const on = Math.round(Math.min(1, progress) * blocks);
  const bw = (w - 120) / blocks;
  for (let i = 0; i < blocks; i += 1) {
    g.fillStyle = i < on ? color : 'rgba(90,248,127,0.12)';
    g.fillRect(10 + i * bw, h * 0.66, bw - 3, h * 0.2);
  }
  g.fillStyle = color;
  g.font = 'bold 18px monospace';
  g.fillText(`${String(Math.round(Math.min(1, progress) * 100)).padStart(3, ' ')}%`, w - 100, h * 0.76);
}

/**
 * Pinta el fondo del visualizador de la tapa: retícula, etiquetas de banda y la línea de estado de arriba.
 *
 * @param p pantalla.
 * @param title texto de estado.
 * @param ink tinta.
 */
export function paintScreen(p: Painter, title: string, ink: Ink): void {
  const { g, w, h } = p;
  const color = css(INK[ink]);
  g.fillStyle = ink === 'error' ? '#160604' : '#02100a';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = ink === 'error' ? 'rgba(255,90,60,0.22)' : 'rgba(90,248,127,0.2)';
  g.lineWidth = 1;
  for (let y = 40; y < h - 20; y += 22) {
    g.beginPath();
    g.moveTo(8, y);
    g.lineTo(w - 8, y);
    g.stroke();
  }
  g.fillStyle = 'rgba(0,0,0,0.3)';
  for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
  g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 8;
  g.font = 'bold 22px monospace';
  g.textBaseline = 'middle';
  g.fillText(title, 12, 18);
  g.shadowBlur = 0;
  g.font = '11px monospace';
  g.fillStyle = 'rgba(200,255,220,0.75)';
  BANDS.forEach((b, i) => g.fillText(b, 14 + i * ((w - 28) / BANDS.length), h - 10));
}

/** Placa de latón grabada del disco de oro. */
export function plateTexture(THREE: Three, lines: readonly [string, string]): ThreeNs.CanvasTexture | null {
  const s = sheet(256, 64);
  if (!s) return null;
  const { c, g } = s;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#f6dc8a');
  grad.addColorStop(0.5, '#c9a040');
  grad.addColorStop(1, '#8a6a20');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 64);
  g.strokeStyle = '#5a4210';
  g.lineWidth = 3;
  g.strokeRect(4, 4, 248, 56);
  g.fillStyle = '#3a2a08';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 20px serif';
  g.fillText(lines[0], 128, 24);
  g.font = 'bold 13px monospace';
  g.fillText(lines[1], 128, 46);
  return toTexture(THREE, c);
}
