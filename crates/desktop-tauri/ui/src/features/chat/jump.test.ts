// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { indexOfSequence, scrollToRow } from './jump.ts';

describe('ir a un mensaje', () => {
  it('busca la secuencia entre las entradas cargadas', () => {
    const entries = [3, 5, 8, 13, 21].map((sequence) => ({ sequence }));
    expect(indexOfSequence(entries, 13)).toBe(3);
    expect(indexOfSequence(entries, 3)).toBe(0);
    expect(indexOfSequence(entries, 21)).toBe(4);
    expect(indexOfSequence(entries, 4)).toBe(-1);
    expect(indexOfSequence([], 1)).toBe(-1);
  });

  it('se acerca por proporción hasta que la fila está montada y la centra', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0));
    const scroller = document.createElement('div');
    Object.defineProperty(scroller, 'scrollHeight', { value: 1000 });
    Object.defineProperty(scroller, 'clientHeight', { value: 200 });
    const wheel = vi.fn();
    scroller.addEventListener('wheel', wheel);
    const row = document.createElement('div');
    row.dataset.index = '50';
    const center = vi.fn();
    row.scrollIntoView = center;
    // La fila solo aparece tras el segundo ajuste, como una lista virtualizada al montar filas.
    let tries = 0;
    const original = scroller.querySelector.bind(scroller);
    scroller.querySelector = ((selector: string) => (++tries >= 3 ? row : original(selector))) as typeof scroller.querySelector;
    expect(await scrollToRow(scroller, 50, 101)).toBe(true);
    expect(scroller.scrollTop).toBe(400);
    expect(center).toHaveBeenCalledWith({ block: 'center' });
    expect(wheel).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('se rinde si la fila nunca se monta', async () => {
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => setTimeout(cb, 0));
    const scroller = document.createElement('div');
    expect(await scrollToRow(scroller, 3, 10)).toBe(false);
    vi.unstubAllGlobals();
  });
});
