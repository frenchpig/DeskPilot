import type { Attachment } from './gen/index.ts';
import type { CallArgs, CallResult, CallableName, SyncMsg } from './types.ts';

/** Error de IPC con el código del servicio (`conflict`, `not_found`, `unavailable`, `outcome_unknown`...). */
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
 * Normaliza lo que lanza `invoke` a `IpcError`. El núcleo serializa `CallError` con `kind`
 * (`protocol` añade el `code` del servicio); también se aceptan cadenas y objetos `{code, message}`.
 *
 * @param e valor lanzado.
 */
export function toIpcError(e: unknown): IpcError {
  if (e instanceof IpcError) return e;
  if (typeof e === 'string') return new IpcError('unavailable', e);
  if (e && typeof e === 'object') {
    const shape = e as { kind?: string; code?: string; message?: string };
    const code = shape.kind === 'protocol' ? shape.code : (shape.kind ?? shape.code);
    if (shape.message !== undefined || code !== undefined) {
      return new IpcError(code ?? 'unavailable', shape.message ?? (code === 'incompatible_version' ? 'versión de protocolo incompatible' : 'error desconocido'));
    }
  }
  return new IpcError('unavailable', 'error desconocido');
}

/** Cliente del núcleo: un canal de sincronización y llamadas tipadas por los comandos de `ipc/gen`. */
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
   * Llama a un comando del núcleo con la firma exacta de `gen/commands.ts`.
   *
   * @throws IpcError si el núcleo o el servicio rechazan la llamada.
   */
  call<K extends CallableName>(cmd: K, ...args: CallArgs<K>): Promise<CallResult<K>>;
  /**
   * Sube un adjunto como cuerpo binario crudo (`attachment_add_bytes`); el nombre viaja aparte.
   *
   * @param name nombre visible del archivo.
   * @param bytes contenido (hasta 16 MiB).
   * @throws IpcError si el formato o el tamaño no se admiten, o el servicio lo rechaza.
   */
  uploadBytes(name: string, bytes: Uint8Array): Promise<Attachment>;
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
