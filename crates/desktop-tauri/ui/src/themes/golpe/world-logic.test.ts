import { describe, expect, it } from 'vitest';
import { RANSOM_WORDS, chaseLevel, cumulative, curtainFold, rand, ransomWord, sampleAlong, towerMode, type PathSample } from './world-logic.ts';

describe('golpe world-logic', () => {
  it('rand es determinista y está en [0,1)', () => {
    expect(rand(7)).toBe(rand(7));
    for (let i = 0; i < 60; i += 1) expect(rand(i)).toBeLessThan(1);
  });

  it('towerMode: el fallo manda sobre el trabajo y éste sobre la espera', () => {
    expect(towerMode({ working: true, waiting: true, broken: true })).toBe('error');
    expect(towerMode({ working: true, waiting: true, broken: false })).toBe('working');
    expect(towerMode({ working: false, waiting: true, broken: false })).toBe('waiting');
    expect(towerMode({ working: false, waiting: false, broken: false })).toBe('idle');
  });

  it('sampleAlong recorre un camino en L con su dirección y acota los extremos', () => {
    const pts: [number, number][] = [[0, 0], [0, 2], [3, 2]];
    const cum = cumulative(pts);
    expect(cum).toEqual([0, 2, 5]);
    const out: PathSample = { x: 0, z: 0, dx: 0, dz: 0 };
    sampleAlong(pts, cum, 1, out);
    expect(out).toMatchObject({ x: 0, z: 1, dx: 0, dz: 1 });
    sampleAlong(pts, cum, 3.5, out);
    expect(out.x).toBeCloseTo(1.5);
    expect(out.z).toBeCloseTo(2);
    expect(out.dx).toBe(1);
    sampleAlong(pts, cum, 99, out);
    expect(out).toMatchObject({ x: 3, z: 2 });
    sampleAlong(pts, cum, -4, out);
    expect(out).toMatchObject({ x: 0, z: 0 });
  });

  it('chaseLevel tiene un único frente de brillo 1 y estela decreciente', () => {
    const n = 16;
    const levels = Array.from({ length: n }, (_, i) => chaseLevel(i, n, 0.5, 4, 5));
    expect(Math.max(...levels)).toBe(1);
    expect(levels.filter((l) => l === 1)).toHaveLength(1);
    expect(levels.filter((l) => l > 0)).toHaveLength(5);
  });

  it('curtainFold acota el sombreado a [0,1]', () => {
    for (let i = 0; i <= 20; i += 1) {
      const { shade, z } = curtainFold(i / 20, 6, 0.4);
      expect(shade).toBeGreaterThanOrEqual(0);
      expect(shade).toBeLessThanOrEqual(1);
      expect(Math.abs(z)).toBeLessThanOrEqual(1);
    }
  });

  it('ransomWord devuelve siempre una palabra del repertorio', () => {
    for (let s = 0; s < 6; s += 1) for (let r = 0; r < 8; r += 1) expect(RANSOM_WORDS).toContain(ransomWord(s, r));
  });
});
