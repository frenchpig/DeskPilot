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
  /**
   * Golpe de error del tubo (WAAPI sobre la capa `fx-crt-scan`, no sobre `.shell`): sacudida y apretón de escala.
   * `at` es el instante de cada cuadro como fracción de `ms`; `x`/`y` en píxeles, `sx` escala horizontal.
   */
  tube: {
    ms: 470,
    ease: 'ease-out',
    shake: [
      { at: 0.11, x: -9, y: 3, sx: 1.012 },
      { at: 0.24, x: 11, y: -2, sx: 0.992 },
      { at: 0.39, x: -6, y: 0, sx: 1 },
      { at: 0.58, x: 4, y: 0, sx: 1 },
      { at: 1, x: 0, y: 0, sx: 1 },
    ],
  },
  /**
   * Mascotas de canvas (`mascot/controller.ts`): todo el tiempo de su pose, parpadeo, mirada y cambio de canal.
   * Los tiempos de `blink`/`glance`/`hover`/`flip` van en ms, `breath` en segundos por ciclo, `fps` por tamaño.
   * Se dibujan a píxel en un canvas pequeño (no son CSS): el nivel «sutil» baja los fotogramas a la mitad y «ninguno» congela la pose.
   */
  mascot: {
    fps: { sm: 12, lg: 14 },
    flip: { ms: 520, split: 0.45, overshoot: 1.2, stretch: 0.18 },
    boop: {
      sq: [{ to: 0.3, duration: 90 }, { to: -0.25, duration: 130 }, { to: 0.2, duration: 110 }, { to: 0, duration: 240 }],
      hy: [{ to: 0, duration: 90 }, { to: 6, duration: 130 }, { to: 0, duration: 110 }, { to: 0, duration: 240 }],
      happy: 0.9, hearts: 3, sparks: 7, life: 1.1,
    },
    hover: { ms: 240, ease: 'outQuad' },
    blink: { min: 1800, max: 5200, ms: 150 },
    glance: { min: 3500, max: 8000, ms: 1400 },
    breath: { idle: 3.6, waiting: 1.9, running: 0.5, error: 0.11 },
    gaze: { reach: 240, follow: 0.35 },
    trail: 0.3,
    scan: { sm: 0.2, lg: 0.34, sweep: 0.2 },
  },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
