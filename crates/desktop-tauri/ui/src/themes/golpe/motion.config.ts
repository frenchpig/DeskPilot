/**
 * Fuente única de tiempos, retardos, distancias y curvas de la coreografía de «golpe» (`choreo.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos, píxeles y grados.
 */
export const MOTION = {
  /** Entrada de las regiones: cada fila o botón entra con un corte desde la izquierda. */
  cut: { x: -34, ms: 340, each: 38, ease: 'outExpo' },
  /** Regiones del primer encendido (`at` = retardo de la región). */
  boot: {
    rail: { at: 0 },
    tree: { at: 90 },
    center: { at: 190 },
    side: { at: 280 },
  },
  /** Cambio de vista: el contenido nuevo entra en cascada tras un instante. */
  view: { x: -22, ms: 300, each: 26, settle: 80, ease: 'outExpo' },
  /** Diálogo, paleta y menús: caen con una ligera inclinación. */
  dialog: { y: -26, rot: -1.6, ms: 300, ease: 'outExpo' },
  /** Tarjeta de permiso: cae desde arriba y se asienta con su inclinación en reposo (`rest`, la misma que `skin.css`). */
  permit: { y: -140, rot: -7, rest: -0.6, ms: 620, spring: { stiffness: 240, damping: 26 } },
  /**
   * Golpe de error: tiras rojas en diagonal caen sobre la región central, se mantienen un instante y estallan.
   * Las tiras viven en una capa `fixed` aparte (nunca en `.shell`).
   */
  shatter: { strips: 7, slam: 180, hold: 220, burst: 520, stagger: 24, burstStagger: 30, ease: 'outQuart' },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
