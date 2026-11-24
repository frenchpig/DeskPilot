/**
 * Fuente única de tiempos, retardos, distancias y muelles de la coreografía Goo (`choreo.ts`) y del mercurio (`mercury.ts`,
 * `bg.ts`, `mascot/`). Todo movimiento del DOM usa solo `transform` y `opacity`; las unidades son ms y px.
 * Los muelles son los de anime.js (`spring({ stiffness, damping })`).
 */
export const MOTION = {
  /** Gelatina: entrada escalonada, cada pieza sube aplastada y se estira al asentarse. */
  jelly: { y: 16, each: 46, scaleY: 0.78, scaleX: 1.05, spring: { stiffness: 170, damping: 11 } },
  /** Encendido inicial: cada región se asienta a su ritmo (`at` = retardo de la región). */
  powerOn: {
    rail: { each: 60, at: 120 },
    tree: { each: 30, at: 240 },
    center: { each: 70, at: 340 },
    side: { each: 90, at: 440 },
  },
  /** Cambio de vista: el contenido nuevo desliza con un muelle flojo y sus piezas se asientan. */
  view: { x: 26, settle: 90, each: 34, spring: { stiffness: 150, damping: 12 } },
  /** Tarjeta de permiso: cae como una gota grande. */
  permit: { y: -34, scaleY: 1.12, scaleX: 0.94, spring: { stiffness: 150, damping: 10 } },
  /** Perla de selección del árbol: se estira en el viaje entre filas. */
  bead: { ms: 760, stretch: 2.1, squeeze: 0.8, spring: { stiffness: 140, damping: 13 } },
  /** Luz de lente que sigue al cursor (`follow` = fracción del recorrido por fotograma). */
  lens: { follow: 0.12, idle: 0.6 },
  /** Fondo de mercurio: fotogramas por segundo, escala del lienzo, gotas y deriva (rad/ms). */
  bg: { fps: 22, scale: 0.5, blobs: 9, drift: 0.00011, maxW: 1120, maxH: 900 },
  /** Mascotas de mercurio (`mascot/controller.ts`): muelles (`w` rad/s, `z` amortiguamiento) y tiempos de reposo. */
  mascot: {
    fps: 30,
    spring: { body: { w: 17, z: 0.3 }, soft: { w: 12, z: 0.8 }, lag: { w: 21, z: 0.5 }, gaze: { w: 15, z: 0.75 } },
    /** Salto: anticipación (agacharse), impulso por origen y gravedad en unidades de lienzo/s². */
    hop: { wait: 0.11, g: 7, click: 1.7, hover: 0.9, mood: 1.5, alert: 1.75, squash: 5, stretch: 7 },
    blink: { min: 2, max: 5, ms: 160 },
    wander: { idleMs: 4000, min: 1.6, max: 3.4 },
    awake: { hover: 3, click: 4.5 },
    pose: {
      running: { sy: 1.03, sx: 0.98, open: 0.85, smile: 0.15, mouth: 0, brow: 0.7, ox: 0, lean: 0, wob: 0.05, breath: [3.2, 0.025] },
      waiting: { sy: 1.16, sx: 0.93, open: 1.25, smile: -0.1, mouth: 0.85, brow: -0.8, ox: 0, lean: 0, wob: 0.03, breath: [5.5, 0.035] },
      idle: { sy: 0.88, sx: 1.06, open: 0.95, smile: 0.9, mouth: 0, brow: 0, ox: 0, lean: 0, wob: 0.012, breath: [1.3, 0.02] },
      error: { sy: 0.74, sx: 1.12, open: 1, smile: -0.9, mouth: 0, brow: -0.3, ox: 1, lean: 0.25, wob: 0, breath: [1, 0] },
    },
  },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
} as const;
