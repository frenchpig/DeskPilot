import { toIpcError, type IpcClient } from './client.ts';
import type { IpcCommandName, IpcCommands, SyncMsg } from './types.ts';

/** Lo que usamos de `@tauri-apps/api/core` (permite inyectarlo en las pruebas). */
export interface TauriCore {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
  Channel: new <T>() => { onmessage: (message: T) => void };
}

const loadCore = (): Promise<TauriCore> => import('@tauri-apps/api/core') as unknown as Promise<TauriCore>;

/**
 * Cliente real: `invoke` de Tauri y un único `Channel<SyncMsg>` para todo lo que empuja el núcleo.
 * `@tauri-apps/api` se importa bajo demanda: el modo mock no lo carga.
 *
 * @param load cargador del módulo de Tauri (por defecto, el real).
 */
export function createTauriIpc(load: () => Promise<TauriCore> = loadCore): IpcClient {
  let core: TauriCore | null = null;
  const api = async (): Promise<TauriCore> => (core ??= await load());
  return {
    kind: 'tauri',
    async start(onMessage) {
      const { invoke, Channel } = await api();
      const channel = new Channel<SyncMsg>();
      channel.onmessage = onMessage;
      try {
        await invoke('sync_start', { channel });
      } catch (e) {
        throw toIpcError(e);
      }
      return () => {
        void invoke('sync_stop').catch(() => undefined);
      };
    },
    async call<K extends IpcCommandName>(cmd: K, args: IpcCommands[K]['args']) {
      const { invoke } = await api();
      try {
        return await invoke<IpcCommands[K]['result']>(cmd, args as Record<string, unknown>);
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
