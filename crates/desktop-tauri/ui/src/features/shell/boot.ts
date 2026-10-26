/**
 * Puntos de extensión del arranque que no tocan `lib/`:
 *
 * - `src/features/<carpeta>/mock.ts` exporta `mockHandlers(): Record<comando, MockHandler>`. Solo con el servidor simulado,
 *   un manejador atiende el comando; recibe `next` para delegar en el siguiente manejador (de otra feature) o en `MockIpc`.
 *   Se cargan bajo demanda: no entran en el JS de producción.
 * - `src/features/<carpeta>/tap.ts` exporta `tap: IpcTap`. Observa (sin alterar) cada `SyncMsg` del canal y cada resultado de una llamada,
 *   para que una feature guarde datos del servicio que los stores de `lib/` no conservan (p. ej. los `panels` sin procesar).
 *
 * `composeIpc` modifica el cliente en el sitio: la identidad se conserva (`instanceof MockIpc` sigue valiendo).
 */
import type { IpcClient } from '../../lib/ipc/client.ts';
import type { CallableName, SyncMsg } from '../../lib/ipc/types.ts';

export interface MockContext {
  /** El servidor simulado sin extensiones. */
  base: IpcClient;
  /** Empuja un mensaje por el canal único, como haría el núcleo. */
  emit: (msg: SyncMsg) => void;
}

/** Atiende un comando simulado; `next()` delega en el siguiente manejador del mismo comando o en `MockIpc`. */
export type MockHandler = (args: any, ctx: MockContext, next: () => Promise<unknown>) => unknown;

export interface IpcTap {
  message?: (msg: SyncMsg) => void;
  result?: (cmd: string, args: unknown, result: unknown) => void;
}

type MockModule = { mockHandlers?: () => Record<string, MockHandler> };
type TapModule = { tap?: IpcTap };
type Loader = () => Promise<MockModule>;

const mockModules = import.meta.glob<MockModule>('/src/features/*/mock.ts');
const tapModules = import.meta.glob<TapModule>('/src/features/*/tap.ts', { eager: true });

/**
 * Reúne los manejadores simulados de las features, en el orden de sus rutas.
 *
 * @param loaders módulos `mock.ts` (por defecto, los descubiertos por glob).
 * @returns por comando, la cadena de manejadores.
 */
export async function collectMockHandlers(loaders: Record<string, Loader> = mockModules): Promise<Map<string, MockHandler[]>> {
  const out = new Map<string, MockHandler[]>();
  for (const path of Object.keys(loaders).sort()) {
    const handlers = (await loaders[path]()).mockHandlers?.() ?? {};
    for (const [cmd, handler] of Object.entries(handlers)) out.set(cmd, [...(out.get(cmd) ?? []), handler]);
  }
  return out;
}

/**
 * Engancha manejadores simulados y observadores al cliente IPC.
 *
 * @param ipc cliente (real o simulado); se modifica en el sitio.
 * @param taps observadores (por defecto, los de las features).
 * @param loaders módulos `mock.ts` (solo se usan con el cliente simulado).
 * @returns el mismo cliente.
 */
export async function composeIpc(
  ipc: IpcClient,
  taps: IpcTap[] = Object.values(tapModules).flatMap((m) => (m.tap ? [m.tap] : [])),
  loaders: Record<string, Loader> = mockModules,
): Promise<IpcClient> {
  const handlers = ipc.kind === 'mock' ? await collectMockHandlers(loaders) : new Map<string, MockHandler[]>();
  const baseStart = ipc.start.bind(ipc);
  const baseCall = ipc.call.bind(ipc) as (cmd: string, ...args: unknown[]) => Promise<unknown>;
  let emit: (msg: SyncMsg) => void = () => undefined;

  ipc.start = async (onMessage) => {
    emit = (msg) => {
      for (const t of taps) t.message?.(msg);
      onMessage(msg);
    };
    return baseStart(emit);
  };

  const plain = { kind: ipc.kind, start: baseStart, call: baseCall } as unknown as IpcClient;
  const ctx: MockContext = { base: plain, emit: (msg) => emit(msg) };
  (ipc as { call: unknown }).call = async (cmd: CallableName, ...args: unknown[]) => {
    const chain = handlers.get(cmd) ?? [];
    let reachedBase = false;
    const run = (at: number): Promise<unknown> => {
      if (at < chain.length) return Promise.resolve(chain[at](args[0] ?? {}, ctx, () => run(at + 1)));
      reachedBase = true;
      return baseCall(cmd, ...args);
    };
    const result = await run(0);
    // `MockIpc` anota las llamadas que atiende; las que resolvió una extensión se anotan aquí.
    if (chain.length > 0 && !reachedBase) (ipc as { calls?: unknown[] }).calls?.push({ cmd, args: args[0] });
    for (const t of taps) t.result?.(cmd, args[0], result);
    return result;
  };
  return ipc;
}
