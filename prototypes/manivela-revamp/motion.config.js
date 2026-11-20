/* Fuente única de tiempos, retardos y curvas de la piel Manivela. El movimiento es «a saltos» (steps) y solo anima transform y opacity; el tramado se anima en shaders/canvas. */

/** Movimiento reducido: del sistema o del selector de apariencia. */
export const calm = () => document.body.dataset.motion === 'none' || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Factor de intensidad: el modo «sutil» recorta tiempos a la mitad. */
export const k = () => (document.body.dataset.motion === 'subtle' ? 0.5 : 1);

/** Tamaño de un píxel lógico de la pantalla en px CSS (todo el tramado y los sprites van en múltiplos). */
export const PX = 2;

export const motion = {
  type: { ms: 640, say: 360, step: 4 },
  deal: { each: 46, ms: 300, steps: 4 },
  stamp: { ms: 300, steps: 3 },
  pop: { lift: -6, ms: 360, steps: 4 },
  count: { ms: 800, ease: 'outCubic', step: 1 },
  fill: { ms: 760, ease: 'outCubic' },
  powerOn: { wipe: 900, rail: [200, 55, 300], tree: [300, 30, 300], center: [420, 70, 320], side: [540, 80, 320], status: [760, 36, 240] },
  page: { ms: 360, wipe: 480, steps: 6 },
  permit: { ms: 520, steps: 5 },
  error: {
    shake: { x: [{ to: -6, duration: 45 }, { to: 6, duration: 55 }, { to: -4, duration: 55 }, { to: 0, duration: 90 }], y: [{ to: 2, duration: 60 }, { to: -2, duration: 70 }, { to: 0, duration: 90 }] },
    flicker: [0, 70, 150, 220, 330],
    jam: 700,
  },
  bubble: { x: -8, in: 320, out: 240, hold: 3600, steps: 4 },
  slam: { from: 2, ms: 360, steps: 4 },
  crank: { ticks: 12, auto: 0.9, settle: 700, feedPerTick: 46 },
  bg: { fps: 12, scale: 3 },
  mascot: { fps: 8, draw: 16, transition: 560, hop: 6, poke: 12 },
  scene: { fps: 24 },
};

/** Curva a saltos: `n` escalones discretos sobre el recorrido. */
export const stepsOf = (n) => `steps(${n})`;
