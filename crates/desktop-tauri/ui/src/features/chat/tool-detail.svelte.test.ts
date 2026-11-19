import { flushSync } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { ToolDetail } from '../../lib/types.ts';
import { MAX_CACHED, ToolDetailStore, detailKey } from './tool-detail.svelte.ts';

const sample = (id: string): ToolDetail => ({ id, name: 'Bash', input: '{}', output: 'ok', input_bytes: 2, output_bytes: 2, truncated: false });

function client(call: (cmd: string, args: { tool_id: string }) => Promise<ToolDetail>): IpcClient {
  return { call } as unknown as IpcClient;
}

describe('detalle de herramientas', () => {
  let store: ToolDetailStore;
  beforeEach(() => {
    store = new ToolDetailStore();
  });

  it('pide el detalle una vez y lo sirve de la caché', async () => {
    const call = vi.fn(async (_c: string, a: { tool_id: string }) => sample(a.tool_id));
    await store.load(client(call), 's1', 'a', 'Done');
    await store.load(client(call), 's1', 'a', 'Done');
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('session_tool_detail', { session: 's1', tool_id: 'a' });
    expect(store.entry(detailKey('s1', 'a', 'Done'))).toEqual({ state: 'ready', detail: sample('a') });
  });

  it('el detalle de una herramienta en curso no se reutiliza al terminar', async () => {
    const call = vi.fn(async (_c: string, a: { tool_id: string }) => sample(a.tool_id));
    await store.load(client(call), 's1', 'a', 'Running');
    await store.load(client(call), 's1', 'a', 'Done');
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('un fallo queda como error y solo se repite al reintentar', async () => {
    const call = vi.fn().mockRejectedValueOnce(new IpcError('not_found', 'ya no está')).mockResolvedValue(sample('a'));
    await store.load(client(call), 's1', 'a', 'Done');
    expect(store.entry(detailKey('s1', 'a', 'Done'))).toEqual({ state: 'error', message: 'ya no está' });
    await store.load(client(call), 's1', 'a', 'Done');
    expect(call).toHaveBeenCalledTimes(1);
    await store.load(client(call), 's1', 'a', 'Done', true);
    expect(store.entry(detailKey('s1', 'a', 'Done'))?.state).toBe('ready');
  });

  it('descarta los menos recientes al pasar del tope', async () => {
    const call = async (_c: string, a: { tool_id: string }) => sample(a.tool_id);
    for (let i = 0; i < MAX_CACHED + 5; i++) await store.load(client(call), 's1', `t${i}`, 'Done');
    expect(store.entry(detailKey('s1', 't0', 'Done'))).toBeUndefined();
    expect(store.entry(detailKey('s1', `t${MAX_CACHED + 4}`, 'Done'))?.state).toBe('ready');
  });

  it('volver a pedir un detalle ya cargado lo marca reciente sin despertar a quien lo observa', async () => {
    const call = async (_c: string, a: { tool_id: string }) => sample(a.tool_id);
    await store.load(client(call), 's1', 't0', 'Done');
    let runs = 0;
    const stop = $effect.root(() => {
      $effect(() => {
        store.entry(detailKey('s1', 't0', 'Done'));
        runs += 1;
      });
    });
    flushSync();
    const before = runs;
    for (let i = 1; i < MAX_CACHED; i++) await store.load(client(call), 's1', `t${i}`, 'Done');
    await store.load(client(call), 's1', 't0', 'Done');
    await store.load(client(call), 's1', 'nuevo', 'Done');
    flushSync();
    stop();
    expect(runs).toBe(before);
    expect(store.entry(detailKey('s1', 't0', 'Done'))?.state).toBe('ready');
    expect(store.entry(detailKey('s1', 't1', 'Done'))).toBeUndefined();
  });

  it('la expansión se conserva por clave', () => {
    expect(store.openState('s1|a')).toBeUndefined();
    store.setOpen('s1|a', true);
    expect(store.openState('s1|a')).toBe(true);
  });
});
