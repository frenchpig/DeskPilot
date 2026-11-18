import { describe, expect, it, vi } from 'vitest';
import { MockIpc } from '../../lib/ipc/mock.ts';
import type { SyncMsg } from '../../lib/ipc/types.ts';
import { collectMockHandlers, composeIpc, type MockHandler } from './boot.ts';

const loader = (handlers: Record<string, MockHandler>) => async () => ({ mockHandlers: () => handlers });

describe('puntos de extensión del arranque', () => {
  it('encadena los manejadores simulados por comando, en el orden de las rutas', async () => {
    const order: string[] = [];
    const chain = await collectMockHandlers({
      '/src/features/b/mock.ts': loader({ x: async (_a, _c, next) => { order.push('b'); return next(); } }),
      '/src/features/a/mock.ts': loader({ x: async (_a, _c, next) => { order.push('a'); return next(); } }),
    });
    expect(chain.get('x')).toHaveLength(2);
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    await composeIpc(ipc, [], {
      '/src/features/b/mock.ts': loader({ sessions_list: async (_a, _c, next) => { order.push('b'); return next(); } }),
      '/src/features/a/mock.ts': loader({ sessions_list: async (_a, _c, next) => { order.push('a'); return next(); } }),
    });
    order.length = 0;
    expect(((await ipc.call('sessions_list')) as unknown[]).length).toBe(8);
    expect(order).toEqual(['a', 'b']);
  });

  it('un manejador puede resolver solo y la llamada queda anotada una vez', async () => {
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    await composeIpc(ipc, [], { '/src/features/a/mock.ts': loader({ fs_dirs: () => ({ path: '/', parent: null, dirs: [] }) }) });
    await ipc.call('fs_dirs', { path: '/' });
    await ipc.call('sessions_list');
    expect(ipc.calls.filter((c) => c.cmd === 'fs_dirs')).toHaveLength(1);
    expect(ipc.calls.filter((c) => c.cmd === 'sessions_list')).toHaveLength(1);
  });

  it('conserva la identidad del cliente y los comandos sin manejador siguen en MockIpc', async () => {
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    const same = await composeIpc(ipc, [], {});
    expect(same).toBe(ipc);
    expect(same instanceof MockIpc).toBe(true);
    await expect(ipc.call('mission_start', { team_id: 't', coordinator: {}, objective: 'o' })).rejects.toThrow(/no implementa/);
  });

  it('los observadores ven cada mensaje del canal y cada resultado', async () => {
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    const seen: SyncMsg['type'][] = [];
    const results: string[] = [];
    await composeIpc(ipc, [{ message: (m) => seen.push(m.type), result: (cmd) => results.push(cmd) }], {});
    const received: SyncMsg[] = [];
    await ipc.start((m) => received.push(m));
    await ipc.call('sessions_list');
    expect(seen).toEqual(received.map((m) => m.type));
    expect(seen).toContain('sessions');
    expect(results).toEqual(['sessions_list']);
  });

  it('con el cliente real no se cargan manejadores simulados', async () => {
    const load = vi.fn();
    const call = vi.fn(async () => 'real');
    const real = { kind: 'tauri', start: async () => () => undefined, call } as never;
    await composeIpc(real, [], { '/src/features/a/mock.ts': load });
    expect(load).not.toHaveBeenCalled();
    expect(await (real as { call: (c: string) => Promise<string> }).call('app_version')).toBe('real');
  });
});
