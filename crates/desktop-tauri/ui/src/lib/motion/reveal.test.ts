import { describe, expect, it } from 'vitest';
import { REVEAL_TOTAL_MS, revealStep, stepVar } from './reveal.ts';

describe('aparición progresiva de líneas', () => {
  it('una línea o ninguna no necesitan retraso', () => {
    expect([0, 1, Number.NaN].map(revealStep)).toEqual([0, 0, 0]);
  });

  it('pocas líneas van a un ritmo cómodo y nunca pasa de 40 ms entre líneas', () => {
    expect(revealStep(2)).toBe(40);
    expect(revealStep(10)).toBe(40);
    expect(revealStep(20)).toBe(20);
  });

  it('el bloque completo cabe siempre en el tiempo total', () => {
    for (const n of [3, 8, 14, 40, 120, 500]) expect(revealStep(n) * (n - 1)).toBeLessThanOrEqual(REVEAL_TOTAL_MS);
  });

  it('da el valor con unidad para --step', () => {
    expect(stepVar(20)).toBe('20ms');
  });
});
