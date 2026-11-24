/**
 * Fuente única de tiempos, retardos, distancias y curvas del movimiento DOM de la piel Unix (`choreo.ts`, `chrome.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles. El paisaje FSN (three.js) dibuja libre.
 */
export const MOTION = {
  /** Las ventanas se abren como en 4Dwm: escala seca desde el centro. `at` = retardo de cada región. */
  open: {
    from: 0.94,
    ms: 240,
    each: 40,
    ease: 'outCubic',
    at: { rail: 80, tree: 150, center: 220, side: 290 },
  },
  /** Cambio de vista: el contenido nuevo cae unos píxeles y se enciende en cascada. */
  view: { dim: 0.3, rise: 6, ms: 240, each: 30, settle: 80, ease: 'outCubic' },
  /** Tarjeta de permiso: se planta con un muelle corto (solo transform; la opacidad la lleva el propio fundido). */
  permit: { scale: 0.92, ms: 380, spring: { stiffness: 300, damping: 18 } },
  /** Menú del Toolchest: los renglones bajan en cascada. */
  toolchest: { y: -8, ms: 160, each: 18 },
  /** Golpe de error (WAAPI sobre la capa fija `fx-ux-core`, no sobre `.shell`): marco rojo que parpadea y se apaga. */
  core: { ms: 900, ease: 'steps(6, jump-none)', peak: 0.9 },
  /** Arranque de consola IRIX: líneas de log, barra de carga (scaleX) y pausa antes de abrir el escritorio. */
  boot: { lines: 70, bar: 1500, hold: 260, fade: 300 },
  /** Sparkline de la barra de estado (alturas con scaleY): cadencia y suelo de cada barra. */
  spark: { bars: 12, ms: 520, floor: 0.08, idle: 0.12 },
  /**
   * Vida de las mascotas (`mascot/life.ts`): parpadeo (pausa `min`..`max`, párpado cerrado `ms`, probabilidad de doble
   * parpadeo), gestos espontáneos (`fidget`), alcance de la mirada en píxeles, bostezo, clic y vistazo (`glance`).
   * Los ritmos de los bucles del cuerpo (`--d-*`) viven en `mascot.css`.
   */
  mascot: {
    blink: { min: 2400, max: 6000, ms: 130, double: 0.22 },
    fidget: { min: 6500, max: 12000, act: 620 },
    reach: 240,
    yawn: 1500,
    click: { ms: 900 },
    glance: { ms: 1100, x: 0.9 },
  },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al arranque. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
