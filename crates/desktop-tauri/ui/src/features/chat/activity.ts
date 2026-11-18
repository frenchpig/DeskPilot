/**
 * Qué está haciendo el agente ahora mismo, derivado del chat y de las interacciones pendientes (sin protocolo nuevo):
 * herramienta en curso (verbo + objeto), texto en escritura, razonamiento o espera de la persona.
 */
import type { ChatEntry, Interaction, SessionStatus, ToolKind } from '../../lib/types.ts';
import { POSE_OF_TOOL, type MascotPose } from '../shell/mascot.ts';
import { endText, isSilent, silentText, type EndInfo } from '../shell/session-end.ts';

export type ActivityKind = 'tool' | 'writing' | 'thinking' | 'working' | 'permission' | 'question' | 'plan';

export interface Activity {
  kind: ActivityKind;
  /** Pose de la mascota (`robots::Pose`): la de la herramienta en curso; `null` si espera a la persona. */
  pose: MascotPose | null;
  /** Verbo en gerundio («Leyendo», «Ejecutando»...). */
  verb: string;
  /** Objeto de la acción (archivo, comando, patrón); vacío si no hay. */
  object: string;
  /** La persona tiene que actuar: no es trabajo del agente. */
  waiting: boolean;
  /** Identifica la actividad para reiniciar el cronómetro cuando cambia (secuencia de la herramienta o el tipo). */
  key: string;
}

/** Verbo por herramienta conocida; si no, por familia. */
const VERBS: Readonly<Record<string, string>> = {
  Read: 'Leyendo', Grep: 'Buscando en', Glob: 'Buscando archivos', Edit: 'Editando', MultiEdit: 'Editando', Write: 'Escribiendo',
  NotebookEdit: 'Editando', Bash: 'Ejecutando', WebFetch: 'Consultando', WebSearch: 'Buscando en la web', Task: 'Delegando',
  Agent: 'Delegando', TodoWrite: 'Actualizando el plan',
};

const BY_KIND: Readonly<Record<ToolKind, string>> = {
  Search: 'Buscando', Edit: 'Editando', Shell: 'Ejecutando', Spawn: 'Delegando', Web: 'Consultando', Other: 'Usando',
};

/**
 * Verbo y objeto de una herramienta.
 *
 * @param name nombre de la herramienta.
 * @param label su etiqueta (archivo, comando, patrón...).
 * @param kind familia.
 */
export function describeTool(name: string, label: string, kind: ToolKind): { verb: string; object: string } {
  const known = VERBS[name];
  if (known) return { verb: known, object: label };
  return { verb: BY_KIND[kind], object: [name, label].filter(Boolean).join(' ') };
}

/** Texto de una actividad en una línea: «Ejecutando cargo test». */
export function activityText(a: Activity): string {
  return a.object ? `${a.verb} ${a.object}` : a.verb;
}

interface Input {
  entries: readonly ChatEntry[];
  /** Hay texto de respuesta llegando. */
  streaming: boolean;
  /** Hay razonamiento llegando. */
  thinking: boolean;
  status: SessionStatus | undefined;
  /** Interacción pendiente de la sesión (permiso, plan o pregunta). */
  head: Interaction | null;
  /** El turno terminó y la persona aún no abrió la pestaña. */
  unseen?: boolean;
}

/** `Input` de `sessionLine`: además, cuántos subagentes siguen trabajando y cómo terminó o si está en silencio. */
interface LineInput extends Input {
  agents?: number;
  end?: EndInfo;
}

/**
 * Cuántos subagentes trabajan, en texto.
 *
 * @param count subagentes activos.
 * @returns «1 subagente» o «N subagentes».
 */
export function agentsText(count: number): string {
  return `${count} ${count === 1 ? 'subagente' : 'subagentes'}`;
}

/** Cuántas entradas finales se miran para encontrar la herramienta en curso. */
const LOOKBACK = 40;

/**
 * Actividad actual de la sesión visible.
 *
 * @param input estado del chat.
 * @returns la actividad, o `null` si el agente está inactivo y nadie debe responder.
 */
export function currentActivity({ entries, streaming, thinking, status, head }: Input): Activity | null {
  if (head) {
    const tool = (head.payload as { tool?: unknown } | null)?.tool;
    const name = typeof tool === 'string' ? tool : '';
    if (head.kind === 'permission') return { kind: 'permission', pose: null, verb: 'Esperando tu permiso', object: name, waiting: true, key: `i-${head.id}` };
    if (head.kind === 'plan') return { kind: 'plan', pose: null, verb: 'Esperando tu aprobación del plan', object: '', waiting: true, key: `i-${head.id}` };
    return { kind: 'question', pose: null, verb: 'Esperando tu respuesta', object: '', waiting: true, key: `i-${head.id}` };
  }
  const busy = streaming || thinking || status === 'busy';
  if (!busy) return null;
  for (let i = entries.length - 1; i >= Math.max(0, entries.length - LOOKBACK); i--) {
    const item = entries[i].item;
    if ('Tool' in item && item.Tool.status === 'Running') {
      const d = describeTool(item.Tool.name, item.Tool.label, item.Tool.kind);
      return { kind: 'tool', pose: POSE_OF_TOOL[item.Tool.kind], ...d, waiting: false, key: `t-${entries[i].sequence}` };
    }
  }
  if (streaming) return { kind: 'writing', pose: 'edit', verb: 'Escribiendo la respuesta', object: '', waiting: false, key: 'writing' };
  if (thinking) return { kind: 'thinking', pose: 'think', verb: 'Pensando…', object: '', waiting: false, key: 'thinking' };
  return { kind: 'working', pose: 'think', verb: 'Trabajando…', object: '', waiting: false, key: 'working' };
}

/**
 * Tiempo transcurrido en formato corto («4 s», «1 min 05 s»).
 *
 * @param ms milisegundos.
 */
export function elapsedText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${String(s % 60).padStart(2, '0')} s`;
}

/**
 * Línea corta de actividad de una sesión para el árbol (también las que no están a la vista).
 *
 * @param input estado conocido de la sesión; sin conversación cargada solo se conoce su estado.
 * @returns texto corto («Ejecutando cargo test», «Esperando tu permiso · Bash», «Trabajando · 2 subagentes»),
 * o `''` si está inactiva.
 */
export function sessionLine(input: LineInput): string {
  const a = currentActivity(input);
  const agents = input.agents ?? 0;
  if (a?.waiting) return activityText(a);
  const silent = input.end?.silent_since;
  if (input.status && isSilent(input.status, silent)) return silentText(silent as number);
  if (agents > 0 && (a || input.status === 'busy')) {
    return `${a && a.kind !== 'working' ? activityText(a) : 'Trabajando'} · ${agentsText(agents)}`;
  }
  if (a) return activityText(a);
  if (input.status === 'waiting') return 'Esperando tu respuesta';
  if (input.status === 'busy') return 'Trabajando…';
  const ended = input.status ? endText(input.status, input.end ?? {}) : null;
  if (ended) return ended;
  if (input.unseen) return 'Listo';
  return '';
}

/**
 * Secuencia de la herramienta más reciente con esa etiqueta (para saltar desde la línea de tiempo al chat).
 *
 * @param entries entradas del chat cargadas.
 * @param label etiqueta de la acción del log.
 * @returns la secuencia, o `null` si la acción ya no está cargada.
 */
export function findToolSequence(entries: readonly ChatEntry[], label: string): number | null {
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i].item;
    if ('Tool' in item && item.Tool.label === label) return entries[i].sequence;
  }
  return null;
}
