// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { BUBBLE_FPS, IDLE_MS, MAX_BUBBLES, makeBubbles, mount, rng, shouldRun, stepsPerLeg } from './effects.ts';
import type { EffectContext } from '../../lib/theme/types.ts';

describe('burbujas de Aero', () => {
  it('nunca supera el presupuesto de 24 partículas', () => {
    expect(MAX_BUBBLES).toBe(24);
    expect(makeBubbles(500)).toHaveLength(24);
    expect(makeBubbles(5)).toHaveLength(5);
    expect(makeBubbles(0)).toEqual([]);
    expect(makeBubbles(-3)).toEqual([]);
  });

  it('es determinista y queda dentro de la pantalla', () => {
    expect(makeBubbles(24)).toEqual(makeBubbles(24));
    for (const b of makeBubbles(24)) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(100);
      expect(b.phase).toBeGreaterThanOrEqual(0);
      expect(b.phase).toBeLessThan(1);
      expect(b.alpha).toBeGreaterThan(0.4);
      expect(b.alpha).toBeLessThanOrEqual(0.9);
    }
  });

  it('las grandes suben más despacio que las pequeñas (paralaje)', () => {
    const sorted = [...makeBubbles(24)].sort((a, b) => a.size - b.size);
    expect(sorted.at(-1)!.duration).toBeGreaterThan(sorted[0].duration);
  });

  it('limita el movimiento a 30 cuadros por segundo con pasos por tramo', () => {
    expect(BUBBLE_FPS).toBe(30);
    expect(stepsPerLeg(40)).toBe(300);
    expect(stepsPerLeg(0)).toBe(1);
    for (const b of makeBubbles(24)) expect(stepsPerLeg(b.duration)).toBeGreaterThan(0);
  });

  it('rng produce valores en [0, 1)', () => {
    const r = rng(7);
    for (let i = 0; i < 200; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe('cuándo se mueven', () => {
  it('solo con movimiento completo, foco y actividad reciente', () => {
    expect(shouldRun('full', true, 0)).toBe(true);
    expect(shouldRun('full', true, IDLE_MS - 1)).toBe(true);
    expect(shouldRun('full', true, IDLE_MS)).toBe(false);
    expect(shouldRun('full', false, 0)).toBe(false);
    expect(shouldRun('subtle', true, 0)).toBe(false);
    expect(shouldRun('none', true, 0)).toBe(false);
  });
});

describe('montaje', () => {
  function context(motion: string, active = true) {
    const listeners = new Set<() => void>();
    const state = { motion, active };
    const ctx: EffectContext = {
      root: document.documentElement,
      motion: () => state.motion as never,
      active: () => state.active,
      subscribe: (cb) => (listeners.add(cb), () => listeners.delete(cb)),
    };
    return { ctx, state, notify: () => listeners.forEach((cb) => cb()) };
  }

  it('crea un único contenedor con 24 burbujas, sin canvas, y lo retira al desmontar', () => {
    const { ctx } = context('full');
    const dispose = mount(ctx);
    expect(document.querySelectorAll('.fx-aero-bubbles')).toHaveLength(1);
    expect(document.querySelectorAll('.fx-aero-bubbles > i')).toHaveLength(24);
    expect(document.querySelectorAll('canvas')).toHaveLength(0);
    dispose();
    expect(document.querySelector('.fx-aero-bubbles')).toBeNull();
  });

  it('se detiene tras 10 s sin interacción y se reanuda con una tecla', () => {
    vi.useFakeTimers();
    const { ctx } = context('full');
    const host = () => document.querySelector<HTMLElement>('.fx-aero-bubbles')!;
    const dispose = mount(ctx);
    expect(host().dataset.run).toBe('true');
    vi.advanceTimersByTime(IDLE_MS + 100);
    expect(host().dataset.run).toBe('false');
    window.dispatchEvent(new Event('keydown'));
    expect(host().dataset.run).toBe('true');
    dispose();
    vi.useRealTimers();
  });

  it('en subtle, sin foco o en none quedan quietas', () => {
    const { ctx, state, notify } = context('subtle');
    const dispose = mount(ctx);
    const host = document.querySelector<HTMLElement>('.fx-aero-bubbles')!;
    expect(host.dataset.run).toBe('false');
    state.motion = 'full';
    notify();
    expect(host.dataset.run).toBe('true');
    state.active = false;
    notify();
    expect(host.dataset.run).toBe('false');
    dispose();
  });
});
