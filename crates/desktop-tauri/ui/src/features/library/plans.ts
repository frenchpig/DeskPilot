import { newRequestId, toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import type { SessionCommand, SnapshotDelta } from '../../lib/ipc/types.ts';
import type { JsonValue, SessionSummary } from '../../lib/types.ts';

/** Plan que la sesión ya tiene abierto (el borrador de `CreatePlan` o un archivo cargado con `LoadPlan`). */
export interface SessionPlan {
  markdown: string;
  /** Archivo del plan; `null` si es un borrador sin archivo. */
  path: string | null;
}

/** Qué plan se quiere implementar. */
export type PlanTarget =
  | { kind: 'own' }
  | { kind: 'file'; path: string; /** El archivo salió de la lista cargada para la carpeta de la sesión. */ listed: boolean };

/** Resultado de intentar implementar un plan. */
export type ImplementOutcome =
  | { ok: true }
  | { ok: false; kind: 'blocked' | 'conflict' | 'failed'; message: string };

/** Entrada de la comprobación previa. */
export interface GateInput {
  session: SessionSummary | null;
  /** Carpeta del proyecto para la que se cargó la lista de planes. */
  scopeCwd: string | null;
  target: PlanTarget;
}

const BUSY: ReadonlySet<SessionSummary['status']> = new Set(['busy', 'waiting', 'starting']);

/**
 * Extrae el plan propio de la sesión de los paneles del servicio (`plan_markdown` y `plan_path`).
 *
 * @param panels `snapshot.panels`, JSON libre.
 * @returns el plan, o `null` si la sesión no tiene ninguno abierto.
 */
export function parseSessionPlan(panels: JsonValue | undefined): SessionPlan | null {
  if (typeof panels !== 'object' || panels === null || Array.isArray(panels)) return null;
  const { plan_markdown: markdown, plan_path: path } = panels as Record<string, JsonValue | undefined>;
  if (typeof markdown !== 'string' || markdown.trim() === '') return null;
  return { markdown, path: typeof path === 'string' && path !== '' ? path : null };
}

/**
 * Decide si se puede implementar un plan en la sesión activa. `i`, `y` y Enter del visor pasan por aquí:
 * solo vale el plan de esta sesión o un archivo de la lista que se cargó para su propia carpeta, nunca uno de otro proyecto.
 *
 * @param input sesión, carpeta de la lista y plan elegido.
 * @returns `null` si se puede, o el motivo para mostrar al usuario.
 */
export function planBlockReason({ session, scopeCwd, target }: GateInput): string | null {
  if (!session) return 'No hay una sesión abierta a la que pedírselo.';
  if (session.status === 'ended') return 'La sesión terminó: reiníciala para implementar el plan.';
  if (BUSY.has(session.status)) return 'Espera a que termine el turno o responde la interacción pendiente.';
  if (target.kind === 'own') return null;
  if (scopeCwd !== session.cwd) return 'Este plan es de otro proyecto: abre la lista desde la sesión donde lo quieres implementar.';
  if (!target.listed) return 'El plan no está en la lista de esta sesión.';
  return null;
}

/**
 * Lee el plan propio de una sesión.
 *
 * @param ipc cliente.
 * @param session id de la sesión.
 * @returns el plan abierto y la revisión de la sesión, o el plan `null` si no tiene.
 * @throws IpcError si el servicio rechaza la lectura.
 */
export async function readSessionPlan(ipc: IpcClient, session: string): Promise<{ plan: SessionPlan | null; revision: number }> {
  const snapshot: SnapshotDelta = await ipc.call('sessions_snapshot', { session });
  return { plan: parseSessionPlan(snapshot.panels), revision: snapshot.summary.revision };
}

/**
 * Implementa un plan en la sesión activa: abre el archivo si hace falta (`LoadPlan`), relee la revisión
 * vigente y pide la implementación con `expected_revision` para que el servicio rechace un plan cambiado.
 *
 * @param ipc cliente.
 * @param input sesión, carpeta de la lista y plan elegido.
 * @returns el resultado; un rechazo del servicio vuelve como `failed` o `conflict`, nunca como excepción.
 */
export async function implementPlan(ipc: IpcClient, input: GateInput): Promise<ImplementOutcome> {
  const blocked = planBlockReason(input);
  if (blocked || !input.session) return { ok: false, kind: 'blocked', message: blocked ?? '' };
  const session = input.session.id;
  const command = (c: SessionCommand) => ipc.call('session_command', { request_id: newRequestId(), command: c });
  try {
    if (input.target.kind === 'file') await command({ type: 'load_plan', data: { session, path: input.target.path } });
    const { plan, revision } = await readSessionPlan(ipc, session);
    if (!plan) return { ok: false, kind: 'blocked', message: 'La sesión ya no tiene un plan abierto.' };
    await command({ type: 'implement_plan', data: { session, expected_revision: revision } });
    return { ok: true };
  } catch (e) {
    const error = toIpcError(e);
    return { ok: false, kind: error.code === 'conflict' ? 'conflict' : 'failed', message: error.message };
  }
}
