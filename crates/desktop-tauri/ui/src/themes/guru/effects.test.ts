// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { blinkFrames, enteredError, mount, shakeFrames } from './effects.ts';
import { MOTION } from './motion.config.ts';

/** Contexto de pruebas con movimiento y foco editables. */
function makeCtx(motion: MotionLevel, active = true) {
  const state = { motion, active };
  const subs = new Set<() => void>();
  const ctx: EffectContext = {
    root: document.documentElement,
    motion: () => state.motion,
    active: () => state.active,
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  return { ctx, state, subs };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('Guru Meditation', () => {
  it('solo salta al entrar en error, no mientras dura ni al salir', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'vacio')).toBe(false);
  });

  it('el parpadeo usa solo opacity, cubre los ciclos y termina apagado', () => {
    const { frames, ms } = blinkFrames();
    expect(ms).toBe(MOTION.guru.blinks * (MOTION.guru.on + MOTION.guru.off));
    expect(frames.at(-1)).toMatchObject({ offset: 1, opacity: 0 });
    expect(frames.filter((f) => f.opacity === 1)).toHaveLength(MOTION.guru.blinks * 2);
    for (const f of frames) expect(Object.keys(f).sort()).toEqual(['offset', 'opacity']);
  });

  it('el apagado del marco dura más de 200 ms (menos de 3 destellos por segundo)', () => {
    expect(MOTION.guru.on + MOTION.guru.off).toBeGreaterThan(333);
  });

  it('el temblor solo usa transform, parte y termina en reposo', () => {
    const frames = shakeFrames();
    expect(frames[0]).toMatchObject({ offset: 0, transform: 'none' });
    expect(frames.at(-1)).toMatchObject({ offset: 1, transform: 'translateX(0px)' });
    for (const f of frames) expect(Object.keys(f).sort()).toEqual(['offset', 'transform']);
  });

  it('anima el marco al pasar a error y no con movimiento reducido', async () => {
    const calls: Keyframe[][] = [];
    const proto = HTMLElement.prototype as unknown as { animate?: (k: Keyframe[]) => unknown };
    const original = proto.animate;
    proto.animate = (k: Keyframe[]) => {
      calls.push(k);
      return {};
    };
    const webdriver = Object.getOwnPropertyDescriptor(navigator, 'webdriver');
    Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
    const { ctx, state } = makeCtx('full');
    const unmount = mount(ctx);
    document.documentElement.dataset.st = 'trabajando';
    await new Promise((r) => setTimeout(r, 0));
    document.documentElement.dataset.st = 'error';
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.length).toBe(2);
    state.motion = 'none';
    document.documentElement.dataset.st = 'vacio';
    await new Promise((r) => setTimeout(r, 0));
    document.documentElement.dataset.st = 'error';
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.length).toBe(2);
    unmount();
    delete document.documentElement.dataset.st;
    proto.animate = original;
    if (webdriver) Object.defineProperty(navigator, 'webdriver', webdriver);
    else delete (navigator as { webdriver?: boolean }).webdriver;
  });
});

describe('capas de Gurú', () => {
  it('monta el marco y la capa copper con sus franjas, y los retira al desmontar', () => {
    const { ctx } = makeCtx('full');
    const unmount = mount(ctx);
    expect(document.querySelectorAll('.fx-gu-frame')).toHaveLength(1);
    expect(document.querySelectorAll('.fx-gu-copper .cb')).toHaveLength(MOTION.copper.bars);
    expect(document.querySelector('.fx-gu-copper')?.getAttribute('aria-hidden')).toBe('true');
    unmount();
    expect(document.querySelector('[class^="fx-gu"]')).toBeNull();
  });

  it('darse de baja libera la suscripción', () => {
    const { ctx, subs } = makeCtx('full');
    const unmount = mount(ctx);
    expect(subs.size).toBe(1);
    unmount();
    expect(subs.size).toBe(0);
  });
});
