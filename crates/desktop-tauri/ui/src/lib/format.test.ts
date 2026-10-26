import { describe, expect, it } from 'vitest';
import { formatReset, formatTokens, percent, usageTone } from './format.ts';

describe('format', () => {
  it('formatReset', () => {
    expect(formatReset(8_040)).toBe('2 h 14 min');
    expect(formatReset(408_040)).toBe('4 d 17 h');
    expect(formatReset(30)).toBe('menos de 1 min');
    expect(formatReset(-5)).toBe('menos de 1 min');
    expect(formatReset(Number.NaN)).toBe('menos de 1 min');
  });

  it('percent recorta a 0..100', () => {
    expect(percent(0.472)).toBe(47);
    expect(percent(3)).toBe(100);
    expect(percent(-1)).toBe(0);
    expect(percent(Number.NaN)).toBe(0);
  });

  it('usageTone usa los umbrales de usage.rs', () => {
    expect(usageTone(0.79)).toBe('ok');
    expect(usageTone(0.8)).toBe('warn');
    expect(usageTone(0.95)).toBe('danger');
  });

  it('formatTokens', () => {
    expect(formatTokens(138_240)).toBe('138,2k');
    expect(formatTokens(999)).toBe('999');
  });
});
