// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { GHOST_MS, MAX_GHOST_HEIGHT, WARM_MS, enteredError, ghostWorthy, isOn, lostActive, mount, shakeFrames } from './effects.ts';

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
  return { ctx, state, notify: () => subs.forEach((cb) => cb()), subs };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('golpe de error del tubo', () => {
  it('solo salta al entrar en error, no mientras dura ni al salir', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'vacio')).toBe(false);
  });

  it('los cuadros solo usan transform, parten y terminan en reposo', () => {
    const frames = shakeFrames();
    expect(frames[0]).toMatchObject({ offset: 0, transform: 'none' });
    expect(frames.at(-1)).toMatchObject({ offset: 1, transform: 'translate(0px, 0px) scaleX(1)' });
    for (const f of frames) expect(Object.keys(f).sort()).toEqual(['offset', 'transform']);
  });

  it('sacude la capa del tubo al pasar a error y no con movimiento reducido', async () => {
    const calls: Keyframe[][] = [];
    const proto = HTMLElement.prototype as unknown as { animate?: (k: Keyframe[]) => unknown };
    const original = proto.animate;
    proto.animate = (k: Keyframe[]) => {
      calls.push(k);
      return {};
    };
    const { ctx, state } = makeCtx('full');
    const unmount = mount(ctx);
    document.documentElement.dataset.st = 'trabajando';
    await new Promise((r) => setTimeout(r, 0));
    document.documentElement.dataset.st = 'error';
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.length).toBe(1);
    state.motion = 'none';
    document.documentElement.dataset.st = 'vacio';
    await new Promise((r) => setTimeout(r, 0));
    document.documentElement.dataset.st = 'error';
    await new Promise((r) => setTimeout(r, 0));
    expect(calls.length).toBe(1);
    unmount();
    delete document.documentElement.dataset.st;
    proto.animate = original;
  });
});

describe('persistencia de fósforo', () => {
  it('la huella dura como mucho 90 ms', () => {
    expect(GHOST_MS).toBeLessThanOrEqual(90);
  });

  it('isOn trata la ausencia y false como inactivo', () => {
    expect(isOn(null)).toBe(false);
    expect(isOn('false')).toBe(false);
    expect(isOn('true')).toBe(true);
    expect(isOn('page')).toBe(true);
  });

  it('lostActive solo detecta el paso de activo a inactivo', () => {
    expect(lostActive('page', null)).toBe(true);
    expect(lostActive('true', 'false')).toBe(true);
    expect(lostActive(null, 'true')).toBe(false);
    expect(lostActive('false', null)).toBe(false);
    expect(lostActive('true', 'true')).toBe(false);
  });

  it('solo deja huella en cajas con tamaño y del alto de una fila', () => {
    expect(ghostWorthy({ width: 200, height: 32 })).toBe(true);
    expect(ghostWorthy({ width: 0, height: 32 })).toBe(false);
    expect(ghostWorthy({ width: 200, height: 0 })).toBe(false);
    expect(ghostWorthy({ width: 800, height: MAX_GHOST_HEIGHT + 1 })).toBe(false);
  });
});

describe('capas del CRT', () => {
  it('monta scanlines y flicker, y los retira al desmontar', () => {
    const { ctx } = makeCtx('full');
    const unmount = mount(ctx);
    expect(document.querySelectorAll('.fx-crt-scan')).toHaveLength(1);
    expect(document.querySelectorAll('.fx-crt-flicker')).toHaveLength(1);
    expect(document.querySelector('.fx-crt-scan')?.getAttribute('aria-hidden')).toBe('true');
    unmount();
    expect(document.querySelector('[class^="fx-crt"]')).toBeNull();
  });

  it('el flicker corre solo con movimiento completo y foco', () => {
    const { ctx, state, notify } = makeCtx('full');
    const unmount = mount(ctx);
    const flicker = document.querySelector<HTMLElement>('.fx-crt-flicker')!;
    expect(flicker.dataset.on).toBe('true');
    state.active = false;
    notify();
    expect(flicker.dataset.on).toBe('false');
    state.active = true;
    state.motion = 'subtle';
    notify();
    expect(flicker.dataset.on).toBe('false');
    state.motion = 'none';
    notify();
    expect(flicker.dataset.on).toBe('false');
    unmount();
  });

  it('el encendido solo ocurre con movimiento completo y se retira solo', async () => {
    const subtle = makeCtx('subtle');
    const offSubtle = mount(subtle.ctx);
    expect(document.querySelector('.fx-crt-warm')).toBeNull();
    offSubtle();

    const full = makeCtx('full');
    const offFull = mount(full.ctx);
    expect(document.querySelector('.fx-crt-warm')).not.toBeNull();
    await new Promise((r) => setTimeout(r, WARM_MS + 200));
    expect(document.querySelector('.fx-crt-warm')).toBeNull();
    offFull();
  });

  it('darse de baja libera la suscripción y el encendido pendiente', () => {
    const { ctx, subs } = makeCtx('full');
    const unmount = mount(ctx);
    expect(subs.size).toBe(2);
    unmount();
    expect(subs.size).toBe(0);
    expect(document.querySelector('.fx-crt-warm')).toBeNull();
  });
});
