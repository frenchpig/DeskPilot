/**
 * Fuente única de tiempos, distancias y curvas de la coreografía del Consejo (`choreo.ts`, `diario.ts`).
 * Solo se animan `transform` y `opacity`; las unidades son milisegundos y píxeles.
 */
export const MOTION = {
  /** Cambio de estado o de vista: el contenido nuevo cae unos píxeles en cascada. */
  drop: { y: -14, ms: 220, each: 34, ease: 'outQuad', max: 14 },
  /** Ventana emergente (permiso, plan, diálogo, menú): sube desde abajo hasta su sitio. */
  window: { y: 18, ms: 240, ease: 'outQuad' },
  /** Salto breve del asesor al cambiar de estado. */
  pop: { lift: -6, up: 80, down: 300, spring: { stiffness: 420, damping: 14 } },
  /** Titular del diario: se estampa desde arriba al cambiar. */
  headline: { y: -12, ms: 260, ease: 'outBack' },
  /** Entrada inicial de las cuatro ventanas del escritorio. */
  boot: { y: 14, ms: 260, each: 70, at: 120 },
  /** Espera tras un cambio de vista para que la vista nueva esté pintada. */
  settle: 90,
  /** Límite de espera a que exista la región central. */
  shellWaitMs: 4000,
  /** Terremoto del error (WAAPI sobre la capa fija del marco): cuadros `at` (fracción), desplazamiento `x` en px. */
  quake: {
    ms: 400,
    ease: 'linear',
    shake: [
      { at: 0.1, x: -7 },
      { at: 0.23, x: 8 },
      { at: 0.36, x: -6 },
      { at: 0.52, x: 4 },
      { at: 1, x: 0 },
    ],
    flash: 520,
    flashPeak: 0.4,
  },
  /** Ticker del diario: vuelta completa en ms (CSS `--cn-tick`). */
  tickMs: 34000,
  /** Mínimo de ms entre dos fotogramas de la ciudad (≈25 fps). */
  cityFrameMs: 40,
  /** Espera antes de crear la escena WebGL de la ciudad, para no competir con el primer pintado. */
  cityDelayMs: 500,
} as const;
