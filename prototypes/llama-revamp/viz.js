/* Visualizadores de la piel Llama: analizador de espectro en celdas (estilo reproductor) y osciloscopio, dibujados en canvas según el estado del agente. Canvas es libre (no pasa por transform/opacity); respeta movimiento reducido dibujando un solo cuadro. */
import { calm, motion as M } from './motion.config.js';

/** Lee un token de color del CSS para no duplicar la paleta aquí. */
const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

/**
 * Crea el par espectro + osciloscopio.
 * @param {HTMLCanvasElement[]} specs Canvases de espectro (se dibujan igual).
 * @param {HTMLCanvasElement[]} scopes Canvases de osciloscopio.
 * @returns {{setMode: (m: string) => void, start: () => void, stop: () => void}} Control del bucle.
 */
export function createViz(specs, scopes) {
  const N = M.viz.bars, lvl = new Float32Array(N), peak = new Float32Array(N), ph = Array.from({ length: N }, () => Math.random() * 6.28);
  let mode = 'idle', raf = 0, last = 0, t = 0, col = null;
  const colors = () => (col ??= { ok: css('--lcd'), warn: css('--amber'), bad: css('--bad'), dim: css('--lcd-dim'), bg: css('--lcd-bg') });

  /** Actualiza niveles según el modo: running anima, waiting congela, idle baja a cero, error salta y rewind se invierte. */
  function step(dt) {
    t += dt * (mode === 'rewind' ? -2.4 : 1);
    for (let i = 0; i < N; i++) {
      const env = 0.55 + 0.45 * Math.sin((i / N) * Math.PI);
      let target;
      if (mode === 'running' || mode === 'rewind') target = env * (0.3 + 0.7 * Math.abs(Math.sin(t * (2.1 + i * 0.37) + ph[i]))) * (0.8 + 0.2 * Math.random());
      else if (mode === 'waiting') target = lvl[i];
      else if (mode === 'error') target = Math.random() < 0.35 ? Math.random() : lvl[i];
      else target = 0.04;
      lvl[i] += (target - lvl[i]) * (mode === 'error' ? 0.9 : 0.35);
      peak[i] = Math.max(peak[i] - M.viz.peakFall, lvl[i]);
    }
  }

  function drawSpec(cv) {
    const c = cv.getContext('2d'), { width: w, height: h } = cv, p = colors(), cell = 3, gap = 1, bw = Math.floor(w / N) - 1;
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < N; i++) {
      const rows = Math.round(lvl[i] * (h / (cell + gap))), x = i * (bw + 1);
      for (let r = 0; r < rows; r++) {
        const f = r / (h / (cell + gap));
        c.fillStyle = mode === 'error' ? p.bad : f > 0.82 ? p.bad : f > 0.55 ? p.warn : p.ok;
        c.fillRect(x, h - (r + 1) * (cell + gap), bw, cell);
      }
      c.fillStyle = mode === 'error' ? p.bad : p.warn;
      c.fillRect(x, h - Math.round(peak[i] * (h / (cell + gap)) + 1) * (cell + gap), bw, 2);
    }
  }

  function drawScope(cv) {
    const c = cv.getContext('2d'), { width: w, height: h } = cv, p = colors();
    c.clearRect(0, 0, w, h);
    c.strokeStyle = p.dim; c.globalAlpha = 0.35; c.lineWidth = 1;
    c.beginPath(); for (let y = h / 4; y < h; y += h / 4) { c.moveTo(0, y); c.lineTo(w, y); } c.stroke(); c.globalAlpha = 1;
    c.strokeStyle = mode === 'error' ? p.bad : p.ok; c.lineWidth = 2; c.beginPath();
    const amp = mode === 'running' || mode === 'rewind' ? 0.38 : mode === 'waiting' ? 0.22 : mode === 'error' ? 0.45 : 0.02;
    for (let x = 0; x <= w; x += 2) {
      const u = x / w * 6.28, s = Math.sin(u * 3 + t * 5) + 0.5 * Math.sin(u * 7 - t * 3) + 0.25 * Math.sin(u * 13 + t * 9);
      const y = h / 2 + (mode === 'error' ? (Math.sin(u * 3 + t * 5) > 0 ? 1 : -1) * (Math.random() < 0.1 ? 1.4 : 1) : s / 1.75) * amp * h;
      x ? c.lineTo(x, y) : c.moveTo(x, y);
    }
    c.stroke();
  }

  const draw = () => { specs.filter((c) => c.isConnected).forEach(drawSpec); scopes.filter((c) => c.isConnected).forEach(drawScope); };
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    if (now - last < 1000 / M.viz.fps) return;
    step(Math.min(0.1, (now - last) / 1000)); last = now; draw();
  };

  return {
    setMode(m) { mode = m; if (calm()) { for (let i = 0; i < 6; i++) step(0.05); draw(); } },
    start() { cancelAnimationFrame(raf); if (calm()) { for (let i = 0; i < 6; i++) step(0.05); draw(); return; } last = performance.now(); raf = requestAnimationFrame(frame); },
    stop() { cancelAnimationFrame(raf); },
  };
}
