import { describe, expect, it } from 'vitest';
import { measurePath, samplePath, spreadOffsets, type PathSample } from './world-path.ts';

const L: [number, number][] = [[0, 0], [0, 2], [3, 2]];

describe('measurePath', () => {
  it('acumula la longitud de cada tramo', () => {
    const m = measurePath(L);
    expect(m.cum).toEqual([0, 2, 5]);
    expect(m.total).toBe(5);
  });

  it('un solo punto no tiene largo', () => {
    expect(measurePath([[1, 1]]).total).toBe(0);
  });
});

describe('samplePath', () => {
  const out: PathSample = { x: 0, z: 0, dx: 0, dz: 0 };

  it('interpola dentro del primer tramo con su dirección', () => {
    samplePath(measurePath(L), 1, out);
    expect([out.x, out.z, out.dx, out.dz]).toEqual([0, 1, 0, 1]);
  });

  it('pasa de tramo en la esquina y gira la dirección', () => {
    samplePath(measurePath(L), 3.5, out);
    expect(out.x).toBeCloseTo(1.5);
    expect(out.z).toBeCloseTo(2);
    expect([out.dx, out.dz]).toEqual([1, 0]);
  });

  it('es cíclico, también con distancias negativas', () => {
    const m = measurePath(L);
    samplePath(m, 6, out);
    expect(out.z).toBeCloseTo(1);
    samplePath(m, -1, out);
    expect(out.x).toBeCloseTo(2);
  });

  it('un trazado degenerado devuelve su punto', () => {
    samplePath(measurePath([[4, 5], [4, 5]]), 2, out);
    expect([out.x, out.z]).toEqual([4, 5]);
  });
});

describe('spreadOffsets', () => {
  it('reparte al menos un objeto dentro del largo', () => {
    const o = spreadOffsets(5, 1.1, 3);
    expect(o).toHaveLength(5);
    expect(o.every((s) => s >= 0 && s < 5)).toBe(true);
  });

  it('es determinista por semilla y vacío sin largo', () => {
    expect(spreadOffsets(5, 1.1, 3)).toEqual(spreadOffsets(5, 1.1, 3));
    expect(spreadOffsets(0, 1, 1)).toEqual([]);
  });
});
