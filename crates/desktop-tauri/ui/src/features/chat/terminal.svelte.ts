/** Terminal de la persona: historial por sesión y un disparo en curso. No pasa por el agente. */
import { IpcError } from '../../lib/ipc/client.ts';
import { rt } from '../../lib/stores/index.ts';

export interface ShellRun {
  id: string;
  command: string;
  cwd: string;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  canceled: boolean;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
  at: number;
  error?: string;
}

const HISTORY_MAX = 80;

function newJob(): string {
  return `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Estado de un disparo a partir de la respuesta del núcleo.
 *
 * @param command texto enviado.
 * @param cwd carpeta del proyecto.
 * @param result salida del comando.
 */
export function runFromResult(command: string, cwd: string, result: {
  job: string; stdout: string; stderr: string; exit_code: number | null;
  canceled: boolean; timed_out: boolean; truncated: boolean; duration_ms: number;
}): ShellRun {
  return {
    id: result.job, command, cwd, stdout: result.stdout, stderr: result.stderr, exitCode: result.exit_code,
    canceled: result.canceled, timedOut: result.timed_out, truncated: result.truncated,
    durationMs: result.duration_ms, at: Date.now(),
  };
}

/** Cómo cerró el disparo, para el rotulo de la fila. */
export function runStatus(run: ShellRun): { tone: 'ok' | 'warn' | 'danger'; label: string } {
  if (run.error) return { tone: 'danger', label: run.error };
  if (run.canceled) return { tone: 'warn', label: 'cancelado' };
  if (run.timedOut) return { tone: 'warn', label: 'tiempo agotado' };
  if (run.exitCode === 0) return { tone: 'ok', label: '0' };
  if (run.exitCode === null) return { tone: 'warn', label: 'sin código' };
  return { tone: 'danger', label: String(run.exitCode) };
}

export class TerminalStore {
  open = $state(false);
  focused = $state(false);
  draft = $state('');
  /** Job del disparo en curso, o `null`. */
  running = $state<string | null>(null);
  /** Historial por sesión (el más reciente al final). */
  history = $state.raw<ReadonlyMap<string, readonly ShellRun[]>>(new Map());
  /** Índice en la lista de comandos previos (−1 = borrador actual). */
  histIndex = $state(-1);
  #held = '';

  runs(session: string): readonly ShellRun[] {
    return this.history.get(session) ?? [];
  }

  toggle(): void {
    this.open = !this.open;
    if (!this.open) this.focused = false;
  }

  /**
   * Abre el dock y deja `command` listo para enviar (o lo lanza si `runNow`).
   *
   * @param session sesión activa.
   * @param cwd carpeta del proyecto.
   * @param command texto a ejecutar.
   * @param runNow si es `true`, lo lanza en cuanto el dock está abierto.
   */
  prepare(session: string, cwd: string, command: string, runNow: boolean): void {
    this.open = true;
    this.draft = command;
    this.histIndex = -1;
    if (runNow) void this.run(session, cwd);
  }

  /**
   * Lanza el borrador en `cwd`. Un disparo nuevo cancela el anterior.
   *
   * @returns `false` si no hay texto o ya hay uno en curso con el mismo job.
   */
  async run(session: string, cwd: string): Promise<boolean> {
    const command = this.draft.trim();
    if (!command || !cwd) return false;
    const job = newJob();
    this.running = job;
    this.draft = '';
    this.histIndex = -1;
    this.#held = '';
    try {
      const result = await rt().ipc.call('shell_run', { cwd, command, job });
      this.push(session, runFromResult(command, cwd, result));
    } catch (e) {
      const message = e instanceof IpcError ? e.message : 'no se pudo ejecutar el comando';
      this.push(session, {
        id: job, command, cwd, stdout: '', stderr: '', exitCode: null, canceled: false, timedOut: false,
        truncated: false, durationMs: 0, at: Date.now(), error: message,
      });
    } finally {
      if (this.running === job) this.running = null;
    }
    return true;
  }

  /**
   * Cancela el disparo en curso.
   *
   * @returns `true` si había uno.
   */
  async cancel(): Promise<boolean> {
    const job = this.running;
    if (!job) return false;
    try {
      await rt().ipc.call('shell_cancel', { job });
    } catch {
      return false;
    }
    return true;
  }

  /**
   * Si el dock tiene foco y hay un disparo, Ctrl+C lo cancela en vez de interrumpir al agente.
   *
   * @returns `true` si se consumió la tecla.
   */
  consumeInterrupt(): boolean {
    if (!this.open || !this.focused || !this.running) return false;
    void this.cancel();
    return true;
  }

  /**
   * Recorre los comandos previos de la sesión (↑ atrás, ↓ adelante).
   *
   * @param session sesión.
   * @param direction −1 hacia atrás, +1 hacia el borrador.
   */
  recall(session: string, direction: -1 | 1): void {
    const cmds = this.runs(session).map((r) => r.command);
    if (cmds.length === 0) return;
    if (this.histIndex < 0) this.#held = this.draft;
    const next = this.histIndex < 0 ? cmds.length - 1 : this.histIndex + direction;
    if (next < 0) {
      this.histIndex = 0;
      this.draft = cmds[0] ?? '';
      return;
    }
    if (next >= cmds.length) {
      this.histIndex = -1;
      this.draft = this.#held;
      return;
    }
    this.histIndex = next;
    this.draft = cmds[next] ?? '';
  }

  private push(session: string, run: ShellRun): void {
    const prev = this.history.get(session) ?? [];
    const next = [...prev, run].slice(-HISTORY_MAX);
    const map = new Map(this.history);
    map.set(session, next);
    this.history = map;
  }
}

export const terminal = new TerminalStore();
