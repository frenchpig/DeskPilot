/**
 * Vista previa de una macro: lo que haría con los datos de ahora, sin ejecutar nada. Si todavía no se puede
 * resolver (falta un dato del formulario, una variable sin valor) devuelve el motivo y, aun así, la descripción de
 * los pasos tal como están escritos, para que la persona vea qué va a pasar.
 */
import { describeStep, MacroPrepareError, prepareMacro, type PreparedMacro, type ResolvedStep } from './runner.ts';
import { isDestructive, needsConfirmation, type Macro, type MacroStep } from './model.ts';
import type { MacroContext, VarValues } from './vars.ts';

/** Un paso tal como se mostrará en la vista previa. */
export interface PreviewStep {
  label: string;
  destructive: boolean;
  /** Pide confirmación antes de ejecutar la macro. */
  confirm: boolean;
}

/** Resultado de la vista previa. */
export interface MacroPreviewData {
  steps: PreviewStep[];
  /** Prompt resuelto, o el texto sin resolver si `blocked` no es `null`. */
  prompt: string;
  /** Por qué no se puede ejecutar ahora; `null` si está lista. */
  blocked: string | null;
}

/** Paso sin resolver (con las variables tal como están escritas) en la forma que entiende `describeStep`. */
function rawStep(step: MacroStep): ResolvedStep {
  switch (step.kind) {
    case 'sesion': return { kind: 'sesion', agent: step.agent ?? null, effort: step.effort ?? null, planPrompt: step.planPrompt ?? false };
    case 'slash': return { kind: 'slash', command: step.command, arg: step.arg ?? '' };
    case 'shell': return { kind: 'shell', command: step.command };
    case 'mision': return { kind: 'mision', team: step.team, objective: step.objective };
  }
}

function fromPrepared(prepared: PreparedMacro): MacroPreviewData {
  return {
    steps: prepared.steps.map((p) => ({ label: p.label, destructive: p.destructive, confirm: p.confirm })),
    prompt: prepared.prompt,
    blocked: null,
  };
}

/**
 * Calcula la vista previa de una macro.
 *
 * @param macro macro a mostrar.
 * @param ctx contexto actual (proyecto, rama, selección, archivos).
 * @param inputs datos del formulario escritos hasta ahora.
 * @returns pasos y prompt; `blocked` explica por qué aún no se puede ejecutar.
 * @throws cualquier error que no sea de preparación (un fallo del programa, no de la macro).
 */
export function previewMacro(macro: Macro, ctx: MacroContext, inputs: VarValues = {}): MacroPreviewData {
  try {
    return fromPrepared(prepareMacro(macro, ctx, inputs));
  } catch (e) {
    if (!(e instanceof MacroPrepareError)) throw e;
    const steps = macro.steps.map((step) => ({ label: describeStep(rawStep(step)), destructive: isDestructive(step), confirm: needsConfirmation(macro, step) }));
    return { steps, prompt: macro.prompt, blocked: e.message };
  }
}
