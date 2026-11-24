/**
 * Fuente única de tiempos, retardos, distancias y curvas de la coreografía de «verbos» (`choreo.ts`), de la escena pintada de
 * la cabecera (`scene.ts`), del narrador (`narrator.ts`) y del panel de verbos (`verbs.ts`). En el DOM solo se animan `transform`
 * y `opacity`; las unidades son milisegundos, píxeles, grados y fotogramas por segundo. El canvas de píxeles de la escena se
 * redibuja a pocos fotogramas y queda fuera de esa regla.
 */
export const MOTION = {
  /** Entrada de las regiones: cada fila o botón llega desde la izquierda con la opacidad. */
  cut: { x: -14, ms: 300, each: 40, ease: 'outCubic' },
  /** Regiones del primer encendido (`at` = retardo de la región). */
  boot: {
    rail: { at: 0 },
    tree: { at: 80 },
    center: { at: 160 },
    side: { at: 240 },
  },
  /** Cortina de columnas pixeladas que se retira al cambiar de vista (la vista nueva ya está debajo). */
  wipe: { cols: 12, ms: 240, each: 22, hold: 60, ease: 'inOutQuad' },
  /** Diálogos y menús: caen unos píxeles y se asientan. */
  drop: { y: -16, ms: 240, ease: 'outCubic' },
  /** Tarjeta de permiso: baja desde arriba con un muelle; sus opciones llegan una a una. */
  permit: { y: -18, ms: 700, spring: { stiffness: 220, damping: 14 }, optionX: -10, optionMs: 260, optionEach: 90, optionStart: 260 },
  /** «¡Hombre al agua!»: el cartel de error se ladea y se asienta. */
  overboard: { y: -28, rot: -3, ms: 620, delay: 220, ease: 'outCubic' },
  /** Marco rojo del naufragio: parpadea en cortes secos al entrar en error. */
  flash: { blinks: 3, on: 90, off: 90 },
  /** Espera máxima a que la interfaz pinte su región central antes de renunciar al encendido. */
  shellWaitMs: 5000,
  /** Tope de elementos animados por pasada, para no crear cientos de animaciones. */
  maxTargets: 40,
  /** Escena pintada de la cabecera: fotogramas por segundo, escala entera, filas lógicas y alto visible en px (se muestra la parte baja). */
  scene: { fps: 10, scale: 4, rows: 24, height: 56, retries: 60 },
  /** Frase del narrador: caracteres por segundo, pausa tras puntuación (en caracteres), tiempo visible y espera de la primera frase. */
  speech: { cps: 38, pause: 4, hold: 3200, first: 900 },
  /** Mirar abre el panel lateral y espera este tiempo a que pinte su pestaña antes de pulsarla. */
  verbs: { tabWaitMs: 120 },
} as const;
