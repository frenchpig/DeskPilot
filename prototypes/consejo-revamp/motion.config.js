/* Fuente única de tiempos, retardos y curvas de la piel Consejo Municipal. Todo movimiento usa solo transform y opacity; el CSS lee estos valores como variables (ver applyCssTokens). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema, del selector de apariencia o de un navegador automatizado (pruebas deterministas). */
export const calm = () => navigator.webdriver || document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  /** Tiempos que el CSS consume como --d-* (ms). */
  css: { fast: 90, base: 160, slow: 240, bob: 1400, tick: 34000 },
  drop: { y: -14, ms: 220, each: 34, ease: 'outQuad' },
  slide: { ms: 180, spring: { stiffness: 420, damping: 30 } },
  pop: { lift: -6, up: 80, down: 300, spring: { stiffness: 420, damping: 14 } },
  count: { ms: 800, ease: 'outQuad' },
  fill: { ms: 600, ease: 'outQuad' },
  window: { y: 18, ms: 240, ease: 'outQuad' },
  headline: { y: -12, ms: 260, ease: 'outBack' },
  boot: { blocks: 2400, hold: 500, out: 260 },
  quake: { shake: [{ to: -7, duration: 40 }, { to: 8, duration: 50 }, { to: -6, duration: 50 }, { to: 4, duration: 60 }, { to: 0, duration: 120 }], flash: 520 },
  bubble: { x: -10, in: 260, out: 220, hold: 3600, spring: { stiffness: 340, damping: 18 } },
  slam: { from: 1.8, ms: 300, spring: { stiffness: 340, damping: 15 } },
  ship: { clip: 460, count: [0, 1, 2, 3.2], end: 9 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos del bloque `css` como variables de :root para que las hojas de estilo no tengan números propios. */
export function applyCssTokens() {
  const s = document.documentElement.style;
  for (const [n, v] of Object.entries(motion.css)) s.setProperty(`--d-${n}`, `${v}ms`);
}
