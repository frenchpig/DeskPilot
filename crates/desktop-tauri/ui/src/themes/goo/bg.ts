/**
 * Fondo de la piel Goo: gotas grandes de mercurio que derivan despacio, se funden y se separan, atraídas por el cursor.
 * Se dibuja a media resolución y ~22 fps en un lienzo fijo detrás de la interfaz (`z-index: -1`, solo se ve en los huecos).
 * Corre solo con movimiento completo y ventana activa; si no, deja un único fotograma estático.
 */
import { MOTION } from './motion.config.ts';
import type { Blob } from './mercury.ts';

type MercuryModule = typeof import('./mercury.ts');

/** Gota del fondo: fases y amplitudes de su órbita lenta, centro y radio relativos. */
export interface Drop {
  px: number;
  py: number;
  sx: number;
  sy: number;
  ax: number;
  ay: number;
  cx: number;
  cy: number;
  r: number;
}

/** Control del fondo en marcha. */
export interface Background {
  /** Cambia el tono de la luz según el estado de la sesión (`data-st`). */
  setSt(st: string | null): void;
  /** Mueve el punto de atracción (coordenadas de ventana). */
  pointer(x: number, y: number): void;
  /** Redibuja un fotograma (tras cambiar el tamaño o el estado). */
  redraw(): void;
  /** Decide si el bucle anima (`true`) o queda en un fotograma estático. */
  setLive(live: boolean): void;
  /** Quita el lienzo y detiene el bucle. */
  stop(): void;
}

/**
 * Tono de luz para un estado de sesión.
 *
 * @param st valor de `data-st` en la raíz.
 * @returns clave de `TONE`: ámbar si espera algo del usuario, coral en fallo, verde al terminar, cian trabajando, frío en reposo.
 */
export function toneKey(st: string | null): 'running' | 'waiting' | 'idle' | 'error' | 'ok' {
  if (st === 'trabajando') return 'running';
  if (st === 'permiso' || st === 'plan' || st === 'pregunta') return 'waiting';
  if (st === 'error' || st === 'desconectado') return 'error';
  if (st === 'terminada') return 'ok';
  return 'idle';
}

/**
 * Genera las gotas del fondo con un generador inyectable (determinista en pruebas).
 *
 * @param count cantidad de gotas.
 * @param rand generador en [0, 1).
 * @returns las gotas con sus órbitas.
 */
export function makeDrops(count: number, rand: () => number = Math.random): Drop[] {
  return Array.from({ length: count }, (_, i) => ({
    px: rand() * 6,
    py: rand() * 6,
    sx: 0.6 + rand() * 0.9,
    sy: 0.5 + rand() * 0.9,
    ax: 0.2 + rand() * 0.3,
    ay: 0.15 + rand() * 0.25,
    cx: 0.1 + (i / count) * 0.8,
    cy: 0.15 + (((i * 5) % count) / count) * 0.75,
    r: 0.55 + rand() * 0.7,
  }));
}

/**
 * Posición y radio de cada gota en el instante `t`, más la gota del cursor.
 *
 * @param drops gotas del fondo.
 * @param t tiempo en segundos.
 * @param w ancho de dibujo.
 * @param h alto de dibujo.
 * @param cursor posición relativa (0..1) del punto de atracción.
 * @returns las esferas en píxeles de dibujo.
 */
export function blobsAt(drops: readonly Drop[], t: number, w: number, h: number, cursor: { x: number; y: number }): Blob[] {
  const u = Math.min(w, h) * 0.13;
  const k = MOTION.bg.drift * 1000;
  const blobs = drops.map((d) => ({
    x: (d.cx + Math.sin(t * k * d.sx + d.px) * d.ax) * w,
    y: (d.cy + Math.cos(t * k * d.sy + d.py) * d.ay) * h,
    r: u * d.r,
  }));
  blobs.push({ x: cursor.x * w, y: cursor.y * h, r: u * 0.55 });
  return blobs;
}

/**
 * Crea el fondo animado y lo añade al `body`.
 *
 * @param merc módulo de mercurio ya cargado.
 * @returns control del fondo, o `null` si no hay canvas 2D.
 */
export function createBackground(merc: MercuryModule): Background | null {
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  if (!ctx) return null;
  cv.className = 'fx-goo-bg';
  cv.setAttribute('aria-hidden', 'true');
  document.body.prepend(cv);

  const B = MOTION.bg;
  const drops = makeDrops(B.blobs);
  const cursor = { x: 0.7, y: 0.4, tx: 0.7, ty: 0.4 };
  let tone: readonly number[] = merc.TONE.idle;
  let w = 0;
  let h = 0;
  let live = false;
  let raf = 0;
  let last = 0;

  const fit = (): void => {
    const cw = Math.min(B.maxW, Math.round(innerWidth * B.scale));
    const ch = Math.min(B.maxH, Math.round(innerHeight * B.scale));
    if (cw === w && ch === h) return;
    w = cw;
    h = ch;
    cv.width = w;
    cv.height = h;
  };

  const draw = (t: number): void => {
    fit();
    ctx.clearRect(0, 0, w, h);
    merc.drawMercury(ctx, blobsAt(drops, t, w, h, cursor), { w, h, dim: 0.5, tone, lens: [cursor.x * w, cursor.y * h], t });
  };

  const frame = (now: number): void => {
    raf = live ? requestAnimationFrame(frame) : 0;
    if (document.hidden || now - last < 1000 / B.fps) return;
    last = now;
    cursor.x += (cursor.tx - cursor.x) * 0.06;
    cursor.y += (cursor.ty - cursor.y) * 0.06;
    draw(now / 1000);
  };

  const onResize = (): void => draw(live ? performance.now() / 1000 : 2);
  addEventListener('resize', onResize);
  draw(2);

  return {
    setSt(st) {
      tone = merc.TONE[toneKey(st)];
      draw(live ? performance.now() / 1000 : 2);
    },
    pointer(x, y) {
      cursor.tx = x / innerWidth;
      cursor.ty = y / innerHeight;
    },
    redraw: () => draw(live ? performance.now() / 1000 : 2),
    setLive(on) {
      live = on;
      if (on && raf === 0) raf = requestAnimationFrame(frame);
      if (!on && raf !== 0) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    stop() {
      live = false;
      cancelAnimationFrame(raf);
      raf = 0;
      removeEventListener('resize', onResize);
      cv.remove();
    },
  };
}
