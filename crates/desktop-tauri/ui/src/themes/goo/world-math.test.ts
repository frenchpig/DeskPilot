import { describe, expect, it } from 'vitest';
import {
  columnProfile, columnRadius, measurePath, profileNormals, samplePath, tickLevel, type ColumnSpec,
} from './world-math.ts';

const SPEC: ColumnSpec = { len: 2, neck: 0.1, foot: 0.4, cup: 0.3, amp: 0.2, k: 5, phase: 0 };

describe('goo world-math', () => {
  it('la columna ensancha en el pie y en la copa y nunca es negativa', () => {
    expect(columnRadius(0, SPEC)).toBeCloseTo(SPEC.foot, 1);
    expect(columnRadius(SPEC.len, SPEC)).toBeCloseTo(SPEC.cup, 1);
    for (let y = 0; y <= SPEC.len; y += 0.1) expect(columnRadius(y, SPEC)).toBeGreaterThan(0);
  });

  it('las normales del perfil son unitarias', () => {
    const rings = 12;
    const dish = 3;
    const n = rings + dish;
    const [rr, yy, nr, ny] = [0, 0, 0, 0].map(() => new Float32Array(n));
    columnProfile(SPEC, rings, dish, rr, yy);
    profileNormals(rr, yy, n, nr, ny);
    for (let k = 0; k < n; k += 1) expect(Math.hypot(nr[k], ny[k])).toBeCloseTo(1, 4);
  });

  it('mide y muestrea un camino, acotando fuera de rango', () => {
    const m = measurePath([[0, 0], [3, 0], [3, 4]]);
    expect(m.total).toBeCloseTo(7);
    const out = { x: -1, z: -1 };
    samplePath(m, 1.5, out);
    expect(out).toEqual({ x: 1.5, z: 0 });
    samplePath(m, 5, out);
    expect(out.x).toBeCloseTo(3);
    expect(out.z).toBeCloseTo(2);
    samplePath(m, 99, out);
    expect(out).toEqual({ x: 3, z: 4 });
  });

  it('un camino vacío no escribe y uno de un punto lo devuelve', () => {
    const out = { x: 9, z: 9 };
    samplePath(measurePath([]), 1, out);
    expect(out).toEqual({ x: 9, z: 9 });
    samplePath(measurePath([[2, 5]]), 1, out);
    expect(out).toEqual({ x: 2, z: 5 });
  });

  it('el brillo de los pilotos queda en [0, 1] en todos los estados', () => {
    const states = [
      { work: 0, wait: 0, err: 0, active: 0 }, { work: 1, wait: 0, err: 0, active: 1 },
      { work: 0, wait: 1, err: 0, active: 0 }, { work: 0, wait: 0, err: 1, active: 1 },
    ];
    for (const s of states) {
      for (let i = 0; i < 12; i += 1) {
        const v = tickLevel(i, 12, 3.7 + i, s, 0.4);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});
