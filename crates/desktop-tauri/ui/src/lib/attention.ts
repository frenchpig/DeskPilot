/**
 * Señales de «te necesitan» fuera de la vista: título de la ventana con el contador, aviso del sistema y destello de la
 * barra de tareas cuando una sesión pasa a esperar permiso o respuesta y la app no tiene el foco.
 */
import { sessionPhase } from '../features/shell/phase.ts';
import type { SessionSummary } from './types.ts';

export const APP_TITLE = 'DeskPilot';

/**
 * Título de la ventana.
 *
 * @param waiting sesiones que esperan a la persona.
 * @param unseen sesiones terminadas aún no vistas.
 * @param working sesiones trabajando (turno principal o subagentes); las que esperan no cuentan.
 * @returns «DeskPilot», «(N) esperando · Agent Team», «M trabajando · Agent Team» o «(N) esperando · M trabajando · Agent Team».
 */
export function titleFor(waiting: number, unseen = 0, working = 0): string {
  const parts = [waiting > 0 ? `(${waiting}) esperando` : unseen > 0 ? `(${unseen}) listo` : '', working > 0 ? `${working} trabajando` : '', APP_TITLE];
  return parts.filter(Boolean).join(' · ');
}

/**
 * Sesiones trabajando: el turno principal o algún subagente siguen en curso. Usa la fase mostrable, de modo que una
 * sesión `busy` con un permiso pendiente cuenta como «esperando» y no como «trabajando».
 */
export function workingSessions(list: readonly SessionSummary[]): SessionSummary[] {
  return list.filter((s) => sessionPhase(s.id, s.status) === 'busy');
}

/** Sesiones que esperan a la persona (permiso, pregunta o aprobación de plan), aunque el servicio las marque `busy`. */
export function waitingSessions(list: readonly SessionSummary[]): SessionSummary[] {
  return list.filter((s) => sessionPhase(s.id, s.status) === 'waiting');
}

/**
 * Sesiones que acaban de empezar a esperar.
 *
 * @param before ids que ya esperaban.
 * @param now sesiones que esperan ahora.
 */
export function newlyWaiting(before: ReadonlySet<string>, now: readonly SessionSummary[]): SessionSummary[] {
  return now.filter((s) => !before.has(s.id));
}

/** Texto del aviso del sistema para una sesión que espera. */
export function waitingMessage(s: Pick<SessionSummary, 'label' | 'project'>): string {
  return `${s.label} (${s.project}) necesita tu respuesta.`;
}

/** Aviso del sistema, si el navegador lo permite; nunca lanza (sin permiso no hay aviso). */
export async function notifyWaiting(s: Pick<SessionSummary, 'label' | 'project'>): Promise<void> {
  try {
    if (typeof Notification === 'undefined' || Notification.permission === 'denied') return;
    if (Notification.permission === 'default' && (await Notification.requestPermission()) !== 'granted') return;
    new Notification(APP_TITLE, { body: waitingMessage(s), tag: 'agent-team-waiting', silent: false });
  } catch {
    // Sin permiso o sin soporte: queda el título y el destello de la barra de tareas.
  }
}

/** Hace destellar el botón de la barra de tareas (solo dentro de la app de escritorio). */
export async function flashTaskbar(): Promise<void> {
  if (!('__TAURI_INTERNALS__' in globalThis)) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().requestUserAttention(2);
  } catch {
    // Sin ventana o sin permiso: no hay destello.
  }
}
