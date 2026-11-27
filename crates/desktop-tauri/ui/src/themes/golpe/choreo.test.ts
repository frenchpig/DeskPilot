import { describe, expect, it } from 'vitest';
import { enteredError, stripDir } from './choreo.ts';
import { MOTION } from './motion.config.ts';

describe('golpe choreo', () => {
  it('el golpe de error salta solo en la transición a error', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'trabajando')).toBe(false);
  });

  it('las tiras alternan de sentido para cortar en zigzag', () => {
    expect([0, 1, 2, 3].map(stripDir)).toEqual([1, -1, 1, -1]);
  });

  it('el reposo de la tarjeta de permiso coincide con su inclinación en skin.css', () => {
    expect(MOTION.permit.rest).toBe(-0.6);
  });
});
