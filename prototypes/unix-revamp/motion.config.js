/* Fuente única de tiempos, retardos y curvas de la piel Unix (SGI IRIX · Indigo Magic). Todo movimiento DOM usa solo transform y opacity; el CSS lee estos valores como variables (ver applyCssTokens). Las escenas three.js (fsn, error, Ship it) dibujan libres. */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). */
  css: { fast: 90, base: 160, slow: 260, blink: 1050, pulse: 1800, fade: 260, 'mx-pose': 520, 'mx-bob': 620, 'mx-breathe': 3800, 'mx-tilt': 1700, 'mx-buzz': 110, 'mx-fan': 700, 'mx-float': 1500, 'mx-zzz': 3000, 'mx-smoke': 2400, 'mx-sway': 2400, 'mx-jog': 460, 'mx-wag': 900, 'mx-orbit': 1900, 'mx-sweep': 1300 },
  /** Mascotas: vida propia (parpadeo, bostezo, mirada), transición entre estados y reacciones de hover/clic. */
  mascot: {
    blink: { min: 2400, max: 6000, ms: 130, double: 0.22 },
    fidget: { min: 6500, max: 12000 },
    reach: 240,
    swap: { squash: [1.1, 0.86], stretch: [0.94, 1.1], anticipate: 90, up: 140, lift: -9, land: 480, spring: { stiffness: 300, damping: 10 }, shake: [{ to: -7, duration: 45 }, { to: 8, duration: 55 }, { to: -5, duration: 55 }, { to: 3, duration: 65 }, { to: 0, duration: 110 }] },
    hover: { lift: -5, up: 110, down: 380, spring: { stiffness: 340, damping: 11 } },
    click: { jump: -13, up: 130, down: 480, ms: 900, spring: { stiffness: 300, damping: 9 } },
    hello: { ms: 520, spring: { stiffness: 280, damping: 11 } },
    yawn: 1500,
  },
  /** Ventanas que se abren como en 4Dwm: escala desde el centro con un salto seco. */
  open: { from: 0.94, ms: 240, each: 70, ease: 'outCubic' },
  load: { y: 6, ms: 240, each: 30, ease: 'outCubic' },
  slide: { ms: 220, spring: { stiffness: 420, damping: 30 } },
  pop: { lift: -6, up: 80, down: 380, spring: { stiffness: 340, damping: 12 } },
  count: { ms: 700, ease: 'outExpo' },
  fill: { ms: 600, ease: 'outCubic' },
  toolchest: { y: -8, ms: 160, each: 18 },
  view: { ms: 260 },
  boot: { card: 420, bar: 1500, lines: 70, hold: 260 },
  permit: { scale: 0.92, ms: 380, spring: { stiffness: 300, damping: 18 } },
  /** Error: el pedestal cae y la ventana de diagnóstico se planta con un golpe seco. */
  core: { shake: [{ to: -6, duration: 40 }, { to: 7, duration: 40 }, { to: -4, duration: 50 }, { to: 2, duration: 60 }, { to: 0, duration: 90 }], dialog: { scale: [1.12, 1], ms: 300 }, fall: 1.1 },
  /** Reparar = reiniciar daemon: el pedestal se levanta y el LED vuelve a verde. */
  restart: { ms: 900, rise: 1.2 },
  bubble: { x: -10, in: 300, out: 220, hold: 3400, spring: { stiffness: 320, damping: 16 } },
  slam: { from: 2.0, ms: 340, spring: { stiffness: 340, damping: 14 } },
  /** Escena fsn: vuelo de cámara entre pedestales. */
  fly: { ms: 1100, lift: 1.6 },
  ship: { enq: 480, itemEach: 380, count: [0, 1.4, 2.8, 4.2], end: 9 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root para que las hojas de estilo no tengan números propios. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
