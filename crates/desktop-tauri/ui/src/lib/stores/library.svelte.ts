import type { IpcClient } from '../ipc/client.ts';
import type { LibraryEntry, UsageSnapshot } from '../ipc/types.ts';
import { Resource } from './resource.svelte.ts';

export type LibraryKind = 'docs' | 'plans';

/** Biblioteca: planes (F8), documentación (F1) y uso de la cuenta, cargados bajo demanda. */
export class LibraryStore {
  plans = new Resource<LibraryEntry[]>();
  docs = new Resource<LibraryEntry[]>();
  usage = new Resource<UsageSnapshot>();
  /** Archivo abierto en el visor. */
  openKind = $state<LibraryKind>('docs');
  openPath = $state<string | null>(null);
  content = new Resource<string>();

  /** Reloj del servicio si ya se conoce; si no, el local (epoch en segundos). */
  get now(): number {
    return this.usage.data?.now ?? Math.floor(Date.now() / 1000);
  }

  loadPlans(ipc: IpcClient, force = false): Promise<void> {
    return this.plans.load(() => ipc.call('plans_list', {}), force);
  }

  loadDocs(ipc: IpcClient, force = false): Promise<void> {
    return this.docs.load(() => ipc.call('docs_list', {}), force);
  }

  loadUsage(ipc: IpcClient, force = false): Promise<void> {
    return this.usage.load(() => ipc.call('usage_get', {}), force);
  }

  /**
   * Abre un archivo en el visor.
   *
   * @param ipc cliente.
   * @param kind carpeta de origen.
   * @param path ruta devuelta por la lista.
   */
  async open(ipc: IpcClient, kind: LibraryKind, path: string): Promise<void> {
    this.openKind = kind;
    this.openPath = path;
    this.content.reset();
    await this.content.load(() => ipc.call(kind === 'docs' ? 'docs_read' : 'plans_read', { path }));
  }
}
