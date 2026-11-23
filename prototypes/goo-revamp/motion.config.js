/* Fuente única de tiempos, retardos y curvas de la piel Goo. Todo movimiento DOM usa solo transform y opacity; el mercurio vive en shaders three.js. */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema, del selector de apariencia o de un navegador automatizado (verificador). */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches || navigator.webdriver === true;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  type: { ms: 700, say: 420 },
  jelly: { y: 16, ms: 760, each: 46, spring: { stiffness: 170, damping: 11 } },
  stamp: { s: 0.86, ms: 620, spring: { stiffness: 230, damping: 10 } },
  pop: { lift: -10, squash: 0.82, ms: 620, spring: { stiffness: 260, damping: 8 } },
  menu: { y: 10 },
  dialog: { y: -26, spring: { stiffness: 170, damping: 11 } },
  powerOn: {
    rail: { y: -22, ms: 760, each: 60, at: 200 },
    tree: { x: -22, ms: 700, each: 30, at: 320 },
    center: { y: 18, ms: 760, each: 70, at: 420 },
    side: { x: 24, ms: 720, each: 90, at: 520 },
    status: { ms: 520, at: 800 },
  },
  view: { x: 26, ms: 640, spring: { stiffness: 150, damping: 12 } },
  permit: { y: -34, ms: 980, spring: { stiffness: 150, damping: 10 } },
  error: {
    shakeX: [{ to: -7, duration: 60 }, { to: 8, duration: 70 }, { to: -4, duration: 90 }, { to: 2, duration: 110 }, { to: 0, duration: 260 }],
    wobble: [{ to: 0.7, duration: 90 }, { to: 1.12, duration: 120 }, { to: 1, duration: 320 }],
  },
  bubble: { x: -14, in: 640, out: 420, hold: 3600, spring: { stiffness: 220, damping: 11 } },
  slam: { from: 2.2, ms: 760, spring: { stiffness: 200, damping: 9 } },
  bead: { ms: 760, stretch: 2.1, spring: { stiffness: 140, damping: 13 } },
  bg: { fps: 22, scale: 0.5, blobs: 9, drift: 0.00011, pull: 0.0016 },
  mascot: {
    fps: 30,
    /* Muelles (w: frecuencia rad/s, z: amortiguamiento): cuerpo gelatinoso, rasgos suaves y retraso de piezas (follow-through). */
    spring: { body: { w: 17, z: 0.3 }, soft: { w: 12, z: 0.8 }, lag: { w: 21, z: 0.5 }, gaze: { w: 15, z: 0.75 } },
    /* Salto: anticipación (agacharse), impulso, gravedad en unidades de lienzo/s². */
    hop: { wait: 0.11, g: 7, click: 1.7, hover: 0.9, mood: 1.5, alert: 1.75, squash: 5, stretch: 7 },
    blink: { min: 2, max: 5, ms: 160 },
    wander: { idleMs: 4000, min: 1.6, max: 3.4 },
    awake: { hover: 3, click: 4.5 },
    /* Postura objetivo por estado: escala, ojos, boca, cejas, óxido, inclinación y vibración del radio. */
    pose: {
      running: { sy: 1.03, sx: 0.98, open: 0.85, smile: 0.15, mouth: 0, brow: 0.7, ox: 0, lean: 0, wob: 0.05, breath: [3.2, 0.025] },
      waiting: { sy: 1.16, sx: 0.93, open: 1.25, smile: -0.1, mouth: 0.85, brow: -0.8, ox: 0, lean: 0, wob: 0.03, breath: [5.5, 0.035] },
      idle: { sy: 0.88, sx: 1.06, open: 0.95, smile: 0.9, mouth: 0, brow: 0, ox: 0, lean: 0, wob: 0.012, breath: [1.3, 0.02] },
      error: { sy: 0.74, sx: 1.12, open: 1, smile: -0.9, mouth: 0, brow: -0.3, ox: 1, lean: 0.25, wob: 0, breath: [1, 0] },
    },
  },
  scene: { t: { fill: 3, neck: 4.5, rise: 6, rain: 6.6, done: 8 } },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);
