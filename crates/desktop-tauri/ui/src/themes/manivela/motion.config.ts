/**
 * Fuente única de tiempos, retardos, distancias y escalones de la piel Manivela (`choreo.ts`, `crank.ts`, `wallpaper.ts`).
 * El movimiento es «a saltos» (steps) y solo anima `transform` y `opacity`; las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Tamaño de un píxel lógico de la pantalla, en px CSS: el tramado y los glifos van en múltiplos. */
  px: 2,
  /** Reparto inicial: cada región «se reparte» con escalones (`at` = retardo de la región, `each` entre elementos). */
  deal: { y: 10, ms: 300, steps: 4, each: 40, at: { rail: 0, tree: 80, center: 160, side: 240 } },
  /** Cambio de vista: el contenido nuevo salta en cascada corta tras un instante. */
  view: { y: 8, ms: 300, steps: 4, each: 34, settle: 70 },
  /** Tarjeta de permiso y diálogos: suben un escalón y se asientan. */
  pop: { y: -6, ms: 360, steps: 4 },
  /** Fila de sesión elegida: entra desde la izquierda en tres escalones. */
  pick: { x: -8, ms: 240, steps: 3 },
  /** Error: sacudida de la capa fija (nunca de `.shell`): desplazamientos en px y duración de cada tramo en ms. */
  shake: { x: [-6, 6, -4, 0], y: [2, -2, 0], ms: [45, 55, 55, 90] },
  /** Manivela del riel: dientes por vuelta, giro automático (vueltas por segundo) y paso de la sacudida atascada. */
  crank: { ticks: 12, auto: 0.9, jam: [-2, 2, 0] },
  /** Fondo tramado: fotogramas por segundo y factor de reducción (cada píxel del lienzo ocupa `scale` px CSS). */
  wallpaper: { fps: 12, scale: 3, drift: 1, subtle: 0.4 },
  /**
   * Juguetes en canvas (`toy-canvas.ts`): fotogramas por segundo de la animación, frecuencia de revisión del lazo,
   * duración del salto al cambiar de ánimo (ms), altura del salto (celdas) y factor del modo sutil.
   */
  toy: { fps: 8, draw: 16, swapMs: 560, hop: 6, subtle: 0.5 },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al reparto inicial. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
