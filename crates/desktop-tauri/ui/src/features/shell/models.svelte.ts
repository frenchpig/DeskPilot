/**
 * Catálogo de modelos por agente (`models_list`, `models_v1`): los que anuncian las sesiones activas o, si no hay,
 * los de la configuración. Sustituye a las listas fijas de sugerencias. Un servicio sin `models_v1` rechaza la llamada
 * y el catálogo queda vacío (se sigue con los modelos de `panels.available_models`).
 */
import type { IpcClient } from '../../lib/ipc/client.ts';
import type { ModelsList } from '../../lib/ipc/gen/index.ts';
import type { AgentKind } from '../../lib/types.ts';

/** Cuánto vale un catálogo leído antes de volver a pedirlo. */
export const MODELS_TTL_MS = 60_000;

interface Entry {
  list: ModelsList;
  at: number;
}

export class ModelsStore {
  private map = $state.raw(new Map<AgentKind, Entry>());
  private inflight = new Map<AgentKind, Promise<void>>();

  /** Catálogo ya leído de un agente, o `null`. */
  of(agent: AgentKind | null): ModelsList | null {
    return (agent && this.map.get(agent)?.list) || null;
  }

  /**
   * Lee el catálogo de un agente (compartido si ya hay una lectura en curso).
   *
   * @param ipc cliente.
   * @param agent agente.
   * @param force relee aunque no haya caducado.
   * @param now reloj en ms (inyectable en pruebas).
   */
  load(ipc: IpcClient, agent: AgentKind, force = false, now: number = Date.now()): Promise<void> {
    const known = this.map.get(agent);
    if (known && !force && now - known.at < MODELS_TTL_MS) return Promise.resolve();
    const running = this.inflight.get(agent);
    if (running) return running;
    const task = ipc
      .call('models_list', { agent })
      .then((list) => {
        this.map = new Map(this.map).set(agent, { list, at: now });
      })
      .catch(() => undefined)
      .finally(() => this.inflight.delete(agent));
    this.inflight.set(agent, task);
    return task;
  }

  clear(): void {
    this.map = new Map();
  }
}

/**
 * Une listas de modelos sin repetir y sin vacíos, en el orden en que llegan.
 *
 * @param lists listas de modelos (la primera manda en el orden).
 */
export function mergeModels(...lists: readonly (readonly string[])[]): string[] {
  return [...new Set(lists.flat().filter((m) => m.trim() !== ''))];
}

export const models = new ModelsStore();
