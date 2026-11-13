import { describe, expect, it } from 'vitest';
import { moodOf } from './world-core.ts';
import { pointOnTrail, trailOf, wrap01, type TrailPoint } from './world-path.ts';

const out = (): TrailPoint => ({ x: 0, z: 0, heading: 0 });

describe('recorridos del Mundo Glass', () => {
  const tr = trailOf([[0, 0], [4, 0], [4, 3]]);

  it('acumula la longitud de cada tramo', () => {
    expect(tr.cum).toEqual([0, 4, 7]);
    expect(tr.len).toBe(7);
  });

  it('interpola dentro de un tramo y gira el rumbo en el codo', () => {
    const p = pointOnTrail(tr, 2 / 7, out());
    expect(p.x).toBeCloseTo(2);
    expect(p.z).toBeCloseTo(0);
    expect(p.heading).toBeCloseTo(0);
    const q = pointOnTrail(tr, 5.5 / 7, out());
    expect(q.x).toBeCloseTo(4);
    expect(q.z).toBeCloseTo(1.5);
    expect(q.heading).toBeCloseTo(Math.PI / 2);
  });

  it('limita los extremos y tolera caminos degenerados', () => {
    expect(pointOnTrail(tr, -3, out()).x).toBe(0);
    expect(pointOnTrail(tr, 9, out()).z).toBeCloseTo(3);
    const one = pointOnTrail(trailOf([[2, 5]]), 0.5, out());
    expect([one.x, one.z]).toEqual([2, 5]);
    expect(pointOnTrail(trailOf([]), 0.5, out()).x).toBe(0);
  });

  it('envuelve fracciones negativas y mayores que uno', () => {
    expect(wrap01(1.25)).toBeCloseTo(0.25);
    expect(wrap01(-0.25)).toBeCloseTo(0.75);
  });

  it('el fallo manda sobre la espera y esta sobre el trabajo', () => {
    expect(moodOf(true, true, true)).toBe('error');
    expect(moodOf(false, true, true)).toBe('waiting');
    expect(moodOf(false, true, false)).toBe('busy');
    expect(moodOf(false, false, false)).toBe('idle');
  });
});
