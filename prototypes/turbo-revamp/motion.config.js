/* Fuente única de tiempos y curvas de la piel Turbo Azul (IDE de DOS). El DOS no interpola: casi todo va a saltos (steps) y solo usa transform y opacity; el canvas del fuego de texto y del fondo es libre. El CSS lee estos valores como variables (ver applyCssTokens). */
import { spring, steps } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). El cursor parpadea a 1 Hz y el spinner de la barra de teclas avanza a 8 Hz; nada supera 3 Hz de destello. */
  css: { fast: 80, base: 160, slow: 240, blink: 1000, bob: 1200, step: 480, spin: 480, read: 1600, type: 1400, breathe: 2400, twitch: 6000, rise: 1500 },
  cut: { x: -16, ms: 240, each: 30, ease: steps(4) },
  slide: { ms: 200, ease: steps(4) },
  pop: { lift: -8, up: 80, down: 160, ease: steps(3) },
  count: { ms: 700, ease: steps(14) },
  fill: { ms: 600, ease: steps(16) },
  /** Zoom F5 y apertura de ventana: la ventana crece desde su origen en pasos discretos. */
  zoom: { ms: 280, ease: steps(5) },
  open: { ms: 260, ease: steps(5) },
  menu: { ms: 140, ease: steps(3) },
  permit: { y: -24, ms: 220, ease: steps(4) },
  /** Error 200: el diálogo rojo cae de un golpe y la ventana tiembla dos veces (≈ 2 Hz). */
  err: { shake: [{ to: -5, duration: 50 }, { to: 5, duration: 60 }, { to: -3, duration: 60 }, { to: 0, duration: 80 }], drop: 220 },
  bubble: { x: -10, in: 200, out: 160, hold: 3400, ease: steps(3) },
  slam: { from: 1.8, ms: 260, ease: steps(4) },
  /** Compilación: líneas por segundo y duración de cada fase (ms). */
  compile: { lines: 1480, ms: 1500, link: 900, hold: 280 },
  boot: { post: 900, hold: 600, out: 220 },
  ship: { make: 1500, link: 1000, run: 4200 },
  /** Mascotas: parpadeo (ms entre cierres y duración), mirada (zona muerta en px; la suelta solo tras idleAfter sin ratón), reacción a hover/clic y transición de ánimo con anticipación (pre), golpe (post) y remate (settle). Cada par es [escalaX, escalaY, desplazamientoY]. */
  mascot: {
    blink: { min: 2600, max: 5600, ms: 120 },
    gaze: { dead: 36 },
    look: { min: 3200, max: 6200, hold: 900, idleAfter: 2500 },
    poke: {
      hover: { lift: -4, up: 70, down: 110, sy: 1.06, hold: 700, steps: 2 },
      click: { lift: -10, up: 80, down: 160, sy: 1.14, hold: 900, steps: 3 },
    },
    enter: {
      pre: 70, post: 90, settle: 110, steps: 3,
      running: { pre: [1.1, 0.86, 3], post: [0.94, 1.08, -4] },
      waiting: { pre: [0.94, 0.94, 0], post: [1.04, 1.1, -6] },
      idle: { pre: [1.08, 0.88, 3], post: [0.94, 1.14, -10] },
      error: { pre: [1.12, 0.9, 2], post: [1.1, 0.94, 0], shake: 5 },
    },
  },
  /** Muelle suave solo para el aviso del globo de la mascota. */
  spring: { stiffness: 320, damping: 20 },
};

/** Curva de muelle a partir de los parámetros del token (reservada: el DOS casi nunca la usa). */
export const springOf = (p = motion.spring) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root para que las hojas de estilo no tengan números propios. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
