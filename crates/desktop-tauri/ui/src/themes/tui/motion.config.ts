/**
 * Fuente única de tiempos y distancias de la piel TUI (`effects.ts`). Solo se animan `transform` y `opacity`;
 * las unidades son milisegundos y píxeles. La rejilla es de celdas, así que las curvas avanzan por pasos.
 */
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
} as const;
