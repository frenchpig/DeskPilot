import { describe, expect, it } from 'vitest';
import type { FsnSession } from '../unix/layout.ts';
import { buildCityLayout } from './city-layout.ts';

const s = (id: string, project: string, active = false): FsnSession => ({ id, project, label: id, status: 'idle', active, subs: 0 });

describe('trazado de la ciudad del Consejo', () => {
  it('sin sesiones solo queda el Ayuntamiento y la avenida', () => {
    const l = buildCityLayout([]);
    expect([l.towers.length, l.projects.length]).toEqual([0, 0]);
    expect(l.wires).toHaveLength(1);
  });

  it('cada proyecto es una calle y los edificios se reparten a ambos lados de la avenida', () => {
    const l = buildCityLayout([s('a', 'p1'), s('b', 'p1'), s('c', 'p1'), s('d', 'p2')]);
    expect(l.projects).toHaveLength(2);
    expect(l.projects[1].z).toBeGreaterThan(l.projects[0].z);
    const [a, b, c] = l.towers;
    expect(a.x).toBeLessThan(0);
    expect(b.x).toBeGreaterThan(0);
    expect(Math.abs(c.x)).toBeGreaterThan(Math.abs(a.x));
    expect(new Set([a.z, b.z, c.z]).size).toBe(1);
  });

  it('los edificios no se solapan y los tramos de calle son ortogonales', () => {
    const l = buildCityLayout(Array.from({ length: 12 }, (_, i) => s(`t${i}`, `p${i % 3}`)));
    for (const [i, a] of l.towers.entries()) {
      for (const b of l.towers.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(2);
    }
    for (const w of l.wires) {
      for (let i = 0; i < w.pts.length - 1; i += 1) {
        const [x0, z0] = w.pts[i];
        const [x1, z1] = w.pts[i + 1];
        expect(x0 === x1 || z0 === z1).toBe(true);
      }
    }
    expect(l.extent).toBeGreaterThan(3);
  });
});
