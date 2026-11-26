import { MOTION } from './motion.config.ts';

/**
 * Escenas de píxeles de Verbos, dibujadas en canvas 2D con tramado Bayer 4x4 (el «dithering» de la VGA): el fondo pintado de la
 * cabecera del chat (mar, crepúsculo, puerto o naufragio según el estado de la sesión). Escalado siempre entero con
 * `image-rendering: pixelated`; se redibujan a pocos fotogramas, así que no animan propiedades de paint del DOM.
 */

type Ctx = CanvasRenderingContext2D;
/** Pinta una escena de `w`x`h` píxeles lógicos en el instante `t` (s); `cache` guarda el cielo tramado entre fotogramas. */
type Painter = (ctx: Ctx, w: number, h: number, t: number, cache: Cache) => void;
interface Cache {
  sky?: HTMLCanvasElement;
  stars?: [number, number, number][];
}

/** Nombre de escena de cada estado de sesión (`data-st` de la raíz). */
export const SCENE_OF: Readonly<Record<string, string>> = {
  trabajando: 'mar',
  permiso: 'taberna',
  plan: 'taberna',
  pregunta: 'taberna',
  vacio: 'puerto',
  terminada: 'puerto',
  error: 'naufragio',
  desconectado: 'naufragio',
};

/** Escena por omisión cuando la raíz aún no publica un estado conocido. */
const DEFAULT_SCENE = 'mar';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Rellena un rectángulo de píxeles lógicos con coordenadas redondeadas. */
function px(ctx: Ctx, x: number, y: number, w: number, h: number, c: string): void {
  ctx.fillStyle = c;
  ctx.fillRect(Math.round(x), Math.round(y), w, h);
}

/** Degradado vertical tramado entre los colores `cols` en las filas [`y0`, `y1`). */
function dither(ctx: Ctx, width: number, y0: number, y1: number, cols: readonly string[]): void {
  const n = cols.length - 1;
  for (let y = y0; y < y1; y++) {
    const f = ((y - y0) / Math.max(1, y1 - y0 - 1)) * n;
    const i = Math.min(n - 1, Math.floor(f));
    const fr = f - i;
    for (let x = 0; x < width; x++) px(ctx, x, y, 1, 1, BAYER[(x & 3) + ((y & 3) << 2)] / 16 < fr ? cols[i + 1] : cols[i]);
  }
}

/** Disco relleno de radio `r` centrado en (`cx`, `cy`). */
function disc(ctx: Ctx, cx: number, cy: number, r: number, c: string): void {
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt(r * r - y * y));
    px(ctx, cx - w, cy + y, w * 2 + 1, 1, c);
  }
}

/** Mar con olas que avanzan: filas de `cols` de arriba abajo y crestas claras que se desplazan con `t`. */
function sea(ctx: Ctx, width: number, y0: number, y1: number, t: number, cols: readonly string[], crest: string): void {
  dither(ctx, width, y0, y1, cols);
  for (let y = y0 + 1; y < y1; y++) {
    for (let x = 0; x < width; x++) if (Math.sin(x * 0.42 + t * 2.2 + y * 1.7) + Math.sin(x * 0.17 - t * 1.1 + y) > 1.72) px(ctx, x, y, 1, 1, crest);
  }
}

/** Barco de dos velas; `tilt` inclina la cubierta y `t` anima la bandera. */
function ship(ctx: Ctx, x: number, y: number, t: number, tilt: number): void {
  const R = (a: number, b: number, w: number, h: number, c: string): void => px(ctx, x + a, y + b + tilt * a * 0.1, w, h, c);
  R(11, 0, 1, 16, '#3a2410');
  R(12, 1, 6 + (Math.floor(t * 3) % 2), 2, '#e04a3c');
  R(3, 3, 8, 9, '#f4f0e6');
  R(3, 3, 2, 9, '#c9c2d6');
  R(13, 5, 7, 8, '#f4f0e6');
  R(13, 5, 2, 8, '#c9c2d6');
  R(0, 15, 24, 2, '#8a4b1e');
  R(1, 17, 22, 2, '#5a2f14');
  R(3, 19, 18, 1, '#3a2410');
  for (const gx of [5, 9, 13, 17]) R(gx, 16, 1, 1, '#f7d23e');
}

/** Palmera de silueta. */
function palm(ctx: Ctx, x: number, y: number, c: string): void {
  px(ctx, x, y, 2, 10, c);
  for (let i = 0; i < 5; i++) {
    px(ctx, x - 5 + i, y - 1 + (i >> 1), 1, 1, c);
    px(ctx, x + 2 + i, y - 1 + (i >> 1), 1, 1, c);
  }
  px(ctx, x - 2, y - 3, 6, 2, c);
}

/** Estrellas fijas repartidas por el cielo: `[x, y, tono]`. */
const stars = (w: number, h: number, n: number): [number, number, number][] => Array.from({ length: n }, (_, i) => [(i * 47 + 13) % w, (i * 29 + 3) % (h - 9), i % 3]);

/** Cielo tramado en un canvas aparte (se dibuja una vez por tamaño y escena). */
function sky(w: number, h: number, cols: readonly string[], hz: number): HTMLCanvasElement {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d');
  if (ctx) dither(ctx, w, 0, hz, cols);
  return c;
}

/** Las cuatro escenas: cada una pinta el cielo cacheado, el mar y sus elementos propios. */
const SCENES: Readonly<Record<string, Painter>> = {
  /** Trabajando: mar abierto de día, barco que cabecea y nubes a la deriva. */
  mar(ctx, w, h, t, cache) {
    const hz = h - 11;
    cache.sky ??= sky(w, h, ['#3d7bf0', '#64f8f8', '#b9f6f6'], hz);
    ctx.drawImage(cache.sky, 0, 0);
    disc(ctx, w - 26, 7, 4, '#ffea6e');
    disc(ctx, w - 26, 7, 3, '#fff3a0');
    for (let i = 0; i < 3; i++) {
      const x = ((i * 120 + t * 4) % (w + 40)) - 20;
      px(ctx, x, 5 + i * 3, 14, 2, '#f4f0e6');
      px(ctx, x + 3, 4 + i * 3, 8, 1, '#f4f0e6');
    }
    sea(ctx, w, hz, h, t, ['#2a4fb5', '#3d7bf0', '#1a3a8a'], '#b9f6f6');
    ship(ctx, w * 0.5 - 12, hz - 17 + Math.round(Math.sin(t * 2)), t, Math.sin(t) * 0.4);
  },
  /** Permiso: crepúsculo con isla, faro que parpadea y barco amarrado esperando. */
  taberna(ctx, w, h, t, cache) {
    const hz = h - 10;
    cache.sky ??= sky(w, h, ['#241a54', '#8a2a8a', '#ff726b', '#ffc04a'], hz);
    ctx.drawImage(cache.sky, 0, 0);
    disc(ctx, 40, hz, 6, '#ffea6e');
    sea(ctx, w, hz, h, t * 0.6, ['#725ec2', '#3a2a7a', '#15102e'], '#ff9b4d');
    px(ctx, w - 70, hz - 5, 60, 5, '#100f2e');
    px(ctx, w - 56, hz - 8, 30, 3, '#100f2e');
    palm(ctx, w - 40, hz - 15, '#100f2e');
    px(ctx, w - 60, hz - 12, 2, 7, '#3a2410');
    px(ctx, w - 61, hz - 14, 4, 3, Math.sin(t * 9) > -0.2 ? '#ffea6e' : '#ff9b4d');
    ship(ctx, w * 0.4, hz - 14, t * 0.3, 0);
  },
  /** Vacía: puerto nocturno en calma con luna y estrellas titilantes. */
  puerto(ctx, w, h, t, cache) {
    const hz = h - 9;
    cache.sky ??= sky(w, h, ['#030306', '#100f2e', '#241a54'], hz);
    ctx.drawImage(cache.sky, 0, 0);
    disc(ctx, Math.round(w * 0.72), 8, 4, '#f7f5ec');
    disc(ctx, Math.round(w * 0.72) + 2, 7, 3, '#100f2e');
    for (const [x, y, i] of (cache.stars ??= stars(w, h, 28))) if ((Math.floor(t * 2) + i) % 3) px(ctx, x, y, 1, 1, i ? '#b6bdd2' : '#64f8f8');
    sea(ctx, w, hz, h, t * 0.5, ['#241a54', '#100f2e', '#030306'], '#725ec2');
    px(ctx, 24, hz - 4, 26, 2, '#5a2f14');
    px(ctx, 26, hz - 2, 2, 6, '#3a2410');
    px(ctx, 46, hz - 2, 2, 6, '#3a2410');
    ship(ctx, 60, hz - 15 + Math.round(Math.sin(t * 1.2)), t * 0.2, 0);
  },
  /** Error: tormenta, relámpago, mástil roto asomando y tablones a la deriva. */
  naufragio(ctx, w, h, t, cache) {
    const hz = h - 10;
    cache.sky ??= sky(w, h, ['#030306', '#241a54', '#48408b'], hz);
    ctx.drawImage(cache.sky, 0, 0);
    if (Math.floor(t * 1.7) % 5 === 0 && (t * 1.7) % 1 < 0.14) {
      px(ctx, 0, 0, w, hz, '#f7f5ec');
      px(ctx, w * 0.3, 0, 1, 8, '#ffea6e');
    }
    sea(ctx, w, hz, h, t * 1.6, ['#15102e', '#2a1a5a', '#030306'], '#725ec2');
    const mx = w * 0.5;
    const sw = Math.sin(t * 1.4) * 2;
    px(ctx, mx, hz - 12 + sw, 1, 14, '#3a2410');
    px(ctx, mx - 4, hz - 9 + sw, 9, 1, '#3a2410');
    px(ctx, mx + 1, hz - 8 + sw, 4, 3, '#c9c2d6');
    px(ctx, mx + 1, hz - 12 + sw, 4, 1, '#e04a3c');
    for (let i = 0; i < 3; i++) px(ctx, (mx + 22 + i * 17 + t * 3) % w, hz + 2 + i * 2 + Math.round(Math.sin(t * 2 + i)), 6, 1, '#8a4b1e');
    for (let i = 0; i < 40; i++) px(ctx, (i * 37 + t * 60) % w, (i * 53 + t * 140) % hz, 1, 2, '#725ec2');
  },
};

/** Clase de la capa fija que aloja el canvas de la escena. */
export const SCENE_LAYER_CLASS = 'fx-vb-scene';

/** Control de la escena montada. */
export interface SceneHandle {
  /** Recoloca la capa, repinta y arranca o detiene el bucle según el movimiento y el foco. */
  sync(): void;
  /** Quita la capa, los observadores y el bucle. */
  stop(): void;
}

/** Cabecera del chat: su última fila es el hueco (`--vb-scene-h`) que `skin.css` reserva y donde se asienta la escena. */
const HEAD_SELECTOR = '[data-region="center"][data-view="chat"] [data-role="head"]';

/**
 * Monta la escena pintada de la cabecera: una capa `fixed` con un canvas de píxeles, colocada en el hueco que `skin.css`
 * reserva bajo la cabecera del chat. Sigue el estado de la sesión (`data-st`) y la posición de la cabecera; con movimiento
 * reducido o la ventana sin foco pinta un único fotograma.
 *
 * @param root raíz que publica `data-st`.
 * @param live devuelve `true` si hay movimiento completo y la ventana tiene foco.
 * @returns control con `sync` y `stop`.
 */
export function mountScene(root: HTMLElement, live: () => boolean): SceneHandle {
  const layer = document.createElement('div');
  layer.className = SCENE_LAYER_CLASS;
  layer.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  layer.append(canvas);
  document.body.append(layer);
  const ctx = canvas.getContext('2d');
  const { scale, rows, height, fps } = MOTION.scene;
  let cache: Cache = {};
  let name = DEFAULT_SCENE;
  let raf = 0;
  let last = 0;
  let timer = 0;
  let watched: HTMLElement | null = null;
  let retries = 0;
  let resize: ResizeObserver;
  const t0 = performance.now();

  const paint = (): void => {
    if (ctx && layer.style.visibility !== 'hidden') SCENES[name](ctx, canvas.width, canvas.height, (performance.now() - t0) / 1000, cache);
  };

  const place = (): void => {
    const head = document.querySelector<HTMLElement>(HEAD_SELECTOR);
    const box = head?.getBoundingClientRect();
    if (!head || !box || box.width === 0 || head.getClientRects().length === 0) {
      layer.style.visibility = 'hidden';
      if (!head && retries++ < MOTION.scene.retries) schedule();
      return;
    }
    retries = 0;
    if (watched !== head) {
      resize.disconnect();
      resize.observe(document.body);
      resize.observe(head);
      watched = head;
    }
    const w = Math.max(40, Math.ceil(box.width / scale));
    if (canvas.width !== w || canvas.height !== rows) {
      canvas.width = w;
      canvas.height = rows;
      cache = {};
    }
    const edge = parseFloat(getComputedStyle(head).borderBottomWidth) || 0;
    Object.assign(canvas.style, { width: `${w * scale}px`, height: `${rows * scale}px` });
    Object.assign(layer.style, { visibility: 'visible', left: `${box.left}px`, top: `${box.bottom - edge - height}px`, width: `${box.width}px`, height: `${height}px` });
  };

  const loop = (now: number): void => {
    raf = requestAnimationFrame(loop);
    if (now - last < 1000 / fps || document.hidden) return;
    last = now;
    paint();
  };

  const schedule = (): void => {
    if (timer) return;
    timer = window.setTimeout(() => {
      timer = 0;
      place();
      paint();
    }, 60);
  };

  const sync = (): void => {
    name = SCENE_OF[root.getAttribute('data-st') ?? ''] ?? DEFAULT_SCENE;
    cache = {};
    place();
    cancelAnimationFrame(raf);
    raf = 0;
    paint();
    if (live()) raf = requestAnimationFrame(loop);
  };

  const state = new MutationObserver(sync);
  state.observe(root, { attributes: true, attributeFilter: ['data-st'] });
  const layout = new MutationObserver(schedule);
  layout.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-view', 'data-narrow', 'data-tree', 'data-side', 'data-drawer'] });
  resize = new ResizeObserver(schedule);
  resize.observe(document.body);
  window.addEventListener('resize', schedule);
  sync();

  return {
    sync,
    stop: () => {
      state.disconnect();
      layout.disconnect();
      resize.disconnect();
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      layer.remove();
    },
  };
}
