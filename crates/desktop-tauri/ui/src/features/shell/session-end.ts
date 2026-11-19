/**
 * Cómo se presenta el fin (o el silencio) de una sesión. Un único mapeo motivo → texto y tono para `StatusMark`,
 * el árbol, la mascota y los avisos: solo `agent_crash` y `resume_failed` son fallos reales; cortar una sesión al
 * cerrar la app o reiniciar el servicio es una pausa, no un error.
 */
import type { EndReason, SessionStatus } from '../../lib/types.ts';

/** Gravedad del fin de una sesión: `fail` pide aviso de error; `calm` es una pausa o un fin normal. */
export type EndTone = 'fail' | 'calm';

/** Fase mostrable: el estado del servicio o `unknown` si el enlace está caído y nada está confirmado. */
export type Phase = SessionStatus | 'unknown';

/** Lo que de una sesión hace falta para presentar su fin o su silencio; los campos faltan con un servicio antiguo. */
export interface EndInfo {
  end_reason?: EndReason | null;
  end_detail?: string | null;
  silent_since?: number | null;
}

/** Matiz de la marca de estado respecto al estado base de la piel. */
export type MarkTone = 'fail' | 'paused' | 'silent' | 'unknown';

/** Lo que pinta `StatusMark`: el estado visual (el de la piel), el matiz, el texto propio y su tooltip. */
export interface MarkView {
  /**
   * Estado cuyo diseño usa la piel. La pausa y lo desconocido reutilizan `starting` (el aspecto apagado de cada piel):
   * `ended` suele dibujar un visto de «terminó bien», que no es lo que pasó.
   */
  s: SessionStatus;
  tone: MarkTone | null;
  /** Texto que sustituye al de la voz de la piel, o `null` para usar el habitual. */
  text: string | null;
  title: string | null;
}

const FAILURES: ReadonlySet<EndReason> = new Set<EndReason>(['agent_crash', 'resume_failed']);

const REASON_TEXT: Readonly<Record<EndReason, string>> = {
  agent_exit_ok: 'Terminó con normalidad',
  agent_crash: 'El agente falló',
  service_shutdown: 'Cortada al cerrar la app',
  service_restart: 'Reinicio del servicio',
  system_suspend: 'Cortada al suspender el equipo',
  user_interrupt: 'Interrumpida por ti',
  user_closed: 'Cerrada por ti',
  resume_failed: 'No se pudo reanudar',
  hibernated: 'Dormida',
  unknown: 'Interrumpida, motivo desconocido',
};

/** Aclaración de una sesión dormida: no es un fin, se despierta sola al escribirle. */
const HIBERNATED_TITLE = 'Dormida por inactividad para liberar memoria. Se reanuda sola al escribirle.';

/** Código o señal al inicio del detalle de un fallo: «código 1», «señal SIGKILL», «exit code 2», «signal 9». */
const CODE_IN_DETAIL = /^(?:exit(?:ed)?\s+)?(c[oó]digo|code|se[ñn]al|signal)\s*[:=]?\s*([\w-]+)/i;

/**
 * ¿El motivo es un fallo real?
 *
 * @param reason motivo del fin; `null` o ausente (servicio antiguo) no es fallo.
 */
export function isFailure(reason: EndReason | null | undefined): boolean {
  return reason != null && FAILURES.has(reason);
}

/**
 * Gravedad del fin: `fail` solo con `agent_crash` o `resume_failed`; todo lo demás, también lo desconocido, es `calm`.
 *
 * @param reason motivo del fin.
 */
export function endTone(reason: EndReason | null | undefined): EndTone {
  return isFailure(reason) ? 'fail' : 'calm';
}

/** «código 1» o «señal SIGKILL» extraído del detalle; `null` si no empieza así. */
function codeOf(detail: string | null | undefined): string | null {
  const found = detail ? CODE_IN_DETAIL.exec(detail.trim()) : null;
  if (!found) return null;
  const kind = /^se/i.test(found[1]) || /^signal$/i.test(found[1]) ? 'señal' : 'código';
  return `${kind} ${found[2]}`;
}

/**
 * Texto legible del fin de una sesión.
 *
 * @param status estado de la sesión.
 * @param info motivo y detalle del fin.
 * @returns «Cortada al cerrar la app», «El agente falló (código 1)»…; `null` si la sesión no terminó.
 */
export function endText(status: SessionStatus, info: EndInfo): string | null {
  if (status !== 'interrupted' && status !== 'ended') return null;
  const reason = info.end_reason ?? null;
  if (reason === null) return status === 'interrupted' ? 'Interrumpida' : 'Terminada';
  if (reason === 'agent_crash') {
    const code = codeOf(info.end_detail);
    return code ? `${REASON_TEXT.agent_crash} (${code})` : REASON_TEXT.agent_crash;
  }
  return REASON_TEXT[reason];
}

/**
 * ¿Una sesión ocupada lleva rato sin dar señales?
 *
 * @param status estado de la sesión (ya corregido con lo pendiente de la persona).
 * @param silentSince epoch en ms desde que no da señales, o `null` si responde.
 */
export function isSilent(status: Phase, silentSince: number | null | undefined): boolean {
  return status === 'busy' && typeof silentSince === 'number' && silentSince > 0;
}

/**
 * «Sin respuesta desde 14:32», con la hora local.
 *
 * @param silentSince epoch en ms.
 */
export function silentText(silentSince: number): string {
  const at = new Date(silentSince);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `Sin respuesta desde ${two(at.getHours())}:${two(at.getMinutes())}`;
}

/**
 * Qué pinta la marca de estado de una sesión.
 *
 * @param phase fase mostrable (con lo pendiente y el enlace ya aplicados).
 * @param info motivo, detalle y silencio de la sesión.
 * @returns estado visual de la piel, matiz, texto propio y tooltip.
 */
export function markOf(phase: Phase, info: EndInfo): MarkView {
  if (phase === 'unknown') {
    return { s: 'starting', tone: 'unknown', text: 'Sin confirmar', title: 'Sin enlace con el servicio: el estado se confirmará al reconectar' };
  }
  if (isSilent(phase, info.silent_since)) {
    return {
      s: 'waiting', tone: 'silent', text: silentText(info.silent_since as number),
      title: 'El agente sigue en marcha pero no da señales. Puedes interrumpirlo o reiniciarlo.',
    };
  }
  if (phase !== 'interrupted' && phase !== 'ended') return { s: phase, tone: null, text: null, title: null };
  const text = endText(phase, info);
  const title = info.end_reason === 'hibernated' ? HIBERNATED_TITLE : (info.end_detail ?? null);
  if (isFailure(info.end_reason)) return { s: 'interrupted', tone: 'fail', text, title };
  if (phase === 'interrupted') return { s: 'starting', tone: 'paused', text, title };
  return { s: 'ended', tone: null, text, title };
}

/**
 * Estado de la sesión visible para el árbol y las pestañas: oculta lo que no está confirmado si el enlace cayó.
 *
 * @param phase fase de la sesión.
 * @param linked `false` si el enlace está en `reconnecting` u `offline`.
 * @returns `unknown` para fases vivas (`busy`, `waiting`, `starting`) sin enlace; la misma fase si no.
 */
export function confirmedPhase(phase: SessionStatus, linked: boolean): Phase {
  if (linked) return phase;
  return phase === 'busy' || phase === 'waiting' || phase === 'starting' ? 'unknown' : phase;
}
