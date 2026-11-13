import { describe, expect, it } from 'vitest';
import { ribbonGeometry } from './world-fsn.ts';

describe('cintas de luz del Mundo Unix', () => {
  it('sin caminos o con tramos nulos no genera geometría', () => {
    expect(ribbonGeometry([], 0.1, 0, 1).indices).toEqual([]);
    expect(ribbonGeometry([[[1, 1], [1, 1]]], 0.1, 0, 1).positions).toEqual([]);
  });

  it('un cuadrilátero por tramo y la coordenada u crece con la distancia acumulada', () => {
    const r = ribbonGeometry([[[0, 0], [2, 0], [2, 3]]], 0.2, 0.03, 1);
    expect(r.indices.length).toBe(12);
    expect(r.positions.length).toBe(24);
    const uOf = (quad: number, end: number): number => r.uvs[quad * 8 + end * 4];
    expect(uOf(0, 0)).toBeCloseTo(-0.1);
    expect(uOf(1, 0)).toBeCloseTo(1.9);
    expect(uOf(1, 1)).toBeGreaterThan(uOf(1, 0));
  });
});
