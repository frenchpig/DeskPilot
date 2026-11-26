/**
 * Fuente única de tiempos, retardos, distancias y curvas de Neo Wiwo (`choreo.ts` y `mascot/controller.ts`).
 * En el DOM solo se animan `transform` y `opacity`; lo demás son uniformes de three.js dentro del canvas de la mascota.
 * Unidades: milisegundos y píxeles, salvo las marcadas en segundos (`mascot.blink`, `mascot.look`, `mascot.antenna`).
 */

/** Curva expresiva de la marca (`cubic-bezier(.2,.8,.2,1)`) en la sintaxis de anime.js. */
export const EXPRESSIVE = 'cubicBezier(.2,.8,.2,1)';

export const MOTION = {
  /** Entrada escalonada genérica: sube un poco y se hace opaca. */
  stagger: { each: 45, ms: 520, rise: 14, ease: EXPRESSIVE },
  /** Arranque: cada región entra a su ritmo (`at` = retardo de la región). */
  intro: {
    rail: { y: 10, ms: 520, each: 45, at: 120 },
    tree: { x: -14, ms: 520, each: 26, at: 200 },
    center: { y: 14, ms: 560, each: 60, at: 280 },
    side: { x: 16, ms: 560, each: 70, at: 360 },
  },
  /** Cambio de vista: el contenido nuevo entra por capas tras un breve asentamiento. */
  view: { rise: 12, each: 40, ms: 420, dim: 0.4, settle: 90 },
  /** Tarjeta de permiso: baja con muelle suave. */
  permit: { y: -18, scale: 0.96, ms: 800, spring: { stiffness: 220, damping: 15 } },
  /** Velo de error: destello rojo (opacity) sobre una capa fija; nunca se mueve `.shell`. */
  error: { flash: 0.16, in: 120, out: 700 },
  /** Mascota de three.js: tiempos de pose y personalidad. */
  mascot: {
    fps: { sm: 30, md: 45 },
    /** Contextos WebGL simultáneos; el resto de mascotas se dibuja con el orbe de CSS (el navegador admite unos 16 en total). */
    maxContexts: 8,
    blink: { every: [2.2, 5.2], dur: 0.17, double: 0.22 },
    look: { follow: 7, scan: 1.35, wake: 3.2, range: 520 },
    hop: { anticipate: 130, rise: 190, fall: 230, settle: 520, height: 0.42, squash: 0.5, stretch: 0.55 },
    hover: { in: 260, out: 480 },
    antenna: { stiffness: 38, damping: 5.2 },
    mood: { ms: 700 },
    orb: { ease: EXPRESSIVE, crash: 1100, repair: 1400 },
  },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al arranque. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
