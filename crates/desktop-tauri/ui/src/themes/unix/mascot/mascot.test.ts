// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOTION } from '../motion.config.ts';
import { FIGURES, VIEW, figureMarkup } from './art.ts';
import { between, gazeFor, gazeVector, startLife } from './life.ts';

const M = MOTION.mascot;

/** Clases que `mascot.css` necesita en cada figura para poder mostrar cualquier estado. */
const REQUIRED = ['m-hop', 'm-pose', 'm-body', 'm-shadow', 'eye-n', 'eye-x', 'lid-m', 'lid-b', 'gz', 'brow', 'mouths', 'mo-happy', 'mo-yawn', 'o-run', 'o-wait', 'o-idle', 'o-err', 'led', 'pk', 'z', 'sm'];

/** Monta una figura en el DOM de pruebas con el estado dado. */
function mount(figure: (typeof FIGURES)[number], state = 'running', id = 'u0'): SVGSVGElement {
  document.body.innerHTML = `<svg viewBox="0 0 ${VIEW} ${VIEW}" class="uxr" data-state="${state}">${figureMarkup(figure, id)}</svg>`;
  return document.querySelector('svg') as SVGSVGElement;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('figureMarkup', () => {
  it.each(FIGURES)('%s trae las partes que usa mascot.css', (figure) => {
    const svg = mount(figure);
    for (const cls of REQUIRED) expect(svg.querySelector(`.${cls}`), `${figure}:${cls}`).not.toBeNull();
  });

  it.each(FIGURES)('%s usa degradados y recortes con el prefijo de su instancia', (figure) => {
    const svg = mount(figure, 'idle', 'uxr7');
    const ids = [...svg.querySelectorAll('[id]')].map((el) => el.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith('uxr7'))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    const refs = [...svg.innerHTML.matchAll(/url\(#([\w-]+)\)/g)].map((m) => m[1]);
    for (const ref of refs) expect(ids, `${figure}:${ref}`).toContain(ref);
  });

  it('dos instancias de la misma figura no comparten ids', () => {
    const a: string[] = figureMarkup('cubo', 'uxr1').match(/id="([^"]+)"/g) ?? [];
    const b: string[] = figureMarkup('cubo', 'uxr2').match(/id="([^"]+)"/g) ?? [];
    expect(a.filter((id) => b.includes(id))).toEqual([]);
  });

  it.each(FIGURES)('%s no lleva scripts ni manejadores', (figure) => {
    const html = figureMarkup(figure, 'u0');
    expect(html).not.toMatch(/<script|\son\w+=/i);
  });
});

describe('gazeVector y gazeFor', () => {
  const box = { left: 0, top: 0, width: 100, height: 100 };

  it('normaliza hacia el puntero y recorta a [-1, 1]', () => {
    expect(gazeVector(box, 50 + M.reach / 2, 50, M.reach)).toEqual({ x: 0.5, y: 0 });
    expect(gazeVector(box, 5000, -5000, M.reach)).toEqual({ x: 1, y: -1 });
  });

  it('sin puntero mira al frente', () => {
    expect(gazeVector(box, null, null, M.reach)).toEqual({ x: 0, y: 0 });
  });

  it('cada estado decide cuánto escucha al puntero', () => {
    expect(gazeFor('idle', 0.5, -0.5, null)).toEqual([0.5, -0.5]);
    expect(gazeFor('running', 0, 0, null)).toEqual([0.45, 0.55]);
    expect(gazeFor('error', 1, 1, null)).toEqual([0, 0]);
    expect(gazeFor('killed', 1, 1, null)).toEqual([0, 0]);
    expect(gazeFor('error', 1, 1, [0.9, 0])).toEqual([0.9, 0]);
  });
});

describe('between', () => {
  it('queda dentro del rango', () => {
    expect(between(10, 20, () => 0)).toBe(10);
    expect(between(10, 20, () => 0.999)).toBeLessThan(20);
  });
});

describe('startLife', () => {
  /** Instante del primer parpadeo con `Math.random` fijado a 0.9 (no hay doble parpadeo). */
  const FIRST_BLINK = between(M.blink.min, M.blink.max, () => 0.9);

  it('parpadea con movimiento y limpia todo al detenerse', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const svg = mount('cubo');
    const life = startLife(svg, () => true);
    vi.advanceTimersByTime(FIRST_BLINK);
    expect(svg.hasAttribute('data-blink')).toBe(true);
    vi.advanceTimersByTime(M.blink.ms);
    expect(svg.hasAttribute('data-blink')).toBe(false);
    life.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('no parpadea sin movimiento ni en error o detenida', () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const quiet = mount('torre');
    const a = startLife(quiet, () => false);
    vi.advanceTimersByTime(FIRST_BLINK + 1);
    expect(quiet.hasAttribute('data-blink')).toBe(false);
    a.stop();
    for (const state of ['error', 'killed']) {
      const broken = mount('demonio', state);
      const b = startLife(broken, () => true);
      vi.advanceTimersByTime(FIRST_BLINK + 1);
      expect(broken.hasAttribute('data-blink'), state).toBe(false);
      b.stop();
    }
  });

  it('reacciona al clic solo con movimiento y se apaga sola', () => {
    vi.useFakeTimers();
    const svg = mount('cubo');
    let running = false;
    const life = startLife(svg, () => running);
    svg.dispatchEvent(new Event('click'));
    expect(svg.hasAttribute('data-poke')).toBe(false);
    running = true;
    svg.dispatchEvent(new Event('click'));
    expect(svg.getAttribute('data-poke')).toBe('click');
    vi.advanceTimersByTime(M.click.ms + 1);
    expect(svg.hasAttribute('data-poke')).toBe(false);
    life.stop();
  });

  it('pasar el ratón levanta la figura y salir la baja', () => {
    vi.useFakeTimers();
    const svg = mount('torre');
    const life = startLife(svg, () => true);
    svg.dispatchEvent(new Event('pointerenter'));
    expect(svg.hasAttribute('data-hover')).toBe(true);
    svg.dispatchEvent(new Event('pointerleave'));
    expect(svg.hasAttribute('data-hover')).toBe(false);
    life.stop();
  });

  it('la mirada usa un solo fotograma pendiente por muchas lecturas del puntero', () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => callbacks.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => callbacks.splice(0));
    const a = mount('cubo', 'idle', 'ua');
    const life = startLife(a, () => true);
    const countAtStart = callbacks.length;
    expect(countAtStart).toBe(1);
    for (let i = 0; i < 6; i++) window.dispatchEvent(new PointerEvent('pointermove', { clientX: M.reach, clientY: 0 }));
    expect(callbacks.length).toBe(1);
    callbacks[0]!(0);
    const gz = a.querySelector<SVGElement>('.gz')!;
    expect(gz.style.transform).toMatch(/^translate\(/);
    expect(gz.style.transform).not.toContain('0.00px, 0.00px');
    life.stop();
    expect(gz.style.transform).toBe('');
  });

  it('tras detenerse ya no escucha al puntero', () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => callbacks.push(cb));
    vi.stubGlobal('cancelAnimationFrame', () => callbacks.splice(0));
    const svg = mount('demonio', 'idle');
    startLife(svg, () => true).stop();
    callbacks.length = 0;
    window.dispatchEvent(new PointerEvent('pointermove', { clientX: 10, clientY: 10 }));
    expect(callbacks.length).toBe(0);
  });
});
