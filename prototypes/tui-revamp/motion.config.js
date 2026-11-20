/* Fuente única de tiempos, retardos y curvas de la piel TUI. Todo movimiento usa solo transform y opacity (o uniforms del shader). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema, del selector de apariencia o una sesión automatizada (capturas estables). */
export const calm = () => document.body.dataset.motion === 'none' || navigator.webdriver === true || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

/** Ancho de una celda de carácter en px; los desplazamientos van en múltiplos de ella. */
export const CELL = 8.4;

export const motion = {
  scramble: { ms: 700, say: 380 },
  stagger: { each: 40, ms: 360, steps: 24 },
  pop: { lift: -6, up: 90, down: 520, spring: { stiffness: 320, damping: 10 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 800, ease: 'outCubic' },
  powerOn: { wipe: 900, rail: [250, 40, 300], tree: [350, 24, 300], center: [450, 70, 360], side: [600, 80, 360], status: [750, 40, 260] },
  view: { wipe: 420, each: 40, ms: 300 },
  permit: { drop: CELL * 2, ms: 700, spring: { stiffness: 240, damping: 14 } },
  error: {
    pulse: 700,
    glitch: [{ to: 1, duration: 160 }, { to: 0.4, duration: 260 }, { to: 0, duration: 500, ease: 'outQuad' }],
    head: [{ to: -CELL, duration: 50 }, { to: CELL, duration: 60 }, { to: -CELL, duration: 60 }, { to: 0, duration: 80 }],
    winX: [{ to: CELL, duration: 50 }, { to: -CELL, duration: 60 }, { to: CELL, duration: 60 }, { to: 0, duration: 120 }],
    winY: [{ to: -2, duration: 70 }, { to: 3, duration: 70 }, { to: 0, duration: 120 }],
    hit: 420,
  },
  alert: { ms: 600 },
  bubble: { in: 500, out: 300, hold: 3600, spring: { stiffness: 260, damping: 14 } },
  mascot: {
    fps: 12, fpsSubtle: 6, breathe: 3.4,
    blinkEvery: [2.2, 5.6], blinkMs: 150,
    peek: { every: [6, 11], ms: 1100 },
    gaze: { rangeX: 260, rangeY: 160, ease: 0.28 },
    hover: { in: 160, out: 420 },
    poke: 1100,
    morph: { ms: 520 },
    hop: { crouch: 1, up: 1.4, down: 70, rise: 120, fall: 460, spring: { stiffness: 260, damping: 11 } },
  },
  slam: { from: -30, ms: 520, spring: { stiffness: 300, damping: 11 } },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
