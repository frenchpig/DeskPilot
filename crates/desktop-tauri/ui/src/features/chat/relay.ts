/** Relevo automático de sesión: textos, cuenta atrás y marca del medidor, sin DOM ni stores. */
import type { RelayInfo, SessionSummary } from '../../lib/ipc/gen/index.ts';
import type { GaugeMark } from '../panels/model.ts';

/** Papel de una sesión en una cadena de relevos: `from` fue relevada, `to` tomó el relevo. */
export type RelayRole = 'from' | 'to';

/**
 * Papel de la sesión en la cadena de relevos.
 *
 * @param relay estado de relevo del resumen de la sesión.
 * @returns `from` si ya fue relevada, `to` si es la que continúa el trabajo, `null` si no forma parte de una cadena.
 */
export function relayRole(relay: RelayInfo | null | undefined): RelayRole | null {
  if (relay?.to) return 'from';
  if (relay?.from) return 'to';
  return null;
}

/**
 * Etiqueta de una sesión en pestañas y árbol: las de una cadena de relevos llevan «↻».
 *
 * @param label nombre de la sesión.
 * @param relay estado de relevo de la sesión.
 */
export function relayLabel(label: string, relay: RelayInfo | null | undefined): string {
  return relayRole(relay) ? `↻ ${label}` : label;
}

/**
 * Segundos que faltan para que acabe la gracia del relevo.
 *
 * @param deadline epoch en ms del fin de la gracia.
 * @param nowMs epoch actual en ms.
 * @returns segundos enteros, redondeados hacia arriba y nunca negativos.
 */
export function graceSecs(deadline: number, nowMs: number): number {
  return Math.max(0, Math.ceil((deadline - nowMs) / 1000));
}

/** Aviso que se muestra de un relevo; `null` si no hay nada que decir. */
export interface RelayNotice {
  /** Texto visible; en la gracia lleva la cuenta atrás, que cambia cada segundo. */
  text: string;
  /** Texto para lectores de pantalla: no cambia mientras dura la fase. */
  announce: string;
  tone: 'info' | 'danger';
  /** «Quedarme aquí»: solo durante la gracia. */
  cancelable: boolean;
  /** «Reintentar»: solo si el relevo falló. */
  retryable: boolean;
  /** «Descartar»: solo si el relevo falló. */
  dismissable: boolean;
  /** El traspaso está en marcha: la región se marca como ocupada. */
  busy: boolean;
}

const NO_ACTIONS = { cancelable: false, retryable: false, dismissable: false, busy: false } as const;

/**
 * Texto del aviso de relevo según su fase.
 *
 * @param relay estado de relevo de la sesión activa.
 * @param nowMs epoch actual en ms, para la cuenta atrás.
 * @returns el aviso, o `null` si el relevo está en reposo.
 */
export function relayNotice(relay: RelayInfo | null | undefined, nowMs: number): RelayNotice | null {
  if (!relay) return null;
  if (relay.state === 'armed') {
    const secs = relay.deadline === null ? 0 : graceSecs(relay.deadline, nowMs);
    const announce = 'El contexto está casi lleno. Pasaré a una sesión nueva y cerraré esta; puedes quedarte aquí.';
    return { ...NO_ACTIONS, text: `Paso a una sesión nueva en ${secs} s y cierro esta.`, announce, tone: 'info', cancelable: true };
  }
  if (relay.state === 'handoff') {
    const text = 'Preparando el traspaso a una sesión nueva…';
    return { ...NO_ACTIONS, text, announce: text, tone: 'info', busy: true };
  }
  if (relay.state === 'failed') {
    const text = `No se pudo relevar: ${relay.reason ?? 'sin detalle'}. Sigues en esta sesión.`;
    return { ...NO_ACTIONS, text, announce: text, tone: 'danger', retryable: true, dismissable: true };
  }
  if (relay.state === 'done' && relay.to) {
    const text = 'Esta sesión ya se relevó a una sesión nueva: el trabajo sigue allí.';
    return { ...NO_ACTIONS, text, announce: text, tone: 'info' };
  }
  return null;
}

/** Ficha corta de una pestaña o fila con un relevo en curso o fallido. */
export interface RelayChip {
  text: string;
  tone: 'info' | 'danger';
}

/**
 * Ficha que avisa en pestañas y árbol de un relevo en curso o fallido, también cuando la sesión no está a la vista.
 *
 * @param relay estado de relevo de la sesión.
 * @returns la ficha, o `null` si no hay nada en curso que señalar.
 */
export function relayChip(relay: RelayInfo | null | undefined): RelayChip | null {
  if (relay?.state === 'armed' || relay?.state === 'handoff') return { text: 'Relevando', tone: 'info' };
  if (relay?.state === 'failed') return { text: 'Relevo fallido', tone: 'danger' };
  return null;
}

/**
 * Título de una sesión que continúa a otra.
 *
 * @param relay estado de relevo de la sesión.
 * @param sessions sesiones conocidas, para nombrar la relevada.
 * @returns «Continúa «…»», o `null` si la sesión no continúa a ninguna.
 */
export function relayContinuesTitle(relay: RelayInfo | null | undefined, sessions: readonly { id: string; label: string }[]): string | null {
  if (relayRole(relay) !== 'to') return null;
  const label = sessions.find((s) => s.id === relay?.from)?.label;
  return label ? `Continúa «${label}»` : 'Continúa otra sesión';
}

/**
 * Texto del aviso que sigue al cambio automático a la sesión nueva.
 *
 * @param label etiqueta de la sesión nueva.
 */
export function relayedText(label: string): string {
  return `Contexto relevado a «${label}»`;
}

/**
 * Por qué no se puede relevar ahora la sesión.
 *
 * @param summary resumen de la sesión activa.
 * @param busy `true` si el agente está en un turno.
 * @returns el motivo, o `null` si se puede pedir el relevo.
 */
export function relayBlockedReason(summary: SessionSummary, busy: boolean): string | null {
  if (summary.relay?.to) return 'Esta sesión ya fue relevada';
  if (summary.relay?.state === 'armed' || summary.relay?.state === 'handoff') return 'Ya hay un relevo en curso';
  if (summary.status === 'ended' || summary.status === 'interrupted') return 'La sesión no está activa';
  if (busy || summary.status === 'busy') return 'Espera a que termine el turno';
  return null;
}

/**
 * Marca del umbral de relevo sobre el medidor de contexto.
 *
 * @param relay estado de relevo de la sesión.
 * @param contextWindow ventana del modelo en tokens; 0 = no informada.
 * @returns la marca, o `null` sin umbral, sin ventana o con un umbral fuera de la barra.
 */
export function relayMark(relay: RelayInfo | null | undefined, contextWindow: number): GaugeMark | null {
  if (!relay || relay.at_tokens <= 0 || contextWindow <= 0 || relay.at_tokens > contextWindow) return null;
  return { at: relay.at_tokens / contextWindow, kind: 'relay', label: `Relevo de sesión a los ${relay.at_tokens.toLocaleString('es')} tokens` };
}
