/* Escena de la pantalla de ejecución de Ship it: el fuego clásico de la demoscene en modo texto (░▒▓█ con la paleta VGA). Canvas 2D a 14 fps; el canvas no cuenta como movimiento CSS, pero se congela con movimiento reducido. */
import { calm } from './motion.config.js';

const CHARS = ' ·░▒▓█';
const RAMP = ['#000000', '#550000', '#aa0000', '#ff5555', '#ffff55', '#ffffff'];
const FPS = 14;

/**
 * Crea el fuego de texto sobre `cv`.
 * @param {HTMLCanvasElement} cv Lienzo (el tamaño en píxeles lo da su atributo width/height).
 * @returns {{start: () => void, stop: () => void}} Control del bucle.
 */
export function createFire(cv) {
  const ctx = cv.getContext('2d');
  const CW = 12, CH = 18;
  const cols = Math.floor(cv.width / CW), rows = Math.floor(cv.height / CH);
  let heat = new Uint8Array(cols * rows), raf = 0, last = 0;

  const step = () => {
    for (let x = 0; x < cols; x++) heat[(rows - 1) * cols + x] = Math.random() < 0.6 ? 5 : Math.random() < 0.5 ? 3 : 1;
    for (let y = 0; y < rows - 1; y++) {
      for (let x = 0; x < cols; x++) {
        const below = heat[(y + 1) * cols + x], side = heat[(y + 1) * cols + Math.min(cols - 1, Math.max(0, x + Math.round(Math.random() * 2 - 1)))];
        const v = Math.max(0, (below + side) / 2 - (Math.random() < 0.36 ? 1 : 0.18));
        heat[y * cols + x] = v;
      }
    }
  };

  const paint = () => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.font = `${CH - 2}px "IBM Plex Mono", monospace`; ctx.textBaseline = 'top';
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const v = Math.min(5, Math.round(heat[y * cols + x]));
        if (v < 1) continue;
        ctx.fillStyle = RAMP[v]; ctx.fillText(CHARS[v], x * CW, y * CH);
      }
    }
  };

  const loop = (now) => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / FPS) return;
    last = now; step(); paint();
  };

  return {
    start() {
      heat = new Uint8Array(cols * rows); cancelAnimationFrame(raf);
      if (calm()) { for (let i = 0; i < 24; i++) step(); paint(); return; }
      raf = requestAnimationFrame(loop);
    },
    stop() { cancelAnimationFrame(raf); },
  };
}
