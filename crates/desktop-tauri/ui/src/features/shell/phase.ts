/**
 * Fase de una sesión: el estado del servicio corregido con lo pendiente de la persona. Una única derivación para
 * cabecera, pestañas, árbol, `StatusMark`, mascota y panel, igual que la TUI (`boxes.rs`: un permiso o una pregunta
 * pendientes muestran «esperando», no «trabajando»).
 */
import { connection, interactions } from '../../lib/stores/index.ts';
import type { SessionStatus } from '../../lib/types.ts';
import { confirmedPhase, type Phase } from './session-end.ts';

/** Estados en que la sesión ya no puede esperar a nadie: una interacción vieja no los cambia. */
const FINISHED: ReadonlySet<SessionStatus> = new Set(['interrupted', 'ended']);

/**
 * Cuántas interacciones esperan a la persona; una sesión que espera sin datos cargados cuenta como una.
 *
 * @param known interacciones pendientes conocidas.
 * @param status estado de la sesión según el servicio.
 */
export function pendingCount(known: number, status: SessionStatus | undefined): number {
  if (known > 0) return known;
  return status === 'waiting' ? 1 : 0;
}

/**
 * Estado que se muestra: `waiting` si hay algo pendiente y la sesión sigue viva; si no, el del servicio.
 *
 * @param status estado de la sesión según el servicio.
 * @param pending interacciones pendientes (permiso, plan o pregunta).
 */
export function phaseOf(status: SessionStatus, pending: number): SessionStatus {
  return pending > 0 && !FINISHED.has(status) ? 'waiting' : status;
}

/** Interacciones pendientes de una sesión (lee el store: reactivo dentro de plantillas y `$derived`). */
export function sessionPending(id: string, status: SessionStatus): number {
  return pendingCount(interactions.list(id).length, status);
}

/** Fase mostrable de una sesión (lee el store: reactivo dentro de plantillas y `$derived`). */
export function sessionPhase(id: string, status: SessionStatus): SessionStatus {
  return phaseOf(status, sessionPending(id, status));
}

/**
 * Fase que se pinta: la de `sessionPhase`, pero `unknown` (atenuada) para lo vivo mientras el enlace está en
 * `reconnecting` u `offline`, porque ese `busy` ya no está confirmado. Vuelve sola con el siguiente resync.
 *
 * @param id sesión.
 * @param status estado de la sesión según el último dato recibido.
 */
export function shownPhase(id: string, status: SessionStatus): Phase {
  return confirmedPhase(sessionPhase(id, status), !connection.linkLost);
}
