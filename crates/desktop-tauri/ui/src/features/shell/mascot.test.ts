import { describe, expect, it } from 'vitest';
import { animates, SCREENS } from './mascot-ascii.ts';
import { mascotState, type MascotState } from './mascot.ts';

describe('mascota del terminal', () => {
  it('traduce el estado de la sesión y del enlace', () => {
    expect(mascotState('busy', true)).toBe('running');
    expect(mascotState('waiting', true)).toBe('waiting');
    expect(mascotState('interrupted', true, 'fail')).toBe('killed');
    expect(mascotState('ended', true)).toBe('ok');
    expect(mascotState('idle', true)).toBe('idle');
    expect(mascotState(undefined, true)).toBe('idle');
    expect(mascotState('busy', false)).toBe('error');
    expect(mascotState('unknown', true)).toBe('idle');
  });

  it('una sesión cortada sin fallo (cierre de la app, reinicio, motivo desconocido) descansa en vez de dar error', () => {
    expect(mascotState('interrupted', true)).toBe('idle');
    expect(mascotState('interrupted', true, 'calm')).toBe('idle');
  });

  it('todas las pantallas caben en el mismo ancho que el marco', () => {
    for (const frames of Object.values(SCREENS)) for (const f of frames) expect(f).toHaveLength(7);
  });

  it('solo anima el trabajo y la espera de entrada (OK / cursor)', () => {
    const moving = (Object.keys(SCREENS) as MascotState[]).filter(animates);
    expect(moving.sort()).toEqual(['idle', 'running']);
  });
});
