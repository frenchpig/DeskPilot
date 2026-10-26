import { describe, expect, it, vi } from 'vitest';
import { IpcError } from '../../lib/ipc/client.ts';
import { mergeModels, ModelsStore, MODELS_TTL_MS } from './models.svelte.ts';

const list = (models: string[]) => ({ agent: 'claude', models, detected: true, default: models[0] ?? '', current: [] as string[] });
const ipcWith = (call: (...a: unknown[]) => Promise<unknown>) => ({ kind: 'mock', start: async () => () => undefined, call }) as never;

describe('catálogo de modelos (models_list)', () => {
  it('lee el catálogo una vez por agente y lo renueva al caducar o a la fuerza', async () => {
    const call = vi.fn(async () => list(['a', 'b']));
    const store = new ModelsStore();
    const ipc = ipcWith(call);
    expect(store.of('claude')).toBeNull();
    expect(store.of(null)).toBeNull();
    await store.load(ipc, 'claude', false, 1000);
    await store.load(ipc, 'claude', false, 1000 + MODELS_TTL_MS - 1);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('models_list', { agent: 'claude' });
    expect(store.of('claude')?.models).toEqual(['a', 'b']);
    await store.load(ipc, 'claude', false, 1000 + MODELS_TTL_MS);
    await store.load(ipc, 'claude', true, 1000 + MODELS_TTL_MS);
    expect(call).toHaveBeenCalledTimes(3);
    expect(store.of('codex')).toBeNull();
  });

  it('comparte la lectura en curso y un servicio sin models_v1 deja el catálogo vacío', async () => {
    let release: (v: unknown) => void = () => undefined;
    const pending = vi.fn(() => new Promise((r) => { release = r; }));
    const store = new ModelsStore();
    const a = store.load(ipcWith(pending), 'codex');
    const b = store.load(ipcWith(pending), 'codex');
    release(list(['x']));
    await Promise.all([a, b]);
    expect(pending).toHaveBeenCalledTimes(1);
    const failing = vi.fn(async () => { throw new IpcError('invalid_request', 'método desconocido'); });
    await store.load(ipcWith(failing), 'cursor');
    expect(store.of('cursor')).toBeNull();
    await store.load(ipcWith(failing), 'cursor');
    expect(failing).toHaveBeenCalledTimes(2);
    store.clear();
    expect(store.of('codex')).toBeNull();
  });

  it('mergeModels une sin repetir ni vacíos y conserva el orden', () => {
    expect(mergeModels(['b', 'a'], ['a', 'c', ' '], [])).toEqual(['b', 'a', 'c']);
    expect(mergeModels()).toEqual([]);
  });
});
