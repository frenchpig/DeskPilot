import type { EffectContext } from '../../lib/theme/types.ts';
import './effects.css';

/** Máximo de burbujas simultáneas (presupuesto de la piel). */
export const MAX_BUBBLES = 24;
/** Niveles de degradación automática («low-gpu»): 0 completo, 1 mitad de fps y de burbujas, 2 apagado. */
const LEVEL_FPS = [30, 15] as const;
const LEVEL_BUBBLES = [MAX_BUBBLES, 12] as const;
const LAST_LEVEL = 2;
/** Ventana de cuadros y umbral para decidir que la máquina no sostiene el efecto. */
const GAP_WINDOW = 45;
const SLOW_GAP_MS = 26;
const SLOW_SHARE = 0.4;
/** Long Animation Frames (> 50 ms) tolerados en la ventana antes de degradar. */
const LOAF_LIMIT = 3;
const LOAF_WINDOW_MS = 4000;
/** Sin interacción durante este tiempo, el canvas se detiene. */
const IDLE_MS = 10_000;
/** El canvas se dibuja a media resolución: las burbujas son suaves y cuesta 4 veces menos. */
const SCALE = 0.5;
const SEED = 0x5eed;

/** Nivel de degradación alcanzado en esta sesión; no se revierte para evitar oscilaciones. */
let level = 0;

interface Bubble { x: number; y: number; r: number; speed: number; phase: number; sway: number; alpha: number }

/**
 * PRNG determinista (mulberry32) para que la disposición sea igual en cada carga.
 *
 * @param seed semilla de 32 bits.
 * @returns generador de números en [0, 1).
 */
export function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Crea las burbujas iniciales repartidas por el lienzo.
 *
 * @param count número de burbujas (se recorta a `MAX_BUBBLES`).
 * @param w ancho del lienzo.
 * @param h alto del lienzo.
 * @returns burbujas con posición y velocidad.
 */
export function makeBubbles(count: number, w: number, h: number): Bubble[] {
  const rand = rng(SEED);
  return Array.from({ length: Math.min(count, MAX_BUBBLES) }, () => ({
    x: rand() * w,
    y: rand() * h,
    r: 8 + rand() * 38,
    speed: 6 + rand() * 18,
    phase: rand() * Math.PI * 2,
    sway: 6 + rand() * 18,
    alpha: 0.55 + rand() * 0.4,
  }));
}

/**
 * Decide si los últimos cuadros indican que la máquina no sostiene el efecto.
 *
 * @param gaps intervalos recientes entre cuadros de `requestAnimationFrame` (ms).
 * @returns `true` si, con la ventana llena, al menos el 40 % supera `SLOW_GAP_MS` (se pierden cuadros a 60 Hz).
 */
export function shouldDegrade(gaps: readonly number[]): boolean {
  if (gaps.length < GAP_WINDOW) return false;
  return gaps.filter((g) => g > SLOW_GAP_MS).length / gaps.length >= SLOW_SHARE;
}

/**
 * Decide si hubo demasiados Long Animation Frames recientes.
 *
 * @param times instantes (ms) de los cuadros largos observados.
 * @param now instante actual (ms).
 * @returns `true` si en los últimos `LOAF_WINDOW_MS` hubo al menos `LOAF_LIMIT`.
 */
export function tooManyLongFrames(times: readonly number[], now: number): boolean {
  return times.filter((t) => now - t <= LOAF_WINDOW_MS).length >= LOAF_LIMIT;
}

/** Sprite de burbuja pintado una sola vez; después solo se escala con `drawImage`. */
function makeSprite(size: number): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = s.height = size;
  const g = s.getContext('2d') as CanvasRenderingContext2D;
  const c = size / 2;
  const body = g.createRadialGradient(c, c, c * 0.55, c, c, c);
  body.addColorStop(0, 'rgba(255,255,255,0.06)');
  body.addColorStop(0.8, 'rgba(120,205,245,0.42)');
  body.addColorStop(1, 'rgba(255,255,255,0.75)');
  g.fillStyle = body;
  g.beginPath();
  g.arc(c, c, c - 1, 0, Math.PI * 2);
  g.fill();
  const shine = g.createRadialGradient(c * 0.7, c * 0.62, 1, c * 0.7, c * 0.62, c * 0.42);
  shine.addColorStop(0, 'rgba(255,255,255,0.95)');
  shine.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = shine;
  g.beginPath();
  g.arc(c * 0.7, c * 0.62, c * 0.42, 0, Math.PI * 2);
  g.fill();
  return s;
}

/**
 * Burbujas de Frutiger Aero en un único canvas: ≤24 partículas a 30 fps. Solo corre con
 * movimiento completo, ventana con foco y actividad reciente del usuario.
 *
 * @param ctx contexto del motor de temas.
 * @returns función que detiene el bucle y quita el canvas.
 */
export function mount(ctx: EffectContext): () => void {
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-aero-bubbles';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const sprite = makeSprite(96);

  let bubbles: Bubble[] = [];
  let raf = 0;
  let last = 0;
  let lastActivity = performance.now();
  let prevRaf = 0;
  let gaps: number[] = [];
  let longFrames: number[] = [];
  let observer: PerformanceObserver | undefined;
  const frameMs = (): number => 1000 / LEVEL_FPS[Math.min(level, 1)];

  const resize = (): void => {
    canvas.width = Math.ceil(window.innerWidth * SCALE);
    canvas.height = Math.ceil(window.innerHeight * SCALE);
    bubbles = makeBubbles(LEVEL_BUBBLES[Math.min(level, 1)], canvas.width, canvas.height);
  };

  const draw = (t: number): void => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const b of bubbles) {
      const x = b.x + Math.sin(t / 2200 + b.phase) * b.sway * SCALE;
      g.globalAlpha = b.alpha;
      g.drawImage(sprite, x - b.r * SCALE, b.y - b.r * SCALE, b.r * 2 * SCALE, b.r * 2 * SCALE);
    }
    g.globalAlpha = 1;
  };

  const step = (dt: number): void => {
    for (const b of bubbles) {
      b.y -= b.speed * SCALE * dt;
      if (b.y < -b.r * SCALE * 2) b.y = canvas.height + b.r * SCALE * 2;
    }
  };

  const shouldRun = (now: number): boolean =>
    ctx.motion() === 'full' && ctx.active() && now - lastActivity < IDLE_MS;

  /** Baja un nivel si los cuadros van lentos; en el último nivel apaga el canvas y marca `data-low-gpu`. */
  const degradeIfSlow = (now: number): boolean => {
    if (prevRaf) gaps = [...gaps.slice(-(GAP_WINDOW - 1)), now - prevRaf];
    prevRaf = now;
    if (!shouldDegrade(gaps) && !tooManyLongFrames(longFrames, now)) return false;
    longFrames = [];
    level = Math.min(level + 1, LAST_LEVEL);
    gaps = [];
    bubbles = bubbles.slice(0, LEVEL_BUBBLES[Math.min(level, 1)]);
    if (level < LAST_LEVEL) return false;
    g.clearRect(0, 0, canvas.width, canvas.height);
    ctx.root.dataset.lowGpu = 'true';
    return true;
  };

  const frame = (now: number): void => {
    raf = 0;
    if (!shouldRun(now) || degradeIfSlow(now)) return;
    if (now - last >= frameMs()) {
      step(Math.min((now - last) / 1000, 0.1));
      draw(now);
      last = now;
    }
    raf = requestAnimationFrame(frame);
  };

  const wake = (): void => {
    if (ctx.motion() !== 'full') {
      g.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    lastActivity = performance.now();
    if (!raf && ctx.active() && level < LAST_LEVEL) {
      last = lastActivity;
      prevRaf = 0;
      raf = requestAnimationFrame(frame);
    }
  };

  try {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (e.duration > 50) longFrames.push(performance.now());
    });
    observer.observe({ type: 'long-animation-frame', buffered: false });
  } catch {
    // Sin Long Animation Frames en este motor: solo se usa la medición de intervalos.
  }

  resize();
  if (level < LAST_LEVEL) draw(0);
  wake();
  const unsubscribe = ctx.subscribe(wake);
  window.addEventListener('resize', resize);
  window.addEventListener('pointermove', wake, { passive: true });
  window.addEventListener('keydown', wake, { passive: true });

  return () => {
    cancelAnimationFrame(raf);
    observer?.disconnect();
    unsubscribe();
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointermove', wake);
    window.removeEventListener('keydown', wake);
    canvas.remove();
  };
}
