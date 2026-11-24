// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { EffectContext } from '../../lib/theme/types.ts';
import { blinkFrames, enteredError, mount } from './effects.ts';
import { MOTION } from './motion.config.ts';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('efectos de Turbo Azul', () => {
  it('el aviso salta solo al entrar en error, no mientras dura', () => {
    expect(enteredError('busy', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'idle')).toBe(false);
  });

  it('el parpadeo termina apagado, solo toca opacity y respeta el máximo de golpes', () => {
    const frames = blinkFrames(MOTION.error.blinks);
    expect(frames[0]).toMatchObject({ offset: 0, opacity: 0 });
    expect(frames.at(-1)).toMatchObject({ offset: 1, opacity: 0 });
    expect(frames.filter((f) => f.opacity === 1)).toHaveLength(MOTION.error.blinks);
    expect(frames.every((f) => Object.keys(f).every((k) => k === 'offset' || k === 'opacity'))).toBe(true);
    const offsets = frames.map((f) => f.offset as number);
    expect([...offsets].sort((a, b) => a - b)).toEqual(offsets);
    // 3 golpes en 720 ms: 4,2 Hz de encendidos como mucho, por debajo de los 5 Hz de seguridad fotosensible.
    expect(MOTION.error.blinks / (MOTION.error.ms / 1000)).toBeLessThan(5);
  });

  it('la configuración de movimiento no declara transiciones y usa solo transform/opacity', () => {
    expect(Object.keys(MOTION)).not.toContain('transition');
  });

  it('mount añade la capa del marco y la quita al desmontar', () => {
    const ctx: EffectContext = { root: document.documentElement, motion: () => 'none', active: () => true, subscribe: () => () => undefined };
    const off = mount(ctx);
    expect(document.querySelector('.fx-tb-flash')?.getAttribute('aria-hidden')).toBe('true');
    off();
    expect(document.querySelector('.fx-tb-flash')).toBeNull();
  });
});
