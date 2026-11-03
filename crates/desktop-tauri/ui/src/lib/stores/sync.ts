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
/** Si el núcleo no empuja la rebanada visible en este plazo, la UI deja el skeleton (sesión vacía o fallo). */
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
  /** Cada `show` incrementa; un `null` tardío no pisa un id más nuevo. */
  private showGen = 0;
  /** Encadena `set_visible_session` para que las llamadas en vuelo no se reordenen. */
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
    this.stop?.();
    this.stop = null;
    this.clearWait();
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
      case 'sessions': {
        const ids = new Set(msg.data.map((s) => s.id));
        for (const old of sessions.list) if (!ids.has(old.id)) chat.drop(old.id);
        sessions.set(msg.data);
        break;
      }
      case 'delta': this.applySnapshot(msg.data.session, msg.data.snapshot); break;
      case 'panels': panels.set(msg.data.session, toPanels(msg.data.panels), msg.data.panels_rev, msg.data.panels); break;
      case 'missions': missions.set(msg.data); break;
      // El núcleo emite el resync de una sesión junto con la copia completa que le sigue.
      case 'resync': if (msg.data.session !== null) chat.drop(msg.data.session); break;
    }
  }

  /**
   * Cambia la sesión visible: el núcleo empieza a seguirla y empuja su historial por el canal.
   * Un `show(null)` del montaje que termina después de un `show(id)` no pisa el id: solo viaja
   * la generación vigente, en orden.
   *
   * @param session sesión visible, o `null` si no hay ninguna.
   */
  async show(session: string | null): Promise<void> {
    const gen = ++this.showGen;
    this.visible = session;
    this.resetting.clear();
    this.armWait(session, gen);
    if (session) this.s.chat.touch(session);
    const run = async (): Promise<void> => {
      if (gen !== this.showGen) return;
      try {
        await this.ipc.call('set_visible_session', { session: this.visible, ...this.resumeParams(this.visible) });
      } catch (e) {
        this.onError(e as Error);
      }
    };
    const next = this.showChain.then(run, run);
    this.showChain = next;
    await next;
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

  private clearWait(): void {
    if (this.waitTimer === null) return;
    clearTimeout(this.waitTimer);
    this.waitTimer = null;
  }

  /**
   * Si en `SHOW_WAIT_MS` no hay rebanada, aplica un completo vacío para salir del skeleton.
   *
   * @param session sesión que se acaba de mostrar, o `null`.
   * @param gen generación de ese `show`.
   */
  private armWait(session: string | null, gen: number): void {
    this.clearWait();
    if (!session) return;
    this.waitTimer = setTimeout(() => {
      this.waitTimer = null;
      if (gen !== this.showGen || this.visible !== session || this.s.chat.has(session)) return;
      this.settleEmpty(session);
    }, SHOW_WAIT_MS);
  }

  /** Completo vacío: el chat muestra «Aún no hay mensajes» y el panel deja el skeleton. */
  private settleEmpty(session: string): void {
    const summary = this.s.sessions.list.find((s) => s.id === session);
    if (!summary) return;
    this.applySnapshot(session, {
      delta: false, history_rev: 0, history_epoch: 0, history_instance: '', summary,
      history: { entries: [], next_before: null }, interactions: [], model: '',
      permission_mode: 'default', collaboration_mode: 'default', streaming: '', thinking: '',
      panels_rev: '', panels: {},
    });
  }

  /**
   * Pide al núcleo que reenvíe la sesión indicada si es la visible (p. ej. tras una orden rechazada).
   * La respuesta llega por el canal; la UI no consulta al servicio.
   */
  async fetch(session: string): Promise<void> {
    if (session === this.visible) await this.resetFollow(session);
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
    this.resetting.add(session);
    try {
      await this.ipc.call('sync_reset_follow');
      this.resetFailures = 0;
    } catch (e) {
      this.resetting.delete(session);
      this.resetFailures += 1;
      this.resetBlockedUntil = Date.now() + Math.min(RESET_BACKOFF_MS * 2 ** (this.resetFailures - 1), RESET_BACKOFF_MAX_MS);
      this.onError(e as Error);
    }
  }

  private applySnapshot(session: string, snapshot: SnapshotDelta): void {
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
  }
}
