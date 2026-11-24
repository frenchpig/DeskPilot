// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOTION } from '../motion.config.ts';
import { gazeCell, nextBlink, startLife } from './life.ts';
import { FIGURES, VIEW, figureMarkup } from './sprites.ts';

/** Partes que `mascot.css` necesita en cada figura para poder mostrar cualquier ánimo. */
const REQUIRED = ['eyes', 'gaze', 'pupils', 'lid', 'eye-happy', 'eye-x', 'mouth-idle', 'mouth-err', 'mark-waiting', 'mark-ok', 'mark-error', 'crack', 'figure'];

/** Monta una figura en el DOM de pruebas. */
function mount(figure: (typeof FIGURES)[number], big = true): SVGSVGElement {
  document.body.innerHTML = `<svg viewBox="0 0 ${VIEW} ${VIEW}" data-state="running">${figureMarkup(figure, big)}</svg>`;
  return document.querySelector('svg') as SVGSVGElement;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('figureMarkup', () => {
  it.each(FIGURES)('%s trae las partes que usa mascot.css', (figure) => {
    const svg = mount(figure);
    for (const part of REQUIRED) expect(svg.querySelector(`[data-part="${part}"]`), `${figure}:${part}`).not.toBeNull();
  });

  it.each(['bicho', 'dialogo'] as const)('%s solo lleva el detalle en tamaño grande', (figure) => {
    expect(mount(figure, true).querySelector('[data-part="detail"]')).not.toBeNull();
    expect(mount(figure, false).querySelector('[data-part="detail"]')).toBeNull();
  });
});

describe('gazeCell', () => {
  const box = { left: 0, top: 0, width: 100, height: 100 };

  it('mira hacia el puntero cercano', () => {
    expect(gazeCell(box, 250, 50)).toEqual({ x: 1, y: 0 });
    expect(gazeCell(box, 50, -100)).toEqual({ x: 0, y: -1 });
  });

  it('no se mueve en la zona muerta ni fuera de alcance', () => {
    expect(gazeCell(box, 52, 50)).toEqual({ x: 0, y: 0 });
    expect(gazeCell(box, 50 + MOTION.mascot.gaze.reach + 1, 50)).toEqual({ x: 0, y: 0 });
  });
});

describe('nextBlink', () => {
  it('queda dentro del rango configurado', () => {
    const { min, max } = MOTION.mascot.blink;
    expect(nextBlink(() => 0)).toBe(min);
    expect(nextBlink(() => 0.999)).toBeLessThan(max);
  });
});

describe('startLife', () => {
  it('parpadea con movimiento y limpia al detenerse', () => {
    vi.useFakeTimers();
    const svg = mount('bicho');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const life = startLife(svg, () => true);
    vi.advanceTimersByTime(MOTION.mascot.blink.min);
    expect(svg.hasAttribute('data-blink')).toBe(true);
    vi.advanceTimersByTime(MOTION.mascot.blink.ms);
    expect(svg.hasAttribute('data-blink')).toBe(false);
    vi.advanceTimersByTime(MOTION.mascot.blink.min - MOTION.mascot.blink.ms);
    expect(svg.hasAttribute('data-blink')).toBe(true);
    life.stop();
    expect(svg.hasAttribute('data-blink')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('no parpadea si no hay movimiento ni en error', () => {
    vi.useFakeTimers();
    const quiet = mount('cursor');
    const a = startLife(quiet, () => false);
    vi.advanceTimersByTime(MOTION.mascot.blink.max + 1);
    expect(quiet.hasAttribute('data-blink')).toBe(false);
    a.stop();

    const broken = mount('dialogo');
    broken.dataset.state = 'error';
    const b = startLife(broken, () => true);
    vi.advanceTimersByTime(MOTION.mascot.blink.max + 1);
    expect(broken.hasAttribute('data-blink')).toBe(false);
    b.stop();
  });

  it('reacciona al tocarla y se apaga sola', () => {
    vi.useFakeTimers();
    const svg = mount('bicho');
    const life = startLife(svg, () => true);
    svg.dispatchEvent(new Event('click'));
    expect(svg.getAttribute('data-poke')).toBe('click');
    vi.advanceTimersByTime(MOTION.mascot.poke.ms + 1);
    expect(svg.hasAttribute('data-poke')).toBe(false);
    life.stop();
  });
});
