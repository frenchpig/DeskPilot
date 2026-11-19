/** Reglas de permisos de los agentes: sintaxis, avisos de reglas amplias y textos de cada lista. */
import type { PermissionScope } from '../../lib/ipc/types.ts';

export type RuleList = 'allow' | 'ask' | 'deny';

/** Longitud máxima de una regla (la misma que aplica el servicio). */
export const RULE_MAX = 1024;

/** Nombre y efecto de cada lista, en el orden en que se muestran. */
export const LIST_COPY: Record<RuleList, { name: string; effect: string }> = {
  allow: { name: 'Permitir', effect: 'se ejecuta sin preguntar' },
  ask: { name: 'Preguntar', effect: 'siempre pide confirmación' },
  deny: { name: 'Denegar', effect: 'nunca se ejecuta' },
};

/** Herramientas habituales que se sugieren al escribir una regla, por agente. */
export const TOOL_HINTS: Record<'claude' | 'cursor', readonly string[]> = {
  claude: ['Bash', 'Read', 'Edit', 'Write', 'WebFetch', 'WebSearch', 'Glob', 'Grep', 'NotebookEdit'],
  cursor: ['Shell', 'Read', 'Write'],
};

/** Herramientas que ejecutan comandos, escriben o leen archivos: una regla amplia sobre ellas quita protecciones. */
const SENSITIVE_TOOLS = new Set(['Bash', 'Shell', 'Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Read', 'WebFetch']);

/** Especificador que no acota nada: solo comodines y separadores (`*`, `~/**`, `*:*`, `./**`…). */
const WILDCARD_ONLY = /^[*:/~.\s]*\*[*:/~.\s]*$/;

const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;

/** Agente al que pertenece un ámbito, para sugerir sus herramientas. */
export function scopeAgent(scope: Pick<PermissionScope, 'id'>): 'claude' | 'cursor' {
  return scope.id === 'cursor' ? 'cursor' : 'claude';
}

/**
 * Regla a partir de herramienta y especificador opcional.
 *
 * @param tool nombre de la herramienta (`Bash`, `mcp__servidor__tool`…).
 * @param spec especificador (`git diff:*`, `~/.claude/**`…); vacío para toda la herramienta.
 * @returns `Herramienta` o `Herramienta(especificador)`.
 */
export function composeRule(tool: string, spec: string): string {
  const name = tool.trim();
  const inner = spec.trim();
  return inner ? `${name}(${inner})` : name;
}

/**
 * Valida la sintaxis igual que el servicio: `Herramienta` o `Herramienta(especificador)`.
 *
 * @returns el motivo del rechazo, o `null` si es válida.
 */
export function ruleError(rule: string): string | null {
  if (rule.trim() === '') return 'Escribe la herramienta.';
  if (rule !== rule.trim()) return 'Quita los espacios del principio y del final.';
  if (rule.length > RULE_MAX) return `La regla supera ${RULE_MAX} caracteres.`;
  if ([...rule].some((c) => /\p{Cc}/u.test(c))) return 'La regla tiene caracteres de control.';
  const open = rule.indexOf('(');
  const tool = open < 0 ? rule : rule.slice(0, open);
  if (!TOOL_NAME.test(tool)) return `«${tool}» no es un nombre de herramienta válido.`;
  if (open < 0) return rule.includes(')') ? 'Hay un «)» sin «(».' : null;
  if (!rule.endsWith(')')) return 'Falta el «)» final.';
  if (rule.slice(open + 1, -1).trim() === '') return 'El especificador entre paréntesis está vacío.';
  return null;
}

/**
 * Aviso si una regla permitida deja sin protección una herramienta sensible.
 *
 * @param rule regla válida.
 * @param list lista donde se va a añadir; solo `allow` quita protecciones.
 * @returns el aviso, o `null` si la regla está acotada.
 */
export function broadRuleWarning(rule: string, list: RuleList): string | null {
  if (list !== 'allow') return null;
  const open = rule.indexOf('(');
  const tool = open < 0 ? rule : rule.slice(0, open);
  if (!SENSITIVE_TOOLS.has(tool)) return null;
  const spec = open < 0 ? null : rule.slice(open + 1, -1).trim();
  if (spec !== null && !WILDCARD_ONLY.test(spec)) return null;
  return `«${rule}» permite usar ${tool} en cualquier caso sin preguntar.`;
}

/** Listas de un ámbito en el orden de la UI, solo las que admite su agente. */
export function scopeLists(scope: Pick<PermissionScope, 'lists'>): RuleList[] {
  return (['allow', 'ask', 'deny'] as const).filter((l) => scope.lists.includes(l));
}

/** Reglas de una lista de un ámbito. */
export function rulesOf(scope: PermissionScope, list: RuleList): string[] {
  return scope[list];
}
