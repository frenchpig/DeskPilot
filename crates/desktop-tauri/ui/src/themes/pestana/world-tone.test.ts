import { describe, expect, it } from 'vitest';
import { BE } from './world-palette.ts';
import { layoutIcons } from './world-deck.ts';
import { riseFade } from './world-motes.ts';
import { approach, ledColor, litCells, rand, threadLevel, towerMode, type ModeFlags } from './world-tone.ts';

const NONE: ModeFlags = { working: false, waiting: false, broken: false, ended: false, active: false };

describe('towerMode', () => {
  it('respeta la prioridad error > espera > trabajo > terminada > activa > reposo', () => {
    expect(towerMode({ ...NONE, broken: true, waiting: true, working: true })).toBe('error');
    expect(towerMode({ ...NONE, waiting: true, working: true })).toBe('waiting');
    expect(towerMode({ ...NONE, working: true, ended: true })).toBe('working');
    expect(towerMode({ ...NONE, ended: true, active: true })).toBe('ended');
    expect(towerMode({ ...NONE, active: true })).toBe('active');
    expect(towerMode(NONE)).toBe('idle');
  });
});

describe('approach', () => {
  it('converge sin pasarse del objetivo y no se mueve con dt nulo o negativo', () => {
    expect(approach(0, 1, 0, 5)).toBe(0);
    expect(approach(0, 1, -1, 5)).toBe(0);
    const v = approach(0, 1, 0.1, 5);
    expect(v).toBeGreaterThan(0);
    expect(v).toBeLessThan(1);
  });
});

describe('medidor de hilos', () => {
  it('threadLevel es determinista y queda en [0, 1] en todos los modos', () => {
    for (const mode of ['error', 'waiting', 'working', 'ended', 'active', 'idle'] as const) {
      for (let i = 0; i < 6; i += 1) {
        const v = threadLevel(i, 6, 1.37 * i, mode);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
        expect(threadLevel(i, 6, 1.37 * i, mode)).toBe(v);
      }
    }
    expect(threadLevel(0, 0, 0, 'working')).toBeGreaterThanOrEqual(0);
  });

  it('litCells acota entre 0 y el número de celdas', () => {
    expect(litCells(-1, 8)).toBe(0);
    expect(litCells(2, 8)).toBe(8);
    expect(litCells(0.5, 8)).toBe(4);
  });

  it('ledColor va de verde a ámbar a rojo y todo rojo en fallo', () => {
    expect(ledColor(0, 10, false)).toBe(BE.ledOn);
    expect(ledColor(6, 10, false)).toBe(BE.ledWarn);
    expect(ledColor(9, 10, false)).toBe(BE.ledErr);
    expect(ledColor(0, 10, true)).toBe(BE.ledErr);
    expect(ledColor(0, 1, false)).toBe(BE.ledOn);
  });
});

describe('utilidades deterministas', () => {
  it('rand es reproducible y está en [0, 1)', () => {
    for (let i = 0; i < 50; i += 1) {
      const v = rand(i);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      expect(rand(i)).toBe(v);
    }
  });

  it('riseFade vale 0 en los extremos y 1 en el centro', () => {
    expect(riseFade(0)).toBe(0);
    expect(riseFade(1)).toBe(0);
    expect(riseFade(0.5)).toBe(1);
  });

  it('layoutIcons es estable y cuenta bien los tipos, incluso con cubiertas estrechas', () => {
    const a = layoutIcons(3.5, 4);
    expect(layoutIcons(3.5, 4)).toEqual(a);
    expect(a.counts.reduce((s, n) => s + n, 0)).toBe(a.items.length);
    const narrow = layoutIcons(0.1, 1);
    expect(narrow.counts.reduce((s, n) => s + n, 0)).toBe(narrow.items.length);
  });
});
