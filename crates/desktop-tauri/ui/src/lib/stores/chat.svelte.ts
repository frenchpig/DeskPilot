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

export type ApplyResult = 'replaced' | 'merged' | 'stale';

const EMPTY: ChatSlice = { entries: [], historyRev: 0, historyInstance: '', historyEpoch: 0, nextBefore: null, streaming: '', thinking: '' };

/**
 * Historial por sesión. Las entradas se fusionan por `sequence` con `after_rev` / `history_instance`:
 * un delta inserta o reemplaza; `delta:false`, otra ejecución del servicio o un `/clear` reemplazan la copia.
 */
export class ChatStore {
  private slices = $state.raw(new Map<string, ChatSlice>());
  /** Más reciente al final. */
  private recency: string[] = [];
  /** Se llama con la sesión expulsada del LRU para que otros stores liberen sus datos. */
  onEvict: ((session: string) => void) | null = null;
  /** Sesiones con una carga de historia anterior en curso. */
  loadingOlder = $state.raw(new Set<string>());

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
   * @returns qué se hizo: `replaced` (copia nueva), `merged` (delta) o `stale` (revisión vieja, ignorada).
   */
  apply(session: string, d: SnapshotDelta, protect: string | null = null): ApplyResult {
    const prev = this.slices.get(session);
    const sameRun = prev && prev.historyInstance === d.history_instance && prev.historyEpoch === d.history_epoch;
    if (d.delta && sameRun && d.history_rev < prev.historyRev) return 'stale';
    const merge = d.delta && !!sameRun;
    const capped = capEntries(merge ? upsertEntries((prev as ChatSlice).entries, d.history.entries) : sortBySequence(d.history.entries));
    const nextBefore = capped.trimmedBefore ?? (merge ? (prev as ChatSlice).nextBefore : d.history.next_before);
    this.put(session, {
      entries: capped.entries, historyRev: d.history_rev, historyInstance: d.history_instance, historyEpoch: d.history_epoch,
      nextBefore, streaming: d.streaming, thinking: d.thinking,
    }, protect);
    return merge ? 'merged' : 'replaced';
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
      this.recency = [];
      return;
    }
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
      this.onEvict?.(victim);
    }
  }
}

function sortBySequence(entries: readonly ChatEntry[]): ChatEntry[] {
  return [...entries].sort((a, b) => a.sequence - b.sequence);
}
