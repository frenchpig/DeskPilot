/* Escenas de píxeles de Verbos, dibujadas en canvas 2D con tramado Bayer 4x4 (el «dithering» de la VGA): el fondo pintado de la cabecera (mar, taberna, puerto, naufragio según el estado) y la escena de Ship it (barco que zarpa al atardecer). Escalado siempre entero con image-rendering: pixelated; se redibujan a pocos fps, así que no animan propiedades de paint del DOM. */
import { calm, motion as M } from './motion.config.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const px = (ctx, x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };

/** Degradado vertical tramado entre los colores `cols` en las filas [y0, y1). */
function dither(ctx, W, y0, y1, cols) {
  const n = cols.length - 1;
  for (let y = y0; y < y1; y++) {
    const f = ((y - y0) / Math.max(1, y1 - y0 - 1)) * n, i = Math.min(n - 1, Math.floor(f)), fr = f - i;
    for (let x = 0; x < W; x++) px(ctx, x, y, 1, 1, BAYER[(x & 3) + ((y & 3) << 2)] / 16 < fr ? cols[i + 1] : cols[i]);
  }
}

function disc(ctx, cx, cy, r, c) { for (let y = -r; y <= r; y++) { const w = Math.floor(Math.sqrt(r * r - y * y)); px(ctx, cx - w, cy + y, w * 2 + 1, 1, c); } }

/** Mar con olas que avanzan: filas de `cols` de arriba abajo y crestas claras que se desplazan con `t`. */
function sea(ctx, W, y0, y1, t, cols, crest) {
  dither(ctx, W, y0, y1, cols);
  for (let y = y0 + 1; y < y1; y++) for (let x = 0; x < W; x++) if (Math.sin(x * 0.42 + t * 2.2 + y * 1.7) + Math.sin(x * 0.17 - t * 1.1 + y) > 1.72) px(ctx, x, y, 1, 1, crest);
}

/** Barco de dos velas; `s` es el factor entero de píxel, `t` anima la bandera. */
function ship(ctx, x, y, s, t, tilt = 0) {
  const R = (a, b, w, h, c) => px(ctx, x + a * s, y + (b + tilt * a * 0.1) * s, w * s, h * s, c);
  R(11, 0, 1, 16, '#3a2410'); R(12, 1, 6 + (Math.floor(t * 3) % 2), 2, '#e04a3c');
  R(3, 3, 8, 9, '#f4f0e6'); R(3, 3, 2, 9, '#c9c2d6'); R(13, 5, 7, 8, '#f4f0e6'); R(13, 5, 2, 8, '#c9c2d6');
  R(0, 15, 24, 2, '#8a4b1e'); R(1, 17, 22, 2, '#5a2f14'); R(3, 19, 18, 1, '#3a2410');
  R(5, 16, 1, 1, '#f7d23e'); R(9, 16, 1, 1, '#f7d23e'); R(13, 16, 1, 1, '#f7d23e'); R(17, 16, 1, 1, '#f7d23e');
}

function palm(ctx, x, y, c) { px(ctx, x, y, 2, 10, c); for (let i = 0; i < 5; i++) { px(ctx, x - 5 + i, y - 1 + (i >> 1), 1, 1, c); px(ctx, x + 2 + i, y - 1 + (i >> 1), 1, 1, c); } px(ctx, x - 2, y - 3, 6, 2, c); }

const stars = (W, H, n) => Array.from({ length: n }, (_, i) => [(i * 47 + 13) % W, (i * 29 + 3) % (H - 9), i % 3]);

/** Cada escena pinta `W`x`H` píxeles en el instante `t`; `cache` guarda el cielo tramado entre fotogramas. */
const SCENES = {
  /** Trabajando: mar abierto de día, barco que cabecea y nubes a la deriva. */
  mar(ctx, W, H, t, cache) {
    const hz = H - 11; cache.sky ??= sky(W, H, ['#3d7bf0', '#64f8f8', '#b9f6f6'], hz);
    ctx.drawImage(cache.sky, 0, 0); disc(ctx, W - 26, 7, 4, '#ffea6e'); disc(ctx, W - 26, 7, 3, '#fff3a0');
    for (let i = 0; i < 3; i++) { const x = ((i * 120 + t * 4) % (W + 40)) - 20; px(ctx, x, 5 + i * 3, 14, 2, '#f4f0e6'); px(ctx, x + 3, 4 + i * 3, 8, 1, '#f4f0e6'); }
    sea(ctx, W, hz, H, t, ['#2a4fb5', '#3d7bf0', '#1a3a8a'], '#b9f6f6');
    ship(ctx, W * 0.5 - 12, hz - 17 + Math.round(Math.sin(t * 2) * 1), 1, t, Math.sin(t) * 0.4);
  },
  /** Permiso: crepúsculo con isla, faro que parpadea y barco amarrado esperando. */
  taberna(ctx, W, H, t, cache) {
    const hz = H - 10; cache.sky ??= sky(W, H, ['#241a54', '#8a2a8a', '#ff726b', '#ffc04a'], hz);
    ctx.drawImage(cache.sky, 0, 0); disc(ctx, 40, hz, 6, '#ffea6e');
    sea(ctx, W, hz, H, t * 0.6, ['#725ec2', '#3a2a7a', '#15102e'], '#ff9b4d');
    px(ctx, W - 70, hz - 5, 60, 5, '#100f2e'); px(ctx, W - 56, hz - 8, 30, 3, '#100f2e'); palm(ctx, W - 40, hz - 15, '#100f2e');
    const fl = Math.sin(t * 9) > -0.2; px(ctx, W - 60, hz - 12, 2, 7, '#3a2410'); px(ctx, W - 61, hz - 14, 4, 3, fl ? '#ffea6e' : '#ff9b4d');
    ship(ctx, W * 0.4, hz - 14, 1, t * 0.3, 0);
  },
  /** Vacía: puerto nocturno en calma con luna y estrellas titilantes. */
  puerto(ctx, W, H, t, cache) {
    const hz = H - 9; cache.sky ??= sky(W, H, ['#030306', '#100f2e', '#241a54'], hz);
    ctx.drawImage(cache.sky, 0, 0); disc(ctx, W * 0.72, 8, 4, '#f7f5ec'); disc(ctx, W * 0.72 + 2, 7, 3, '#100f2e');
    for (const [x, y, i] of (cache.stars ??= stars(W, H, 28))) if ((Math.floor(t * 2) + i) % 3) px(ctx, x, y, 1, 1, i ? '#b6bdd2' : '#64f8f8');
    sea(ctx, W, hz, H, t * 0.5, ['#241a54', '#100f2e', '#030306'], '#725ec2');
    px(ctx, 24, hz - 4, 26, 2, '#5a2f14'); px(ctx, 26, hz - 2, 2, 6, '#3a2410'); px(ctx, 46, hz - 2, 2, 6, '#3a2410');
    ship(ctx, 60, hz - 15 + Math.round(Math.sin(t * 1.2)), 1, t * 0.2, 0);
  },
  /** Error: tormenta, relámpago, mástil roto asomando y tablones a la deriva. */
  naufragio(ctx, W, H, t, cache) {
    const hz = H - 10; cache.sky ??= sky(W, H, ['#030306', '#241a54', '#48408b'], hz);
    ctx.drawImage(cache.sky, 0, 0);
    if (Math.floor(t * 1.7) % 5 === 0 && (t * 1.7) % 1 < 0.14) { px(ctx, 0, 0, W, hz, '#f7f5ec'); px(ctx, W * 0.3, 0, 1, 8, '#ffea6e'); }
    sea(ctx, W, hz, H, t * 1.6, ['#15102e', '#2a1a5a', '#030306'], '#725ec2');
    const mx = W * 0.5, sw = Math.sin(t * 1.4) * 2; px(ctx, mx, hz - 12 + sw, 1, 14, '#3a2410'); px(ctx, mx - 4, hz - 9 + sw, 9, 1, '#3a2410'); px(ctx, mx + 1, hz - 8 + sw, 4, 3, '#c9c2d6'); px(ctx, mx + 1, hz - 12 + sw, 4, 1, '#e04a3c');
    for (let i = 0; i < 3; i++) px(ctx, (mx + 22 + i * 17 + t * 3) % W, hz + 2 + i * 2 + Math.round(Math.sin(t * 2 + i)), 6, 1, '#8a4b1e');
    for (let i = 0; i < 40; i++) { const rx = (i * 37 + t * 60) % W, ry = (i * 53 + t * 140) % hz; px(ctx, rx, ry, 1, 2, '#725ec2'); }
  },
};

/** Cielo tramado en un canvas aparte (se dibuja una vez por tamaño y escena). */
function sky(W, H, cols, hz) { const c = Object.assign(document.createElement('canvas'), { width: W, height: H }); dither(c.getContext('2d'), W, 0, hz, cols); return c; }

/**
 * Fondo pintado de la cabecera del chat con escala entera (`scale` px por píxel lógico).
 * @param {HTMLCanvasElement} cv Canvas destino.
 * @param {{scale?: number, rows?: number}} [o] Píxeles de pantalla por píxel lógico y filas lógicas.
 * @returns {{set(name: string): void, fit(): void, stop(): void}}
 */
export function createBackdrop(cv, { scale = 4, rows = 24 } = {}) {
  const ctx = cv.getContext('2d'); let name = 'mar', raf = 0, last = 0, cache = {}, t0 = performance.now();
  function fit() {
    const w = Math.max(40, Math.ceil(cv.parentElement.clientWidth / scale));
    if (cv.width !== w || cv.height !== rows) { cv.width = w; cv.height = rows; cache = {}; }
    cv.style.width = `${w * scale}px`; cv.style.height = `${rows * scale}px`;
    draw();
  }
  const draw = () => SCENES[name](ctx, cv.width, cv.height, (performance.now() - t0) / 1000, cache);
  function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 1000 / M.scene.fps) return; last = now; if (!document.hidden) draw(); }
  return {
    set(n) { name = n; cache = {}; draw(); },
    fit,
    start() { cancelAnimationFrame(raf); if (!calm()) raf = requestAnimationFrame(loop); else draw(); },
    stop() { cancelAnimationFrame(raf); },
  };
}

/**
 * Escena de Ship it: barco que zarpa del muelle al atardecer sobre un canvas 320x200 con escala entera.
 * @param {HTMLElement} host Overlay que contiene el canvas `.l-scene`.
 * @returns {{start(): void, stop(): void, time(): number}}
 */
export function createLaunch(host) {
  const cv = host.querySelector('.l-scene'), ctx = cv.getContext('2d'), W = 320, H = 200, HZ = 122;
  let raf = 0, t0 = 0, last = 0, skyCv = null;
  const gl = Array.from({ length: 5 }, (_, i) => [40 + i * 61, 20 + (i * 17) % 40]);
  const ease = (x) => 1 - (1 - x) ** 3;
  function fit() {
    const s = Math.max(1, Math.floor(Math.min(host.clientWidth / W, (host.clientHeight - 170) / H)));
    cv.style.width = `${W * s}px`; cv.style.height = `${H * s}px`;
  }
  function draw(t) {
    skyCv ??= sky(W, H, ['#15102e', '#48408b', '#c03a7a', '#ff7a4a', '#ffc04a'], HZ);
    ctx.drawImage(skyCv, 0, 0);
    const sunY = 98 + Math.min(t, 7.4) * 3.2; disc(ctx, 214, sunY, 22, '#ffea6e'); disc(ctx, 214, sunY, 18, '#fff3a0');
    for (let i = 0; i < 4; i++) { const x = ((i * 110 + t * 6) % (W + 80)) - 40; px(ctx, x, 40 + i * 14, 54, 3, '#6a2a8a'); px(ctx, x + 10, 37 + i * 14, 30, 3, '#6a2a8a'); }
    for (const [x, y] of gl) { const gx = x + Math.sin(t * 1.3 + x) * 6; px(ctx, gx, y + Math.sin(t * 3 + x), 3, 1, '#030306'); px(ctx, gx + 3, y - 1 + Math.sin(t * 3 + x), 3, 1, '#030306'); }
    sea(ctx, W, HZ, H, t, ['#ff7a4a', '#a02a6a', '#4a1a6a', '#1a0f3a'], '#ffc04a');
    for (let y = HZ + 3; y < H; y += 3) if (Math.sin(t * 4 + y) > -0.4) px(ctx, 214 - (y - HZ) * 0.25, y, (y - HZ) * 0.5 + 4, 1, '#fff3a0');
    px(ctx, 0, HZ + 10, 74, 5, '#5a2f14'); px(ctx, 0, HZ + 15, 74, 2, '#3a2410');
    for (let x = 6; x < 74; x += 14) px(ctx, x, HZ + 15, 3, 18, '#3a2410');
    const p = Math.min(1, Math.max(0, (t - M.launch.dock) / (M.launch.sail - M.launch.dock))), x = 36 + ease(p) * 330, bob = Math.sin(t * 2.2) * 1.6;
    ship(ctx, x, HZ - 24 + bob, 2, t, Math.sin(t * 1.1));
    if (p > 0) for (let i = 1; i < 7; i++) px(ctx, x - i * 10, HZ + 18 + i % 2 + bob, 6 - i * 0.6, 1, '#fff3a0');
  }
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / 20) return; last = now; draw((performance.now() - t0) / 1000);
  }
  return {
    start() { fit(); t0 = performance.now(); skyCv = null; cancelAnimationFrame(raf); if (calm()) { draw(M.launch.done); return; } raf = requestAnimationFrame(loop); },
    stop() { cancelAnimationFrame(raf); },
    time: () => (calm() ? M.launch.done : (performance.now() - t0) / 1000),
  };
}
