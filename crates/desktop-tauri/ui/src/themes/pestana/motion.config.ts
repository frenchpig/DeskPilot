/**
 * Fuente única de tiempos, distancias y curvas del movimiento de la piel Pestaña (`choreo.ts`). Solo se animan
 * `transform` y `opacity`; las unidades son milisegundos, píxeles y grados. Valores tomados de
 * `prototypes/pestana-revamp/motion.config.js`, con el desprendido del error recortado al tamaño de la tarjeta del chat.
 */
export const MOTION = {
  /** Ventana que llega: crece desde su pestaña (esquina superior izquierda) mientras aparece. */
  zoom: { from: 0.94, ms: 280, each: 70, ease: 'outCubic' },
  /** Corte de lista: los elementos entran desde la izquierda, uno tras otro. */
  cut: { x: -14, ms: 260, each: 30, ease: 'outCubic' },
  /** La pestaña recién activada se asienta desde unos píxeles más abajo. */
  tab: { y: 3, ms: 300, spring: { stiffness: 380, damping: 24 } },
  /** Ventana de permiso o plan: baja desde arriba y se asienta con muelle. */
  permit: { y: -28, ms: 460, spring: { stiffness: 280, damping: 28 } },
  /** Error: la tarjeta se desprende (gira y cae) y queda en el reposo que fija el CSS (`--pe-detach-*`). */
  detach: { rot: -1.2, x: 8, y: 5, from: { x: 0, y: -18, rot: 0 }, ms: 520, spring: { stiffness: 220, damping: 24 } },
  /** Cambio de vista: la vista que llega al centro sube desde abajo mientras aparece. */
  view: { ms: 240, y: 10, ease: 'outCubic' },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al arranque. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
