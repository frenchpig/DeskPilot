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

  /** Proyecto al que corresponden las listas cargadas (`undefined` hasta la primera carga). */
  private scope: string | null | undefined = undefined;

  /**
   * Fija el proyecto de las listas de planes y documentos; si cambia, descarta lo cargado del anterior.
   *
   * @param cwd carpeta del proyecto activo, o `null` para el del servicio.
   */
  setScope(cwd: string | null | undefined): void {
    const next = cwd ?? null;
    if (this.scope === next) return;
    this.scope = next;
    this.plans.reset();
    this.docs.reset();
    this.content.reset();
    this.openPath = null;
  }

  /** Reloj del servicio si ya se conoce; si no, el local (epoch en segundos). */
  get now(): number {
    return this.usage.data?.now ?? Math.floor(Date.now() / 1000);
  }

  /**
   * Carga la lista de planes.
   *
   * @param ipc cliente.
   * @param force recarga aunque ya esté cargada.
   */
  loadPlans(ipc: IpcClient, force = false): Promise<void> {
    return this.plans.load(() => ipc.call('plans_list', { cwd: this.scope }), force);
  }

  /** Carga la lista de documentos del proyecto (`docs_list` devuelve rutas relativas a su carpeta). */
  loadDocs(ipc: IpcClient, force = false): Promise<void> {
    return this.docs.load(() => ipc.call('docs_list', { cwd: this.scope }), force);
  }

  loadUsage(ipc: IpcClient, force = false): Promise<void> {
    return this.usage.load(() => ipc.call('usage_get'), force);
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
    await this.content.load(() => ipc.call(kind === 'docs' ? 'docs_read' : 'plans_read', { path, cwd: this.scope }));
  }
}
