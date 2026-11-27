/**
 * Modelo de las macros: una receta con nombre que abre sesiones, lanza `/comandos`, ejecuta comandos de shell o
 * inicia misiones, y termina (según su modo) rellenando el compositor, enviando el prompt, pidiendo datos antes o
 * sin tocar el texto. Los textos de los pasos y el prompt admiten variables (`vars.ts`).
 */
import type { AgentKind } from '../../lib/ipc/gen/AgentKind.ts';
import { builtinVars, varsIn } from './vars.ts';

/**
 * Qué hace la macro con su `prompt` al terminar los pasos: `composer` lo deja en el compositor sin enviar, `send`
 * lo envía, `form` pide antes los datos de `fields` y envía el prompt si lo tiene, `none` no toca el texto.
 */
export const MACRO_MODES = ['composer', 'send', 'form', 'none'] as const;
export type MacroMode = (typeof MACRO_MODES)[number];

/** Tipos de paso. */
export const STEP_KINDS = ['sesion', 'slash', 'shell', 'mision'] as const;
export type StepKind = (typeof STEP_KINDS)[number];

/** Abre una sesión nueva (lanzador) en el proyecto de la sesión activa y la deja activa. */
export interface SessionStep {
  kind: 'sesion';
  /** Agente; si falta, el de la sesión activa. */
  agent?: AgentKind;
  /** Esfuerzo de razonamiento del lanzador (`reasoning_effort`); si falta, el de la configuración. */
  effort?: string;
  /** Casilla «Pedir plan antes de actuar» del lanzador. */
  planPrompt?: boolean;
}

/** Lanza un `/comando` en la sesión (local de la app o del agente). */
export interface SlashStep {
  kind: 'slash';
  /** Nombre sin la `/`. */
  command: string;
  /** Argumento (admite variables). */
  arg?: string;
}

/** Ejecuta un comando en la terminal de la persona, en la carpeta del proyecto. */
export interface ShellStep {
  kind: 'shell';
  /** Línea de comando (admite variables). */
  command: string;
  /** Marca explícita de paso destructivo; además se detecta por el texto (`isDestructive`). */
  destructive?: boolean;
}

/** Inicia una misión con un equipo. */
export interface MissionStep {
  kind: 'mision';
  /** Id del equipo (admite variables, p. ej. `{equipo}` de un formulario). */
  team: string;
  /** Objetivo de la misión (admite variables). */
  objective: string;
  destructive?: boolean;
}

export type MacroStep = SessionStep | SlashStep | ShellStep | MissionStep;

/** Dato que pide el formulario de una macro en modo `form`; se usa como variable `{name}`. */
export interface MacroField {
  name: string;
  label: string;
  required?: boolean;
}

/** De dónde viene la macro: una predefinida intacta o una que la persona creó o editó. */
export type MacroOrigin = 'default' | 'custom';

export interface Macro {
  id: string;
  name: string;
  description: string;
  mode: MacroMode;
  /** Texto para el compositor o el envío (obligatorio en `composer`, `send` y `form`). */
  prompt: string;
  /** Datos que pide el formulario (solo `form`). */
  fields: MacroField[];
  steps: MacroStep[];
  origin: MacroOrigin;
}

/** Líneas de shell que borran o reescriben trabajo; piden confirmación aunque el paso no esté marcado. */
const DESTRUCTIVE_SHELL = [
  /\brm\s/,
  /\bgit\s+(?:clean|reset\s+--hard|checkout\s+--|restore\b|branch\s+-D|push\b.*(?:--force|-f\b)|stash\s+(?:drop|clear))/,
  /\bgit\b.*\|\s*xargs\b/,
  /\bdrop\s+(?:table|database)\b/i,
  /\b(?:mkfs|dd|shred|truncate)\b/,
  />\s*\/dev\/(?!null)/,
];

/**
 * Si el paso puede perder trabajo: marcado como destructivo o, en shell, con un comando reconocido como tal.
 *
 * @param step paso con las variables ya resueltas o sin resolver (da igual: se mira el texto fijo).
 * @returns `true` si exige confirmación por destructivo.
 */
export function isDestructive(step: MacroStep): boolean {
  if (step.kind === 'sesion' || step.kind === 'slash') return false;
  if (step.destructive) return true;
  return step.kind === 'shell' && DESTRUCTIVE_SHELL.some((re) => re.test(step.command));
}

/**
 * Si el paso debe confirmarse antes de ejecutar la macro. Un paso destructivo siempre; un paso shell de una macro
 * editada o propia también, aunque no sea destructivo (la receta ya no es la que se auditó).
 *
 * @param macro macro a la que pertenece.
 * @param step paso.
 */
export function needsConfirmation(macro: Pick<Macro, 'origin'>, step: MacroStep): boolean {
  if (isDestructive(step)) return true;
  return step.kind === 'shell' && macro.origin === 'custom';
}

/** Un problema de validación de una macro. */
export interface MacroIssue {
  /** Dónde: `name`, `prompt`, `fields`, `steps[2]`… */
  path: string;
  message: string;
}

const FIELD_NAME = /^[a-z][a-z0-9_]{0,31}$/i;

function stepTemplates(step: MacroStep): string[] {
  switch (step.kind) {
    case 'sesion': return [];
    case 'slash': return [step.arg ?? ''];
    case 'shell': return [step.command];
    case 'mision': return [step.team, step.objective];
  }
}

function checkStep(step: MacroStep, at: number, known: ReadonlySet<string>, issues: MacroIssue[]): void {
  const path = `steps[${at}]`;
  const kind = (step as { kind?: unknown }).kind;
  if (!STEP_KINDS.includes(kind as StepKind)) {
    issues.push({ path, message: `tipo de paso desconocido: ${String(kind)}` });
    return;
  }
  if (step.kind === 'slash' && !/^[a-z][\w:-]*$/i.test(step.command)) issues.push({ path, message: 'el /comando está vacío o tiene caracteres no válidos' });
  if (step.kind === 'shell' && step.command.trim() === '') issues.push({ path, message: 'el comando de shell está vacío' });
  if (step.kind === 'mision' && (step.team.trim() === '' || step.objective.trim() === '')) issues.push({ path, message: 'la misión necesita equipo y objetivo' });
  for (const unknown of unknownVars(stepTemplates(step), known)) issues.push({ path, message: `variable desconocida: {${unknown}}` });
}

/** Variables de las plantillas que no están en `known`. */
function unknownVars(templates: readonly string[], known: ReadonlySet<string>): string[] {
  const seen = new Set<string>();
  for (const t of templates) for (const name of varsIn(t)) if (!known.has(name)) seen.add(name);
  return [...seen];
}

/**
 * Valida la estructura de una macro, incluidas sus variables.
 *
 * @param macro macro a revisar.
 * @returns problemas encontrados; vacío si es válida.
 */
export function validateMacro(macro: Macro): MacroIssue[] {
  const issues: MacroIssue[] = [];
  if (macro.id.trim() === '') issues.push({ path: 'id', message: 'falta el id' });
  if (macro.name.trim() === '') issues.push({ path: 'name', message: 'falta el nombre' });
  if (!MACRO_MODES.includes(macro.mode)) issues.push({ path: 'mode', message: `modo desconocido: ${String(macro.mode)}` });
  const names = new Set<string>();
  for (const field of macro.fields) {
    if (!FIELD_NAME.test(field.name)) issues.push({ path: 'fields', message: `nombre de dato no válido: «${field.name}»` });
    else if (builtinVars().includes(field.name) || names.has(field.name)) issues.push({ path: 'fields', message: `dato repetido o reservado: ${field.name}` });
    names.add(field.name);
  }
  if (macro.mode === 'form' && macro.fields.length === 0) issues.push({ path: 'fields', message: 'el modo formulario necesita al menos un dato' });
  if ((macro.mode === 'composer' || macro.mode === 'send') && macro.prompt.trim() === '') issues.push({ path: 'prompt', message: 'falta el prompt' });
  const known = new Set<string>([...builtinVars(), ...names]);
  for (const name of unknownVars([macro.prompt], known)) issues.push({ path: 'prompt', message: `variable desconocida: {${name}}` });
  macro.steps.forEach((step, at) => checkStep(step, at, known, issues));
  return issues;
}
