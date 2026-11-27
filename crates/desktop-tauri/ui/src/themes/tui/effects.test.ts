// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { appearanceText, clockText, mountDeskbar, sparkRange, sparkSeed, sparkStep, sparkText, stateText } from './deskbar.ts';
import { alertWanted, enteredError, hitFrames, mount } from './effects.ts';
import { MOTION } from './motion.config.ts';

function makeCtx(motion: MotionLevel, active = true) {
  const subs = new Set<() => void>();
  const ctx: EffectContext = {
    root: document.documentElement,
    motion: () => motion,
    active: () => active,
    subscribe: (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
  };
  return { ctx, subs };
}

afterEach(() => {
  document.body.innerHTML = '';
  delete document.documentElement.dataset.skin;
  delete document.documentElement.dataset.st;
});

describe('marco y golpe de la TUI', () => {
  it('el golpe solo salta al entrar en error, no mientras dura', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'trabajando')).toBe(false);
  });

  it('la alerta de celdas dura lo que dura el fallo', () => {
    expect(alertWanted('error')).toBe(true);
    expect(alertWanted('desconectado')).toBe(true);
    expect(alertWanted('trabajando')).toBe(false);
    expect(alertWanted(null)).toBe(false);
  });

  it('los cuadros del golpe solo mueven `transform` y terminan en reposo', () => {
    const frames = hitFrames();
    expect(frames[0]).toEqual({ offset: 0, transform: 'none' });
    expect(frames).toHaveLength(MOTION.hit.shake.length + 1);
    expect(frames.every((f) => Object.keys(f).every((k) => k === 'offset' || k === 'transform'))).toBe(true);
    expect(frames.at(-1)).toMatchObject({ offset: 1, transform: 'translate(0px, 0px)' });
  });

  it('monta el marco fijo con movimiento completo y lo retira; sin movimiento no hay velo', () => {
    const full = makeCtx('full');
    const off = mount(full.ctx);
    expect(document.querySelector('.fx-tui-frame')?.getAttribute('aria-hidden')).toBe('true');
    expect(document.querySelector('.fx-tui-boot')).not.toBeNull();
    off();
    expect(document.querySelector('[class^="fx-"]')).toBeNull();

    const none = makeCtx('none');
    const offNone = mount(none.ctx);
    expect(document.querySelector('.fx-tui-frame')).not.toBeNull();
    expect(document.querySelector('.fx-tui-boot')).toBeNull();
    offNone();
  });
});

describe('barra de estado de la TUI', () => {
  it('la hora lleva segundos solo con movimiento completo', () => {
    const at = new Date(2026, 10, 24, 15, 56, 5);
    expect(clockText(at, 'full')).toMatch(/:05/);
    expect(clockText(at, 'none')).not.toMatch(/:05/);
  });

  it('el rótulo nombra la piel y el chevron traduce cada estado', () => {
    expect(appearanceText('tui', 'subtle')).toBe('Apariencia: tui · Movimiento sutil');
    expect(stateText('trabajando')).toBe('TRABAJANDO');
    expect(stateText('desconectado')).toBe('SIN SERVICIO');
    expect(stateText(undefined)).toBe('LISTO');
    expect(stateText('otro')).toBe('OTRO');
  });

  it('añade chevron, reloj y rótulo ocultos a la accesibilidad y los retira', () => {
    document.documentElement.dataset.skin = 'tui';
    document.documentElement.dataset.st = 'permiso';
    document.body.innerHTML = '<footer data-region="status"><span>x</span><button class="sbar__world"></button></footer>';
    const { ctx, subs } = makeCtx('full');
    const off = mountDeskbar(ctx);
    const bar = document.querySelector('[data-region="status"]')!;
    expect([...bar.children].map((c) => c.className)).toEqual(['sbar__mode', '', 'sbar__item sbar__spark', 'sbar__item sbar__clock', 'sbar__item sbar__look', 'sbar__world']);
    expect(bar.querySelector('.sbar__mode')?.textContent).toBe('PERMISO');
    expect(bar.querySelector('.sbar__mode')?.getAttribute('aria-hidden')).toBe('true');
    expect(subs.size).toBe(1);
    off();
    expect(bar.querySelector('.sbar__mode, .sbar__spark, .sbar__clock, .sbar__look')).toBeNull();
    expect(subs.size).toBe(0);
  });

  it('el sparkline avanza con movimiento y queda quieto sin él', () => {
    vi.useFakeTimers();
    document.documentElement.dataset.st = 'trabajando';
    document.body.innerHTML = '<footer data-region="status"></footer>';
    const live = mountDeskbar(makeCtx('full').ctx);
    const spark = document.querySelector('.sbar__spark')!;
    const first = spark.textContent;
    expect(first).toHaveLength(MOTION.spark.size);
    vi.advanceTimersByTime(MOTION.spark.fullMs * 6);
    expect(spark.textContent).toHaveLength(MOTION.spark.size);
    expect(spark.textContent).not.toBe(first);
    live();

    document.body.innerHTML = '<footer data-region="status"></footer>';
    const still = mountDeskbar(makeCtx('none').ctx);
    const quiet = document.querySelector('.sbar__spark')!.textContent;
    vi.advanceTimersByTime(MOTION.spark.fullMs * 6);
    expect(document.querySelector('.sbar__spark')!.textContent).toBe(quiet);
    still();
    vi.useRealTimers();
  });

  it('las muestras respetan el rango del estado y se pintan como barras', () => {
    expect(sparkRange('trabajando')).toEqual(MOTION.spark.busy);
    expect(sparkRange('vacio')).toEqual(MOTION.spark.quiet);
    const busy = sparkSeed('trabajando');
    expect(busy.every((v) => v >= MOTION.spark.busy[0] && v <= MOTION.spark.busy[1])).toBe(true);
    expect(sparkSeed('trabajando')).toEqual(busy);
    const next = sparkStep(busy, 'vacio', () => 0.5);
    expect(next).toHaveLength(busy.length);
    expect(next.slice(0, -1)).toEqual(busy.slice(1));
    expect(next.at(-1)).toBeCloseTo(0.06);
    expect(sparkText([0, 0.5, 1, 2, -1])).toBe('▁▅██▁');
  });

  it('espera a que la barra exista antes de colgarse', async () => {
    const { ctx } = makeCtx('none');
    const off = mountDeskbar(ctx);
    document.body.innerHTML = '<footer data-region="status"></footer>';
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('.sbar__mode')).not.toBeNull();
    off();
  });
});
