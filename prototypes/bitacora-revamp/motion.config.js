/* Fuente única de tiempos, retardos y curvas de la piel Bitácora. Todo movimiento usa solo transform y opacity (o uniforms/escenas three.js). */
import { spring } from 'anime';

/** Movimiento reducido: del sistema, del selector de apariencia o de un navegador automatizado (capturas estables). */
export const calm = () => document.body.dataset.motion === 'none' || navigator.webdriver === true || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  scramble: { ms: 700, say: 380 },
  deal: { each: 55, ms: 520, rise: 14, tilt: 1.2, ease: 'outExpo' },
  discover: { scale: 1.16, flash: 0.9, ms: 620, spring: { stiffness: 240, damping: 13 } },
  pop: { lift: -7, up: 110, down: 560, spring: { stiffness: 300, damping: 10 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 900, ease: 'outCubic' },
  powerOn: { sky: 900, rail: [200, 60, 480], tree: [320, 36, 520], center: [440, 80, 560], side: [560, 90, 520], status: [820, 40, 380] },
  page: { ms: 460, shift: 18, sweep: 520, ease: 'outQuart' },
  signal: { drop: -18, ms: 800, spring: { stiffness: 200, damping: 14 }, ripple: 2200 },
  error: {
    shake: { x: [{ to: -8, duration: 50 }, { to: 9, duration: 60 }, { to: -5, duration: 60 }, { to: 0, duration: 120 }], y: [{ to: 3, duration: 70 }, { to: -2, duration: 80 }, { to: 0, duration: 120 }] },
    flash: [{ to: 0.55, duration: 80 }, { to: 0, duration: 700, ease: 'outQuad' }],
    nova: 900,
  },
  alert: { ms: 800 },
  bubble: { x: -10, in: 520, out: 300, hold: 3600, spring: { stiffness: 260, damping: 14 } },
  slam: { from: 1.9, ms: 560, ease: 'outBack' },
  sky: { fps: 30, scale: 0.6, shooting: [9000, 22000] },
  /* Mascotas: fps del bucle, ritmo del cambio de ánimo, parpadeo, mirada, muelle de squash, salto del clic y chisporroteo. */
  mascot: {
    fps: 30, blend: 5, swap: 0.55, blink: [2.2, 5.5], blinkMs: 150, wanderAfter: 3, lookRate: 7, hoverRate: 8,
    boop: { k: 110, c: 9, hop: 4.4, gravity: 15, squash: 1, swapSquash: 0.55, swapHop: 2.3 },
    crackle: [0.9, 2.4], res: { small: 224, big: 384 },
  },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
