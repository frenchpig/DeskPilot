/**
 * Limpieza de worktrees (`worktrees_cleanup_v1`): simulación (`dry_run`), selección de los removibles y retiro (`apply`)
 * con el token de la simulación. El servicio nunca fuerza: lo sucio o sin fusionar llega como no removible con su motivo.
 */
import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { CleanupItem, CleanupResult } from '../../lib/ipc/gen/index.ts';

export type CleanupPhase = 'idle' | 'loading' | 'ready' | 'applying';

/** Aviso cuando el token ya no vale porque los worktrees cambiaron entre la simulación y la confirmación. */
export const CONFLICT_NOTICE = 'Los worktrees cambiaron desde la última lectura. Se releyeron: revisa la selección y vuelve a confirmar.';

/** Aviso cuando el servicio tiene demasiadas limpiezas pendientes (`busy`): no es un cambio de estado, solo hay que esperar. */
export const BUSY_NOTICE = 'El servicio tiene demasiadas limpiezas de worktrees en curso. Espera unos segundos y vuelve a intentarlo.';

/** Petición en curso: se descarta su respuesta si ya no es la vigente (otra sesión, `reset` o una petición nueva). */
interface Ticket {
  readonly session: string;
}

/**
 * Texto corto del estado de la rama de un retiro.
 *
 * @param r resultado de un retiro.
 * @returns `''` si falló; si no, si la rama se borró o se conservó.
 */
export function branchNote(r: CleanupResult): string {
  if (!r.ok) return '';
  return r.branch_deleted ? 'rama borrada' : 'rama conservada';
}

/** Estado y acciones del diálogo de limpieza. */
export class WorktreeCleanup {
  phase = $state<CleanupPhase>('idle');
  items = $state.raw<readonly CleanupItem[]>([]);
  base = $state<string | null>(null);
  results = $state.raw<readonly CleanupResult[]>([]);
  /** Rutas marcadas (siempre removibles del plan vigente). */
  picked = $state.raw<ReadonlySet<string>>(new Set());
  error = $state<string | null>(null);
  notice = $state<string | null>(null);
  private token = '';
  private ticket: Ticket | null = null;

  /** Sesión de la petición en curso, o `null` si no hay ninguna vigente. */
  get requestSession(): string | null {
    return this.ticket?.session ?? null;
  }

  /** Cuántos worktrees se pueden retirar según el plan vigente. */
  get removable(): number {
    return this.items.filter((i) => i.removable).length;
  }

  /** Si la confirmación tiene algo que enviar ahora. */
  get canApply(): boolean {
    return this.phase === 'ready' && this.picked.size > 0 && this.token !== '';
  }

  /**
   * Marca o desmarca un worktree; los no removibles no se marcan.
   *
   * @param path carpeta del worktree.
   */
  toggle(path: string): void {
    if (this.phase !== 'ready') return;
    const item = this.items.find((i) => i.path === path);
    if (!item?.removable) return;
    const next = new Set(this.picked);
    if (!next.delete(path)) next.add(path);
    this.picked = next;
  }

  /** Olvida el plan, la selección y los resultados (se cerró el diálogo o cambió la sesión). */
  reset(): void {
    this.phase = 'idle';
    this.items = [];
    this.base = null;
    this.results = [];
    this.picked = new Set();
    this.error = null;
    this.notice = null;
    this.token = '';
    this.ticket = null;
  }

  /**
   * Abre la petición de `session`, o `null` si ya hay otra de la misma sesión en curso.
   * Si la que está en curso es de otra sesión, queda obsoleta: se descarta su respuesta y se parte de cero.
   */
  private begin(session: string, keepResults: boolean): Ticket | null {
    const busy = this.phase === 'loading' || this.phase === 'applying';
    if (busy && this.ticket?.session === session) return null;
    if (!keepResults || busy) this.reset();
    this.ticket = { session };
    return this.ticket;
  }

  /** Mensaje de un fallo: `busy` y `conflict` tienen texto propio; el resto, el del servicio. */
  private describe(failure: { code: string; message: string }): string {
    return failure.code === 'busy' ? BUSY_NOTICE : failure.message;
  }

  /**
   * Simula la limpieza y deja el plan listo para marcar. No toca el disco. Descarta la respuesta si, mientras
   * esperaba, se cambió de sesión o se reinició el estado.
   *
   * @param ipc cliente.
   * @param session sesión cuyo repositorio se evalúa.
   * @param keepResults conserva los resultados y avisos de un retiro anterior.
   */
  async plan(ipc: IpcClient, session: string, keepResults = false): Promise<void> {
    const ticket = this.begin(session, keepResults);
    if (!ticket) return;
    this.phase = 'loading';
    this.error = null;
    try {
      const reply = await ipc.call('worktrees_cleanup', { session, mode: 'dry_run' });
      if (this.ticket !== ticket) return;
      this.items = reply.items;
      this.base = reply.base;
      this.token = reply.token ?? '';
      this.picked = new Set([...this.picked].filter((p) => reply.items.some((i) => i.path === p && i.removable)));
    } catch (e) {
      if (this.ticket !== ticket) return;
      this.error = this.describe(toIpcError(e));
      this.token = '';
    }
    if (this.ticket === ticket) this.phase = 'ready';
  }

  /**
   * Retira los worktrees marcados con el token de la simulación. Ante `conflict` relee el plan y avisa; tras un
   * retiro relee el plan para que la lista refleje lo que quedó.
   *
   * @param ipc cliente.
   * @param session sesión del repositorio.
   * @returns `true` si el servicio aceptó la petición (aunque alguna ruta haya fallado).
   */
  async apply(ipc: IpcClient, session: string): Promise<boolean> {
    if (!this.canApply || this.ticket?.session !== session) return false;
    const paths = [...this.picked];
    const ticket: Ticket = { session };
    this.ticket = ticket;
    this.phase = 'applying';
    this.error = null;
    this.notice = null;
    this.results = [];
    try {
      const reply = await ipc.call('worktrees_cleanup', { session, mode: 'apply', paths, token: this.token });
      if (this.ticket !== ticket) return false;
      this.results = reply.results;
      this.picked = new Set();
      this.phase = 'ready';
      await this.plan(ipc, session, true);
      return true;
    } catch (e) {
      if (this.ticket !== ticket) return false;
      const failure = toIpcError(e);
      this.phase = 'ready';
      if (failure.code === 'conflict') {
        this.notice = CONFLICT_NOTICE;
        await this.plan(ipc, session, true);
      } else {
        this.error = this.describe(failure);
      }
      return false;
    }
  }
}

export const cleanup = new WorktreeCleanup();
