/**
 * Fuente única de tiempos, retardos, distancias y curvas de la piel Expediente (`choreo.ts`, `dice.ts`, `table.ts`).
 * Solo se animan `transform` y `opacity` (más la escena three.js de los dados). Unidades: milisegundos y píxeles.
 */
export const MOTION = {
  /** Tope de elementos que una cascada anima a la vez. */
  maxTargets: 60,
  /** Espera máxima a que la interfaz pinte la región central antes de renunciar al encendido. */
  shellWaitMs: 4000,
  /** Encendido inicial: cada región se posa por turnos (`at` = retardo de la región). */
  powerOn: {
    rail: { y: 10, ms: 520, each: 55, at: 320 },
    tree: { y: 10, ms: 460, each: 26, at: 420 },
    center: { y: 10, ms: 520, each: 65, at: 520 },
    side: { y: 10, ms: 520, each: 80, at: 640 },
    ease: 'outCubic',
  },
  /** Cambio de vista: el contenido nuevo se posa en cascada como una hoja de papel. */
  view: { dim: 0.35, rise: 10, ms: 460, each: 55, settle: 90, ease: 'outCubic' },
  /** Tarjeta de permiso: la hoja baja con muelle y un leve giro. */
  permit: { y: -18, tilt: -2.2, ms: 820, spring: { stiffness: 210, damping: 14 } },
  /** Mesa de dados (three.js): tirada, estallido, reparación y ritmo de fotogramas. */
  roll: { ms: 1300, bounces: 3, spin: 9.5, gap: 0.16 },
  shatter: { ms: 1500, gravity: 9, spread: 2.4 },
  repair: { ms: 900 },
  scene: { frameMs: 40, idleMs: 400 },
  /** Ship it: cuánto tarda cada tirada mientras el despliegue sigue en curso. */
  ship: { rollMs: 1500, againMs: 2600 },
  /** Panel del dado roto al entrar en error: cuánto se queda a la vista antes de recogerse. */
  panic: { holdMs: 6000 },
} as const;

/** Parámetros del muelle de anime.js. */
export type SpringParams = { stiffness: number; damping: number };
