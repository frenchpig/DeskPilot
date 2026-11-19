import { beforeEach, describe, expect, it } from 'vitest';
import { durationText, observeTool, resetTimings, totalDurationText } from './tool-timing.ts';

describe('duración de las herramientas', () => {
  beforeEach(resetTimings);

  it('mide desde que se ve en curso hasta que se ve terminar', () => {
    expect(observeTool('a', true, 1_000)).toEqual({ start: 1_000, end: null });
    expect(observeTool('a', true, 2_000)).toEqual({ start: 1_000, end: null });
    expect(observeTool('a', false, 2_400)).toEqual({ start: 1_000, end: 2_400 });
    expect(observeTool('a', false, 9_000)?.end).toBe(2_400);
  });

  it('lo que llega ya terminado no tiene duración', () => {
    expect(observeTool('h', false, 5_000)).toBeNull();
    expect(durationText(null, 5_000)).toBeNull();
  });

  it('formatea fracciones, segundos y minutos', () => {
    const t = (ms: number) => ({ start: 0, end: ms });
    expect([1_400, 9_900, 12_000, 65_000].map((ms) => durationText(t(ms), 0))).toEqual(['1,4 s', '9,9 s', '12 s', '1 min 05 s']);
    expect(durationText({ start: 1_000, end: null }, 3_000)).toBe('2,0 s');
  });

  it('suma solo lo medido y marca en curso con el reloj', () => {
    expect(totalDurationText([null, null], 0)).toBeNull();
    expect(totalDurationText([], 0)).toBeNull();
    expect(totalDurationText([{ start: 0, end: 1_500 }, null, { start: 1_000, end: 3_500 }], 0)).toBe('4,0 s');
    expect(totalDurationText([{ start: 0, end: 4_000 }, { start: 5_000, end: null }], 8_000)).toBe('7,0 s');
  });
});
