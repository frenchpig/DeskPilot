import { describe, expect, it } from 'vitest';
import { cellOf, decayTrail, parseHex, pushTrail, sampleTween, type TrailCell, type Tween } from './cells.ts';
import { MOTION } from './motion.config.ts';

const trailOf = (n: number): TrailCell[] => Array.from({ length: n }, () => ({ x: -1, y: -1, z: 0 }));

describe('capa de celdas: piezas puras', () => {
  it('la celda de un punto sale de dividir por el tamaño', () => {
    expect(cellOf(0, 0, { x: 8.4, y: 19 })).toEqual([0, 0]);
    expect(cellOf(17, 38, { x: 8.4, y: 19 })).toEqual([2, 2]);
    expect(cellOf(8.3, 18.9, { x: 8.4, y: 19 })).toEqual([0, 0]);
  });

  it('la estela enciende al frente, expulsa la más antigua y se apaga con el tiempo', () => {
    const trail = trailOf(3);
    pushTrail(trail, 1, 1);
    pushTrail(trail, 2, 1);
    pushTrail(trail, 3, 1);
    pushTrail(trail, 4, 1);
    expect(trail.map((t) => t.x)).toEqual([4, 3, 2]);
    expect(trail.every((t) => t.z === 1)).toBe(true);
    expect(decayTrail(trail, 0.1)).toBe(true);
    expect(trail[0].z).toBeCloseTo(1 - 0.1 * MOTION.cells.fade);
    expect(decayTrail(trail, 10)).toBe(false);
    expect(trail.every((t) => t.z === 0)).toBe(true);
  });

  it('los colores se leen en hexadecimal sin tocar el espacio de color y caen a la reserva', () => {
    expect(parseHex('#ffffff', '#000000')).toEqual([1, 1, 1]);
    expect(parseHex('#0f0', '#000000')).toEqual([0, 1, 0]);
    expect(parseHex('  #ff0000 ', '#000000')[0]).toBe(1);
    expect(parseHex('rgb(1,2,3)', '#0000ff')).toEqual([0, 0, 1]);
    expect(parseHex('', 'nada')).toEqual([0, 0, 0]);
  });

  it('una animación de varios tramos avanza de uno a otro y termina en el último valor', () => {
    const tw: Tween = { from: 1, segs: [{ to: 0.4, ms: 100 }, { to: 0, ms: 200 }], i: 0, start: 1000, quad: false };
    expect(sampleTween(tw, 1050)).toEqual({ value: 0.7, done: false });
    const mid = sampleTween(tw, 1200);
    expect(mid.done).toBe(false);
    expect(mid.value).toBeCloseTo(0.4 * 0.5);
    expect(sampleTween(tw, 1400)).toEqual({ value: 0, done: true });
  });

  it('un tramo de duración cero salta directo y la curva cuadrática arranca lenta', () => {
    const jump: Tween = { from: 1, segs: [{ to: 1, ms: 50 }, { to: 2, ms: 0 }], i: 0, start: 0, quad: false };
    expect(sampleTween(jump, 60)).toEqual({ value: 2, done: true });
    const quad: Tween = { from: 1, segs: [{ to: 0, ms: 100 }], i: 0, start: 0, quad: true };
    expect(sampleTween(quad, 50).value).toBeCloseTo(0.75);
  });
});
