/* Fuente única de tiempos, retardos y curvas de la piel Gurú (Amiga Workbench 1.3). Todo movimiento de CSS/anime usa solo transform y opacity; el canvas de three.js y el confeti son libres. El CSS lee estos valores como variables (ver applyCssTokens). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => navigator.webdriver === true || document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). El parpadeo del Guru es de 1,8 s (0,55 Hz, muy por debajo de 3 Hz). */
  css: { fast: 80, base: 200, slow: 320, bob: 900, roll: 700, guru: 1800, led: 1000, breathe: 2800, blink: 160, float: 3200, orbit: 2400 },
  /** Mascotas: anticipación y asentamiento al cambiar de ánimo, reacción al ratón y parpadeo aleatorio (ms). */
  mascot: { squash: 90, stretch: 110, settle: 420, spring: { stiffness: 300, damping: 11 }, hop: -9, spin: 640, blinkMin: 2200, blinkSpan: 3400, look: 3 },
  cut: { x: -24, ms: 300, each: 34, ease: 'outCubic' },
  slide: { ms: 240, spring: { stiffness: 420, damping: 30 } },
  pop: { lift: -9, up: 80, down: 460, spring: { stiffness: 360, damping: 10 } },
  count: { ms: 800, ease: 'outCubic' },
  fill: { ms: 650, ease: 'outCubic' },
  copper: { in: 150, hold: 30, out: 170, each: 16, ease: 'inOutQuad' },
  permit: { y: -60, ms: 520, spring: { stiffness: 260, damping: 18 } },
  guru: { blinks: 3, on: 260, off: 220, shake: [{ to: -6, duration: 40 }, { to: 7, duration: 50 }, { to: -4, duration: 50 }, { to: 2, duration: 60 }, { to: 0, duration: 100 }] },
  kick: { in: 220, hold: 520, out: 260, disk: 420 },
  bubble: { x: -14, in: 360, out: 220, hold: 3400, spring: { stiffness: 320, damping: 18 } },
  slam: { from: 2.2, ms: 380, spring: { stiffness: 340, damping: 14 } },
  boot: { disk: 620, hold: 1300, out: 360, ease: 'outQuad' },
  ship: { win: 560, cop: 360, stamp: 520, count: [0, 1, 2, 3.2], end: 7.4, confetti: 70 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root para que las hojas de estilo no tengan números propios. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
