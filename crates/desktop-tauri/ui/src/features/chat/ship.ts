import type { ChatEntry } from '../../lib/types.ts';

export type ShipPhase = 'preparing' | 'checking' | 'deploying' | 'success' | 'failure' | 'unconfirmed';

export interface ShipRun {
  id: string;
  after: number;
  phase: ShipPhase;
  detail: string;
  started: boolean;
}

interface ShipMarker {
  ship_id: string;
  status: 'success' | 'failure';
  detail: string;
}

const UNCONFIRMED_DETAIL = 'El agente terminó sin confirmar el despliegue.';
const MAX_MARKER_LENGTH = 2048;
const MAX_DETAIL_LENGTH = 500;
const DEPLOY_COMMAND = /^\s*(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:deploy|publish|release)\b|(?:vercel|netlify|firebase)\s+deploy\b|gh\s+workflow\s+run\s+deploy\b)/i;

/**
 * Pide ejecutar el envío con la configuración del proyecto y una confirmación verificable.
 *
 * @param id identificador único de este intento.
 * @returns encargo para el agente de la sesión activa.
 * @throws RangeError si el identificador no puede usarse de forma segura en el marcador.
 */
export function shipPrompt(id: string): string {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new RangeError('Identificador de Ship it inválido.');

  return `Ship it. Prepara y realiza el despliegue de este proyecto usando su configuración y flujo existentes. No inventes un destino ni cambies los permisos o aprobaciones vigentes. Si necesitas aprobación, solicítala por el flujo habitual. Comprueba el resultado real del despliegue antes de declararlo exitoso. Si falla o no es posible desplegarlo, explica la causa sin fingir señales de éxito. Termina tu última respuesta con una sola línea JSON, sin bloque de código ni texto después, con exactamente estas claves: {"ship_id":${JSON.stringify(id)},"status":"success" o "failure","detail":"resumen breve"}. Usa "success" solo si verificaste el despliegue; en cualquier otro caso usa "failure".`;
}

/**
 * Lee únicamente la última línea de una respuesta completa, sin aceptar texto que simule un marcador.
 *
 * @param answer respuesta Assistant final.
 * @param id identificador del intento actual.
 * @returns marcador válido del intento o null.
 */
function markerFrom(answer: string, id: string): ShipMarker | null {
  const line = answer.trimEnd().split(/\r?\n/).at(-1)?.trim();
  if (!line || line.length > MAX_MARKER_LENGTH || !line.startsWith('{') || !line.endsWith('}')) return null;

  try {
    const parsed: unknown = JSON.parse(line);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const value = parsed as Record<string, unknown>;
    if (Object.keys(value).sort().join(',') !== 'detail,ship_id,status') return null;
    if (value.ship_id !== id || (value.status !== 'success' && value.status !== 'failure') || typeof value.detail !== 'string') return null;
    return { ship_id: id, status: value.status, detail: value.detail.trim().slice(0, MAX_DETAIL_LENGTH) };
  } catch {
    return null;
  }
}

/**
 * Avanza un intento solo con eventos posteriores al envío y con el resultado final del agente.
 *
 * @param run estado previo del intento.
 * @param entries historial de la sesión, potencialmente con entradas antiguas.
 * @param busy si el turno del agente sigue en curso.
 * @returns nuevo estado; los estados finales permanecen inmutables.
 */
export function advanceShip(run: ShipRun, entries: readonly ChatEntry[], busy: boolean): ShipRun {
  if (run.phase === 'success' || run.phase === 'failure' || run.phase === 'unconfirmed') return run;

  const fresh = entries.filter((entry) => entry.sequence > run.after);
  const activity = fresh.some((entry) => !('User' in entry.item));
  const started = run.started || busy || activity;
  if (!started) return run;

  if (busy) {
    const deploying = fresh.some((entry) => 'Tool' in entry.item &&
      entry.item.Tool.kind === 'Shell' && DEPLOY_COMMAND.test(entry.item.Tool.label));
    return { ...run, started, phase: deploying ? 'deploying' : 'checking' };
  }

  const assistant = fresh.filter((entry) => 'Assistant' in entry.item).at(-1);
  const error = fresh.filter((entry) => 'Error' in entry.item).at(-1);
  if (error && (!assistant || error.sequence > assistant.sequence) && 'Error' in error.item) {
    return { ...run, started, phase: 'failure', detail: error.item.Error.trim().slice(0, MAX_DETAIL_LENGTH) || 'El despliegue falló.' };
  }

  const marker = assistant && 'Assistant' in assistant.item ? markerFrom(assistant.item.Assistant, run.id) : null;
  if (marker) return { ...run, started, phase: marker.status, detail: marker.detail };
  return { ...run, started, phase: 'unconfirmed', detail: UNCONFIRMED_DETAIL };
}
