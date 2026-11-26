// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { firstMatch } from './choreo.ts';
import { mount } from './effects.ts';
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

describe('firstMatch', () => {
  it('devuelve el propio nodo si casa y, si no, un descendiente', () => {
    const own = document.createElement('section');
    own.setAttribute('data-role', 'perm');
    expect(firstMatch(own, '[data-role="perm"]')).toBe(own);
    const wrap = document.createElement('div');
    wrap.innerHTML = '<p><section data-role="plan"></section></p>';
    expect(firstMatch(wrap, '[data-role="perm"], [data-role="plan"]')).toBe(wrap.querySelector('section'));
  });

  it('ignora lo que no es un elemento o no contiene coincidencias', () => {
    expect(firstMatch(document.createTextNode('x'), 'div')).toBeNull();
    expect(firstMatch(document.createElement('div'), '.err')).toBeNull();
  });
});

describe('motion.config', () => {
  it('el reposo torcido del error coincide con el que fija el CSS', () => {
    expect(MOTION.detach).toMatchObject({ x: 8, y: 5, rot: -1.2 });
  });

  it('los tiempos son positivos y el tope de elementos animados es finito', () => {
    for (const ms of [MOTION.zoom.ms, MOTION.cut.ms, MOTION.tab.ms, MOTION.permit.ms, MOTION.detach.ms, MOTION.view.ms]) expect(ms).toBeGreaterThan(0);
    expect(MOTION.maxTargets).toBeGreaterThan(0);
    expect(MOTION.zoom.from).toBeLessThan(1);
  });
});

describe('efectos de Pestaña', () => {
  it('no añade capas ni deja elementos en el cuerpo, ni al montar ni al desmontar', () => {
    const { ctx } = makeCtx('full');
    const unmount = mount(ctx);
    expect(document.body.children).toHaveLength(0);
    unmount();
    expect(document.body.children).toHaveLength(0);
  });

  it('darse de baja libera la suscripción', () => {
    const { ctx, subs } = makeCtx('full');
    const unmount = mount(ctx);
    expect(subs.size).toBe(1);
    unmount();
    expect(subs.size).toBe(0);
  });

  it('con movimiento reducido o sin foco no falla al reaccionar a los cambios del motor', () => {
    const { ctx, state, subs } = makeCtx('none', false);
    const unmount = mount(ctx);
    state.motion = 'full';
    for (const cb of subs) cb();
    expect(() => unmount()).not.toThrow();
  });
});
