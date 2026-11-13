import { describe, expect, it } from 'vitest';
import { cyclePhase, lanternLevel, makeTrail, rand, sampleTrail, towerLook } from './world-logic.ts';

const base = { working: false, waiting: false, broken: false, active: false, dim: false };

describe('world-logic de la bitácora', () => {
  it('rand es determinista y está en [0, 1)', () => {
    expect(rand(3.7)).toBe(rand(3.7));
    for (let i = 0; i < 50; i += 1) {
      const v = rand(i * 1.31);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('towerLook prioriza el fallo sobre el trabajo y la espera', () => {
    expect(towerLook({ working: true, waiting: true, broken: true })).toBe('error');
    expect(towerLook({ working: true, waiting: true, broken: false })).toBe('working');
    expect(towerLook({ working: false, waiting: true, broken: false })).toBe('waiting');
    expect(towerLook(base)).toBe('idle');
  });

  it('lanternLevel queda acotado, atenúa en dim y es fijo con calm', () => {
    const on = lanternLevel({ ...base, working: true }, 1.3, 2, false);
    const dim = lanternLevel({ ...base, working: true, dim: true }, 1.3, 2, false);
    expect(dim).toBeLessThan(on);
    expect(on).toBeLessThanOrEqual(1.5);
    expect(lanternLevel({ ...base, working: true }, 0, 2, true)).toBe(lanternLevel({ ...base, working: true }, 99, 2, true));
  });

  it('sampleTrail recorre el trazado, se envuelve y da el rumbo del tramo', () => {
    const trail = makeTrail([[0, 0], [2, 0], [2, 4]]);
    expect(trail.len).toBe(6);
    const out = [0, 0, 0];
    sampleTrail(trail, 1, out);
    expect(out[0]).toBeCloseTo(1);
    expect(out[1]).toBeCloseTo(0);
    sampleTrail(trail, 4, out);
    expect(out[0]).toBeCloseTo(2);
    expect(out[1]).toBeCloseTo(2);
    sampleTrail(trail, 7, out);
    expect(out[0]).toBeCloseTo(1);
  });

  it('sampleTrail tolera un sendero degenerado', () => {
    const out = [9, 9, 9];
    sampleTrail(makeTrail([[1, 2]]), 5, out);
    expect(out).toEqual([1, 2, 0]);
  });

  it('cyclePhase traza, mantiene, desvanece y descansa', () => {
    const parts = [0.25, 0.25, 0.25] as const;
    expect(cyclePhase(1, 8, 0, parts)).toEqual({ draw: 0.5, alpha: 1 });
    expect(cyclePhase(3, 8, 0, parts)).toEqual({ draw: 1, alpha: 1 });
    expect(cyclePhase(5, 8, 0, parts).alpha).toBeCloseTo(0.5);
    expect(cyclePhase(7.5, 8, 0, parts)).toEqual({ draw: 0, alpha: 0 });
  });
});
