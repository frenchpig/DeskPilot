/**
 * Fuente única de tiempos, retardos, distancias y curvas de la piel TUI (`effects.ts`, `choreo.ts`, `cells.ts`,
 * `mascot/`). En el DOM solo se animan `transform` y `opacity`, en pasos de celda; el resto son uniforms del shader.
 * Las unidades son milisegundos y píxeles.
 */

/** Ancho de una celda de carácter en px; los desplazamientos van en múltiplos de ella. */
export const CELL = 8.4;

export const MOTION = {
  /** Arranque: velo de la rejilla que se retira por pasos de celda (una sola vez, `fx-tui-boot`). */
  boot: { ms: 420, steps: 7 },
  /**
   * Golpe de error (WAAPI sobre la capa `fx-tui-frame`, nunca sobre `.shell`): el marco da un tirón de celda.
   * `at` es el instante de cada cuadro como fracción de `ms`; `x`/`y` en píxeles.
   */
  hit: {
    ms: 420,
    ease: 'steps(8, end)',
    shake: [
      { at: 0.12, x: -8, y: 0 },
      { at: 0.3, x: 8, y: 0 },
      { at: 0.5, x: -4, y: 2 },
      { at: 0.75, x: 4, y: 0 },
      { at: 1, x: 0, y: 0 },
    ],
  },
  /** Reloj de la barra: con movimiento completo lleva segundos; sin él, avanza cada 15 s. */
  clock: { fullMs: 1000, calmMs: 15_000 },
  /** Sparkline de la barra: milisegundos entre muestras según el nivel de movimiento (sin movimiento no corre). */
  spark: { fullMs: 420, subtleMs: 1260, size: 14, busy: [0.25, 1], quiet: [0, 0.12] },
  /** Entrada escalonada: la opacidad sube en `steps` escalones y el elemento avanza dos celdas, como una línea que se repinta. */
  stagger: { each: 40, ms: 360, steps: 5 },
  /** Encendido: `[retardo, cada, duración]` de cada región; `wipe` es el repintado de toda la ventana. */
  powerOn: { wipe: 900, rail: [250, 40, 300], tree: [350, 24, 300], center: [450, 70, 360], side: [600, 80, 360], status: [750, 40, 260] },
  /** Cambio de vista: repintado del centro y entrada por líneas. */
  view: { wipe: 420, each: 40, ms: 300 },
  /** Tarjeta de permiso: baja dos celdas con muelle (solo `transform`; la opacidad sube a la vez). */
  permit: { drop: CELL * 2, ms: 700, spring: { stiffness: 240, damping: 14 } },
  /** Diálogo: cae una celda con muelle corto. */
  dialog: { drop: CELL, ms: 420, spring: { stiffness: 300, damping: 16 } },
  /** Golpe de error en la cabecera del centro (desplazamientos de una celda). */
  error: { head: [{ to: -CELL, duration: 50 }, { to: CELL, duration: 60 }, { to: -CELL, duration: 60 }, { to: 0, duration: 80 }] },
  /** Capa de celdas (`cells.ts`): vida del destello de diff, del glitch y de la alerta de los bordes. */
  cells: {
    trail: 12,
    fade: 2.4,
    pulse: 260,
    pulseView: 320,
    alert: 600,
    glitch: [{ to: 1, ms: 160 }, { to: 0.4, ms: 260 }, { to: 0, ms: 500 }],
  },
  /** Globo de la mascota: tiempo en pantalla y duración del descifrado. */
  bubble: { hold: 3600, scrambleMs: 380, glyphs: '░▒▓█▌▐▄▀■□0123456789ABCDEF┼╬╪╫' },
  /** Mascotas de celdas (`mascot/controller.ts`): fotogramas por segundo, respiración, parpadeo, mirada, hover, toque y cambio. */
  mascot: {
    fps: 12,
    fpsSubtle: 6,
    breathe: 3.4,
    blinkEvery: [2.2, 5.6],
    blinkMs: 150,
    peek: { every: [6, 11], ms: 1100 },
    gaze: { rangeX: 260, rangeY: 160, ease: 0.28 },
    hover: { in: 160, out: 420 },
    poke: 1100,
    morph: { ms: 520 },
    hop: { crouch: 1, up: 1.4, down: 70, rise: 120, fall: 460, spring: { stiffness: 260, damping: 11 } },
  },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
