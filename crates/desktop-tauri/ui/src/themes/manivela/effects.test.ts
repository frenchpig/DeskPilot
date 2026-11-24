// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { angleDelta, CRANK_CLASS, mountCrank, teethOf } from './crank.ts';
import { mount } from './effects.ts';
import { MOTION } from './motion.config.ts';
import { DITHER_LEVELS, ICONS, ditherOf, installMasks, maskOf } from './px.ts';
import { bayer8, parseHex, shade, WALLPAPER_CLASS } from './wallpaper.ts';

/** Contexto de pruebas con movimiento y foco editables. */
function makeCtx(motion: MotionLevel, active = true): EffectContext {
  return {
    root: document.documentElement,
    motion: () => motion,
    active: () => active,
    subscribe: () => () => undefined,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
  delete document.documentElement.dataset.mnWall;
});

describe('píxeles 1-bit', () => {
  it('una máscara dibuja una celda por cada # con el tamaño de la rejilla', () => {
    const mask = decodeURIComponent(maskOf(['#.', '.#'], 2));
    expect(mask).toContain("width='4' height='4'");
    expect(mask).toContain('M0 0h2v2h-2z');
    expect(mask).toContain('M2 2h2v2h-2z');
  });

  it('el tramado enciende tantas celdas como su densidad', () => {
    const lit = (n: number): number => (decodeURIComponent(ditherOf(n)).match(/M\d+ \d+h/g) ?? []).length;
    expect(lit(0)).toBe(0);
    expect(lit(8)).toBeGreaterThan(lit(4));
    expect(lit(16)).toBeGreaterThan(0);
  });

  it('publica todos los glifos y tramados y los quita al limpiar', () => {
    const root = document.documentElement;
    const clean = installMasks(root);
    for (const name of Object.keys(ICONS)) expect(root.style.getPropertyValue(`--ic-${name}`)).toContain('data:image/svg+xml');
    for (const n of DITHER_LEVELS) expect(root.style.getPropertyValue(`--bayer-${n}`)).not.toBe('');
    clean();
    expect(root.style.getPropertyValue('--ic-chat')).toBe('');
  });
});

describe('papel tramado', () => {
  it('el umbral de Bayer cubre 64 celdas distintas dentro de (0, 1)', () => {
    const seen = new Set<number>();
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) seen.add(bayer8(x, y));
    expect(seen.size).toBe(64);
    for (const v of seen) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('lee colores hex cortos y largos y cae al respaldo si no son válidos', () => {
    expect(parseHex('#f0e4ab', '#000000')).toEqual([240, 228, 171]);
    expect(parseHex('#fff', '#000000')).toEqual([255, 255, 255]);
    expect(parseHex('var(--x)', '#15140e')).toEqual([21, 20, 14]);
  });

  it('el degradado es más claro arriba que abajo', () => {
    expect(shade(1, 0.05, 3)).toBeGreaterThan(shade(1, 0.95, 3));
  });

  it('monta un lienzo detrás de la interfaz y lo quita al apagar', () => {
    const clean = mount(makeCtx('none'));
    expect(document.querySelector(`.${WALLPAPER_CLASS}`)).not.toBeNull();
    expect(document.documentElement.dataset.mnWall).toBe('on');
    clean();
    expect(document.querySelector(`.${WALLPAPER_CLASS}`)).toBeNull();
    expect(document.documentElement.dataset.mnWall).toBeUndefined();
  });
});

describe('manivela del riel', () => {
  it('la diferencia angular toma el camino corto', () => {
    expect(angleDelta(0, Math.PI / 2)).toBeCloseTo(90);
    expect(angleDelta(Math.PI * 0.9, -Math.PI * 0.9)).toBeCloseTo(36);
  });

  it('reparte el recorrido en dientes enteros y deja el resto', () => {
    const step = 360 / MOTION.crank.ticks;
    expect(teethOf(step * 2 + 4)).toEqual({ teeth: 2, rest: 4 });
    expect(teethOf(-step - 1).teeth).toBe(-1);
    expect(teethOf(step - 1).teeth).toBe(0);
  });

  it('se coloca al pie del riel, gira con el teclado y se quita al limpiar', () => {
    const foot = document.createElement('div');
    foot.className = 'rail__foot';
    document.body.append(foot);
    const clean = mountCrank(makeCtx('none'));
    const crank = foot.querySelector<HTMLButtonElement>(`.${CRANK_CLASS}`);
    expect(crank).not.toBeNull();
    crank?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(crank?.querySelector<HTMLElement>(`.${CRANK_CLASS}__arm`)?.style.transform).toBe(`rotate(${360 / MOTION.crank.ticks}deg)`);
    clean();
    expect(foot.querySelector(`.${CRANK_CLASS}`)).toBeNull();
  });

  it('atascada por el error, no gira y avisa en su etiqueta', () => {
    const foot = document.createElement('div');
    foot.className = 'rail__foot';
    document.body.append(foot);
    document.documentElement.dataset.st = 'error';
    const clean = mountCrank(makeCtx('none'));
    const crank = foot.querySelector<HTMLButtonElement>(`.${CRANK_CLASS}`);
    expect(crank?.classList.contains('is-jam')).toBe(true);
    expect(crank?.getAttribute('aria-label')).toContain('atascada');
    crank?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(crank?.querySelector<HTMLElement>(`.${CRANK_CLASS}__arm`)?.style.transform).toBe('');
    clean();
    delete document.documentElement.dataset.st;
  });
});
