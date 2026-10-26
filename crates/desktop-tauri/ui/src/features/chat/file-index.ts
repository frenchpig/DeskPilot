/** Índice de archivos del proyecto para `@archivo` (`session_panel` con `file_index`), compartido entre pestañas del mismo proyecto. */
import type { IpcClient } from '../../lib/ipc/client.ts';

/** Cuánto vale un índice ya leído antes de volver a pedirlo (igual que el servicio). */
export const INDEX_TTL_MS = 120_000;
const MAX_PROJECTS = 8;

interface Entry {
  at: number;
  files: string[];
}

export class FileIndexCache {
  private cache = new Map<string, Entry>();
  private inflight = new Map<string, Promise<string[]>>();

  /**
   * Archivos y carpetas (estas terminan en `/`) del proyecto de la sesión.
   *
   * @param ipc cliente.
   * @param session sesión cuyo proyecto se indexa.
   * @param cwd carpeta del proyecto (clave de la caché).
   * @param now reloj en ms (inyectable en pruebas).
   * @returns la lista; vacía si el servicio no la pudo leer.
   */
  async get(ipc: IpcClient, session: string, cwd: string, now: number = Date.now()): Promise<string[]> {
    const hit = this.cache.get(cwd);
    if (hit && now - hit.at < INDEX_TTL_MS) return hit.files;
    const running = this.inflight.get(cwd);
    if (running) return running;
    const task = ipc
      .call('session_panel', { session, panel: 'file_index' })
      .then((reply) => {
        const files = Array.isArray(reply.content) ? reply.content.filter((f): f is string => typeof f === 'string') : [];
        this.cache.delete(cwd);
        this.cache.set(cwd, { at: now, files });
        while (this.cache.size > MAX_PROJECTS) this.cache.delete(this.cache.keys().next().value as string);
        return files;
      })
      .catch(() => [] as string[])
      .finally(() => this.inflight.delete(cwd));
    this.inflight.set(cwd, task);
    return task;
  }

  clear(): void {
    this.cache.clear();
  }
}

export const fileIndex = new FileIndexCache();
