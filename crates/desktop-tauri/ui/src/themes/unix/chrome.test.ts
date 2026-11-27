// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MotionLevel } from '../../lib/motion/engine.ts';
import type { EffectContext } from '../../lib/theme/types.ts';
import { BOOT_CLASS, BOOT_LINES, shouldBoot, startBoot } from './boot.ts';
import { CHEST_CLASS, CHEST_ITEMS, clockText, ledOf, mountChest, pressTarget } from './chest.ts';
import { FOCUS_ATTR, mountChrome, windowOf } from './chrome.ts';
import { CORE_CLASS, coreFrames, enteredError, mountCore } from './core.ts';
import { appearanceText, mountDeskbar, nextSpark, stateText } from './deskbar.ts';
import { MOTION } from './motion.config.ts';

function makeCtx(motion: MotionLevel = 'full', active = true) {
  const ctx: EffectContext = {
    root: document.documentElement,
    motion: () => motion,
    active: () => active,
    subscribe: () => () => undefined,
  };
  return ctx;
}

afterEach(() => {
  document.body.innerHTML = '';
  for (const name of ['data-skin', 'data-st', FOCUS_ATTR]) document.documentElement.removeAttribute(name);
  vi.useRealTimers();
});

describe('motion.config', () => {
  it('no declara una clave transition (la capa de efectos no la lee)', () => {
    expect(Object.keys(MOTION)).not.toContain('transition');
  });
});

describe('chest', () => {
  it('la hora lleva segundos solo con movimiento completo', () => {
    const at = new Date(2026, 10, 24, 9, 5, 7);
    expect(clockText(at, 'full')).toMatch(/:07/);
    expect(clockText(at, 'subtle')).not.toMatch(/:07/);
  });

  it('el LED sigue al estado de la sesión', () => {
    expect(ledOf('trabajando')).toBe('run');
    expect(ledOf('permiso')).toBe('warn');
    expect(ledOf('error')).toBe('err');
    expect(ledOf(undefined)).toBe('ok');
  });

  it('cada renglón del menú apunta a un selector no vacío', () => {
    const targets = CHEST_ITEMS.flatMap((i) => (i === 'sep' ? [] : [i.target]));
    expect(targets.length).toBeGreaterThan(5);
    for (const target of targets) expect(target.length).toBeGreaterThan(0);
  });

  it('pressTarget pulsa el control y rechaza el ausente o deshabilitado', () => {
    document.body.innerHTML = '<button id="a">a</button><button id="b" disabled>b</button>';
    const click = vi.fn();
    document.getElementById('a')!.addEventListener('click', click);
    expect(pressTarget('#a')).toBe(true);
    expect(click).toHaveBeenCalledOnce();
    expect(pressTarget('#b')).toBe(false);
    expect(pressTarget('#nada')).toBe(false);
  });

  it('abre el menú, pulsa el control real y se cierra con Escape', () => {
    document.body.innerHTML = '<button class="rail__btn" data-nav="usage">u</button>';
    const press = vi.fn();
    document.querySelector('.rail__btn')!.addEventListener('click', press);
    const stop = mountChest(makeCtx());
    const bar = document.querySelector(`.${CHEST_CLASS}`)!;
    const main = bar.querySelector<HTMLButtonElement>('.fx-ux-chest__main')!;
    const menu = bar.querySelector<HTMLElement>('.fx-ux-chest__menu')!;
    expect(menu.hidden).toBe(true);
    main.click();
    expect(menu.hidden).toBe(false);
    expect(main.getAttribute('aria-expanded')).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(menu.hidden).toBe(true);
    main.click();
    bar.querySelector<HTMLElement>('[data-target=\'.rail__btn[data-nav="usage"]\']')!.click();
    expect(press).toHaveBeenCalledOnce();
    expect(menu.hidden).toBe(true);
    stop();
    expect(document.querySelector(`.${CHEST_CLASS}`)).toBeNull();
  });
});

describe('deskbar', () => {
  it('rotula la apariencia y el estado', () => {
    expect(appearanceText('unix', 'full')).toBe('apariencia: unix · Movimiento completo');
    expect(stateText('trabajando')).toBe('TRABAJANDO');
    expect(stateText('raro')).toBe('EN REPOSO');
    expect(stateText(undefined)).toBe('EN REPOSO');
  });

  it('el sparkline salta alto trabajando y apenas respira en reposo', () => {
    expect(nextSpark(true, 1)).toBe(1);
    expect(nextSpark(true, 0)).toBeGreaterThanOrEqual(0.25);
    expect(nextSpark(false, 1)).toBeLessThanOrEqual(MOTION.spark.idle);
    expect(nextSpark(false, 0)).toBe(MOTION.spark.floor);
  });

  it('añade los tres elementos a la barra y los retira', () => {
    document.body.innerHTML = '<footer data-region="status"><span class="sbar__grow"></span><button class="sbar__world"></button></footer>';
    document.documentElement.dataset.skin = 'unix';
    document.documentElement.dataset.st = 'error';
    const stop = mountDeskbar(makeCtx('subtle'));
    expect(document.querySelector('.sbar__st')?.textContent).toBe('ERROR');
    expect(document.querySelectorAll('.sbar__spark i')).toHaveLength(MOTION.spark.bars);
    expect(document.querySelector('.sbar__look')?.textContent).toContain('Movimiento sutil');
    stop();
    expect(document.querySelector('.sbar__st')).toBeNull();
  });

  it('espera a que aparezca la barra si aún no está pintada', async () => {
    const stop = mountDeskbar(makeCtx('none'));
    expect(document.querySelector('.sbar__st')).toBeNull();
    document.body.innerHTML = '<footer data-region="status"><span class="sbar__grow"></span></footer>';
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelector('[data-region="status"] .sbar__st')).not.toBeNull();
    stop();
  });
});

describe('core', () => {
  it('solo salta al entrar en error', () => {
    expect(enteredError('trabajando', 'error')).toBe(true);
    expect(enteredError(null, 'error')).toBe(true);
    expect(enteredError('error', 'error')).toBe(false);
    expect(enteredError('error', 'vacio')).toBe(false);
  });

  it('los cuadros del golpe solo mueven opacity y acaban en reposo', () => {
    const frames = coreFrames();
    expect(frames.at(-1)?.opacity).toBe(0);
    for (const frame of frames) expect(Object.keys(frame).filter((k) => k !== 'offset')).toEqual(['opacity']);
  });

  it('monta y retira su capa decorativa', () => {
    const stop = mountCore(makeCtx());
    const layer = document.querySelector(`.${CORE_CLASS}`);
    expect(layer?.getAttribute('aria-hidden')).toBe('true');
    stop();
    expect(document.querySelector(`.${CORE_CLASS}`)).toBeNull();
  });
});

describe('boot', () => {
  it('solo procede con movimiento completo, sin preferencia de reducción y sin automatización', () => {
    expect(shouldBoot('subtle', false, false)).toBe(false);
    expect(shouldBoot('full', true, false)).toBe(false);
    expect(shouldBoot('full', false, true)).toBe(false);
  });

  it('se enseña una sola vez por carga y se salta con una tecla', async () => {
    expect(shouldBoot('full', false, false)).toBe(true);
    const done = vi.fn();
    const boot = startBoot(done);
    expect(shouldBoot('full', false, false)).toBe(false);
    expect(document.querySelector(`.${BOOT_CLASS}`)).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
    expect(document.querySelector(`.${BOOT_CLASS}`)).toBeNull();
    boot.skip();
    expect(done).toHaveBeenCalledOnce();
    expect(BOOT_LINES.length).toBeGreaterThan(3);
  });

  it('stop retira el telón sin avisar', () => {
    const done = vi.fn();
    const boot = startBoot(done);
    boot.stop();
    expect(document.querySelector(`.${BOOT_CLASS}`)).toBeNull();
    expect(done).not.toHaveBeenCalled();
  });
});

describe('chrome', () => {
  it('windowOf reconoce solo las cuatro ventanas del escritorio', () => {
    document.body.innerHTML = '<nav data-region="rail"><b id="r"></b></nav><div data-region="status"><b id="s"></b></div>';
    expect(windowOf(document.getElementById('r'))).toBe('rail');
    expect(windowOf(document.getElementById('s'))).toBeNull();
    expect(windowOf(null)).toBeNull();
  });

  it('publica la ventana activa al tocar una región y limpia al apagar', () => {
    document.body.innerHTML = '<aside data-region="side"><button id="x"></button></aside>';
    const stop = mountChrome(makeCtx('none'));
    expect(document.documentElement.getAttribute(FOCUS_ATTR)).toBe('center');
    document.getElementById('x')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.documentElement.getAttribute(FOCUS_ATTR)).toBe('side');
    stop();
    expect(document.documentElement.hasAttribute(FOCUS_ATTR)).toBe(false);
    expect(document.querySelector(`.${CHEST_CLASS}`)).toBeNull();
    expect(document.querySelector(`.${CORE_CLASS}`)).toBeNull();
  });
});
