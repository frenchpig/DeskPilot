// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { appearanceText, clockText, mountDeskbar } from './deskbar.ts';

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
});

describe('barra de estado del CRT', () => {
  it('la hora lleva segundos solo con movimiento completo', () => {
    const at = new Date(2026, 10, 24, 15, 56, 5);
    expect(clockText(at, 'full')).toMatch(/:05/);
    expect(clockText(at, 'subtle')).not.toMatch(/:05/);
    expect(clockText(at, 'none')).not.toMatch(/:05/);
  });

  it('el rótulo nombra la piel y el movimiento', () => {
    expect(appearanceText('crt', 'full')).toBe('Apariencia: crt · Movimiento completo');
    expect(appearanceText('crt', 'none')).toBe('Apariencia: crt · Sin movimiento');
  });

  it('añade reloj y rótulo ocultos a la accesibilidad, antes del botón de Modo Mundo, y los retira', () => {
    document.documentElement.dataset.skin = 'crt';
    document.body.innerHTML = '<footer data-region="status"><span>x</span><button class="sbar__world"></button></footer>';
    const { ctx, subs } = makeCtx('full');
    const off = mountDeskbar(ctx);
    const bar = document.querySelector('[data-region="status"]')!;
    const kids = [...bar.children].map((c) => c.className);
    expect(kids).toEqual(['', 'sbar__item sbar__clock', 'sbar__item sbar__look', 'sbar__world']);
    expect(bar.querySelector('.sbar__look')?.textContent).toBe('Apariencia: crt · Movimiento completo');
    expect(bar.querySelector('.sbar__clock')?.getAttribute('aria-hidden')).toBe('true');
    expect(subs.size).toBe(1);
    off();
    expect(bar.querySelector('.sbar__clock')).toBeNull();
    expect(bar.querySelector('.sbar__look')).toBeNull();
    expect(subs.size).toBe(0);
  });

  it('si la barra aún no existe, espera a que se pinte y no deja observadores al retirarse', async () => {
    const { ctx } = makeCtx('none');
    const off = mountDeskbar(ctx);
    expect(document.querySelector('.sbar__clock')).toBeNull();
    document.body.innerHTML = '<footer data-region="status"></footer>';
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('.sbar__clock')).not.toBeNull();
    off();
    expect(document.querySelector('.sbar__clock')).toBeNull();
  });
});
