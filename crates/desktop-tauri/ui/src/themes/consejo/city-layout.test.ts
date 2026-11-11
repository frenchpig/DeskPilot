import { describe, expect, it } from 'vitest';
import type { FsnSession } from '../unix/layout.ts';
import { buildCityLayout, hash01 } from './city-layout.ts';

const s = (id: string, project: string, active = false): FsnSession => ({ id, project, label: id, status: 'idle', active, subs: 0 });
const many = (n: number, projects: number): FsnSession[] => Array.from({ length: n }, (_, i) => s(`t${i}`, `p${i % projects}`));

describe('trazado de la ciudad del Consejo', () => {
  it('sin sesiones solo queda el Ayuntamiento', () => {
    const l = buildCityLayout([]);
    expect([l.towers.length, l.projects.length, l.wires.length]).toEqual([0, 0, 0]);
  });

  it('es determinista: mismas sesiones, mismo trazado, y el hash cae en [0,1)', () => {
    const input = many(9, 3);
    expect(buildCityLayout(input)).toEqual(buildCityLayout([...input]));
    for (const k of ['a', 'proyecto-largo', '']) expect(hash01(k, 1)).toBeGreaterThanOrEqual(0);
    expect(hash01('a', 1)).toBeLessThan(1);
  });

  it('la posición de un edificio no depende de las demás sesiones de otros proyectos', () => {
    const solo = buildCityLayout([s('x', 'p0')]).towers[0];
    const withOthers = buildCityLayout([s('x', 'p0'), s('y', 'p1')]).towers.find((t) => t.id === 'x');
    expect([withOthers?.x, withOthers?.z]).toEqual([solo.x, solo.z]);
  });

  it('el reparto no es una fila: los edificios varían en x y en z', () => {
    const l = buildCityLayout(many(8, 2));
    expect(new Set(l.towers.map((t) => t.z)).size).toBeGreaterThan(3);
    expect(new Set(l.towers.map((t) => t.x)).size).toBeGreaterThan(5);
  });

  it('los edificios no se solapan y las calles son ortogonales', () => {
    for (const [n, p] of [[6, 2], [12, 4], [18, 5]] as const) {
      const l = buildCityLayout(many(n, p));
      for (const [i, a] of l.towers.entries()) {
        for (const b of l.towers.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(1.5);
      }
      for (const w of l.wires) {
        for (let i = 0; i < w.pts.length - 1; i += 1) {
          const [x0, z0] = w.pts[i];
          const [x1, z1] = w.pts[i + 1];
          expect(x0 === x1 || z0 === z1).toBe(true);
        }
      }
    }
  });
});
