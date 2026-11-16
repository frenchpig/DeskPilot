// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { transitionView } from './motion/engine.ts';
import { flip } from './motion/flip.ts';
import { PREFS_KEY, prefs } from './stores/prefs.svelte.ts';
import { observeVisible, visible } from './dom/visible.ts';
import { isNearBottom, prependedCount } from './virtual/anchor.ts';

/** Margen para que la carga perezosa de una piel termine con todos los workers de vitest en paralelo (1 s no basta en CI cargada). */
const SKIN_SWAP_TIMEOUT_MS = 10000;

describe('anchor', () => {
  const keys = (list: (string | number)[]) => (i: number) => list[i];

  it('prependedCount: cuántas filas se añadieron por arriba', () => {
    expect(prependedCount(undefined, 3, keys([1, 2, 3]))).toBe(0);
    expect(prependedCount(5, 0, keys([]))).toBe(0);
    expect(prependedCount(5, 3, keys([5, 6, 7]))).toBe(0);
    expect(prependedCount(5, 5, keys([1, 2, 3, 5, 6]))).toBe(3);
    expect(prependedCount(5, 3, keys([8, 9, 10]))).toBe(0);
    expect(prependedCount('streaming', 3, keys(['a', 'b', 'streaming']))).toBe(2);
  });

  it('isNearBottom usa la tolerancia', () => {
    expect(isNearBottom(1000, 600, 380, 48)).toBe(true);
    expect(isNearBottom(1000, 500, 380, 48)).toBe(false);
  });
});

describe('observeVisible', () => {
  class FakeObserver {
    static instances: FakeObserver[] = [];
    observed: Element[] = [];
    disconnected = false;
    constructor(readonly cb: IntersectionObserverCallback, readonly init?: IntersectionObserverInit) {
      FakeObserver.instances.push(this);
    }
    observe(el: Element) { this.observed.push(el); }
    disconnect() { this.disconnected = true; }
    fire(isIntersecting: boolean) { this.cb([{ isIntersecting } as IntersectionObserverEntry], this as never); }
  }
  afterEach(() => { FakeObserver.instances = []; });

  it('avisa una vez y deja de observar; no avisa si no es visible', () => {
    const node = document.createElement('div');
    const onvisible = vi.fn();
    const stop = observeVisible(node, { onvisible, rootMargin: '10px' }, FakeObserver as never);
    const o = FakeObserver.instances[0];
    expect(o.init?.rootMargin).toBe('10px');
    o.fire(false);
    expect(onvisible).not.toHaveBeenCalled();
    o.fire(true);
    expect(onvisible).toHaveBeenCalledTimes(1);
    expect(o.disconnected).toBe(true);
    stop();
  });

  it('con once=false sigue observando', () => {
    const onvisible = vi.fn();
    observeVisible(document.createElement('div'), { onvisible, once: false }, FakeObserver as never);
    const o = FakeObserver.instances[0];
    expect(o.init?.rootMargin).toBe('200px');
    o.fire(true);
    o.fire(true);
    expect(onvisible).toHaveBeenCalledTimes(2);
    expect(o.disconnected).toBe(false);
  });

  it('sin IntersectionObserver avisa de inmediato', () => {
    const onvisible = vi.fn();
    const stop = observeVisible(document.createElement('div'), { onvisible }, null);
    expect(onvisible).toHaveBeenCalledTimes(1);
    stop();
  });

  it('la acción de Svelte reengancha al actualizar y limpia al destruir', () => {
    const saved = globalThis.IntersectionObserver;
    globalThis.IntersectionObserver = FakeObserver as never;
    const node = document.createElement('div');
    const a = vi.fn();
    const b = vi.fn();
    const action = visible(node, { onvisible: a });
    action.update({ onvisible: b });
    expect(FakeObserver.instances).toHaveLength(2);
    expect(FakeObserver.instances[0].disconnected).toBe(true);
    FakeObserver.instances[1].fire(true);
    expect(b).toHaveBeenCalled();
    action.destroy();
    globalThis.IntersectionObserver = saved;
  });
});

describe('transitionView', () => {
  afterEach(() => {
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition;
  });

  it('con View Transitions las usa; sin ellas o sin movimiento aplica directo', async () => {
    const update = vi.fn();
    await transitionView('none', update);
    expect(update).toHaveBeenCalledTimes(1);
    await transitionView('full', update);
    expect(update).toHaveBeenCalledTimes(2);
    const start = vi.fn((cb: () => void) => { cb(); return { updateCallbackDone: Promise.resolve() }; });
    (document as unknown as { startViewTransition: unknown }).startViewTransition = start;
    await transitionView('subtle', update);
    expect(start).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledTimes(3);
    await transitionView('none', update);
    expect(start).toHaveBeenCalledTimes(1);
  });
});

describe('flip', () => {
  function list(positions: Record<string, [number, number]>) {
    const node = document.createElement('ul');
    const els = Object.keys(positions).map((key) => {
      const el = document.createElement('li');
      el.dataset.flip = key;
      const animate = vi.fn();
      (el as unknown as { animate: unknown }).animate = animate;
      el.getBoundingClientRect = () => ({ left: positions[key][0], top: positions[key][1] }) as DOMRect;
      node.append(el);
      return { el, animate };
    });
    return { node, els };
  }

  it('anima con transform solo los elementos que se movieron', () => {
    document.documentElement.style.setProperty('--dur-base-ms', '200');
    document.documentElement.style.setProperty('--ms', '1');
    document.documentElement.style.setProperty('--ease-move', 'ease-out');
    const { node, els } = list({ a: [0, 0], b: [100, 0], c: [200, 0] });
    const action = flip(node, 'v1');
    els[0].el.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
    els[1].el.getBoundingClientRect = () => ({ left: 0, top: 0 }) as DOMRect;
    els[2].el.getBoundingClientRect = () => ({ left: 100, top: 0 }) as DOMRect;
    action.update('v2');
    expect(els[0].animate).not.toHaveBeenCalled();
    expect(els[1].animate).toHaveBeenCalledWith([{ transform: 'translate(100px, 0px)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
    expect(els[2].animate).toHaveBeenCalled();
  });

  it('sin movimiento (duración 0) o con elementos nuevos no anima', () => {
    document.documentElement.style.setProperty('--ms', '0');
    const { node, els } = list({ a: [0, 0] });
    const action = flip(node, 1);
    els[0].el.getBoundingClientRect = () => ({ left: 50, top: 0 }) as DOMRect;
    action.update(2);
    expect(els[0].animate).not.toHaveBeenCalled();

    document.documentElement.style.setProperty('--dur-base-ms', '300');
    document.documentElement.style.setProperty('--ms', '1');
    document.documentElement.style.removeProperty('--ease-move');
    const fresh = list({ a: [0, 0] });
    const act2 = flip(fresh.node, 1);
    const added = document.createElement('li');
    added.dataset.flip = 'nuevo';
    const animate = vi.fn();
    (added as unknown as { animate: unknown }).animate = animate;
    added.getBoundingClientRect = () => ({ left: 5, top: 5 }) as DOMRect;
    fresh.node.append(added);
    fresh.els[0].el.getBoundingClientRect = () => ({ left: 0, top: 30 }) as DOMRect;
    act2.update(2);
    expect(animate).not.toHaveBeenCalled();
    expect(fresh.els[0].animate).toHaveBeenCalledWith(expect.any(Array), { duration: 300, easing: 'ease-out' });
    document.documentElement.style.setProperty('--dur-base-ms', 'raro');
    act2.update(3);
  });
});

describe('prefs', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('lee la URL sin persistir, aplica atributos y monta/desmonta los efectos de la piel', async () => {
    const stop = prefs.init('?skin=crt&motion=subtle');
    expect(document.documentElement.dataset.skin).toBe('crt');
    expect(document.documentElement.dataset.motion).toBe('subtle');
    await vi.waitFor(() => expect(document.querySelector('.fx-crt-scan')).not.toBeNull(), { timeout: SKIN_SWAP_TIMEOUT_MS });
    expect(document.querySelector('.fx-crt-flicker')?.getAttribute('data-on')).toBe('false');
    prefs.setMotion('none');
    expect(localStorage.getItem(PREFS_KEY)).toBeNull();
    prefs.setSkin('tui');
    await vi.waitFor(() => expect(document.querySelector('.fx-crt-scan')).toBeNull(), { timeout: SKIN_SWAP_TIMEOUT_MS });
    expect(document.documentElement.style.colorScheme).toBe('dark');
    stop();
  }, 20000);

  it('sin parámetros lee y guarda en localStorage; tolera datos corruptos', () => {
    localStorage.setItem(PREFS_KEY, '{no es json');
    const stop = prefs.init('');
    expect(prefs.skin).toBe('crt');
    prefs.setSkin('tui');
    prefs.setMotion('subtle');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string)).toEqual({ skin: 'tui', motion: 'subtle', scheme: 'dark', interfaceMode: 'classic', worldLayout: 'full', sound: true });
    prefs.setWorldLayout('freecam');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string).worldLayout).toBe('freecam');
    stop();
    localStorage.setItem(PREFS_KEY, JSON.stringify({ skin: 'glass', motion: 'none', scheme: 'light' }));
    const stop2 = prefs.init('');
    expect(prefs.skin).toBe('glass');
    expect(prefs.motion).toBe('none');
    stop2();
  });

  it('persiste el esquema de color de la piel y migra prefs antiguas sin él', () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ skin: 'aero', motion: 'none' }));
    const stop = prefs.init('');
    expect(prefs.skin).toBe('aero');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string)).toEqual({ skin: 'aero', motion: 'none', scheme: 'light', interfaceMode: 'classic', worldLayout: 'full', sound: true });
    prefs.setSkin('crt');
    expect(JSON.parse(localStorage.getItem(PREFS_KEY) as string).scheme).toBe('dark');
    stop();
  });

  it('reaccionar al foco y a reduced-motion', () => {
    const stop = prefs.init('?skin=tui&motion=full');
    prefs.sync();
    expect(document.documentElement.dataset.focus).toMatch(/true|false/);
    window.dispatchEvent(new Event('blur'));
    expect(prefs.active).toBe(document.hasFocus() && !document.hidden);
    expect(prefs.effective).toBe('full');
    stop();
  });

  it('el mundo entrega el renderer a la interfaz y restaura los efectos al volver', async () => {
    const stop = prefs.init('?skin=crt&interface=world');
    expect(prefs.interfaceMode).toBe('world');
    expect(document.querySelector('.fx-crt-scan')).toBeNull();
    prefs.setInterfaceMode('classic');
    await vi.waitFor(() => expect(document.querySelector('.fx-crt-scan')).not.toBeNull(), { timeout: 10000 });
    prefs.setInterfaceMode('world');
    expect(document.querySelector('.fx-crt-scan')).toBeNull();
    expect(localStorage.getItem(PREFS_KEY)).toBeNull();
    stop();
  }, 20000);

  it('switchView aplica el cambio con el movimiento efectivo', async () => {
    const update = vi.fn();
    await prefs.switchView(update);
    expect(update).toHaveBeenCalled();
  });
});
