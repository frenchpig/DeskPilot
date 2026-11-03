import type { SnapshotDelta } from '../ipc/types.ts';
import type { ChatEntry, HistoryPage } from '../types.ts';
import { MAX_ENTRIES, capEntries, prependEntries, upsertEntries } from './merge.ts';

/** Sesiones cuyo historial se conserva en memoria (LRU). */
export const MAX_SESSIONS = 8;

export interface ChatSlice {
  entries: ChatEntry[];
  /** `history_rev` del servidor: la próxima petición usa `after_rev` con este valor. */
  historyRev: number;
  historyInstance: string;
  historyEpoch: number;
  /** `sequence` anterior a la cual aún hay historia sin cargar; `null` si ya está todo. */
  nextBefore: number | null;
  streaming: string;
  thinking: string;
}

/** `orphan`: delta sin copia local que no se puede aplicar; hay que reiniciar el seguimiento. */
export type ApplyResult = 'replaced' | 'merged' | 'stale' | 'orphan';

/** Instancia sintética del núcleo con un servicio sin `snapshot_delta_v1` (sus revisiones se reinician con el seguimiento). */
export const LEGACY_INSTANCE = 'legacy';

const EMPTY: ChatSlice = { entries: [], historyRev: 0, historyInstance: '', historyEpoch: 0, nextBefore: null, streaming: '', thinking: '' };

/**
 * Historial por sesión. Las entradas se fusionan por `sequence` con `after_rev` / `history_instance`:
 * un delta inserta o reemplaza; un `delta:false` de la misma ejecución conserva las páginas anteriores a la que trae;
 * otra ejecución del servicio o un `/clear` reemplazan la copia.
 */
export class ChatStore {
  private slices = $state.raw(new Map<string, ChatSlice>());
  /** Más reciente al final. */
  private recency: string[] = [];
  /** Se llama con la sesión expulsada del LRU para que otros stores liberen sus datos. */
  onEvict: ((session: string) => void) | null = null;
  /** Sesiones con una carga de historia anterior en curso. */
  loadingOlder = $state.raw(new Set<string>());
  private syncErrors = $state.raw(new Map<string, string>());

  /** Error de carga de la sesión; no sustituye su historial ni sus paneles. */
  syncError(session: string | null): string | null {
    return session ? this.syncErrors.get(session) ?? null : null;
  }

  /** Guarda o borra el error recuperable de carga de una sesión. */
  setSyncError(session: string, error: string | null): void {
    const next = new Map(this.syncErrors);
    if (error === null) next.delete(session);
    else next.set(session, error);
    this.syncErrors = next;
  }

  /**
   * Sesiones visibles a la espera de la respuesta del núcleo tras `show`: `refreshing` mientras corre el plazo,
   * `slow` cuando venció sin respuesta. Se limpian al aplicar el primer snapshot o delta de la sesión.
   */
  private awaiting = $state.raw(new Map<string, 'refreshing' | 'slow'>());

  /** Hay una petición de la sesión sin responder (aunque ya sea lenta). */
  isAwaiting(session: string | null): boolean {
    return session !== null && this.awaiting.has(session);
  }

  /** La espera de la sesión venció sin respuesta del servicio. */
  isSlow(session: string | null): boolean {
    return session !== null && this.awaiting.get(session) === 'slow';
  }

  /** Marca la sesión como a la espera de su primera respuesta tras mostrarla. */
  beginRefresh(session: string): void {
    this.awaiting = new Map(this.awaiting).set(session, 'refreshing');
  }

  /** La espera venció: el indicador pasa a «tardando» (no equivale a historial vacío). */
  markSlow(session: string): void {
    if (this.awaiting.get(session) !== 'refreshing') return;
    this.awaiting = new Map(this.awaiting).set(session, 'slow');
  }

  /** Sesiones cuyo servicio las rechaza de forma persistente, con el motivo breve. */
  private loadErrors = $state.raw(new Map<string, string>());

  /** Motivo por el que no se pudo cargar la sesión, o `null` si no hay error vigente. */
  errorOf(session: string | null): string | null {
    return (session !== null && this.loadErrors.get(session)) || null;
  }

  /**
   * Fija o limpia el error persistente de la sesión. Con error se acaba la espera: ya no es «cargando» ni «lento».
   *
   * @param session sesión afectada.
   * @param message motivo, o `null` para limpiar.
   */
  setError(session: string, message: string | null): void {
    if (message === null) {
      if (!this.loadErrors.has(session)) return;
      const next = new Map(this.loadErrors);
      next.delete(session);
      this.loadErrors = next;
      return;
    }
    this.loadErrors = new Map(this.loadErrors).set(session, message);
    this.endRefresh(session);
  }

  /** Quita todos los errores vigentes (al cambiar de sesión el núcleo vuelve a juzgar la nueva). */
  clearErrors(): void {
    if (this.loadErrors.size > 0) this.loadErrors = new Map();
  }

  /** Quita la espera de la sesión (llegó la respuesta o dejó de ser la visible). */
  endRefresh(session: string | null): void {
    if (session === null || !this.awaiting.has(session)) return;
    const next = new Map(this.awaiting);
    next.delete(session);
    this.awaiting = next;
  }

  /** La rebanada de una sesión (vacía si aún no se cargó). */
  slice(session: string | null): ChatSlice {
    return (session && this.slices.get(session)) || EMPTY;
  }

  has(session: string): boolean {
    return this.slices.has(session);
  }

  get size(): number {
    return this.slices.size;
  }

  /**
   * Parámetros de `sessions_snapshot` para pedir solo lo nuevo.
   *
   * @returns `{ after_rev, history_instance }`, o `after_rev: 0` si aún no hay copia local.
   */
  syncParams(session: string): { after_rev: number; history_instance?: string } {
    const s = this.slices.get(session);
    return s ? { after_rev: s.historyRev, history_instance: s.historyInstance } : { after_rev: 0 };
  }

  /**
   * Aplica un snapshot (completo o delta) del servicio.
   *
   * @param session sesión a la que pertenece.
   * @param d respuesta de `sessions_snapshot` o empuje `SyncMsg::Delta`.
   * @param protect sesión que no se debe expulsar del LRU (la visible).
   * @returns qué se hizo: `replaced` (copia nueva), `merged` (delta o completo de la misma ejecución),
   *   `stale` (revisión vieja, ignorada) u `orphan` (delta sin copia local, ignorado).
   */
  apply(session: string, d: SnapshotDelta, protect: string | null = null): ApplyResult {
    const prev = this.slices.get(session);
    const sameRun = !!prev && prev.historyInstance === d.history_instance && prev.historyEpoch === d.history_epoch;
    const behind = sameRun && d.history_instance !== LEGACY_INSTANCE && d.history_rev < (prev as ChatSlice).historyRev;
    // Al reanudar, un completo con revisión menor es la verdad del servicio (p. ej. la copia local va por delante): reemplaza.
    const resumedFull = behind && !d.delta && this.awaiting.has(session);
    if (behind && !resumedFull) return 'stale';
    // Un delta de otra época (p. ej. tras `/clear`) ya trae todo lo de la época nueva; sin copia local no hay base.
    if (d.delta && !prev) return 'orphan';
    this.endRefresh(session);
    this.setError(session, null);
    const base =sameRun && !resumedFull ? (prev as ChatSlice) : undefined;
    const merged = base && (d.delta || keepsOlder(base, d)) ? this.combine(base, d) : undefined;
    const capped = capEntries(merged ? merged.entries : sortBySequence(d.history.entries));
    const nextBefore = capped.trimmedBefore ?? (merged ? merged.nextBefore : d.history.next_before);
    this.put(session, {
      entries: capped.entries, historyRev: d.history_rev, historyInstance: d.history_instance, historyEpoch: d.history_epoch,
      nextBefore, streaming: d.streaming, thinking: d.thinking,
    }, protect);
    return merged ? 'merged' : 'replaced';
  }

  /**
   * Combina una respuesta de la misma ejecución con la copia local. Un delta se inserta por `sequence`; un
   * completo (solo la última página) reemplaza desde su primera entrada y conserva las anteriores.
   */
  private combine(prev: ChatSlice, d: SnapshotDelta): { entries: ChatEntry[]; nextBefore: number | null } {
    if (d.delta) return { entries: upsertEntries(prev.entries, d.history.entries), nextBefore: prev.nextBefore };
    const incoming = sortBySequence(d.history.entries);
    const older = prev.entries.filter((e) => e.sequence < incoming[0].sequence);
    return { entries: [...older, ...incoming], nextBefore: older.length > 0 ? prev.nextBefore : d.history.next_before };
  }

  /**
   * Añade al principio una página de historia anterior.
   *
   * @param session sesión.
   * @param page respuesta de `sessions_history`.
   * @returns cuántas entradas se añadieron al principio (0 si nada o si se llegó al tope de 10 000).
   */
  prepend(session: string, page: HistoryPage): number {
    const prev = this.slices.get(session);
    if (!prev) return 0;
    const room = MAX_ENTRIES - prev.entries.length;
    if (room <= 0) return 0;
    const take = page.entries.length > room ? page.entries.slice(-room) : page.entries;
    const { entries, added } = prependEntries(prev.entries, take);
    const truncated = take.length < page.entries.length && added > 0;
    this.put(session, { ...prev, entries, nextBefore: truncated ? entries[0].sequence : page.next_before }, null);
    return added;
  }

  /** Marca o desmarca una sesión con carga de historia en curso. */
  setLoadingOlder(session: string, on: boolean): void {
    const next = new Set(this.loadingOlder);
    if (on) next.add(session);
    else next.delete(session);
    this.loadingOlder = next;
  }

  /** Olvida una sesión (resync): la siguiente petición será completa. */
  drop(session: string | null): void {
    if (session === null) {
      this.slices = new Map();
      this.syncErrors = new Map();
      this.awaiting = new Map();
      this.loadErrors = new Map();
      this.recency = [];
      return;
    }
    this.setSyncError(session, null);
    this.endRefresh(session);
    this.setError(session, null);
    if (!this.slices.delete(session)) return;
    this.slices = new Map(this.slices);
    this.recency = this.recency.filter((s) => s !== session);
  }

  /** Marca la sesión como la más reciente (la visible). */
  touch(session: string): void {
    if (!this.slices.has(session)) return;
    this.recency = [...this.recency.filter((s) => s !== session), session];
  }

  private put(session: string, slice: ChatSlice, protect: string | null): void {
    const next = new Map(this.slices);
    next.set(session, slice);
    this.slices = next;
    this.touch(session);
    this.evict(protect ?? session);
  }

  private evict(keep: string): void {
    while (this.slices.size > MAX_SESSIONS) {
      const victim = this.recency.find((s) => s !== keep);
      if (!victim) return;
      this.recency = this.recency.filter((s) => s !== victim);
      const next = new Map(this.slices);
      next.delete(victim);
      this.slices = next;
      this.setSyncError(victim, null);
      this.endRefresh(victim);
      this.setError(victim, null);
      this.onEvict?.(victim);
    }
  }
}

/**
 * Si un completo (solo la última página) de la misma ejecución debe conservar las entradas anteriores de la copia local.
 * No con un servicio antiguo (su `/clear` no cambia de época) ni si no se solapa con la copia: el hueco quedaría
 * invisible y `loadOlder` no lo rellenaría.
 */
function keepsOlder(prev: ChatSlice, d: SnapshotDelta): boolean {
  if (d.history_instance === LEGACY_INSTANCE || d.history.entries.length === 0) return false;
  const first = Math.min(...d.history.entries.map((e) => e.sequence));
  return (prev.entries.at(-1)?.sequence ?? -1) >= first;
}

function sortBySequence(entries: readonly ChatEntry[]): ChatEntry[] {
  return [...entries].sort((a, b) => a.sequence - b.sequence);
}
