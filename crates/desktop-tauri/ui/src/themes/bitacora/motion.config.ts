/**
 * Fuente única de tiempos, distancias y curvas de la piel Bitácora (`choreo.ts` y `sky.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Encendido del campamento: cada región entra con su propio ritmo (`at` = retardo de la región). */
  powerOn: {
    rail: { y: -14, ms: 480, each: 60, at: 200 },
    tree: { x: -16, ms: 520, each: 36, at: 320 },
    center: { y: 12, ms: 560, each: 80, at: 440 },
    side: { x: 20, ms: 520, each: 90, at: 560 },
    ease: 'outExpo',
  },
  /** Cambio de vista: la hoja nueva se desliza con un barrido corto. */
  view: { dim: 0.4, rise: 14, ms: 460, each: 46, settle: 90, ease: 'outQuart' },
  /** Tarjeta de permiso: la señal cae con muelle (solo transform; la opacidad va en un tramo corto). */
  signal: { y: -18, ms: 800, spring: { stiffness: 200, damping: 14 } },
  /** Rumor nuevo en el árbol: se reparte como una carta sobre la mesa. */
  deal: { rise: 14, tilt: 1.2, ms: 520, each: 55, ease: 'outExpo' },
  /** Cielo: bucle de baja frecuencia sobre un canvas a escala reducida. */
  sky: { fps: 24, scale: 0.6, stars: 150, shooting: [9000, 22000], planetRadius: 0.05 },
  /**
   * Mascotas de three.js (`mascot/`): fotogramas por segundo, ritmo del cambio de ánimo, parpadeo (segundos entre parpadeos y
   * duración en ms), mirada, muelle de squash y salto del clic, chisporroteo y resolución del render compartido por hueco.
   */
  mascot: {
    fps: 30,
    blend: 5,
    blink: [2.2, 5.5],
    blinkMs: 150,
    wanderAfter: 3,
    lookRate: 7,
    hoverRate: 8,
    boop: { k: 110, c: 9, hop: 4.4, gravity: 15, squash: 1, swapSquash: 0.55, swapHop: 2.3 },
    crackle: [0.9, 2.4],
    res: { md: 288, sm: 176 },
    /** Contextos WebGL como máximo: uno por resolución, compartido por todas las mascotas de ese hueco. */
    maxContexts: 2,
  },
  /** Máximo de elementos animados a la vez por tanda. */
  maxTargets: 24,
  /** Espera máxima a que la interfaz pinte su región central. */
  shellWaitMs: 8000,
} as const;
