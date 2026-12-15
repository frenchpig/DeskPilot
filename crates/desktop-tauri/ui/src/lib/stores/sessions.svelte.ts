import type { ProjectNode, SessionSummary } from '../types.ts';

const MAX_ORDER = 512;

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
  /** Ya llegó la primera lista no vacía: las pestañas y la sesión activa son las definitivas (y se pueden guardar). */
  hydrated = $state(false);
  private restored: { tabs: string[]; active: string | null } | null = null;
  /** Relevos terminados cuya sesión nueva aún no figura en la lista: nueva -> vieja. */
  private awaiting = new Map<string, string>();
  /** Se llama (con los ids de la vieja y la nueva) cuando un relevo terminado cambió la pestaña de la vieja por la nueva. */
  onRelayed: ((from: string, to: string) => void) | null = null;

  active = $derived(this.list.find((s) => s.id === this.activeId) ?? null);
  /** Pestañas abiertas con su resumen, en el orden de apertura. */
  tabs = $derived(this.openTabs.flatMap((id) => this.list.filter((s) => s.id === id)));
  /** Orden recordado de las sesiones (ids) y de los proyectos (nombres): el árbol no depende del orden del servicio. */
  order = $state.raw<string[]>([]);
  projectOrder = $state.raw<string[]>([]);
  projects = $derived(groupProjects(this.list.filter((s) => s.status !== 'ended'), this.order, this.projectOrder));

  /**
   * Recupera el orden guardado de la ejecución anterior. Debe llamarse antes de la primera lista.
   *
   * @param order ids de sesión en su orden.
   * @param projectOrder nombres de proyecto en su orden.
   */
  restoreOrder(order: string[], projectOrder: string[]): void {
    this.order = order;
    this.projectOrder = projectOrder;
  }

  /**
   * Recuerda las pestañas y la sesión activa de la ejecución anterior; se aplican con la primera lista, descartando
   * las sesiones que ya no existen. Debe llamarse antes de que llegue esa lista.
   *
   * @param tabs ids de las pestañas, en su orden.
   * @param active sesión que estaba visible.
   */
  restore(tabs: string[], active: string | null): void {
    this.restored = { tabs, active };
  }

  /**
   * Reemplaza la lista. La primera vez abre como pestañas las recordadas (`restore`) o, si no queda ninguna, las
   * sesiones vivas, y activa la recordada o la primera.
   *
   * @param list sesiones del servicio.
   */
  set(list: SessionSummary[]): void {
    const closed = new Set(list.filter((s) => s.status === 'ended' && this.list.some((old) => old.id === s.id && old.status !== 'ended')).map((s) => s.id));
    for (const id of closed) this.close(id);
    const before = this.list;
    this.list = list;
    this.rememberOrder(list);
    const ids = new Set(list.map((s) => s.id));
    if (!this.hydrated && list.length > 0) {
      this.hydrated = true;
      this.openTabs = this.firstTabs(list, ids);
      const wanted = this.restored?.active;
      if (!this.activeId && wanted && ids.has(wanted)) this.activeId = wanted;
    } else {
      this.openTabs = this.openTabs.filter((id) => ids.has(id));
    }
    if (!this.activeId || !ids.has(this.activeId)) this.activeId = this.openTabs[0] ?? list.find((s) => s.status !== 'ended')?.id ?? null;
    for (const next of list) this.followRelay(before.find((s) => s.id === next.id), next);
    this.settleAwaiting();
  }

  /**
   * Si el relevo de `next` acaba de terminar (antes no estaba `done`), la sesión nueva toma el sitio de la vieja.
   * No actúa con listas recién hidratadas: un relevo que ya estaba terminado no mueve nada.
   */
  private followRelay(previous: SessionSummary | undefined, next: SessionSummary): void {
    const to = next.relay?.to;
    if (!previous || !to || next.relay?.state !== 'done' || previous.relay?.state === 'done') return;
    if (this.list.some((s) => s.id === to)) this.swapTab(next.id, to);
    else this.awaiting.set(to, next.id);
  }

  /**
   * Completa los cambios de pestaña que esperaban a que llegara su sesión nueva; descarta los de una vieja que ya
   * no está en la lista o perdió su pestaña, para que no se apliquen más tarde sobre otra pestaña.
   */
  private settleAwaiting(): void {
    for (const [to, from] of this.awaiting) {
      if (!this.list.some((s) => s.id === from) || !this.openTabs.includes(from)) {
        this.awaiting.delete(to);
        continue;
      }
      if (!this.list.some((s) => s.id === to)) continue;
      this.awaiting.delete(to);
      this.swapTab(from, to);
    }
  }

  /**
   * Pone la pestaña de `to` en el hueco de la de `from` y la activa si `from` era la visible. Sin pestaña de `from`
   * no hace nada: quien la cerró no quiere verla.
   */
  private swapTab(from: string, to: string): void {
    if (!this.openTabs.includes(from)) return;
    this.openTabs = this.openTabs.filter((id) => id !== to).map((id) => (id === from ? to : id));
    if (this.activeId === from) this.activeId = to;
    this.onRelayed?.(from, to);
  }

  /** Añade al final del orden recordado lo que aún no tenía; lo ya conocido conserva su sitio aunque desaparezca un rato. */
  private rememberOrder(list: SessionSummary[]): void {
    const live = list.filter((s) => s.status !== 'ended');
    const ids = live.map((s) => s.id).filter((id) => !this.order.includes(id));
    if (ids.length > 0) this.order = [...this.order, ...ids].slice(-MAX_ORDER);
    const names = [...new Set(live.map((s) => s.project))].filter((n) => !this.projectOrder.includes(n));
    if (names.length > 0) this.projectOrder = [...this.projectOrder, ...names].slice(-MAX_ORDER);
  }

  /** Pestañas de la primera lista: las recordadas que siguen existiendo; sin ninguna (o sin nada recordado), las vivas. */
  private firstTabs(list: SessionSummary[], ids: Set<string>): string[] {
    const kept = this.restored?.tabs.filter((id) => ids.has(id)) ?? [];
    const closedAll = this.restored !== null && this.restored.tabs.length === 0;
    return kept.length > 0 || closedAll ? kept : list.filter((s) => s.status !== 'ended').map((s) => s.id);
  }

  /** Actualiza el resumen de una sesión sin tocar el orden. */
  upsert(summary: SessionSummary): void {
    const previous = this.list.find((s) => s.id === summary.id);
    const exists = !!previous;
    this.list = exists ? this.list.map((s) => (s.id === summary.id ? summary : s)) : [...this.list, summary];
    if (summary.status === 'ended' && previous?.status !== 'ended') {
      this.close(summary.id);
      if (this.activeId === summary.id) this.activeId = this.openTabs[0] ?? null;
    }
    this.followRelay(previous, summary);
    this.settleAwaiting();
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
 * Agrupa las sesiones por proyecto. Con orden recordado, sesiones y proyectos siguen ese orden (lo desconocido va al
 * final, en orden de aparición); sin él, el de aparición.
 *
 * @param list sesiones.
 * @param order ids de sesión en el orden recordado.
 * @param projectOrder nombres de proyecto en el orden recordado.
 * @returns un nodo por proyecto con su ruta (la `cwd` de su primera sesión).
 */
export function groupProjects(list: readonly SessionSummary[], order: readonly string[] = [], projectOrder: readonly string[] = []): ProjectNode[] {
  const rank = (items: readonly string[], key: string): number => {
    const at = items.indexOf(key);
    return at < 0 ? Number.MAX_SAFE_INTEGER : at;
  };
  const nodes = new Map<string, ProjectNode>();
  for (const s of [...list].sort((a, b) => rank(order, a.id) - rank(order, b.id))) {
    const node = nodes.get(s.project) ?? { name: s.project, path: s.cwd, sessions: [] };
    node.sessions.push(s);
    nodes.set(s.project, node);
  }
  return [...nodes.values()].sort((a, b) => rank(projectOrder, a.name) - rank(projectOrder, b.name));
}
