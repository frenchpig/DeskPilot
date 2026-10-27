import { describe, expect, it } from 'vitest';
import { filterBy, filterIndices, score } from './fuzzy.ts';

/** Espejo de los tests de `src/fuzzy.rs`. */
describe('búsqueda difusa', () => {
  it('es subsecuencia sin distinguir mayúsculas ni acentos', () => {
    expect(score('prm', 'primeros-pueblos')).not.toBeNull();
    expect(score('JOSE', 'José Pérez')).not.toBeNull();
    expect(score('pp', 'Primeros Pueblos')).not.toBeNull();
    expect(score('zzz', 'primeros')).toBeNull();
    expect(score('sop', 'pos')).toBeNull();
  });

  it('una búsqueda vacía coincide con todo y conserva el orden', () => {
    expect(score('', 'x')).toBe(0);
    expect(score('  ', 'x')).toBe(0);
    expect(filterIndices('', ['b', 'a', 'c'])).toEqual([0, 1, 2]);
  });

  it('el inicio de palabra y las rachas ganan', () => {
    expect(filterIndices('ab', ['xaxb', 'xab', 'ab'])).toEqual([2, 1, 0]);
  });

  it('filtra y ordena proyectos reales', () => {
    const items = ['aima-facturas  ·  ~/aima-facturas', 'primeros-pueblos  ·  ~/pp', 'agent-control  ·  ~/vacio/agent-control'];
    expect(filterIndices('agent', items)).toEqual([2]);
    expect(filterIndices('a', items)).toHaveLength(2);
    expect(filterIndices('aima', items)).toEqual([0]);
    expect(filterIndices('nada', items)).toEqual([]);
  });

  it('filterBy devuelve los elementos, no los índices', () => {
    const rows = [{ n: 'beta' }, { n: 'alfa' }, { n: 'gamma' }];
    expect(filterBy('al', rows, (r) => r.n)).toEqual([{ n: 'alfa' }]);
    expect(filterBy('', rows, (r) => r.n)).toEqual(rows);
  });
});
