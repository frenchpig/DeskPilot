import { describe, expect, it } from 'vitest';
import { advance, figureOf, moodOf, newState } from './model.ts';
import type { Input } from './model.ts';

const input = (): Input => ({ lx: 0, ly: 0, hover: false, boop: false, lastMove: -1e9 });

describe('mascotas de la bitácora (modelo)', () => {
  it('traduce los seis estados a cuatro ánimos', () => {
    expect(['running', 'waiting', 'idle', 'ok', 'error', 'killed'].map((m) => moodOf(m as never))).toEqual(['running', 'waiting', 'idle', 'idle', 'error', 'error']);
  });

  it('resuelve la figura y cae en el malvavisco con un kind desconocido', () => {
    expect(figureOf('bitacora-sonda')).toBe('sonda');
    expect(figureOf('bitacora-fogata')).toBe('fogata');
    expect(figureOf('otra-cosa')).toBe('malvavisco');
    expect(figureOf(undefined)).toBe('malvavisco');
  });

  it('quieta salta directo al ánimo y no genera eventos ni movimiento', () => {
    const S = newState();
    advance(S, 0, 'error', true, input(), 0);
    expect(S.w.error).toBe(1);
    expect(S.w.idle).toBe(0);
    expect(S.ev).toEqual({ error: false, boop: false, swap: false, crackle: false });
    expect([S.sx, S.sy, S.hop]).toEqual([1, 1, 0]);
  });

  it('con movimiento mezcla el ánimo poco a poco y avisa del cambio a error', () => {
    const S = newState();
    advance(S, 0.033, 'idle', false, input(), 0);
    advance(S, 0.033, 'error', false, input(), 100);
    expect(S.ev.swap).toBe(true);
    expect(S.ev.error).toBe(true);
    expect(S.w.error).toBeGreaterThan(0);
    expect(S.w.error).toBeLessThan(1);
    expect(Object.values(S.w).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 1);
  });

  it('el clic consume la entrada y dispara el salto', () => {
    const S = newState();
    const i = input();
    i.boop = true;
    advance(S, 0.033, 'running', false, i, 0);
    expect(i.boop).toBe(false);
    expect(S.ev.boop).toBe(true);
    expect(S.hv).toBeGreaterThan(0);
  });

  it('la mirada sigue al cursor solo si se movió hace poco', () => {
    const S = newState();
    const i = { ...input(), lx: 1, lastMove: 1000 };
    for (let k = 0; k < 30; k++) advance(S, 0.033, 'running', false, i, 1100);
    expect(S.look.x).toBeGreaterThan(0.9);
  });
});
