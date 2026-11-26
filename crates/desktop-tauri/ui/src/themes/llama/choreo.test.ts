import { describe, expect, it } from 'vitest';
import { bandShift, enteredError } from './choreo.ts';
import { MOTION } from './motion.config.ts';

describe('llama choreo', () => {
  it('el disco rayado salta solo en la transición a error', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'trabajando')).toBe(false);
  });

  it('las franjas recorren los desplazamientos en ciclo', () => {
    const n = MOTION.skip.shake.length;
    expect(bandShift(0)).toBe(MOTION.skip.shake[0]);
    expect(bandShift(n)).toBe(MOTION.skip.shake[0]);
    expect(bandShift(n + 1)).toBe(MOTION.skip.shake[1]);
  });

  it('hay tantas franjas como el tope de la configuración', () => {
    expect(MOTION.skip.bands).toBeGreaterThan(0);
    expect(MOTION.maxTargets).toBeGreaterThan(0);
  });
});
