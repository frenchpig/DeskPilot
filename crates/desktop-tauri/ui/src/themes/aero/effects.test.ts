import { describe, expect, it } from 'vitest';
import { MAX_BUBBLES, makeBubbles, rng, shouldDegrade } from './effects.ts';

describe('burbujas de Aero', () => {
  it('nunca supera el presupuesto de 24 partículas', () => {
    expect(MAX_BUBBLES).toBe(24);
    expect(makeBubbles(500, 800, 600)).toHaveLength(24);
    expect(makeBubbles(5, 800, 600)).toHaveLength(5);
    expect(makeBubbles(0, 800, 600)).toEqual([]);
  });

  it('es determinista y queda dentro del lienzo', () => {
    expect(makeBubbles(24, 640, 400)).toEqual(makeBubbles(24, 640, 400));
    for (const b of makeBubbles(24, 640, 400)) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(640);
      expect(b.y).toBeLessThanOrEqual(400);
    }
  });

  it('rng produce valores en [0, 1)', () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('degradación automática (low-gpu)', () => {
  it('no decide con pocos cuadros', () => {
    expect(shouldDegrade(Array(10).fill(100))).toBe(false);
  });

  it('degrada cuando la mayoría de los cuadros supera 40 ms', () => {
    expect(shouldDegrade(Array(30).fill(50))).toBe(true);
    expect(shouldDegrade([...Array(12).fill(16.7), ...Array(18).fill(60)])).toBe(true);
  });

  it('no degrada con cuadros sanos o con picos aislados', () => {
    expect(shouldDegrade(Array(30).fill(16.7))).toBe(false);
    expect(shouldDegrade([...Array(27).fill(16.7), 90, 90, 90])).toBe(false);
  });
});
