import type { IpcClient } from '../ipc/client.ts';
import type { SnapshotDelta, SyncMsg } from '../ipc/types.ts';
import { toPanels } from '../ipc/panels.ts';
import { LEGACY_INSTANCE, type ChatStore } from './chat.svelte.ts';
import type { ConnectionStore } from './connection.svelte.ts';
import type { InteractionsStore, MissionsStore, PanelsStore } from './collections.svelte.ts';
import type { SessionsStore } from './sessions.svelte.ts';

/** Espera inicial tras un fallo de `sync_reset_follow`; se duplica en cada fallo seguido hasta el máximo. */
export const RESET_BACKOFF_MS = 1_000;
export const RESET_BACKOFF_MAX_MS = 30_000;
/** Plazo de carga inicial y del único reintento automático antes de ofrecer recuperación manual. */
export const SHOW_WAIT_MS = 5_000;

export interface SyncStores {
  connection: ConnectionStore;
  sessions: SessionsStore;
  chat: ChatStore;
  interactions: InteractionsStore;
  panels: PanelsStore;
  missions: MissionsStore;
}

/**
 * Conecta el canal del núcleo con los stores. El núcleo es la única fuente de datos de la sesión visible
 * (también con un servicio antiguo, donde sondea él): la UI nunca pide `sessions_snapshot` por su cuenta,
 * porque una respuesta propia desordenada con un empuje pisaría entradas que ya tenía.
 */
export class SyncController {
  private stop: (() => void) | null = null;
  private visible: string | null = null;
  /** Última selección confirmada por el núcleo; undefined cuando su resultado es desconocido. */
  private selected: string | null | undefined;
  private showGen = 0;
  private showChain: Promise<void> = Promise.resolve();
  private waitTimer: ReturnType<typeof setTimeout> | null = null;
  /** Sesiones con un reinicio del seguimiento pedido y aún sin copia nueva (evita repetirlo en cada delta huérfano). */
  private resetting = new Set<string>();
  /** Fallos seguidos de `sync_reset_follow` y hasta cuándo no se reintenta por un delta huérfano. */
  private resetFailures = 0;
  private resetBlockedUntil = 0;
  /** Se llama con los errores de las peticiones que lanza el controlador. */
  onError: (e: Error) => void = () => undefined;

  constructor(
    private readonly ipc: IpcClient,
    private readonly s: SyncStores,
  ) {
    s.chat.onEvict = (session) => {
      s.interactions.drop(session);
      s.panels.drop(session);
    };
  }

  /** Abre el canal. Los mensajes llegan a `handle`. */
  async start(): Promise<void> {
    this.stop = await this.ipc.start((msg) => this.handle(msg));
  }

  dispose(): void {
    this.showGen += 1;
    this.s.chat.endRefresh(this.visible);
    this.visible = null;
    this.clearWait();
    this.stop?.();
    this.stop = null;
  }

  /**
   * Aplica un mensaje del núcleo a los stores.
   *
   * @param msg mensaje del canal único.
   */
  handle(msg: SyncMsg): void {
    const { connection, sessions, missions, panels, chat } = this.s;
    switch (msg.type) {
      case 'status': connection.set(msg.data); break;
      case 'service': connection.setService(msg.data); break;
      case 'health': connection.setHealth(msg.data); break;
      case 'sessions': {
        const ids = new Set(msg.data.map((s) => s.id));
        for (const old of sessions.list) {
          if (ids.has(old.id)) continue;
          chat.drop(old.id);
          chat.endRefresh(old.id);
        }
        sessions.set(msg.data);
        break;
      }
      case 'delta': this.applySnapshot(msg.data.session, msg.data.snapshot); break;
      case 'panels': {
        panels.set(msg.data.session, toPanels(msg.data.panels), msg.data.panels_rev, msg.data.panels);
        this.finishLoad(msg.data.session);
        break;
      }
      case 'missions': missions.set(msg.data); break;
      // El núcleo emite el resync de una sesión junto con la copia completa que le sigue.
      case 'resync': {
        const session = msg.data.session;
        if (session !== null) {
          chat.drop(session);
          if (session === this.visible) {
            chat.beginRefresh(session);
            this.armWait(session, this.showGen);
          }
        }
        break;
      }
      // El núcleo reintenta con retroceso; mientras dura el error la carga no puede quedar «tardando» para siempre.
      case 'session_error':
        chat.setError(msg.data.session, msg.data.message);
        if (msg.data.message !== null && msg.data.session === this.visible) this.clearWait();
        break;
    }
  }

  /**
   * Reintenta cargar la sesión visible tras un error persistente: limpia el error, vuelve al indicador de carga
   * y pide al núcleo un seguimiento nuevo (re-ejecutar solo `set_visible_session` no cambia nada si la sesión ya es la visible).
   *
   * @param session sesión con error; se ignora si ya no es la visible.
   */
  async retry(session: string): Promise<void> {
    if (session !== this.visible) return;
    const { chat } = this.s;
    chat.setError(session, null);
    chat.setSyncError(session, null);
    chat.beginRefresh(session);
    this.armWait(session, this.showGen);
    await this.resetFollow(session);
  }

  /**
   * Cambia la sesión visible: el núcleo empieza a seguirla y empuja su historial por el canal.
   * Un `show(null)` del montaje que termina después de un `show(id)` no pisa el id: solo viaja
   * la generación vigente, en orden.
   *
   * @param session sesión visible, o `null` si no hay ninguna.
   */
  async show(session: string | null): Promise<void> {
    const generation = ++this.showGen;
    this.s.chat.endRefresh(this.visible);
    this.s.chat.clearErrors();
    this.visible = session;
    this.resetting.clear();
    this.clearWait();
    if (session) {
      this.s.chat.beginRefresh(session);
      this.s.chat.touch(session);
      this.s.chat.setSyncError(session, null);
      this.armWait(session, generation);
    }
    const select = async (): Promise<void> => {
      if (generation !== this.showGen) return;
      try {
        await this.ipc.call('set_visible_session', { session, ...this.resumeParams(session) });
        this.selected = session;
      } catch (e) {
        this.selected = undefined;
        this.onError(e as Error);
      }
    };
    this.showChain = this.showChain.then(select, select);
    await this.showChain;
  }

  /**
   * Copia que la UI ya tiene de la sesión, para que el núcleo pida solo lo nuevo al cambiar de chat.
   * Sin copia (o con una vacía o de un servicio sin delta) no manda nada y llega el historial completo; si el
   * servicio no reconoce la instancia o la revisión, responde completo y `ChatStore.apply` reemplaza la copia.
   *
   * @param session sesión que pasa a ser visible, o `null`.
   * @returns `after_rev`, `history_instance` y `panels_rev` disponibles, o `{}`.
   */
  private resumeParams(session: string | null): { after_rev?: number; history_instance?: string; panels_rev?: string } {
    const { chat, panels } = this.s;
    if (!session || !chat.has(session)) return {};
    const { after_rev, history_instance } = chat.syncParams(session);
    if (!history_instance || history_instance === LEGACY_INSTANCE) return {};
    const panelsRev = panels.rev(session);
    return { after_rev, history_instance, ...(panelsRev ? { panels_rev: panelsRev } : {}) };
  }

  /**
   * Pide al núcleo que reenvíe la sesión indicada si es la visible (p. ej. tras una orden rechazada).
   * La respuesta llega por el canal; la UI no consulta al servicio.
   */
  async fetch(session: string): Promise<void> {
    if (session !== this.visible) return;
    this.s.chat.setSyncError(session, null);
    this.s.chat.setError(session, null);
    this.s.chat.beginRefresh(session);
    this.armWait(session, this.showGen);
    await this.resetFollow(session);
  }

  /** Cancela el plazo de la selección anterior o de una carga ya recibida. */
  private clearWait(): void {
    if (this.waitTimer !== null) clearTimeout(this.waitTimer);
    this.waitTimer = null;
  }

  /** Solo confirma una carga cuando llegaron tanto el historial como los paneles. */
  private finishLoad(session: string): boolean {
    if (!this.s.chat.has(session) || this.s.panels.raw(session) === null || this.s.chat.isAwaiting(session)) return false;
    this.s.chat.setSyncError(session, null);
    if (session === this.visible) this.clearWait();
    return true;
  }

  /**
   * Espera los datos de una selección y reintenta una vez sin fabricar snapshots.
   * @param session sesión seguida.
   * @param generation generación que invalida plazos al cambiar de pestaña.
   * @param retried indica que ya se solicitó la recuperación automática.
   */
  private armWait(session: string, generation: number, retried = false): void {
    this.clearWait();
    this.waitTimer = setTimeout(() => {
      this.waitTimer = null;
      if (generation !== this.showGen || session !== this.visible || this.finishLoad(session)) return;
      this.s.chat.markSlow(session);
      if (retried) {
        this.s.chat.setSyncError(session, 'No se pudo cargar la sesión completa. Reintenta para recuperar los datos.');
        this.s.chat.endRefresh(session);
        return;
      }
      this.armWait(session, generation, true);
      void this.resetFollow(session);
    }, SHOW_WAIT_MS);
  }

  /**
   * Carga la página de historia anterior a lo que ya se tiene.
   *
   * @returns cuántas entradas se añadieron al principio.
   */
  async loadOlder(session: string): Promise<number> {
    const { chat } = this.s;
    const before = chat.slice(session).nextBefore;
    if (before === null || chat.loadingOlder.has(session)) return 0;
    chat.setLoadingOlder(session, true);
    try {
      return chat.prepend(session, await this.ipc.call('sessions_history', { session, before }));
    } catch (e) {
      this.onError(e as Error);
      return 0;
    } finally {
      chat.setLoadingOlder(session, false);
    }
  }

  /** Reinicia el seguimiento del núcleo: el siguiente empuje es la última página completa. */
  private async resetFollow(session: string): Promise<void> {
    const generation = this.showGen;
    this.resetting.add(session);
    const reset = async (): Promise<void> => {
      if (generation !== this.showGen || session !== this.visible) return;
      try {
        if (this.selected !== session) {
          await this.ipc.call('set_visible_session', { session });
          this.selected = session;
        }
        if (generation !== this.showGen) return;
        await this.ipc.call('sync_reset_follow');
        this.resetFailures = 0;
      } catch (e) {
        this.resetting.delete(session);
        this.resetFailures += 1;
        this.resetBlockedUntil = Date.now() + Math.min(RESET_BACKOFF_MS * 2 ** (this.resetFailures - 1), RESET_BACKOFF_MAX_MS);
        this.onError(e as Error);
      }
    };
    this.showChain = this.showChain.then(reset, reset);
    await this.showChain;
  }

  private applySnapshot(session: string, snapshot: SnapshotDelta): void {
    if (snapshot.summary.id !== session) {
      this.onError(new Error('La respuesta recibida pertenece a otra sesión.'));
      return;
    }
    const { chat, interactions, sessions, panels } = this.s;
    const result = chat.apply(session, snapshot, this.visible);
    if (result === 'stale') return;
    if (result === 'orphan') {
      const allowed = session === this.visible && !this.resetting.has(session) && Date.now() >= this.resetBlockedUntil;
      if (allowed) void this.resetFollow(session);
      return;
    }
    this.resetting.delete(session);
    interactions.set(session, snapshot.interactions);
    sessions.upsert(snapshot.summary);
    sessions.setMeta(session, { model: snapshot.model, permissionMode: snapshot.permission_mode, collaborationMode: snapshot.collaboration_mode });
    if (snapshot.panels !== undefined) panels.set(session, toPanels(snapshot.panels), snapshot.panels_rev, snapshot.panels);
    this.finishLoad(session);
  }
}
