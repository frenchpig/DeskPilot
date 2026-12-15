import { describe, expect, it } from 'vitest';
import { liveLabel, phaseTag } from './live-label.ts';

describe('liveLabel', () => {
  it('añade el estado al nombre sin tocarlo', () => {
    expect(liveLabel('api-fix', 'busy', false, false)).toBe('api-fix · trabajando');
    expect(liveLabel('api-fix', 'waiting', false, false)).toBe('api-fix · espera respuesta');
    expect(liveLabel('api-fix', 'interrupted', false, false)).toBe('api-fix · error');
  });

  it('distingue listo y sin señal', () => {
    expect(liveLabel('api-fix', 'idle', true, false)).toBe('api-fix · listo');
    expect(liveLabel('api-fix', 'busy', false, true)).toBe('api-fix · sin señal');
  });

  it('deja el nombre solo si no hay nada que decir', () => {
    expect(liveLabel('api-fix', 'idle', false, false)).toBe('api-fix');
    expect(liveLabel('api-fix', 'unknown', false, false)).toBe('api-fix');
    expect(phaseTag('unknown', false, false).word).toBe('');
  });
});
