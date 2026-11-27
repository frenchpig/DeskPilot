/**
 * Fuente única de tiempos, retardos, distancias y curvas de la coreografía de Llama (`choreo.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Carga de pista: lo que entra en cada región sube unos píxeles con un escalonado corto (`at` = retardo de la región). */
  load: { y: 8, ms: 280, each: 36, ease: 'outCubic' },
  boot: {
    rail: { at: 0 },
    tree: { at: 90 },
    center: { at: 190 },
    side: { at: 280 },
  },
  /** Cambio de vista: el contenido nuevo sube en cascada tras un instante. */
  view: { y: 8, ms: 280, each: 30, settle: 80, ease: 'outCubic' },
  /** Pista activa del árbol: la fila elegida entra desde la izquierda, como la barra de selección del reproductor. */
  track: { x: -10, ms: 260, ease: 'outCubic' },
  /** Diálogo, paleta y menús: caen con un muelle corto. */
  dialog: { y: -18, ms: 300, spring: { stiffness: 320, damping: 22 } },
  /** Tarjeta de permiso: cae desde arriba y se asienta con muelle. */
  permit: { y: -26, ms: 520, spring: { stiffness: 260, damping: 14 } },
  /**
   * Disco rayado (sesión en error): franjas que saltan a los lados sobre la región central y se desvanecen.
   * `shake` son desplazamientos horizontales en píxeles de cada franja, que se repiten en ciclo.
   */
  skip: { bands: 6, in: 90, hold: 200, out: 380, peak: 0.55, shake: [-14, 18, -9, 12, -6, 8] },
  /**
   * Cubierta del reproductor (`deck.ts`): barras del espectro, ritmo del cronómetro (ms) y alturas base (0..1) de cada
   * barra, que se repiten en ciclo. Los tiempos de las barras viven en `effects.css` (`--deck-i`).
   */
  deck: { bars: 28, tickMs: 1000, heights: [0.55, 0.8, 0.45, 0.95, 0.65, 0.35, 0.75, 0.9, 0.5] },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
