import { describe, expect, it } from 'vitest';
import { SoundEngine, soundAllowed } from './engine.ts';

describe('permiso para sonar', () => {
  it('silencio si el interruptor está apagado, notify=off o reduced-motion', () => {
    const on = { enabled: true, notify: 'bell' as const, reducedMotion: false };
    expect(soundAllowed(on)).toBe(true);
    expect(soundAllowed({ ...on, enabled: false })).toBe(false);
    expect(soundAllowed({ ...on, notify: 'off' })).toBe(false);
    expect(soundAllowed({ ...on, reducedMotion: true })).toBe(false);
    expect(soundAllowed({ ...on, notify: 'osc9' })).toBe(true);
  });
});

describe('motor', () => {
  it('play no lanza sin AudioContext y recuerda la última voz', () => {
    const s = new SoundEngine();
    s.play('done');
    expect(s.last).toBe('done');
    s.enabled = false;
    s.play('ask');
    expect(s.last).toBe('ask');
  });

  it('con notify=off no intenta crear el contexto', () => {
    let created = 0;
    const s = new SoundEngine();
    s.bind(() => {
      created += 1;
      throw new Error('no debería crearse');
    });
    s.notify = 'off';
    s.play('fail');
    expect(created).toBe(0);
    expect(s.allowed).toBe(false);
  });
});
