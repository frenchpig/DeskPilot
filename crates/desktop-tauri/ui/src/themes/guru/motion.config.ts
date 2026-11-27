/**
 * Fuente única de tiempos, retardos, distancias y curvas del movimiento de la piel Gurú (`choreo.ts`, `effects.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles. Valores tomados de
 * `prototypes/guru-revamp/motion.config.js`.
 */
export const MOTION = {
  /** Corte de lista: las filas entran de izquierda a derecha, una tras otra, como un cambio de pantalla de la Amiga. */
  cut: { x: -24, ms: 300, each: 34, ease: 'outCubic' },
  /** Barras copper entre vistas: `bars` franjas cruzan la pantalla de lado a lado (entrada, pausa y salida). */
  copper: { bars: 8, in: 150, hold: 30, out: 170, each: 16, ease: 'inOutQuad' },
  /** System Request de permiso: baja desde arriba y se asienta con muelle. */
  permit: { y: -60, ms: 520, spring: { stiffness: 260, damping: 18 } },
  /**
   * Guru Meditation: el marco rojo de la capa fija parpadea `blinks` veces (≈1 / (on + off) = 2 Hz como máximo, con
   * `off` por encima de 200 ms) y tiembla. `shake` son cuadros WAAPI sobre esa capa, no sobre `.shell`:
   * `at` es el instante como fracción de `ms` y `x` el desplazamiento horizontal en píxeles.
   */
  guru: {
    blinks: 3,
    on: 260,
    off: 220,
    shake: { ms: 300, frames: [{ at: 0.13, x: -6 }, { at: 0.3, x: 7 }, { at: 0.47, x: -4 }, { at: 0.67, x: 2 }, { at: 1, x: 0 }] },
  },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al arranque. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
