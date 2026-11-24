import { describe, expect, it } from 'vitest';
import { enteredError, shakeSteps } from './choreo.ts';
import { MOTION } from './motion.config.ts';

describe('manivela choreo', () => {
  it('la sacudida salta solo en la transición a error', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'vacio')).toBe(false);
  });

  it('los tramos de la sacudida acaban en reposo y suman la duración configurada', () => {
    const steps = shakeSteps();
    expect(steps).toHaveLength(MOTION.shake.ms.length);
    expect(steps.at(-1)).toMatchObject({ x: 0, y: 0 });
    expect(steps.reduce((sum, s) => sum + s.ms, 0)).toBe(MOTION.shake.ms.reduce((sum, ms) => sum + ms, 0));
  });

  it('los topes de la configuración son positivos', () => {
    expect(MOTION.maxTargets).toBeGreaterThan(0);
    expect(MOTION.deal.steps).toBeGreaterThan(0);
  });
});
