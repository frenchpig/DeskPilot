/**
 * Qué acciones admite una misión o una tarea en su estado actual y por qué (port de `src/mission_actions.rs`).
 * El servicio valida igualmente; esto solo decide qué botones se ofrecen y qué explicación se muestra.
 */
import { awaitsCard, COORDINATOR, stateClass } from './derive.ts';
import type { Mission, Task } from './model.ts';

export type Action =
  | 'approve' | 'pause' | 'resume' | 'cancel' | 'message' | 'accept' | 'followup'
  | 'retry' | 'retry_with' | 'retry_fresh' | 'switch_agent' | 'resolve' | 'skip' | 'open';

/** Si una acción está disponible y, si no, por qué. */
export interface Availability {
  allowed: boolean;
  why: string;
}

const OK: Availability = { allowed: true, why: '' };
const no = (why: string): Availability => ({ allowed: false, why });

/** Acciones de tarea en el orden en que se ofrecen. */
export const TASK_ACTIONS: readonly Action[] = ['retry', 'retry_with', 'retry_fresh', 'switch_agent', 'resolve', 'skip', 'open'];

const LABELS: Record<Action, string> = {
  approve: 'aprobar', pause: 'pausar', resume: 'reanudar', cancel: 'cancelar misión', message: 'replanificar',
  accept: 'aceptar y cerrar', followup: 'indicar al coordinador',
  retry: 'reintentar', retry_with: 'reintentar con indicaciones', retry_fresh: 'reintentar en sesión nueva', switch_agent: 'cambiar agente y reintentar',
  resolve: 'marcar como hecha', skip: 'saltar tarea', open: 'abrir sesión',
};

const EFFECTS: Record<Action, string> = {
  approve: 'empieza la ejecución del plan presentado',
  pause: 'no se despachan nuevos encargos; los turnos en marcha terminan',
  resume: 'vuelve a despachar encargos listos',
  cancel: 'interrumpe a los agentes; los cambios hechos se conservan',
  message: 'cancela lo pendiente y el coordinador replanifica con tu mensaje',
  accept: 'das el informe por bueno y la misión queda lista',
  followup: 'el coordinador recibe tu indicación y sigue en revisión; no cancela pendientes',
  retry: 'nuevo turno en la misma sesión; conserva cambios y contexto',
  retry_with: 'nuevo turno con lo que escribas como indicación',
  retry_fresh: 'nuevo turno sin el contexto anterior del agente',
  switch_agent: 'nuevo turno con otro proveedor o modelo',
  resolve: 'la das por terminada con tu resumen; sus dependientes arrancan',
  skip: 'se omite; sus dependientes arrancan sin su resultado',
  open: 'ves la conversación del agente en una pestaña',
};

/**
 * Motivos visibles de los botones no disponibles, en el orden dado.
 *
 * @param items pares (nombre del botón, disponibilidad).
 * @returns frases «Botón: motivo» solo de las acciones bloqueadas con motivo; los botones con el mismo motivo se agrupan.
 */
export function blockedNotes(items: readonly (readonly [string, Availability])[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const [label, a] of items) {
    if (a.allowed || a.why === '') continue;
    byReason.set(a.why, [...(byReason.get(a.why) ?? []), label]);
  }
  return [...byReason].map(([why, labels]) => `${labels.join(' y ')}: ${why}`);
}

/** Nombre corto para botones y menús. */
export function actionLabel(a: Action): string {
  return LABELS[a];
}

/** Qué pasa al elegirla, en una línea. */
export function actionEffect(a: Action): string {
  return EFFECTS[a];
}

/**
 * Disponibilidad de una acción de misión.
 *
 * @param m misión.
 * @param action acción pedida.
 * @param busy si algún turno de la misión sigue en marcha.
 */
export function missionAction(m: Mission, action: Action, busy: boolean): Availability {
  if (m.canceled) return no('la misión está cancelada');
  switch (action) {
    case 'approve':
      if (m.stage !== 'approval') return no('la misión no espera aprobación');
      return m.paused ? no('reanuda la misión antes de aprobar') : OK;
    case 'pause':
      if (m.paused) return no('ya está en pausa');
      return m.stage === 'done' ? no('la misión ya terminó') : OK;
    case 'cancel': return m.stage === 'done' ? no('la misión ya terminó') : OK;
    case 'resume': return m.paused ? OK : no('no está en pausa');
    case 'message': return busy ? no('pausa la misión y espera que terminen sus turnos') : OK;
    case 'accept':
      if (m.stage !== 'reviewing') return no('la misión no está en revisión');
      if (!m.paused) return no('la revisión no está en pausa');
      if (!m.report?.trim()) return no('no hay informe que aceptar');
      return busy ? no('espera que terminen sus turnos') : OK;
    case 'followup': return m.stage === 'reviewing' ? OK : no('la misión no está en revisión');
    default: return no('no es una acción de misión');
  }
}

/**
 * Disponibilidad de una acción sobre una tarea.
 *
 * @param m misión de la tarea.
 * @param t tarea.
 * @param action acción pedida.
 * @param active si su proceso sigue en marcha.
 */
export function taskAction(m: Mission, t: Task, action: Action, active: boolean): Availability {
  if (action === 'open') {
    if (active) return no('la tarea está en marcha; espera a que termine');
    return t.provider_session ? OK : no('aún no hay sesión del agente');
  }
  if (!TASK_ACTIONS.includes(action)) return no('no es una acción de tarea');
  if (m.canceled) return no('la misión está cancelada');
  if (active) return no('la tarea sigue en marcha');
  if (!['needs-human', 'failed'].includes(stateClass(t.status.state))) return no('solo se reintentan o cierran tareas detenidas o fallidas');
  if (awaitsCard(t.block)) return no('responde primero la tarjeta pendiente');
  if (t.stage !== m.stage) return no('la tarea es de una etapa anterior');
  const manual = action === 'resolve' || action === 'skip';
  if (manual && (t.member_id === COORDINATOR || t.stage !== 'executing')) return no('solo se cierran a mano tareas de ejecución de un miembro');
  return OK;
}
