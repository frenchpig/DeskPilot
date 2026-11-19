/* Fuente única de tiempos, retardos y curvas de la piel CRT. Todo movimiento usa solo transform y opacity (o uniforms del shader). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  scramble: { ms: 700, say: 420 },
  stagger: { from: -14, each: 45, ms: 480, ease: 'outExpo' },
  pop: { scale: 1.28, tilt: 6, ms: 750, spring: { stiffness: 260, damping: 9 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 800, ease: 'outCubic' },
  powerOn: {
    tube: { y: 0.004, x: 0.55, ms: 620, ease: 'outQuart' },
    pulse: 420,
    rail: { y: -16, ms: 500, each: 50, at: 380 },
    tree: { x: -18, ms: 460, each: 22, at: 460 },
    center: { y: 10, ms: 520, each: 55, at: 560 },
    side: { x: 22, ms: 520, each: 70, at: 640 },
    status: { ms: 400, at: 900 },
  },
  view: { pulse: 240, scale: 0.985, dim: 0.35, ms: 420, each: 40, rise: 12, itemMs: 420 },
  permit: { y: -26, scale: 0.94, ms: 900, spring: { stiffness: 190, damping: 13 } },
  error: {
    glitch: [{ to: 1, duration: 90 }, { to: 0.5, duration: 280 }, { to: 0, duration: 520 }],
    shakeX: [{ to: -9, duration: 50 }, { to: 11, duration: 60 }, { to: -6, duration: 70 }, { to: 4, duration: 90 }, { to: 0, duration: 200 }],
    shakeY: [{ to: 3, duration: 80 }, { to: -2, duration: 100 }, { to: 0, duration: 200 }],
    squeeze: [{ to: 1.012, duration: 70 }, { to: 0.992, duration: 90 }, { to: 1, duration: 260 }],
    ease: 'outQuad',
  },
  alert: { ms: 800, ease: 'outQuad' },
  bubble: { scale: 0.6, x: -10, in: 600, out: 400, hold: 3600, spring: { stiffness: 240, damping: 12 } },
  slam: { scale: 2.2, ms: 520, ease: 'outBack' },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
