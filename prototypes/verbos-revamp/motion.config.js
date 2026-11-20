/* Fuente única de tiempos, retardos y curvas de la piel Verbos (aventura gráfica de piratas). Todo movimiento de CSS/anime usa solo transform y opacity; los canvas de píxeles (escena, mascotas, Ship it) se redibujan a pocos fps y quedan fuera de esa regla. El CSS lee estos valores como variables (ver applyCssTokens). */
import { spring } from 'anime';

/** Preferencia de movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

export const motion = {
  cut: { x: -14, each: 40, ms: 300, ease: 'outCubic' },
  slide: { ms: 520, spring: { stiffness: 320, damping: 26 } },
  pop: { lift: -8, up: 120, down: 520, spring: { stiffness: 300, damping: 9 } },
  count: { ms: 900, ease: 'outExpo' },
  fill: { ms: 800, ease: 'outCubic' },
  /** Frase del narrador: caracteres por segundo, pausa tras puntuación y tiempo visible. */
  speech: { cps: 38, hold: 3200, in: 180, out: 260 },
  /** Cortina de columnas pixeladas entre vistas, al reiniciar y al arrancar. */
  wipe: { cols: 12, in: 220, out: 240, each: 22, hold: 90, ease: 'inOutQuad' },
  permit: { y: -18, ms: 700, spring: { stiffness: 220, damping: 14 } },
  overboard: { tilt: [{ to: -4, duration: 90 }, { to: 3, duration: 110 }, { to: -2, duration: 130 }, { to: 0, duration: 260 }], drop: [{ to: 10, duration: 160 }, { to: -4, duration: 120 }, { to: 0, duration: 260 }] },
  slam: { scale: 2.2, ms: 520, ease: 'outBack' },
  title: { y: -48, ms: 640, each: 70, ease: 'outBounce' },
  scene: { fps: 10 },
  launch: { dock: 1.2, sail: 6.4, done: 7.4 },
};

/** Curva de muelle a partir de los parámetros del token. */
export const springOf = (p) => spring(p);

/** Publica los tiempos de la cortina y de la escena como variables CSS (--wipe-cols, --scene-fps). */
export function applyCssTokens() {
  const r = document.documentElement.style;
  r.setProperty('--wipe-cols', motion.wipe.cols);
  r.setProperty('--scene-fps', motion.scene.fps);
}
