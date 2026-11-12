/**
 * Dibujo de la pantalla LCD de los decks Llama (torres y reproductor raíz): fósforo verde con reloj, estado,
 * espectro con picos y texto que se desplaza. Todo sobre un lienzo 2D que se vuelca a una textura.
 */
import { AMBER, LCD_GREEN, WARN, css, rand } from './world-tex.ts';

/** Estado que refleja la pantalla. */
export type LcdMode = 'play' | 'pause' | 'stop' | 'error';

const TITLES = ['LLAMA ACTUALIZA', 'DJ MIDI MIX', 'WHIPPING THE', 'LLAMA REALLY', 'MP3 128KBPS', 'IT WHIPS ***'];

/**
 * Nivel 0..1 de una banda del espectro.
 *
 * @param i índice de banda.
 * @param n total de bandas.
 * @param t reloj de la música.
 * @param gain 0..1 energía global.
 */
export function bandLevel(i: number, n: number, t: number, gain: number): number {
  const w = Math.abs(Math.sin(t * 3.1 + i * 0.5) * 0.6 + Math.sin(t * 5.3 + i * 1.3) * 0.4);
  return Math.min(1, w * (0.55 + 0.45 * Math.cos((i / n) * Math.PI * 4)) * gain);
}

/**
 * Pinta un fotograma de la pantalla.
 *
 * @param g contexto 2D del lienzo.
 * @param w ancho en píxeles.
 * @param h alto en píxeles.
 * @param mode estado mostrado.
 * @param t reloj en segundos.
 * @param seed desfase propio del deck.
 * @param gain energía 0..1 del espectro.
 */
export function drawLcd(g: CanvasRenderingContext2D, w: number, h: number, mode: LcdMode, t: number, seed: number, gain: number): void {
  const ink = mode === 'error' ? WARN : mode === 'pause' ? AMBER : LCD_GREEN;
  g.fillStyle = mode === 'error' ? '#1c0604' : '#02100a';
  g.fillRect(0, 0, w, h);
  g.fillStyle = css(ink);
  const px = Math.max(1, Math.round(h / 24));
  g.font = `bold ${Math.round(h * 0.26)}px monospace`;
  g.textBaseline = 'top';
  const secs = Math.floor(t + seed * 7) % 5999;
  const clock = `${String(Math.floor(secs / 60) % 100).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  const label = mode === 'error' ? (Math.floor(t * 4) % 2 === 0 ? 'ERROR' : '-----') : mode === 'pause' ? (Math.floor(t * 2) % 2 === 0 ? 'PAUSE' : '') : mode === 'play' ? '▶ PLAY' : '■ STOP';
  g.fillText(label, px * 2, px);
  g.textAlign = 'right';
  g.fillText(mode === 'error' ? '--:--' : clock, w - px * 2, px);
  g.textAlign = 'left';

  const bandsTop = h * 0.36;
  const bandsH = h * 0.42;
  const n = Math.max(8, Math.floor(w / (px * 5)));
  const bw = (w - px * 4) / n;
  for (let i = 0; i < n; i += 1) {
    const lv = mode === 'stop' ? 0.04 + 0.05 * Math.abs(Math.sin(t + i)) : mode === 'error' ? 0.03 : bandLevel(i, n, t + seed, gain);
    const bh = Math.max(px, lv * bandsH);
    g.fillRect(px * 2 + i * bw, bandsTop + bandsH - bh, Math.max(px, bw - px), bh);
    g.fillStyle = css(mode === 'error' ? WARN : AMBER);
    g.fillRect(px * 2 + i * bw, bandsTop + bandsH - bh - px * 2, Math.max(px, bw - px), px);
    g.fillStyle = css(ink);
  }
  g.font = `${Math.round(h * 0.17)}px monospace`;
  const title = TITLES[Math.floor(rand(seed) * TITLES.length)] ?? TITLES[0];
  const span = title.length * h * 0.11 + w;
  g.fillText(`${title}  ***  ${title}`, w - ((t * h * 0.9 + seed * 40) % span), h * 0.82);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 0; y < h; y += px * 2) g.fillRect(0, y, w, 1);
}
