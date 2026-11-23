/* Fuente única de tiempos, retardos y curvas de la piel Frutiger Aero. Todo movimiento usa solo transform y opacity (o uniforms/escenas three.js). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema, del selector de apariencia o un navegador automatizado (capturas estables). */
export const calm = () => document.body.dataset.motion === 'none' || navigator.webdriver === true || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  scramble: { say: 380 },
  stagger: { y: 14, each: 50, ms: 520, ease: 'outBack' },
  pop: { scale: 1.22, ms: 800, spring: { stiffness: 260, damping: 9 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 900, ease: 'outCubic' },
  powerOn: {
    app: { y: 18, scale: 0.97, ms: 700, ease: 'outExpo' },
    rail: { x: -14, ms: 560, each: 55, at: 260 },
    tree: { x: -16, ms: 520, each: 26, at: 340 },
    center: { y: 14, ms: 560, each: 60, at: 420 },
    side: { x: 18, ms: 560, each: 80, at: 520 },
    status: { ms: 460, at: 760 },
  },
  view: { y: 10, ms: 420, each: 45, dim: 0.4 },
  permit: { y: -22, scale: 0.94, ms: 900, spring: { stiffness: 190, damping: 13 } },
  error: {
    shakeX: [{ to: -8, duration: 50 }, { to: 9, duration: 60 }, { to: -5, duration: 70 }, { to: 3, duration: 90 }, { to: 0, duration: 200 }],
    wobble: [{ to: 0.5, duration: 80 }, { to: 0.97, duration: 90 }, { to: 1, duration: 260 }],
    hit: 520,
  },
  bubble: { x: -12, scale: 0.7, in: 600, out: 400, hold: 3600, spring: { stiffness: 240, damping: 12 } },
  slam: { scale: 2.4, ms: 560, ease: 'outBack' },
  drop: { bob: 0.06, breathe: 0.025, squash: 0.08 },
  mascot: { jump: 3.1, gravity: 9.5, stiff: 140, damp: 9 },
  scene: { inflate: 3, release: 4.5, deploy: 8, popAt: 9.5 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
