/* Fuente única de tiempos, retardos y curvas de la piel Expediente. Todo movimiento usa solo transform y opacity (o uniforms/escena three.js). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  type: { feedMs: 26, voiceHold: 5200, voiceEvery: 7000 },
  scramble: { ms: 700, say: 380 },
  stagger: { each: 55, ms: 460, rise: 10, ease: 'outCubic' },
  pop: { lift: -7, up: 110, down: 560, tilt: 5, spring: { stiffness: 300, damping: 9 } },
  count: { ms: 900, ease: 'outExpo' },
  gauge: { ms: 900, ease: 'outCubic' },
  powerOn: { head: [180, 80, 520], rail: [320, 55, 520], tree: [420, 26, 460], center: [520, 65, 520], side: [640, 80, 520], status: [820, 40, 360] },
  page: { cover: 240, reveal: 380, ease: 'inOutCubic', slide: 14 },
  permit: { y: -18, tilt: -2.2, ms: 820, spring: { stiffness: 210, damping: 14 } },
  roll: { ms: 1300, bounces: 3, spin: 9.5, gap: 0.16 },
  shatter: { ms: 1500, gravity: 9, spread: 2.4 },
  repair: { ms: 900 },
  error: {
    shake: [{ to: -6, duration: 50 }, { to: 7, duration: 60 }, { to: -4, duration: 60 }, { to: 0, duration: 120 }],
    tint: { in: 180, out: 1400, peak: 1 },
    stamp: { scale: 1.9, ms: 420, spring: { stiffness: 240, damping: 12 } },
  },
  bubble: { x: -14, in: 520, out: 320, hold: 3600, spring: { stiffness: 260, damping: 14 } },
  voice: { y: 8, in: 420, out: 360 },
  ship: { prepare: 0, roll: 1.2, land: 4.4, stamp: 5.2, done: 7.6 },
  stamp: { scale: 2.6, rotate: -9, ms: 380, spring: { stiffness: 340, damping: 13 } },
  scene: { frameMs: 40, idleMs: 400 },
  narrowPx: 1100,
  slam: { from: -26, ms: 520, spring: { stiffness: 300, damping: 11 } },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
