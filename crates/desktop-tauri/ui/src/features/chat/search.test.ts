// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { IpcClient } from '../../lib/ipc/client.ts';
import type { ChatEntry } from '../../lib/types.ts';
import { clearHighlight, entryText, highlightIn, HIGHLIGHT_NAME, localSearch, MAX_MATCHES, occurrences, SearchStore } from './search.svelte.ts';

const entry = (sequence: number, text: string): ChatEntry => ({ sequence, item: { User: text } });
const fakeIpc = (call: (cmd: string, args: unknown) => Promise<unknown>): IpcClient => ({ kind: 'mock', start: async () => () => undefined, call } as unknown as IpcClient);

describe('texto buscable', () => {
  it('cada tipo de entrada aporta su texto', () => {
    expect(entryText({ User: 'u' })).toBe('u');
    expect(entryText({ Assistant: 'a' })).toBe('a');
    expect(entryText({ Note: 'n' })).toBe('n');
    expect(entryText({ Error: 'e' })).toBe('e');
    expect(entryText({ Tool: { id: '1', name: 'Bash', label: 'ls', kind: 'Shell', status: 'Done', detail: 'salida' } })).toBe('Bash ls salida');
  });

  it('la búsqueda local no distingue mayúsculas y se acota', () => {
    const list = [entry(1, 'Hola Mundo'), entry(2, 'adiós'), entry(3, 'HOLA otra vez')];
    expect(localSearch(list, 'hola').map((e) => e.sequence)).toEqual([1, 3]);
    expect(localSearch(list, '   ')).toEqual([]);
    const many = Array.from({ length: MAX_MATCHES + 50 }, (_, i) => entry(i, 'x'));
    expect(localSearch(many, 'x')).toHaveLength(MAX_MATCHES);
    expect(localSearch(many, 'x')[0].sequence).toBe(50);
  });

  it('occurrences da cada aparición sin solaparse', () => {
    expect(occurrences('abab ab', 'ab')).toEqual([[0, 2], [2, 4], [5, 7]]);
    expect(occurrences('aaa', 'aa')).toEqual([[0, 2]]);
    expect(occurrences('Hola', 'HOLA')).toEqual([[0, 4]]);
    expect(occurrences('x', ' ')).toEqual([]);
  });
});

describe('búsqueda del servicio', () => {
  it('guarda las coincidencias ordenadas y empieza por la más reciente', async () => {
    const s = new SearchStore();
    const ipc = fakeIpc(async () => ({ entries: [entry(9, 'x'), entry(2, 'x'), entry(5, 'x')], next_before: null }));
    await s.search(ipc, 's1', 'x', []);
    expect(s.matches).toEqual([2, 5, 9]);
    expect(s.total).toBe(3);
    expect(s.index).toBe(2);
    expect(s.current).toBe(9);
    s.older();
    expect(s.current).toBe(5);
    s.older();
    s.older();
    expect(s.current).toBe(9);
    s.newer();
    expect(s.current).toBe(2);
    s.newer();
    expect(s.current).toBe(5);
  });

  it('una consulta vacía limpia y sin coincidencias no navega', async () => {
    const s = new SearchStore();
    const ipc = fakeIpc(async () => ({ entries: [], next_before: null }));
    await s.search(ipc, 's1', 'nada', []);
    expect(s.total).toBe(0);
    expect(s.current).toBeNull();
    s.older();
    s.newer();
    expect(s.index).toBe(-1);
    await s.search(ipc, 's1', '  ', []);
    expect(s.matches).toEqual([]);
    expect(s.loading).toBe(false);
  });

  it('si el servicio falla busca en lo cargado y lo indica', async () => {
    const s = new SearchStore();
    const ipc = fakeIpc(async () => { throw new Error('sin servicio'); });
    await s.search(ipc, 's1', 'hola', [entry(1, 'hola'), entry(2, 'no')]);
    expect(s.matches).toEqual([1]);
    expect(s.error).toMatch(/Búsqueda local \(sin servicio\)/);
  });

  it('descarta la respuesta de una búsqueda anterior a la última', async () => {
    const s = new SearchStore();
    let release: (v: unknown) => void = () => undefined;
    const slow = fakeIpc(() => new Promise((r) => { release = r; }));
    const first = s.search(slow, 's1', 'a', []);
    const second = s.search(fakeIpc(async () => ({ entries: [entry(7, 'b')], next_before: null })), 's1', 'b', []);
    await second;
    release({ entries: [entry(1, 'a')], next_before: null });
    await first;
    expect(s.matches).toEqual([7]);
    expect(s.query).toBe('b');
  });

  it('abrir, cerrar y reiniciar', async () => {
    const s = new SearchStore();
    s.toggle();
    expect(s.open).toBe(true);
    await s.search(fakeIpc(async () => ({ entries: [entry(1, 'a')], next_before: null })), 's1', 'a', []);
    s.toggle();
    expect(s.open).toBe(false);
    expect(s.query).toBe('');
    expect(s.matches).toEqual([]);
  });
});

describe('resaltado', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    clearHighlight();
  });

  it('sin la API de resaltado de CSS no hace nada', () => {
    const root = document.createElement('div');
    root.textContent = 'hola hola';
    expect(highlightIn(root, 'hola')).toBe(0);
    expect(() => clearHighlight()).not.toThrow();
  });

  it('registra un rango por aparición dentro de la fila y los quita', () => {
    const registry = new Map<string, unknown>();
    class FakeHighlight { ranges: Range[]; constructor(...ranges: Range[]) { this.ranges = ranges; } }
    vi.stubGlobal('CSS', { highlights: registry });
    vi.stubGlobal('Highlight', FakeHighlight);
    const root = document.createElement('div');
    root.innerHTML = '<p>Hola mundo</p><p>otra <b>hola</b> más</p>';
    document.body.append(root);
    expect(highlightIn(root, 'hola')).toBe(2);
    expect((registry.get(HIGHLIGHT_NAME) as FakeHighlight).ranges).toHaveLength(2);
    expect(highlightIn(root, 'zzz')).toBe(0);
    expect(registry.has(HIGHLIGHT_NAME)).toBe(false);
    highlightIn(root, 'hola');
    clearHighlight();
    expect(registry.has(HIGHLIGHT_NAME)).toBe(false);
    root.remove();
  });
});
