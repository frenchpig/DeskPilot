import { describe, expect, it } from 'vitest';
import { climateOf, headlineOf, tickerOf } from './diario.ts';
import { MOTION } from './motion.config.ts';
import { enteredError, flashFrames, leftError, shakeFrames } from './quake.ts';

const STATES = ['trabajando', 'permiso', 'plan', 'pregunta', 'vacio', 'terminada', 'desconectado', 'error'];

describe('consejo diario', () => {
  it('cada estado de sesión tiene titular, cintillo y clima', () => {
    for (const st of STATES) {
      expect(headlineOf(st).length).toBeGreaterThan(10);
      expect(tickerOf(st).length).toBeGreaterThan(20);
      expect(['trabajando', 'permiso', 'vacio', 'error']).toContain(climateOf(st));
    }
  });

  it('el cintillo se repite dos veces para cerrar el bucle del desplazamiento', () => {
    const once = tickerOf('vacio').length / 2;
    expect(tickerOf('vacio').slice(0, once)).toBe(tickerOf('vacio').slice(once));
  });

  it('un estado desconocido o ausente cae en la ciudad en calma', () => {
    expect(headlineOf(null)).toBe(headlineOf('vacio'));
    expect(headlineOf('inventado')).toBe(headlineOf('vacio'));
    expect(climateOf(null)).toBe('vacio');
    expect(climateOf('inventado')).toBe('vacio');
  });

  it('permiso, plan y pregunta comparten el clima de espera y el error tiene el suyo', () => {
    expect(climateOf('permiso')).toBe('permiso');
    expect(climateOf('plan')).toBe('permiso');
    expect(climateOf('pregunta')).toBe('permiso');
    expect(climateOf('error')).toBe('error');
    expect(climateOf('trabajando')).toBe('trabajando');
  });
});

describe('consejo quake', () => {
  it('el desastre salta solo al entrar en error y la reconstrucción solo al salir', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'trabajando')).toBe(false);
    expect(leftError('error', 'trabajando')).toBe(true);
    expect(leftError('error', 'error')).toBe(false);
    expect(leftError('trabajando', 'permiso')).toBe(false);
  });

  it('la sacudida arranca y termina en reposo y solo usa transform', () => {
    const frames = shakeFrames();
    expect(frames[0]).toMatchObject({ offset: 0, transform: 'none' });
    expect(frames.at(-1)).toMatchObject({ offset: 1, transform: 'translateX(0px)' });
    expect(frames.every((f) => Object.keys(f).every((k) => k === 'offset' || k === 'transform'))).toBe(true);
    expect(frames).toHaveLength(MOTION.quake.shake.length + 1);
  });

  it('el destello sube al pico y vuelve a cero', () => {
    const frames = flashFrames(MOTION.quake.flashPeak);
    expect(frames[0].opacity).toBe(0);
    expect(frames[1].opacity).toBe(MOTION.quake.flashPeak);
    expect(frames.at(-1)?.opacity).toBe(0);
  });
});
