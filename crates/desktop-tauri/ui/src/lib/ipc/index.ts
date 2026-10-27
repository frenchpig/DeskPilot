import type { IpcClient } from './client.ts';
import { parseMockOptions } from './mock-options.ts';
import { createTauriIpc, insideTauri } from './tauri.ts';

export type { IpcClient } from './client.ts';
export { IpcError, newRequestId } from './client.ts';
export { parseMockOptions } from './mock-options.ts';

/**
 * Elige la implementación: dentro de Tauri, la real; en navegador o con `?ipc=mock`, la simulada.
 * El simulador se carga bajo demanda: en la app de escritorio no entra en el JS inicial.
 *
 * @param search cadena de consulta (`?ipc=mock|tauri`).
 * @param win objeto global donde buscar `__TAURI_INTERNALS__`.
 * @returns cliente listo para `start()`.
 */
export async function createIpc(search: string, win: object = globalThis): Promise<IpcClient> {
  const forced = new URLSearchParams(search).get('ipc');
  if (forced === 'tauri' || (forced !== 'mock' && insideTauri(win))) return createTauriIpc();
  const { MockIpc } = await import('./mock.ts');
  return new MockIpc(parseMockOptions(search));
}
