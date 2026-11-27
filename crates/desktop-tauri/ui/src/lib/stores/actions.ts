import { newRequestId, toIpcError, type IpcClient, type IpcError } from '../ipc/client.ts';
import { FEATURES } from '../ipc/gate.ts';
import type { InteractionReply, SessionCommand } from '../ipc/types.ts';
import { permissionPayload, type AgentKind, type JsonValue } from '../types.ts';
import { SERVICE_COPY } from './connection.svelte.ts';
import { ACTION_NOTICE_MS, type PaletteStore } from './palette.svelte.ts';
import type { SyncStores } from './sync.ts';
import type { SyncController } from './sync.ts';

export type PermissionDecision = 'allow' | 'always' | 'deny';

/** Modos de permiso por los que cicla `perm_mode`. */
export const PERMISSION_MODES = ['default', 'plan', 'force'] as const;

/** Caracteres máximos de las instrucciones de compactación (el servicio recorta a lo mismo). */
export const COMPACT_INSTRUCTIONS_MAX = 500;

/**
 * Recorta un texto a `max` caracteres (puntos de código), nunca por la mitad de un par subrogado.
 *
 * @param text texto de entrada.
 * @param max máximo de caracteres.
 * @returns el texto, recortado si hacía falta.
 */
export function clipChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join('');
}

/**
 * Acciones del usuario sobre la sesión activa. Cada una es un `session_command` con `request_id`
 * propio (el servicio lo deduplica si se reintenta); los errores salen como aviso, no como excepción.
 */
export class Actions {
  constructor(
    private readonly ipc: IpcClient,
    private readonly s: SyncStores,
    private readonly sync: SyncController,
    private readonly palette: PaletteStore,
  ) {}

  private get session(): string | null {
    return this.s.sessions.activeId;
  }

  /** Motivo del último rechazo (lo muestra en línea quien envió la orden); `null` tras un éxito. */
  lastError: string | null = null;

  /**
   * Envía una orden, retomando la conversación si el usuario escribe en una sesión detenida.
   * @param command orden y sesión de destino, conservados aunque cambie la pestaña durante la recuperación.
   * @returns `true` si se aceptó; un fallo conserva el borrador y se muestra como error persistente.
   * No reintenta envíos rechazados ni de resultado incierto.
   */
  async run(command: SessionCommand): Promise<boolean> {
    try {
      if (command.type === 'send') {
        const session = command.data.session;
        const status = this.s.sessions.list.find((item) => item.id === session)?.status;
        if (status === 'interrupted' || status === 'ended') {
          await this.ipc.call('session_command', {
            request_id: newRequestId(), command: { type: 'restart', data: { session } },
          });
          await this.sync.fetch(session);
        }
      }
      await this.ipc.call('session_command', { request_id: newRequestId(), command });
      this.lastError = null;
      return true;
    } catch (e) {
      const error = toIpcError(e);
      if (this.rejectedByRestart(error)) {
        // Crear o reabrir una sesión mientras el servicio drena no es un fallo: basta reintentar al volver.
        this.lastError = SERVICE_COPY.retry;
        this.palette.say(this.lastError, ACTION_NOTICE_MS);
        return false;
      }
      this.lastError = error.message;
      this.palette.error(this.lastError);
      return false;
    }
  }

  /** El servicio rechazó la orden por estar reiniciándose (`conflict` mientras drena), no por un error de la orden. */
  private rejectedByRestart(error: IpcError): boolean {
    return error.code === 'conflict' && (this.s.connection.draining || /reiniciando/i.test(error.message));
  }

  async send(text: string): Promise<boolean> {
    const clean = text.trim();
    const session = this.session;
    if (!clean || !session) return false;
    return this.run({ type: 'send', data: { session, text: clean, attachments: [] } });
  }

  async interrupt(): Promise<boolean> {
    const session = this.session;
    return session ? this.run({ type: 'interrupt', data: { session } }) : false;
  }

  async restart(): Promise<boolean> {
    const session = this.session;
    return session ? this.run({ type: 'restart', data: { session } }) : false;
  }

  /**
   * Compacta el contexto de la sesión activa.
   *
   * @param instructions indicaciones para el resumen; se dejan en una línea y acotadas por caracteres (no por
   *   unidades UTF-16, para no partir un par subrogado). Claude las recibe en `/compact`; Codex las ignora (el
   *   servicio lo avisa en el chat) y Cursor no compacta. Si el servicio no anuncia `compact_instructions_v1`
   *   no se envían y se compacta sin ellas.
   */
  async compact(instructions?: string): Promise<boolean> {
    const session = this.session;
    if (!session) return false;
    const supported = this.s.connection.status.features.includes(FEATURES.compactInstructions);
    const guide = supported ? clipChars(instructions?.replace(/\s+/g, ' ').trim() ?? '', COMPACT_INSTRUCTIONS_MAX).trimEnd() : '';
    return this.run({ type: 'compact', data: guide ? { session, instructions: guide } : { session } });
  }

  /** Cicla el modo de permisos de la sesión activa (`perm_mode`). */
  async cyclePermissionMode(): Promise<boolean> {
    const session = this.session;
    if (!session) return false;
    const current = this.s.sessions.meta[session]?.permissionMode ?? 'default';
    const next = PERMISSION_MODES[(PERMISSION_MODES.indexOf(current as (typeof PERMISSION_MODES)[number]) + 1) % PERMISSION_MODES.length];
    return this.run({ type: 'set_permission_mode', data: { session, mode: next } });
  }

  async createSession(agent: AgentKind, cwd: string): Promise<boolean> {
    return this.run({ type: 'create', data: { agent, cwd, config: null, resume: null, options: null } });
  }

  /**
   * Resuelve el permiso pendiente de la sesión activa.
   *
   * @param decision permitir una vez, permitir siempre (aplica las reglas sugeridas) o denegar.
   * @returns `false` si no hay permiso pendiente o el servicio lo rechazó.
   */
  async resolvePermission(decision: PermissionDecision): Promise<boolean> {
    const head = this.pending('permission');
    if (!head) return false;
    const payload = permissionPayload(head);
    const reply: InteractionReply =
      decision === 'deny'
        ? { type: 'deny', data: { reason: 'Denegado desde el escritorio' } }
        : { type: 'allow', data: { updates: (decision === 'always' ? payload.suggestions : []) as JsonValue[] } };
    return this.resolve(head.id, head.revision, reply);
  }

  /** Responde la pregunta pendiente de la sesión activa. */
  async resolveAnswers(answers: Record<string, string[]>): Promise<boolean> {
    const head = this.pending('question');
    return head ? this.resolve(head.id, head.revision, { type: 'answers', data: { answers } }) : false;
  }

  private pending(kind: 'permission' | 'question') {
    const head = this.s.interactions.head(this.session);
    return head && head.kind === kind ? head : null;
  }

  /** Quita la interacción cuando el servicio confirma; si la rechaza, la conserva y vuelve a pedir el estado real. */
  private async resolve(id: string, revision: number, reply: InteractionReply): Promise<boolean> {
    const session = this.session as string;
    const ok = await this.run({ type: 'resolve', data: { session, interaction_id: id, expected_revision: revision, reply } });
    if (ok) this.s.interactions.set(session, this.s.interactions.list(session).filter((i) => i.id !== id));
    else await this.sync.fetch(session);
    return ok;
  }
}
