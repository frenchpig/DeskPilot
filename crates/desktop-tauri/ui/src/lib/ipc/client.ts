import type { IpcCommandName, IpcCommands, IpcErrorShape, SyncMsg } from './types.ts';

/** Error de IPC con el código del servicio (`invalid_request`, `unavailable`, `outcome_unknown`...). */
export class IpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'IpcError';
  }
}

/**
 * Normaliza lo que lanza `invoke` (cadena, `{code, message}` o `Error`) a `IpcError`.
 *
 * @param e valor lanzado.
 */
export function toIpcError(e: unknown): IpcError {
  if (e instanceof IpcError) return e;
  if (typeof e === 'string') return new IpcError('unavailable', e);
  if (e && typeof e === 'object' && 'message' in e) {
    const shape = e as Partial<IpcErrorShape>;
    return new IpcError(shape.code ?? 'unavailable', String(shape.message));
  }
  return new IpcError('unavailable', 'error desconocido');
}

/** Cliente del núcleo: un canal de sincronización y llamadas tipadas. */
export interface IpcClient {
  readonly kind: 'tauri' | 'mock';
  /**
   * Abre el único canal de sincronización (`Channel<SyncMsg>`).
   *
   * @param onMessage recibe cada mensaje del núcleo, en orden.
   * @returns función que cierra el canal.
   */
  start(onMessage: (msg: SyncMsg) => void): Promise<() => void>;
  /**
   * Llama a un comando del núcleo.
   *
   * @throws IpcError si el núcleo o el servicio rechazan la llamada.
   */
  call<K extends IpcCommandName>(cmd: K, args: IpcCommands[K]['args']): Promise<IpcCommands[K]['result']>;
}

let counter = 0;

/**
 * Identificador de petición para `session_command`. Se conserva al reintentar (dedup del servicio).
 *
 * @returns cadena única en esta ejecución.
 */
export function newRequestId(): string {
  counter += 1;
  return `ui-${Date.now().toString(36)}-${counter.toString(36)}`;
}
