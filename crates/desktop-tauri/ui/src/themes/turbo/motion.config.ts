/**
 * Fuente única de tiempos, retardos, distancias y curvas de la coreografía de Turbo Azul (`choreo.ts`, `effects.ts`,
 * `deskbar.ts`). El DOS no interpola: todo avanza a saltos (`steps`), así que las curvas son números de escalones.
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Arranque: cada región «entra» a saltos desde su borde (`at` = retardo de la región, `n` = escalones). */
  powerOn: {
    rail: { x: -20, ms: 260, each: 36, at: 0, n: 5 },
    tree: { x: -24, ms: 280, each: 22, at: 120, n: 5 },
    center: { y: 12, ms: 300, each: 40, at: 220, n: 5 },
    side: { x: 24, ms: 300, each: 50, at: 320, n: 5 },
  },
  /** Cambio de vista: el contenido nuevo se corta de golpe, sin degradado (como `cutIn` del prototipo). */
  view: { x: -10, ms: 200, each: 28, settle: 80, n: 4 },
  /** Tarjeta de permiso: salta a su sitio en cuatro pasos (como `permitIn`). */
  permit: { y: -14, scale: 0.97, ms: 240, n: 4 },
  /** Menú desplegable: baja a saltos bajo su título. */
  menu: { ms: 140, n: 3 },
  /** Aviso de error: la capa del marco parpadea en rojo tres veces (solo `opacity`, ≈2 Hz como máximo). */
  error: { ms: 720, blinks: 3 },
  /**
   * Vida de las mascotas (`mascot/life.ts`): parpadeo (pausa `min`..`max` y párpado cerrado `ms`), mirada (alcance del
   * puntero, zona muerta como fracción del lado y mínimo entre lecturas) y reacción al tocar. Los ritmos de los bucles
   * del cuerpo (`--d-*`) viven en `mascot.css`.
   */
  mascot: {
    blink: { min: 2200, max: 5600, ms: 160 },
    gaze: { reach: 320, dead: 0.12, throttle: 100 },
    poke: { ms: 700 },
  },
  /** Cronómetro y reloj de la barra de teclas. */
  clock: { full: 1000, calm: 15_000 },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al arranque. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
