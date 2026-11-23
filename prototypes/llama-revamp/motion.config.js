/* Fuente única de tiempos, retardos y curvas de la piel Llama (reproductor de 1999). Todo movimiento DOM usa solo transform y opacity; el CSS lee estos valores como variables (ver applyCssTokens). Los canvas y el shader de Ship it dibujan libres. */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema, del selector de apariencia o de un navegador automatizado. */
export const calm = () => navigator.webdriver === true || document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). */
  css: { fast: 90, base: 200, slow: 320, beat: 520, bob: 1500, spin: 3600, scroll: 14000, toast: 240, led: 1100 },
  load: { y: 8, ms: 280, each: 36, ease: 'outCubic' },
  slide: { ms: 300, spring: { stiffness: 380, damping: 26 } },
  pop: { lift: -7, up: 90, down: 460, spring: { stiffness: 340, damping: 11 } },
  count: { ms: 800, ease: 'outExpo' },
  fill: { ms: 700, ease: 'outCubic' },
  track: { in: 220, hold: 70, out: 260, ease: 'inOutQuart' },
  boot: { card: 520, hold: 1700, out: 380, bar: 1400 },
  permit: { y: -26, ms: 520, spring: { stiffness: 260, damping: 14 } },
  drop: { y: -18, ms: 300, spring: { stiffness: 320, damping: 22 } },
  eq: { ms: 700, each: 60, jitter: 900 },
  skip: { bands: 6, in: 90, hold: 260, out: 380, shake: [{ to: -7, duration: 40 }, { to: 8, duration: 40 }, { to: -5, duration: 50 }, { to: 3, duration: 60 }, { to: 0, duration: 90 }] },
  rewind: { ms: 760, bands: 6, ease: 'inOutQuad', time: 700 },
  bubble: { x: -14, in: 360, out: 240, hold: 3400, spring: { stiffness: 300, damping: 16 } },
  slam: { from: 2.2, ms: 380, spring: { stiffness: 320, damping: 14 } },
  ship: { enq: 600, items: 3, itemEach: 420, count: [0, 1.2, 2.4, 3.6], end: 8, jump: 7 },
  viz: { fps: 30, bars: 19, peakFall: 0.012 },
  /** Mascotas: parpadeo aleatorio, mirada, reacciones, transición entre estados y ascuas (canvas libre). */
  mascot: {
    blink: { min: 1800, max: 4600, ms: 130 },
    gaze: { pupil: 1.9, head: 3.5 },
    hover: { scale: 1.07, rot: 4, ms: 360 },
    click: { squash: 90, jump: -15, up: 190, down: 360, spring: { stiffness: 300, damping: 9 } },
    trans: { squash: 110, settle: 520, spring: { stiffness: 240, damping: 9 }, ear: 380 },
    embers: { fps: 24, rate: { running: 22, waiting: 6, idle: 2, error: 9 } },
  },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root para que las hojas de estilo no tengan números propios. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
