import type { IpcClient } from '../ipc/client.ts';
import type { SnapshotDelta, SyncMsg } from '../ipc/types.ts';
import { toPanels } from '../ipc/panels.ts';
import type { ChatStore } from './chat.svelte.ts';
import type { ConnectionStore } from './connection.svelte.ts';
import type { InteractionsStore, MissionsStore, PanelsStore } from './collections.svelte.ts';
import type { SessionsStore } from './sessions.svelte.ts';

/** Intervalo de sondeo con un servicio sin `snapshot_delta_v1`. */
export const LEGACY_POLL_MS = 500;

export interface SyncStores {
  connection: ConnectionStore;
  sessions: SessionsStore;
  chat: ChatStore;
  interactions: InteractionsStore;
  panels: PanelsStore;
  missions: MissionsStore;
}

type RawSnapshot = Partial<SnapshotDelta> & Pick<SnapshotDelta, 'summary' | 'history' | 'interactions' | 'model' | 'permission_mode' | 'collaboration_mode' | 'streaming' | 'thinking'>;

/**
 * Completa un snapshot de un servicio antiguo (sin `history_rev` ni `delta`) para tratarlo como copia completa.
 *
 * @param raw respuesta de `sessions_snapshot`.
 * @returns snapshot con todos los campos de `SnapshotDelta`.
 */
export function normalizeSnapshot(raw: RawSnapshot): SnapshotDelta {
  return { delta: false, history_rev: 0, history_epoch: 0, history_instance: 'legacy', panels_rev: '', ...raw };
}

/**
 * Conecta el canal del núcleo con los stores: aplica cada `SyncMsg`, pide lo que falta de la sesión
 * visible y sondea a 500 ms cuando el servicio es antiguo.
 */
export class SyncController {
  private stop: (() => void) | null = null;
  private visible: string | null = null;
  private poll: ReturnType<typeof setInterval> | undefined;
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
    clearInterval(this.poll);
    this.poll = undefined;
  }

  /**
   * Aplica un mensaje del núcleo a los stores.
   *
   * @param msg mensaje del canal único.
   */
  handle(msg: SyncMsg): void {
    const { connection, sessions, missions, panels, chat, interactions } = this.s;
    switch (msg.type) {
      case 'status':
        connection.set(msg.data);
        this.syncPolling();
        break;
      case 'sessions': sessions.set(msg.data); break;
      case 'delta': this.applySnapshot(msg.data.session, msg.data.snapshot); break;
      case 'panels': {
        const view = toPanels(msg.data.panels);
        if (view) panels.set(msg.data.session, view, msg.data.panels_rev, msg.data.panels);
        break;
      }
      case 'missions': missions.set(msg.data); break;
      case 'resync':
        if (msg.data.session === null) {
          chat.drop(null);
          interactions.clear();
          panels.clear();
        } else {
          chat.drop(msg.data.session);
        }
        if (this.visible && (msg.data.session === null || msg.data.session === this.visible)) void this.fetch(this.visible);
        break;
    }
  }

  /**
   * Cambia la sesión visible: el núcleo empuja sus cambios y, si no hay copia local, se pide el snapshot.
   *
   * @param session sesión visible, o `null` si no hay ninguna.
   */
  async show(session: string | null): Promise<void> {
    this.visible = session;
    try {
      if (session) this.s.chat.touch(session);
      await this.ipc.call('set_visible_session', { session });
      if (session && !this.s.chat.has(session)) await this.fetch(session);
    } catch (e) {
      this.onError(e as Error);
    }
  }

  /** Pide el snapshot de una sesión (incremental si ya hay copia) y lo aplica. */
  async fetch(session: string): Promise<void> {
    try {
      const legacy = this.s.connection.legacy;
      const params = legacy ? { session } : { session, ...this.s.chat.syncParams(session), panels_rev: this.s.panels.rev(session) };
      this.applySnapshot(session, normalizeSnapshot(await this.ipc.call('sessions_snapshot', params)));
    } catch (e) {
      this.onError(e as Error);
    }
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

  private applySnapshot(session: string, snapshot: SnapshotDelta): void {
    const { chat, interactions, sessions, panels } = this.s;
    if (chat.apply(session, snapshot, this.visible) === 'stale') return;
    interactions.set(session, snapshot.interactions);
    sessions.upsert(snapshot.summary);
    sessions.setMeta(session, { model: snapshot.model, permissionMode: snapshot.permission_mode, collaborationMode: snapshot.collaboration_mode });
    const view = snapshot.panels === undefined ? null : toPanels(snapshot.panels);
    if (view && snapshot.panels !== undefined) panels.set(session, view, snapshot.panels_rev, snapshot.panels);
  }

  private syncPolling(): void {
    const needed = this.s.connection.legacy;
    if (needed && this.poll === undefined) {
      this.poll = setInterval(() => {
        if (this.visible) void this.fetch(this.visible);
      }, LEGACY_POLL_MS);
    } else if (!needed && this.poll !== undefined) {
      clearInterval(this.poll);
      this.poll = undefined;
    }
  }
}
