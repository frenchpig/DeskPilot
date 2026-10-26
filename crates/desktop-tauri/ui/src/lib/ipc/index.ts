import type { IpcClient } from './client.ts';
import { DEFAULT_MOCK_OPTIONS, MockIpc, type MockOptions } from './mock.ts';
import { createTauriIpc, insideTauri } from './tauri.ts';

export type { IpcClient } from './client.ts';
export { IpcError, newRequestId } from './client.ts';

const STREAM_MODES = ['live', 'frozen', 'off'] as const;

/**
 * Lee las opciones del servidor simulado de la URL (`?stream=frozen&history=10000&page=10000&q=1&latency=40&legacy=1`).
 *
 * @param search cadena de consulta.
 * @returns opciones completas; los valores ausentes o inválidos usan los de por defecto.
 */
export function parseMockOptions(search: string): MockOptions {
  const p = new URLSearchParams(search);
  const int = (key: string, fallback: number, max: number): number => {
    const raw = p.get(key);
    const n = raw === null || raw.trim() === '' ? Number.NaN : Number(raw);
    return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
  };
  const stream = p.get('stream');
  return {
    history: int('history', DEFAULT_MOCK_OPTIONS.history, 50_000),
    stream: (STREAM_MODES as readonly string[]).includes(stream ?? '') ? (stream as MockOptions['stream']) : DEFAULT_MOCK_OPTIONS.stream,
    questionFirst: p.get('q') === '1',
    pageSize: Math.max(1, int('page', DEFAULT_MOCK_OPTIONS.pageSize, 50_000)),
    latencyMs: int('latency', 0, 5_000),
    legacy: p.get('legacy') === '1',
  };
}

/**
 * Elige la implementación: dentro de Tauri, la real; en navegador o con `?ipc=mock`, la simulada.
 *
 * @param search cadena de consulta (`?ipc=mock|tauri`).
 * @param win objeto global donde buscar `__TAURI_INTERNALS__`.
 * @returns cliente listo para `start()`.
 */
export function createIpc(search: string, win: object = globalThis): IpcClient {
  const forced = new URLSearchParams(search).get('ipc');
  if (forced === 'tauri' || (forced !== 'mock' && insideTauri(win))) return createTauriIpc();
  return new MockIpc(parseMockOptions(search));
}
