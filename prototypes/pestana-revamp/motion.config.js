/* Fuente única de tiempos, retardos y curvas de la piel Pestaña Amarilla (BeOS R5). Todo movimiento de CSS/anime usa solo transform y opacity. El CSS lee `motion.css` como variables --d-* (ver applyCssTokens). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema, del selector de apariencia o la automatización (navigator.webdriver). */
export const calm = () => navigator.webdriver === true || document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). */
  css: { fast: 90, base: 200, slow: 340, bob: 1600, led: 1100, breathe: 3200 },
  /** Ventana que llega: zoom desde la pestaña (escala + opacidad). */
  zoom: { from: 0.94, ms: 280, each: 70, ease: 'outCubic' },
  cut: { x: -14, ms: 260, each: 30, ease: 'outCubic' },
  slide: { ms: 260, spring: { stiffness: 420, damping: 32 } },
  tab: { y: 3, ms: 300, spring: { stiffness: 380, damping: 24 } },
  pop: { lift: -6, up: 90, down: 360, spring: { stiffness: 340, damping: 26 } },
  permit: { y: -28, ms: 460, spring: { stiffness: 280, damping: 28 } },
  /** Error: la ventana se desprende (gira y cae) y vuelve a encajar al reparar. */
  detach: { rot: -2.4, x: 14, y: 10, ms: 520, spring: { stiffness: 220, damping: 24 }, snap: 320, snapEase: 'outCubic' },
  /** Cambio de vista: la ventana del centro entra desde abajo con la opacidad. */
  view: { in: 240, y: 10 },
  bubble: { x: -12, in: 340, out: 220, hold: 3400, spring: { stiffness: 320, damping: 26 } },
  slam: { from: 1.9, ms: 360, spring: { stiffness: 340, damping: 26 } },
  /** Mascotas: transición entre ánimos (anticipación, estirón, asentamiento), parpadeo (ms) y reacciones a hover/clic. */
  mascot: {
    trans: { anticip: 90, stretch: 150, settle: 520, tab: 16, spring: { stiffness: 300, damping: 9 } },
    blink: 90, gap: [2400, 5200], gapWait: [3800, 7000], gapIdle: [4200, 8000],
    hoverMs: 1100, clickMs: 1500, spring: { stiffness: 340, damping: 11 },
    click: { lift: -16, up: 130, down: 520, spin: 26, spring: { stiffness: 260, damping: 8 } },
  },
  boot: { logo: 700, hold: 1200, out: 340 },
  /** Ship it: las ventanas se apilan, se alinean, el zoom de pestaña y el vuelo al Deskbar. Tiempos en ms. */
  ship: { cascade: 420, each: 110, align: 520, zoom: 360, fly: 700, stamp: 520, count: [0, 1, 2, 3.2], end: 6.6, alignSpring: { stiffness: 240, damping: 28 }, stampSpring: { stiffness: 280, damping: 26 } },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
