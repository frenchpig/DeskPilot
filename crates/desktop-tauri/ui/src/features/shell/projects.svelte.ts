import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { filterBy } from './fuzzy.ts';

/** Proyecto del catálogo compartido (`projects_get`). */
export interface ProjectEntry {
  name: string;
  path: string;
  /** Último uso, en segundos desde la época Unix. */
  last_used: number;
}

interface Catalog {
  revision: string;
  projects: ProjectEntry[];
}

/** Texto de error del servicio cuando la edición se basó en un catálogo obsoleto. */
const STALE = 'el catálogo cambió';

/**
 * Lee el catálogo del servicio.
 *
 * @param value respuesta cruda de `projects_*`.
 * @throws Error si no tiene la forma `{revision, projects}`.
 */
export function parseCatalog(value: unknown): Catalog {
  const v = value as Partial<Catalog> | null;
  if (!v || typeof v.revision !== 'string' || !Array.isArray(v.projects)) throw new Error('catálogo de proyectos inválido');
  const projects = v.projects.filter((p): p is ProjectEntry => typeof p?.path === 'string' && typeof p?.name === 'string')
    .map((p) => ({ name: p.name, path: p.path, last_used: Number(p.last_used) || 0 }));
  return { revision: v.revision, projects };
}

/**
 * Catálogo de proyectos con su revisión. Cada edición lleva la revisión conocida; si el servicio la rechaza
 * (otro cliente editó antes) se recarga el catálogo y se avisa en lugar de pisar el cambio ajeno.
 */
export class ProjectsStore {
  items = $state.raw<ProjectEntry[]>([]);
  revision = $state('');
  loaded = $state(false);
  error = $state<string | null>(null);

  /** Más recientes primero; empates por nombre. */
  sorted = $derived([...this.items].sort((a, b) => b.last_used - a.last_used || a.name.localeCompare(b.name)));

  /** Proyectos que coinciden con la búsqueda (sin búsqueda, los más recientes primero). */
  matches(query: string): ProjectEntry[] {
    return filterBy(query, this.sorted, (p) => `${p.name} ${p.path}`);
  }

  /** Carga el catálogo. */
  async load(ipc: IpcClient): Promise<void> {
    try {
      this.apply(parseCatalog(await ipc.call('projects_get')));
      this.error = null;
    } catch (e) {
      this.error = toIpcError(e).message;
    }
  }

  /**
   * Añade una carpeta.
   *
   * @param path carpeta del lado del servicio.
   * @param name nombre visible; vacío usa el de la carpeta.
   * @returns el proyecto registrado, o `null` con `error` si se rechazó (inválida, duplicada, catálogo cambiado).
   */
  async add(ipc: IpcClient, path: string, name = ''): Promise<ProjectEntry | null> {
    if (!this.loaded) await this.load(ipc);
    const known = new Set(this.items.map((p) => p.path));
    const ok = await this.edit(ipc, () => ipc.call('projects_add', { revision: this.revision, path, name }));
    return ok ? (this.items.find((p) => !known.has(p.path)) ?? null) : null;
  }

  async rename(ipc: IpcClient, path: string, name: string): Promise<boolean> {
    return this.edit(ipc, () => ipc.call('projects_rename', { revision: this.revision, path, name }));
  }

  async remove(ipc: IpcClient, path: string): Promise<boolean> {
    return this.edit(ipc, () => ipc.call('projects_remove', { revision: this.revision, path }));
  }

  private async edit(ipc: IpcClient, run: () => Promise<unknown>): Promise<boolean> {
    // Sin catálogo leído no hay revisión que enviar (el selector de carpetas puede abrirse sin pasar por la lista).
    if (!this.loaded) await this.load(ipc);
    try {
      this.apply(parseCatalog(await run()));
      this.error = null;
      return true;
    } catch (e) {
      const message = toIpcError(e).message;
      this.error = message;
      if (message.includes(STALE)) await this.load(ipc);
      this.error = message;
      return false;
    }
  }

  private apply(catalog: Catalog): void {
    this.items = catalog.projects;
    this.revision = catalog.revision;
    this.loaded = true;
  }
}

export const projects = new ProjectsStore();
