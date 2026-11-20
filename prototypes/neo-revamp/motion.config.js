/* Fuente única de tiempos, retardos y curvas de la piel Neo Wiwo. En el DOM solo se anima transform y opacity; el resto son uniforms de three.js. */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

/** Curva expresiva de la marca (cubic-bezier(.2,.8,.2,1)) en la sintaxis de anime.js. */
export const EXPRESSIVE = 'cubicBezier(.2,.8,.2,1)';

export const motion = {
  scramble: { say: 380 },
  stagger: { each: 45, ms: 520, rise: 14, ease: EXPRESSIVE },
  pop: { lift: -7, scale: 1.12, ms: 760, spring: { stiffness: 260, damping: 11 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 900, ease: EXPRESSIVE },
  intro: {
    shell: { y: 18, ms: 640 },
    rail: { y: 10, ms: 520, each: 45, at: 120 },
    tree: { x: -14, ms: 520, each: 26, at: 200 },
    center: { y: 14, ms: 560, each: 60, at: 280 },
    side: { x: 16, ms: 560, each: 70, at: 360 },
    status: { ms: 420, at: 520 },
  },
  view: { rise: 12, each: 40, ms: 420, dim: 0.4, scale: 0.992 },
  permit: { y: -18, scale: 0.96, ms: 800, spring: { stiffness: 220, damping: 15 } },
  error: {
    shakeX: [{ to: -6, duration: 50 }, { to: 7, duration: 60 }, { to: -4, duration: 70 }, { to: 2, duration: 80 }, { to: 0, duration: 160 }],
    shakeY: [{ to: 2, duration: 80 }, { to: -1, duration: 100 }, { to: 0, duration: 160 }],
    flash: [{ to: 1, duration: 120 }, { to: 0, duration: 700, ease: 'outQuad' }],
  },
  bubble: { x: -10, scale: 0.92, in: 560, out: 320, hold: 3600, spring: { stiffness: 240, damping: 14 } },
  slam: { from: -22, scale: 1.4, ms: 560, spring: { stiffness: 300, damping: 12 } },
  orb: {
    mood: 900,
    ease: EXPRESSIVE,
    crash: 1100,
    repair: 1400,
  },
  /** Personalidad de la mascota: tiempos en s salvo indicación; cada reacción sigue anticipación → acción → asentamiento. */
  mascot: {
    blink: { every: [2.2, 5.2], dur: 0.17, double: 0.22 },
    look: { follow: 7, scan: 1.35, wake: 3.2, range: 520 },
    hop: { anticipate: 130, rise: 190, fall: 230, settle: 520, height: 0.42, squash: 0.5, stretch: 0.55 },
    hover: { in: 260, out: 480 },
    react: { ms: 620 },
    antenna: { stiffness: 38, damping: 5.2 },
    mood: { ms: 700 },
  },
  launch: { charge: 3, lift: 4.5, end: 8, hold: 9 },
  sheet: { ms: 420 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
