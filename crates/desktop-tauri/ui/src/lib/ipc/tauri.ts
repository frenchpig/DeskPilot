import { toIpcError, type IpcClient } from './client.ts';
import { createCommands, type Commands, type Invoke } from './gen/index.ts';
import type { CallArgs, CallResult, CallableName, SyncMsg } from './types.ts';

/** Lo que usamos de `@tauri-apps/api/core` (permite inyectarlo en las pruebas). */
export interface TauriCore {
  invoke: Invoke;
  Channel: new <T>() => { onmessage: (message: T) => void };
}

const loadCore = (): Promise<TauriCore> => import('@tauri-apps/api/core') as unknown as Promise<TauriCore>;

/**
 * Cliente real: los comandos tipados de `gen/commands.ts` sobre `invoke`, y un único `Channel<SyncMsg>`
 * para todo lo que empuja el núcleo. `@tauri-apps/api` se importa bajo demanda: el modo mock no lo carga.
 *
 * @param load cargador del módulo de Tauri (por defecto, el real).
 */
export function createTauriIpc(load: () => Promise<TauriCore> = loadCore): IpcClient {
  let commands: Commands | null = null;
  const api = async (): Promise<Commands> => {
    if (commands) return commands;
    const { invoke, Channel } = await load();
    commands = createCommands(invoke, (onMessage) => {
      const channel = new Channel<SyncMsg>();
      channel.onmessage = onMessage;
      return channel;
    });
    return commands;
  };
  return {
    kind: 'tauri',
    async start(onMessage) {
      const c = await api();
      try {
        await c.sync_start(onMessage);
      } catch (e) {
        throw toIpcError(e);
      }
      return () => {
        void c.sync_stop().catch(() => undefined);
      };
    },
    async call<K extends CallableName>(cmd: K, ...args: CallArgs<K>): Promise<CallResult<K>> {
      const c = await api();
      try {
        const fn = c[cmd] as unknown as (...a: unknown[]) => Promise<CallResult<K>>;
        return await fn(...args);
      } catch (e) {
        throw toIpcError(e);
      }
    },
    async uploadBytes(name, bytes) {
      const c = await api();
      try {
        return await c.attachment_add_bytes(name, bytes);
      } catch (e) {
        throw toIpcError(e);
      }
    },
  };
}

/** Si la página corre dentro de Tauri (el núcleo inyecta `__TAURI_INTERNALS__`). */
export function insideTauri(win: object = globalThis): boolean {
  return '__TAURI_INTERNALS__' in win;
}
