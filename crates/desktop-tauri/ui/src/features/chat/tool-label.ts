/** Cómo se presenta una herramienta en su fila: icono por nombre, nombre abreviado y ruta partida en directorio y archivo. */
import type { ToolKind } from '../../lib/types.ts';

export type ToolGlyph = 'search' | 'edit' | 'shell' | 'spawn' | 'web' | 'other' | 'skill' | 'ask' | 'todo' | 'mcp' | 'read' | 'write' | 'plan';

/** Herramientas con icono propio por nombre; el resto cae al de su familia. */
const BY_NAME: Readonly<Record<string, ToolGlyph>> = {
  Skill: 'skill', AskUserQuestion: 'ask', TodoWrite: 'todo', ExitPlanMode: 'plan', Read: 'read', Write: 'write', MCP: 'mcp',
};

const BY_KIND: Readonly<Record<ToolKind, ToolGlyph>> = { Search: 'search', Edit: 'edit', Shell: 'shell', Spawn: 'spawn', Web: 'web', Other: 'other' };

/** Herramientas cuya etiqueta empieza por una ruta de archivo. */
const PATH_TOOLS: ReadonlySet<string> = new Set(['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Delete', 'ListDir']);

/** Etiqueta del backend de una herramienta de archivos: verbo y nombre del archivo (`leyendo supervisor.rs`). */
const VERB_LABEL = /^(leyendo|escribiendo|borrando|listando) (\S+)$/;

/**
 * `true` si la herramienta viene de un servidor MCP (`mcp__srv__tool` en Claude, `MCP` en Cursor).
 *
 * @param name nombre de la herramienta.
 */
export function isMcp(name: string): boolean {
  return name === 'MCP' || name.startsWith('mcp__');
}

/**
 * Icono de una herramienta: el de su nombre si lo tiene, si no el de su familia.
 *
 * @param name nombre de la herramienta.
 * @param kind familia.
 */
export function toolGlyph(name: string, kind: ToolKind): ToolGlyph {
  if (isMcp(name)) return 'mcp';
  return BY_NAME[name] ?? BY_KIND[kind];
}

/**
 * Nombre que se muestra, tenue: los MCP largos (`mcp__srv__tool`) se reducen a «MCP» porque la etiqueta ya trae «srv · tool».
 *
 * @param name nombre de la herramienta.
 */
export function shortName(name: string): string {
  return name.startsWith('mcp__') ? 'MCP' : name;
}

/** Verbo inicial de la etiqueta del backend que repite lo que ya dice el nombre de la herramienta. */
const REDUNDANT_LEAD: Readonly<Record<string, RegExp>> = {
  Skill: /^skill /,
  Agent: /^agente /,
  Task: /^agente /,
  Bash: /^ejecutando /,
  AskUserQuestion: /^preguntando: /,
  WebFetch: /^leyendo /,
  WebSearch: /^buscando en la web /,
  ToolSearch: /^buscando herramientas /,
};

/**
 * Etiqueta sin el verbo inicial que ya dice el nombre de la herramienta (`Bash` + `ejecutando ls` → `ls`).
 * Solo se usa donde el nombre se muestra junto a la etiqueta; las herramientas de archivo conservan su verbo (`splitPath`).
 *
 * @param name nombre de la herramienta.
 * @param label etiqueta del backend.
 * @returns la etiqueta recortada, o la original si no hay verbo redundante o no quedaría nada.
 */
export function bareLabel(name: string, label: string): string {
  const lead = REDUNDANT_LEAD[name];
  if (!lead) return label;
  const rest = label.replace(lead, '');
  return rest === '' ? label : rest;
}

/**
 * Parte la etiqueta de una herramienta de archivos en directorio (tenue) y nombre (destacado).
 *
 * @param name nombre de la herramienta.
 * @param label etiqueta (`src/lib/x.ts` o `src/lib/x.ts:20-40`).
 * @returns `null` si la herramienta no trabaja con rutas o la etiqueta no es una ruta; si no, `dir` (con su `/` final, o vacío) y `base`.
 */
export function splitPath(name: string, label: string): { dir: string; base: string } | null {
  if (!PATH_TOOLS.has(name) || label === '') return null;
  const verbed = VERB_LABEL.exec(label.trim());
  if (verbed) return { dir: `${verbed[1]} `, base: verbed[2] };
  if (/\s/.test(label.trim())) return null;
  const slash = Math.max(label.lastIndexOf('/'), label.lastIndexOf('\\'));
  return slash < 0 ? { dir: '', base: label } : { dir: label.slice(0, slash + 1), base: label.slice(slash + 1) };
}
