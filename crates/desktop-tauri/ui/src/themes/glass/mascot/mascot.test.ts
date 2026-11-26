import { describe, expect, it } from 'vitest';
import { MOTION } from '../motion.config.ts';
import { PRESETS, SIZE_PX, lookGoal, nextBlinkAt, orbKindOf, orbMoodOf, pointerVector } from './model.ts';

describe('estado del orbe', () => {
  it('traduce los seis ánimos a las cuatro poses', () => {
    expect(orbMoodOf('running')).toBe('running');
    expect(orbMoodOf('waiting')).toBe('waiting');
    expect(orbMoodOf('idle')).toBe('idle');
    expect(orbMoodOf('ok')).toBe('idle');
    expect(orbMoodOf('error')).toBe('error');
    expect(orbMoodOf('killed')).toBe('error');
  });

  it('cada pose define todos los parámetros y solo el error se fractura y se pone rojo', () => {
    const keys = Object.keys(PRESETS.running).sort();
    for (const pose of Object.values(PRESETS)) expect(Object.keys(pose).sort()).toEqual(keys);
    expect(PRESETS.error.err).toBe(1);
    expect(PRESETS.error.fracture).toBeGreaterThan(0);
    for (const m of ['running', 'waiting', 'idle'] as const) {
      expect(PRESETS[m].err).toBe(0);
      expect(PRESETS[m].fracture).toBe(0);
    }
  });

  it('las variantes desconocidas caen en el orbe y los tamaños cubren las tres figuras', () => {
    expect(orbKindOf('prism')).toBe('prism');
    expect(orbKindOf('lens')).toBe('lens');
    expect(orbKindOf('terminal')).toBe('orb');
    expect(orbKindOf(undefined)).toBe('orb');
    for (const kind of ['orb', 'prism', 'lens'] as const) expect(SIZE_PX[kind].md).toBeGreaterThan(SIZE_PX[kind].xs);
  });
});

describe('mirada', () => {
  it('con el cursor quieto, trabajando recorre el patrón y esperando mira al frente', () => {
    const a = lookGoal('running', 0, false, [0.9, 0.9]);
    const b = lookGoal('running', MOTION.mascot.look.scan * 1.01, false, [0.9, 0.9]);
    expect(a).not.toEqual(b);
    expect(lookGoal('waiting', 3, false, [0.9, 0.9])).toEqual([0, 0.12]);
    expect(lookGoal('idle', 3, false, [0.9, 0.9])).toEqual([0, -0.3]);
  });

  it('con el cursor activo lo sigue salvo en error, que tiembla', () => {
    expect(lookGoal('running', 0, true, [0.3, -0.2])).toEqual([0.3, -0.2]);
    expect(lookGoal('waiting', 0, true, [0.3, -0.2])).toEqual([0.3, -0.2]);
    expect(lookGoal('error', 1, true, [0.3, -0.2])).not.toEqual([0.3, -0.2]);
  });

  it('el vector hacia el cursor se acota a longitud 1 y el eje vertical sube', () => {
    const [x, y] = pointerVector(10_000, 10_000);
    expect(Math.hypot(x, y)).toBeCloseTo(1, 5);
    expect(y).toBeLessThan(0);
    expect(pointerVector(0, 0)).toEqual([0, -0]);
    const [near] = pointerVector(MOTION.mascot.look.range / 2, 0);
    expect(near).toBeCloseTo(0.5, 5);
  });
});

describe('parpadeo', () => {
  it('el siguiente parpadeo cae dentro del intervalo y el doble llega enseguida', () => {
    const [lo, hi] = MOTION.mascot.blink.every;
    expect(nextBlinkAt(10, false, 0)).toBeCloseTo(10 + lo);
    expect(nextBlinkAt(10, false, 0.999)).toBeLessThanOrEqual(10 + hi);
    expect(nextBlinkAt(10, true, 0.5)).toBeCloseTo(10.12);
  });
});

describe('motion.config', () => {
  it('declara tiempos positivos y un tope de contextos WebGL por debajo del límite del navegador', () => {
    expect(MOTION.mascot.maxContexts).toBeGreaterThan(0);
    expect(MOTION.mascot.maxContexts).toBeLessThan(16);
    expect(MOTION.error.flash).toBeGreaterThan(0);
    expect(MOTION.error.flash).toBeLessThan(1);
    expect(MOTION.maxTargets).toBeGreaterThan(0);
  });
});
