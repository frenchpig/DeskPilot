import { describe, expect, it } from 'vitest';
import { MOTION_LEVELS, effectiveMotion, parseMotion } from './engine.ts';

describe('effectiveMotion', () => {
  it('sin reduced-motion respeta el ajuste del usuario', () => {
    for (const level of MOTION_LEVELS) expect(effectiveMotion(level, false)).toBe(level);
  });

  it('con reduced-motion gana el más restrictivo: nada', () => {
    for (const level of MOTION_LEVELS) expect(effectiveMotion(level, true)).toBe('none');
  });
});

describe('parseMotion', () => {
  it('acepta niveles válidos y cae al valor por defecto con basura', () => {
    expect(parseMotion('subtle')).toBe('subtle');
    expect(parseMotion('turbo')).toBe('full');
    expect(parseMotion(undefined, 'none')).toBe('none');
    expect(parseMotion(42)).toBe('full');
  });
});
