import type { ProjectNode, SessionSummary } from '../types.ts';

export interface SessionMeta {
  model: string;
  permissionMode: string;
  collaborationMode: string;
}

/** Sesiones, pestañas abiertas y selección. */
export class SessionsStore {
  list = $state.raw<SessionSummary[]>([]);
  activeId = $state<string | null>(null);
  openTabs = $state.raw<string[]>([]);
  meta = $state.raw<Record<string, SessionMeta>>({});
  private initialized = false;

  active = $derived(this.list.find((s) => s.id === this.activeId) ?? null);
  /** Pestañas abiertas con su resumen, en el orden de apertura. */
  tabs = $derived(this.openTabs.flatMap((id) => this.list.filter((s) => s.id === id)));
  projects = $derived(groupProjects(this.list));

  /**
   * Reemplaza la lista. La primera vez abre las sesiones vivas como pestañas y activa la primera.
   *
   * @param list sesiones del servicio.
   */
  set(list: SessionSummary[]): void {
    this.list = list;
    const ids = new Set(list.map((s) => s.id));
    if (!this.initialized && list.length > 0) {
      this.initialized = true;
      this.openTabs = list.filter((s) => s.status !== 'ended').map((s) => s.id);
    } else {
      this.openTabs = this.openTabs.filter((id) => ids.has(id));
    }
    if (!this.activeId || !ids.has(this.activeId)) this.activeId = this.openTabs[0] ?? list[0]?.id ?? null;
  }

  /** Actualiza el resumen de una sesión sin tocar el orden. */
  upsert(summary: SessionSummary): void {
    const exists = this.list.some((s) => s.id === summary.id);
    this.list = exists ? this.list.map((s) => (s.id === summary.id ? summary : s)) : [...this.list, summary];
  }

  setMeta(id: string, meta: SessionMeta): void {
    const prev = this.meta[id];
    if (prev && prev.model === meta.model && prev.permissionMode === meta.permissionMode && prev.collaborationMode === meta.collaborationMode) return;
    this.meta = { ...this.meta, [id]: meta };
  }

  /** Abre (si hace falta) y activa una sesión. */
  open(id: string): void {
    if (!this.list.some((s) => s.id === id)) return;
    if (!this.openTabs.includes(id)) this.openTabs = [...this.openTabs, id];
    this.activeId = id;
  }

  /** Cierra una pestaña; si era la activa, pasa a la vecina. */
  close(id: string): void {
    const at = this.openTabs.indexOf(id);
    if (at < 0) return;
    this.openTabs = this.openTabs.filter((t) => t !== id);
    if (this.activeId === id) this.activeId = this.openTabs[Math.min(at, this.openTabs.length - 1)] ?? null;
  }

  /** Pasa a la pestaña siguiente (`step = 1`) o anterior (`-1`), de forma circular. */
  cycleTab(step: 1 | -1): void {
    const n = this.openTabs.length;
    if (n === 0) return;
    const at = this.activeId ? this.openTabs.indexOf(this.activeId) : -1;
    this.activeId = this.openTabs[(at + step + n) % n];
  }

  /** Va a la pestaña `index` (0-8); ignora índices sin pestaña. */
  goto(index: number): void {
    const id = this.openTabs[index];
    if (id) this.activeId = id;
  }

  /** Primera sesión abierta del proyecto siguiente (`1`) o anterior (`-1`). */
  cycleProject(step: 1 | -1): void {
    const names = [...new Set(this.tabs.map((s) => s.project))];
    if (names.length === 0) return;
    const at = names.indexOf(this.active?.project ?? '');
    const target = names[(at + step + names.length) % names.length];
    this.activeId = this.tabs.find((s) => s.project === target)?.id ?? this.activeId;
  }
}

/**
 * Agrupa las sesiones por proyecto, conservando el orden de aparición.
 *
 * @param list sesiones.
 * @returns un nodo por proyecto con su ruta (la `cwd` de su primera sesión).
 */
export function groupProjects(list: readonly SessionSummary[]): ProjectNode[] {
  const nodes = new Map<string, ProjectNode>();
  for (const s of list) {
    const node = nodes.get(s.project) ?? { name: s.project, path: s.cwd, sessions: [] };
    node.sessions.push(s);
    nodes.set(s.project, node);
  }
  return [...nodes.values()];
}
