/**
 * Detalle bajo demanda de las herramientas (`session_tool_detail`) y estado de expansión de las filas.
 *
 * La expansión vive aquí, por clave estable (sesión + id), y no en cada fila: la lista virtual desmonta las filas que salen
 * de la vista y, si el estado fuera local, al volver aparecerían plegadas. El detalle se guarda en una caché LRU pequeña.
 */
import { SvelteMap } from 'svelte/reactivity';
import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { ToolDetail, ToolStatus } from '../../lib/types.ts';

/** Detalles conservados; al pasar de aquí se descartan los menos usados. */
export const MAX_CACHED = 50;

export type DetailEntry =
  | { state: 'loading' }
  | { state: 'ready'; detail: ToolDetail }
  | { state: 'error'; message: string };

/**
 * Clave de una herramienta. Mientras corre, su detalle es provisional y se guarda aparte del definitivo.
 *
 * @param session sesión.
 * @param id identificador de la herramienta.
 * @param status estado vigente.
 */
export function detailKey(session: string, id: string, status: ToolStatus): string {
  return `${session}|${id}|${status === 'Running' ? 'run' : 'end'}`;
}

/**
 * Clave de expansión de una fila de herramienta o de un grupo de pasos (no cambia con el estado).
 *
 * @param session sesión.
 * @param id identificador de la herramienta o del grupo.
 */
export function openKey(session: string, id: string): string {
  return `${session}|${id}`;
}

export class ToolDetailStore {
  #cache = new SvelteMap<string, DetailEntry>();
  #open = new SvelteMap<string, boolean>();
  /** Claves de la caché de la menos a la más reciente (orden LRU); plano a propósito, ver `#touch`. */
  #recency = new Set<string>();

  /** Lo que la persona decidió para una fila (`undefined` si no la tocó). */
  openState(key: string): boolean | undefined {
    return this.#open.get(key);
  }

  setOpen(key: string, open: boolean): void {
    this.#open.set(key, open);
  }

  entry(key: string): DetailEntry | undefined {
    return this.#cache.get(key);
  }

  /**
   * Pide el detalle si no está ya cargado o en camino.
   *
   * @param ipc cliente del servicio.
   * @param session sesión de la herramienta.
   * @param id identificador de la herramienta.
   * @param status estado vigente (decide la clave de caché).
   * @param retry vuelve a pedirlo aunque haya fallado antes.
   */
  async load(ipc: IpcClient, session: string, id: string, status: ToolStatus, retry = false): Promise<void> {
    const key = detailKey(session, id, status);
    const known = this.#cache.get(key);
    if (known && !(known.state === 'error' && retry)) {
      if (known.state === 'ready') this.#touch(key);
      return;
    }
    this.#store(key, { state: 'loading' });
    try {
      const detail = await ipc.call('session_tool_detail', { session, tool_id: id });
      this.#store(key, { state: 'ready', detail });
    } catch (e) {
      this.#store(key, { state: 'error', message: toIpcError(e).message });
    }
  }

  /** Marca como reciente un detalle ya cargado. Solo reordena la lista plana: tocar la caché reactiva desde un `$effect` que la lee lo re-dispararía sin fin. */
  #touch(key: string): void {
    this.#recency.delete(key);
    this.#recency.add(key);
  }

  /** Guarda una entrada como la más reciente y descarta las más antiguas que no estén en camino. */
  #store(key: string, entry: DetailEntry): void {
    this.#cache.set(key, entry);
    this.#touch(key);
    for (const old of [...this.#recency]) {
      if (this.#recency.size <= MAX_CACHED) break;
      if (this.#cache.get(old)?.state === 'loading') continue;
      this.#recency.delete(old);
      this.#cache.delete(old);
    }
  }

  /** Olvida todo (pruebas). */
  reset(): void {
    this.#recency.clear();
    this.#cache.clear();
    this.#open.clear();
  }
}

export const toolDetails = new ToolDetailStore();
