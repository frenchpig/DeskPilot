/**
 * Fuente única de tiempos, retardos, distancias y curvas de la coreografía CRT (`choreo.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Encendido inicial: cada región entra con su propio ritmo (`at` = retardo de la región). */
  powerOn: {
    rail: { y: -16, ms: 500, each: 50, at: 380 },
    tree: { x: -18, ms: 460, each: 22, at: 460 },
    center: { y: 10, ms: 520, each: 55, at: 560 },
    side: { x: 22, ms: 520, each: 70, at: 640 },
    ease: 'outExpo',
  },
  /** Cambio de vista: el contenido nuevo cae en cascada tras un breve apagón. */
  view: { dim: 0.35, rise: 12, ms: 420, each: 40, settle: 90, ease: 'outQuart' },
  /** Tarjeta de permiso: cae con muelle (solo transform, la opacidad la lleva `crt-on`). */
  permit: { y: -26, scale: 0.94, ms: 900, spring: { stiffness: 190, damping: 13 } },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
