// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EffectContext } from '../../lib/theme/types.ts';
import { powerOnPlan, startChoreo } from './choreo.ts';
import { MOTION } from './motion.config.ts';

function makeCtx(motion: 'full' | 'subtle' | 'none') {
  const ctx: EffectContext = { root: document.documentElement, motion: () => motion, active: () => true, subscribe: () => () => undefined };
  return ctx;
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('coreografía de la TUI', () => {
  it('las regiones entran en orden de retardo con sus pasos', () => {
    const plan = powerOnPlan();
    expect(plan.map((p) => p.name)).toEqual(['rail', 'tree', 'center', 'side', 'status']);
    expect(plan.map((p) => p.delay)).toEqual([...plan.map((p) => p.delay)].sort((a, b) => a - b));
    expect(plan[0]).toEqual({ name: 'rail', delay: MOTION.powerOn.rail[0], each: MOTION.powerOn.rail[1], ms: MOTION.powerOn.rail[2] });
  });

  it('no repinta nada ni pide el barrido con movimiento «ninguno» (ni en e2e)', async () => {
    document.body.innerHTML = '<div data-region="center"><div data-role="head"></div></div>';
    const wipe = vi.fn();
    const choreo = startChoreo(makeCtx('none'), { wipe });
    await new Promise((r) => setTimeout(r, 30));
    expect(wipe).not.toHaveBeenCalled();
    choreo.hit();
    choreo.refresh();
    choreo.stop();
  });

  it('con movimiento completo pide el repintado de la ventana al encender y el del centro al cambiar de vista', async () => {
    vi.spyOn(navigator, 'webdriver', 'get').mockReturnValue(false);
    document.body.innerHTML = '<div data-region="center" data-view="chat"><div data-role="head"></div></div>';
    const wipe = vi.fn();
    const choreo = startChoreo(makeCtx('full'), { wipe });
    await vi.waitFor(() => expect(wipe).toHaveBeenCalledWith('screen', MOTION.powerOn.wipe));
    document.querySelector('[data-region="center"]')?.setAttribute('data-view', 'plan');
    await vi.waitFor(() => expect(wipe).toHaveBeenCalledWith('center', MOTION.view.wipe));
    choreo.stop();
  });

  it('un diálogo que se abre dos veces seguidas no queda invisible al terminar la entrada', async () => {
    vi.spyOn(navigator, 'webdriver', 'get').mockReturnValue(false);
    const choreo = startChoreo(makeCtx('full'), { wipe: vi.fn() });
    await new Promise((r) => setTimeout(r, 200));
    const dialog = document.createElement('dialog');
    dialog.setAttribute('data-dialog', '');
    document.body.append(dialog);
    await new Promise((r) => setTimeout(r, 20));
    dialog.setAttribute('open', '');
    await new Promise((r) => setTimeout(r, 5));
    dialog.removeAttribute('open');
    await new Promise((r) => setTimeout(r, 5));
    dialog.setAttribute('open', '');
    await new Promise((r) => setTimeout(r, 3000));
    expect(dialog.getAttribute('style')).toBeNull();
    choreo.stop();
  }, 10000);

  it('detenerla antes de que cargue anime no deja observadores ni animaciones', async () => {
    const choreo = startChoreo(makeCtx('full'), { wipe: vi.fn() });
    choreo.stop();
    await new Promise((r) => setTimeout(r, 30));
    document.body.innerHTML = '<dialog data-dialog open></dialog>';
    expect(document.querySelector('dialog')?.getAttribute('style')).toBeNull();
  });
});
