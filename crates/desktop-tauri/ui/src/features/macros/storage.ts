/**
 * Lectura y escritura de las macros propias en las preferencias locales (`localStorage`), dentro de un sobre con
 * versión de esquema como el estado de la interfaz (`lib/persist`). Lo guardado no es de fiar: cada macro se
 * revalida al leerla y las inválidas se descartan una a una.
 */
import { MACRO_MODES, STEP_KINDS, validateMacro, type Macro, type MacroField, type MacroMode, type MacroStep } from './model.ts';

/** Clave de `localStorage`. */
export const MACROS_KEY = 'atc.macros';
/** Versión del esquema: si cambia la forma de `Macro`, se sube y lo antiguo se descarta. */
export const MACROS_VERSION = 1;
/** Tope de macros propias que se conservan. */
export const MAX_MACROS = 100;

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

function parseField(raw: unknown): MacroField | null {
  if (!isRecord(raw) || text(raw.name) === '') return null;
  return { name: text(raw.name), label: text(raw.label), required: raw.required === true };
}

function parseStep(raw: unknown): MacroStep | null {
  if (!isRecord(raw) || !STEP_KINDS.includes(raw.kind as never)) return null;
  switch (raw.kind) {
    case 'sesion': {
      const step: MacroStep = { kind: 'sesion' };
      if (raw.agent === 'claude' || raw.agent === 'codex' || raw.agent === 'cursor') step.agent = raw.agent;
      if (text(raw.effort)) step.effort = text(raw.effort);
      if (raw.planPrompt === true) step.planPrompt = true;
      return step;
    }
    case 'slash': return { kind: 'slash', command: text(raw.command), arg: text(raw.arg) };
    case 'shell': return { kind: 'shell', command: text(raw.command), destructive: raw.destructive === true };
    default: return { kind: 'mision', team: text(raw.team), objective: text(raw.objective), destructive: raw.destructive === true };
  }
}

/**
 * Interpreta una macro guardada. Siempre queda como propia (`origin: 'custom'`).
 *
 * @param raw valor sin procesar.
 * @returns la macro, o `null` si no tiene la forma esperada o no pasa `validateMacro`.
 */
export function parseMacro(raw: unknown): Macro | null {
  if (!isRecord(raw) || !MACRO_MODES.includes(raw.mode as MacroMode)) return null;
  const steps = Array.isArray(raw.steps) ? raw.steps.map(parseStep) : [];
  if (steps.includes(null)) return null;
  const fields = (Array.isArray(raw.fields) ? raw.fields : []).map(parseField);
  if (fields.includes(null)) return null;
  const macro: Macro = {
    id: text(raw.id), name: text(raw.name), description: text(raw.description), mode: raw.mode as MacroMode,
    prompt: text(raw.prompt), fields: fields as MacroField[], steps: steps as MacroStep[], origin: 'custom',
  };
  return validateMacro(macro).length === 0 ? macro : null;
}

/**
 * Macros propias guardadas.
 *
 * @param storage almacenamiento (por defecto `localStorage`).
 * @returns las válidas, sin ids repetidos; vacío si no hay nada, la versión no coincide o el JSON está roto.
 */
export function loadMacros(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): Macro[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(MACROS_KEY) ?? 'null');
    if (!isRecord(parsed) || parsed.v !== MACROS_VERSION || !Array.isArray(parsed.data)) return [];
    const seen = new Set<string>();
    const out: Macro[] = [];
    for (const item of parsed.data) {
      const macro = parseMacro(item);
      if (macro && !seen.has(macro.id)) {
        seen.add(macro.id);
        out.push(macro);
      }
    }
    return out.slice(0, MAX_MACROS);
  } catch {
    return [];
  }
}

/**
 * Guarda las macros propias.
 *
 * @param macros macros a conservar.
 * @param storage almacenamiento (por defecto `localStorage`).
 * @returns `false` si no se pudo escribir (cuota, modo privado).
 */
export function saveMacros(macros: readonly Macro[], storage: Pick<Storage, 'setItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): boolean {
  try {
    storage?.setItem(MACROS_KEY, JSON.stringify({ v: MACROS_VERSION, data: macros.slice(0, MAX_MACROS) }));
    return storage !== null;
  } catch {
    return false;
  }
}
