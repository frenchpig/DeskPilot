/**
 * Fuente única de tiempos, retardos, distancias y curvas de la coreografía de Aero (`choreo.ts`).
 * El rebote (`outBack` y los muelles) es la esencia de la piel. Solo se animan `transform` y `opacity`;
 * las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Encendido inicial: cada región rebota hasta su sitio (`at` = retardo de la región). */
  powerOn: {
    rail: { x: -14, ms: 560, each: 55, at: 260 },
    tree: { x: -16, ms: 520, each: 26, at: 340 },
    center: { y: 14, ms: 560, each: 60, at: 420 },
    side: { x: 18, ms: 560, each: 80, at: 520 },
    status: { y: 8, ms: 460, at: 760 },
    ease: 'outBack',
  },
  /** Cambio de vista: el contenido nuevo sube con rebote tras un breve atenuado. */
  view: { dim: 0.4, rise: 10, ms: 420, each: 45, settle: 90, ease: 'outBack' },
  /** Tarjeta de permiso: cae con muelle suave (la opacidad la lleva su entrada CSS). */
  permit: { y: -22, scale: 0.94, ms: 900, spring: { stiffness: 190, damping: 13 } },
  /** Menús desplegables: cada opción sube un poco, una tras otra. */
  menu: { y: 6, ms: 320, each: 24, ease: 'outBack' },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
