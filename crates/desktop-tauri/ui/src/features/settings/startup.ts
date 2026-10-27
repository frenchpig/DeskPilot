import type { IpcClient } from '../../lib/ipc/client.ts';

/** Intervalo entre sondeos de `startup_check` mientras la verificación sigue en curso. */
export const POLL_MS = 400;
/** Sondeos máximos antes de rendirse (la verificación real tarda unos segundos). */
export const MAX_POLLS = 150;

export type StepState = 'pending' | 'checking' | 'ok' | 'issues';

/** Una parte de la instalación (skills, reglas, agentes, hooks, MCP). */
export interface StartupStep {
  name: string;
  state: StepState;
  /** Cambios aplicados; siempre 0 cuando solo se planifica. */
  applied: number;
  /** Cosas ajenas que la verificación no toca. */
  foreign: string[];
  errors: string[];
}

/** Avance de `startup_check`. */
export interface StartupView {
  ready: boolean;
  /** Solo planifica: no escribió nada en `~/.claude`, `~/.codex` ni `~/.cursor`. */
  dryRun: boolean;
  steps: StartupStep[];
  notes: string[];
  failed: string | null;
  summary: string | null;
}

/** Prefijo con que el servicio avisa de un cambio pendiente cuando solo planifica. */
const PENDING_PREFIX = 'pendiente: ';

const STATES: readonly StepState[] = ['pending', 'checking', 'ok', 'issues'];

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []);

/**
 * Valida y tipa la respuesta de `startup_check`.
 *
 * @param raw respuesta sin tipar.
 * @returns el avance.
 * @throws Error si no tiene la forma esperada.
 */
export function parseStartup(raw: unknown): StartupView {
  if (!isObj(raw) || typeof raw.ready !== 'boolean' || !Array.isArray(raw.steps)) throw new Error('respuesta de verificación inválida');
  const steps = raw.steps.flatMap((s): StartupStep[] => {
    if (!isObj(s) || typeof s.name !== 'string') return [];
    const state = STATES.find((x) => x === s.state) ?? 'pending';
    return [{ name: s.name, state, applied: typeof s.applied === 'number' ? s.applied : 0, foreign: texts(s.foreign), errors: texts(s.errors) }];
  });
  return {
    ready: raw.ready,
    dryRun: raw.dry_run !== false,
    steps,
    notes: texts(raw.notes),
    failed: typeof raw.failed === 'string' ? raw.failed : null,
    summary: typeof raw.summary === 'string' ? raw.summary : null,
  };
}

/**
 * Cambios que aplicaría una verificación de solo planificación.
 *
 * @param view avance.
 * @returns los textos de cada cambio pendiente, sin el prefijo.
 */
export function pendingChanges(view: StartupView): string[] {
  return view.notes.filter((n) => n.startsWith(PENDING_PREFIX)).map((n) => n.slice(PENDING_PREFIX.length));
}

/**
 * Avisos que no son cambios pendientes.
 *
 * @param view avance.
 */
export function otherNotes(view: StartupView): string[] {
  return view.notes.filter((n) => !n.startsWith(PENDING_PREFIX));
}

/** Cambios aplicados en total. */
export function appliedCount(view: StartupView): number {
  return view.steps.reduce((sum, s) => sum + s.applied, 0);
}

/** Hay algo que el usuario debería leer: cambios, cosas ajenas, fallos o avisos. */
export function hasNews(view: StartupView): boolean {
  return view.failed !== null || view.notes.length > 0 || appliedCount(view) > 0 || view.steps.some((s) => s.state === 'issues');
}

/** Opciones de `runStartupCheck`. */
export interface RunOptions {
  /** `true` aplica los cambios; solo debe pedirse tras la confirmación explícita del usuario. */
  apply: boolean;
  onProgress?: (view: StartupView) => void;
  signal?: AbortSignal;
  pollMs?: number;
  maxPolls?: number;
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });

/**
 * Lanza `startup_check` y lo sondea hasta que termina. Con `apply: false` solo planifica.
 *
 * @param ipc cliente.
 * @param options modo, avance, cancelación y cadencia.
 * @returns el avance final; si se cancela o se agota el tiempo, el último recibido (`ready: false`).
 * @throws IpcError si el servicio rechaza la verificación (p. ej. hay otra en curso con otro modo).
 */
export async function runStartupCheck(ipc: IpcClient, { apply, onProgress, signal, pollMs = POLL_MS, maxPolls = MAX_POLLS }: RunOptions): Promise<StartupView> {
  let view = parseStartup(await ipc.call('startup_check', { apply }));
  onProgress?.(view);
  for (let polls = 1; !view.ready && polls < maxPolls && !signal?.aborted; polls += 1) {
    await wait(pollMs, signal);
    if (signal?.aborted) break;
    view = parseStartup(await ipc.call('startup_check', { apply }));
    onProgress?.(view);
  }
  return view;
}
