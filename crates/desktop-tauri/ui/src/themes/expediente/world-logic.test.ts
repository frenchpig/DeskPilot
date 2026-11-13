import { describe, expect, it } from 'vitest';
import { dieHop, HOP_HEIGHT, measure, pointAt, roundPath, STAMP_UP, stackCuts, stampHeight, type DiePose, type Spot } from './world-logic.ts';

describe('stackCuts', () => {
  it('reparte la altura en n carpetas crecientes de 0 a 1', () => {
    const cuts = stackCuts(16, 3.7);
    expect(cuts).toHaveLength(17);
    expect(cuts[0]).toBe(0);
    expect(cuts[16]).toBe(1);
    for (let i = 1; i < cuts.length; i += 1) expect(cuts[i]).toBeGreaterThan(cuts[i - 1]);
  });

  it('es determinista y distinto con otra semilla', () => {
    expect(stackCuts(8, 1)).toEqual(stackCuts(8, 1));
    expect(stackCuts(8, 1)).not.toEqual(stackCuts(8, 2));
  });
});

describe('dieHop', () => {
  const pose: DiePose = { y: 0, rz: 0, ry: 0 };

  it('nunca baja del reposo ni pasa de la altura máxima', () => {
    for (let t = 0; t < 6; t += 0.05) {
      dieHop(t, 0.3, pose);
      expect(pose.y).toBeGreaterThanOrEqual(0);
      expect(pose.y).toBeLessThanOrEqual(HOP_HEIGHT + 1e-9);
    }
  });

  it('cae sobre una cara: al inicio de cada salto gira un múltiplo de 90 grados', () => {
    dieHop(0, 0, pose);
    expect(pose.y).toBe(0);
    expect((pose.rz / (Math.PI / 2)) % 1).toBeCloseTo(0, 9);
  });
});

describe('stampHeight', () => {
  it('baja a cero, se apoya y vuelve a subir al reposo', () => {
    expect(stampHeight(0)).toBe(STAMP_UP);
    expect(stampHeight(0.15)).toBe(0);
    expect(stampHeight(0.4)).toBeCloseTo(STAMP_UP / 2, 9);
    expect(stampHeight(0.9)).toBe(STAMP_UP);
  });
});

describe('roundPath', () => {
  it('conserva los extremos y suaviza la esquina sin salirse de ella', () => {
    const out = roundPath([[0, 0], [4, 0], [4, 4]], 1, 4);
    expect(out[0]).toEqual([0, 0]);
    expect(out[out.length - 1]).toEqual([4, 4]);
    expect(out).toHaveLength(2 + 5);
    for (const [x, z] of out) {
      expect(x).toBeLessThanOrEqual(4 + 1e-9);
      expect(z).toBeGreaterThanOrEqual(-1e-9);
    }
    expect(out.some(([x, z]) => x === 4 && z === 0)).toBe(false);
  });

  it('deja intacto un trazado de dos puntos', () => {
    expect(roundPath([[0, 0], [3, 0]], 1, 4)).toEqual([[0, 0], [3, 0]]);
  });
});

describe('measure y pointAt', () => {
  const m = measure([[0, 0], [4, 0], [4, 3]]);
  const spot: Spot = { x: 0, z: 0, yaw: 0 };

  it('suma los tramos', () => {
    expect(m.total).toBe(7);
  });

  it('devuelve extremos y puntos intermedios con su rumbo', () => {
    expect(pointAt(m, 0, spot)).toMatchObject({ x: 0, z: 0 });
    expect(pointAt(m, 1, spot)).toMatchObject({ x: 4, z: 3 });
    pointAt(m, 2 / 7, spot);
    expect(spot.x).toBeCloseTo(2, 9);
    expect(spot.z).toBeCloseTo(0, 9);
    pointAt(m, 5.5 / 7, spot);
    expect(spot.x).toBeCloseTo(4, 9);
    expect(spot.z).toBeCloseTo(1.5, 9);
  });

  it('acota fracciones fuera de rango', () => {
    expect(pointAt(m, -3, spot)).toMatchObject({ x: 0, z: 0 });
    expect(pointAt(m, 9, spot)).toMatchObject({ x: 4, z: 3 });
  });
});
