/**
 * Resumen compacto del swarm en el chat: títulos de una línea (un comando de shell se reduce a su herramienta, con el
 * texto completo aparte para el tooltip) y las últimas herramientas de los subagentes que trabajan.
 */
import type { SwarmAgent } from '../panels/model.ts';

/** Texto corto para mostrar y texto íntegro para el `title`. */
export interface ShortText {
  text: string;
  full: string;
}

/** Cuántas herramientas recientes caben en la línea resumen. */
export const SWARM_RECENT_TOOLS = 3;

/** Programas que, seguidos de una palabra, forman la orden que interesa («cargo test», «git status»). */
const SUBCOMMAND_TOOLS: ReadonlySet<string> = new Set([
  'cargo', 'git', 'gh', 'npm', 'pnpm', 'yarn', 'npx', 'docker', 'kubectl', 'make', 'bun', 'deno', 'rustup', 'systemctl', 'pip', 'pip3',
]);
/** Prefijos que no dicen qué se ejecuta. */
const WRAPPERS: ReadonlySet<string> = new Set(['sudo', 'env', 'time', 'nohup']);
const SHELL_WORDS =
  /^(?:cd|sudo|env|bash|sh|zsh|cargo|git|gh|npm|pnpm|npx|yarn|bun|deno|node|python3?|pip3?|rg|grep|find|ls|cat|sed|awk|make|docker|kubectl|curl|ssh|rm|cp|mv|mkdir|echo|tail|head|xargs|timeout|time|export|rustup|systemctl)(?:\s|$)/;
const PATH_OR_ASSIGNMENT = /^(?:\.{0,2}\/|~\/|[A-Za-z_][A-Za-z0-9_]*=)/;
const SEPARATORS = /\s*(?:&&|\|\||;|\|)\s*/;

/** Primera línea no vacía del texto. */
function firstLine(label: string): string {
  return label.split('\n').find((line) => line.trim() !== '')?.trim() ?? '';
}

/**
 * Indica si un título parece un comando de shell y no una descripción.
 *
 * @param label título o etiqueta de herramienta.
 */
export function looksLikeCommand(label: string): boolean {
  const line = firstLine(label);
  return SHELL_WORDS.test(line) || PATH_OR_ASSIGNMENT.test(line);
}

/**
 * Reduce un comando de shell a lo que ejecuta: sin `cd`, variables de entorno, tuberías ni argumentos.
 *
 * @param command línea de comando, posiblemente encadenada («cd /x ; cargo test -p a | head»).
 * @returns «cargo test», «ls»…; el texto original si no se puede reducir.
 */
export function shortCommand(command: string): string {
  const line = firstLine(command);
  const segments = line.split(SEPARATORS).filter((s) => s !== '');
  const segment = segments.find((s) => !/^(?:cd|export)(?:\s|$)/.test(s)) ?? segments[0] ?? line;
  const tokens = segment.split(/\s+/).filter((t) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(t));
  while (tokens.length > 1 && WRAPPERS.has(tokens[0])) tokens.shift();
  const program = (tokens[0] ?? '').split('/').pop() ?? '';
  if (program === '') return line;
  const sub = tokens[1];
  return SUBCOMMAND_TOOLS.has(program) && sub !== undefined && /^[A-Za-z][A-Za-z0-9:_-]*$/.test(sub) ? `${program} ${sub}` : program;
}

/**
 * Título de una sola línea: una descripción se queda como está; un comando se reduce a su herramienta.
 *
 * @param label título del subagente o etiqueta de su última herramienta.
 * @returns texto corto y texto completo (para el tooltip).
 */
export function shortTitle(label: string): ShortText {
  const line = firstLine(label);
  return { text: looksLikeCommand(label) ? shortCommand(label) : line, full: label.trim() };
}

/**
 * Últimas herramientas distintas de los subagentes que trabajan, de la más reciente a la más antigua.
 *
 * @param agents subagentes en curso, en orden de aparición.
 * @param max cuántas devolver.
 */
export function recentTools(agents: readonly SwarmAgent[], max = SWARM_RECENT_TOOLS): ShortText[] {
  const seen = new Set<string>();
  const out: ShortText[] = [];
  for (let i = agents.length - 1; i >= 0 && out.length < max; i--) {
    const tool = agents[i].lastTool;
    if (tool.trim() === '') continue;
    const short = shortTitle(tool);
    if (short.text === '' || seen.has(short.text)) continue;
    seen.add(short.text);
    out.push(short);
  }
  return out;
}

/**
 * Texto de la línea resumen: «7 trabajando».
 *
 * @param count subagentes en curso.
 */
export function workingText(count: number): string {
  return `${count} trabajando`;
}

/**
 * Iniciales del avatar de un subagente: dos letras de su tipo (o de su título si no tiene tipo útil).
 *
 * @param agent subagente.
 * @returns dos letras en mayúscula; `'?'` si no hay texto.
 */
export function agentInitials(agent: Pick<SwarmAgent, 'kind' | 'label'>): string {
  const source = agent.kind && agent.kind !== 'general-purpose' ? agent.kind : agent.label;
  const [first, second] = source.match(/\p{L}+/gu) ?? [];
  if (!first) return '?';
  return (second ? first.charAt(0) + second.charAt(0) : first.slice(0, 2)).toUpperCase();
}

/** El subagente terminó sin completar (`failed`, `killed`...). */
export function isFailed(agent: SwarmAgent): boolean {
  return agent.done !== null && agent.done !== 'completed';
}

/**
 * Subagentes fallidos que siguen a la vista en el chat: no desaparecen al terminar, hasta que la persona los quita.
 *
 * @param agents subagentes de la sesión.
 * @param dismissed claves (`agentKey`) ya quitadas.
 * @param keyOf clave de identidad de un subagente.
 */
export function pinnedFailures(agents: readonly SwarmAgent[], dismissed: ReadonlySet<string>, keyOf: (agent: SwarmAgent) => string): SwarmAgent[] {
  return agents.filter((agent) => isFailed(agent) && !dismissed.has(keyOf(agent)));
}

/**
 * Duración legible de un subagente: «8 s», «2 min 05 s».
 *
 * @param ms milisegundos; un valor no finito o negativo cuenta como 0.
 */
export function elapsedText(ms: number): string {
  const s = Number.isFinite(ms) && ms > 0 ? Math.round(ms / 1000) : 0;
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}
