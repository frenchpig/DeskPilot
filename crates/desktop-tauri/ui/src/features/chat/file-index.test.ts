import { describe, expect, it, vi } from 'vitest';
import { FileIndexCache, INDEX_TTL_MS } from './file-index.ts';

const ipcWith = (call: (...a: unknown[]) => Promise<unknown>) => ({ kind: 'mock', start: async () => () => undefined, call } as never);

describe('índice de archivos para @', () => {
  it('lo pide una vez por proyecto y lo reutiliza mientras no caduque', async () => {
    const call = vi.fn(async () => ({ content: ['a.rs', 'src/', 3] }));
    const cache = new FileIndexCache();
    const ipc = ipcWith(call);
    expect(await cache.get(ipc, 's1', '/p', 1000)).toEqual(['a.rs', 'src/']);
    expect(await cache.get(ipc, 's2', '/p', 1000 + INDEX_TTL_MS - 1)).toEqual(['a.rs', 'src/']);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('session_panel', { session: 's1', panel: 'file_index' });
    await cache.get(ipc, 's1', '/p', 1000 + INDEX_TTL_MS);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('comparte la petición en curso entre pestañas del mismo proyecto', async () => {
    let release: (v: unknown) => void = () => undefined;
    const call = vi.fn(() => new Promise((r) => { release = r; }));
    const cache = new FileIndexCache();
    const a = cache.get(ipcWith(call), 's1', '/p');
    const b = cache.get(ipcWith(call), 's2', '/p');
    release({ content: ['x'] });
    expect(await a).toEqual(['x']);
    expect(await b).toEqual(['x']);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('un fallo o una respuesta inválida dan una lista vacía y permiten reintentar', async () => {
    const call = vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce({ content: 'texto' }).mockResolvedValueOnce({ content: ['ok'] });
    const cache = new FileIndexCache();
    const ipc = ipcWith(call);
    expect(await cache.get(ipc, 's1', '/p', 0)).toEqual([]);
    expect(await cache.get(ipc, 's1', '/p', 1)).toEqual([]);
    cache.clear();
    expect(await cache.get(ipc, 's1', '/p', 2)).toEqual(['ok']);
  });

  it('recuerda como máximo 8 proyectos', async () => {
    const call = vi.fn(async () => ({ content: ['f'] }));
    const cache = new FileIndexCache();
    const ipc = ipcWith(call);
    for (let i = 0; i < 10; i++) await cache.get(ipc, 's', `/p${i}`, 0);
    await cache.get(ipc, 's', '/p0', 0);
    expect(call).toHaveBeenCalledTimes(11);
    await cache.get(ipc, 's', '/p9', 0);
    expect(call).toHaveBeenCalledTimes(11);
  });
});
