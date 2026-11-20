/* Fuente única de tiempos, retardos y curvas de la piel Golpe de Teatro. Todo movimiento usa solo transform y opacity; el CSS lee estos valores como variables (ver applyCssTokens). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). */
  css: { fast: 90, base: 220, slow: 320, bob: 1400, tilt: 2200, run: 520, breathe: 3400, shake: 240, flap: 5200, flapfast: 280 },
  /** Mascotas: parpadeo, mirada, cut-in al cambiar de estado, reacción a hover y clic. */
  mascot: {
    blink: { min: 1800, max: 4600, ms: 110 },
    gaze: { range: 3.2 },
    cut: { flash: 380, anticip: 70, snap: 520, spring: { stiffness: 320, damping: 13 } },
    hover: { lift: -5, rot: -3, ms: 260, spring: { stiffness: 380, damping: 14 } },
    poke: { crouch: 90, jump: 170, land: 560, lift: -18, spring: { stiffness: 360, damping: 11 }, hold: 800 },
  },
  cut: { x: -34, ms: 340, each: 38, ease: 'outExpo' },
  slide: { ms: 300, spring: { stiffness: 380, damping: 26 } },
  pop: { lift: -8, up: 90, down: 480, spring: { stiffness: 340, damping: 11 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 700, ease: 'outCubic' },
  curtain: { in: 260, hold: 90, out: 300, ease: 'inOutQuart' },
  boot: { card: 420, hold: 900, out: 360 },
  permit: { y: -140, rot: -7, ms: 760, spring: { stiffness: 220, damping: 12 } },
  shatter: { strips: 7, slam: 180, hold: 220, burst: 520, mend: 420, shake: [{ to: -10, duration: 40 }, { to: 12, duration: 50 }, { to: -8, duration: 50 }, { to: 5, duration: 60 }, { to: 0, duration: 120 }] },
  bubble: { x: -18, in: 420, out: 260, hold: 3600, spring: { stiffness: 300, damping: 16 } },
  slam: { from: 2.6, ms: 420, spring: { stiffness: 320, damping: 14 } },
  ship: { card: 700, cut: 380, stamp: 520, count: [0, 1, 2, 3.2], end: 7.4, confetti: 90, puffs: 7 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root para que las hojas de estilo no tengan números propios. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
