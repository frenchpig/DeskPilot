/**
 * Ejecución de una macro. Primero se prepara (valida y resuelve todas las variables: si algo falla no se ejecuta
 * ningún paso), después se piden las confirmaciones juntas y por último se ejecutan los pasos en orden, parando en
 * el primer fallo. Todo lo que toca la app pasa por `MacroHost`, así el núcleo se prueba sin interfaz.
 */
import type { AgentKind } from '../../lib/ipc/gen/AgentKind.ts';
import { isDestructive, needsConfirmation, validateMacro, type Macro, type MacroIssue, type MacroStep } from './model.ts';
import { interpolate, MacroVarError, valuesFrom, type MacroContext, type VarValues } from './vars.ts';

/** Contexto de la sesión activa del que salen las variables y los pasos. */
export interface RunContext extends MacroContext {
  /** Sesión activa, o `null` si no hay ninguna. */
  session: string | null;
  agent: AgentKind | null;
}

/** Paso con las variables ya resueltas. */
export type ResolvedStep =
  | { kind: 'sesion'; agent: AgentKind | null; effort: string | null; planPrompt: boolean }
  | { kind: 'slash'; command: string; arg: string }
  | { kind: 'shell'; command: string }
  | { kind: 'mision'; team: string; objective: string };

/** Paso preparado: resuelto, con su descripción y si pide confirmación. */
export interface PreparedStep {
  step: ResolvedStep;
  /** Texto corto para la vista previa y la confirmación. */
  label: string;
  destructive: boolean;
  confirm: boolean;
}

/** Macro lista para ejecutar. */
export interface PreparedMacro {
  macro: Macro;
  steps: PreparedStep[];
  /** Prompt resuelto; vacío si la macro no tiene. */
  prompt: string;
}

/** Lo que se le pregunta a la persona antes de ejecutar. */
export interface ConfirmRequest {
  macro: string;
  steps: { index: number; label: string; destructive: boolean }[];
}

/** Efectos de la app que una macro puede usar. */
export interface MacroHost {
  /** Contexto actual; puede ser asíncrono (p. ej. leer la rama del servicio). */
  context(): RunContext | Promise<RunContext>;
  /** Pide confirmación; `false` cancela la macro entera. */
  confirm(request: ConfirmRequest): Promise<boolean>;
  /**
   * Abre una sesión nueva en el proyecto actual **sin activarla** (así el texto que `fill` deje en su compositor
   * está ahí cuando se muestre); devuelve su id o `null` si falló.
   */
  openSession(request: { agent: AgentKind | null; effort: string | null; planPrompt: boolean }): Promise<string | null>;
  slash(session: string, command: string, arg: string): Promise<boolean>;
  /** Ejecuta en la terminal de la persona; `true` si terminó con código 0. */
  shell(session: string, command: string): Promise<boolean>;
  mission(team: string, objective: string): Promise<boolean>;
  /** Deja el texto en el compositor de la sesión sin enviarlo. */
  fill(session: string, text: string): void;
  send(session: string, text: string): Promise<boolean>;
  /** Muestra la sesión (la activa) al terminar la macro si abrió una nueva. */
  reveal(session: string): void;
}

export type RunStatus = 'done' | 'cancelled' | 'failed';

export interface RunResult {
  status: RunStatus;
  /** Pasos ejecutados con éxito. */
  completed: number;
  total: number;
  /** Mensaje para la persona cuando `status` es `failed`. */
  error: string | null;
  /** Sesión en la que quedó la macro (la nueva si abrió una). */
  session: string | null;
}

/** La macro no es válida o le faltan datos. */
export class MacroPrepareError extends Error {
  constructor(message: string, readonly issues: readonly MacroIssue[] = []) {
    super(message);
    this.name = 'MacroPrepareError';
  }
}

/** Descripción corta de un paso resuelto. */
export function describeStep(step: ResolvedStep): string {
  switch (step.kind) {
    case 'sesion': return `Abrir una sesión nueva${step.agent ? ` de ${step.agent}` : ''}${step.effort ? ` (esfuerzo ${step.effort})` : ''}`;
    case 'slash': return `/${step.command}${step.arg ? ` ${step.arg}` : ''}`;
    case 'shell': return `Terminal: ${step.command}`;
    case 'mision': return `Iniciar misión con el equipo ${step.team}: ${step.objective}`;
  }
}

function resolveStep(step: MacroStep, values: VarValues): ResolvedStep {
  switch (step.kind) {
    case 'sesion': return { kind: 'sesion', agent: step.agent ?? null, effort: step.effort ?? null, planPrompt: step.planPrompt ?? false };
    case 'slash': return { kind: 'slash', command: step.command, arg: interpolate(step.arg ?? '', values).trim() };
    case 'shell': return { kind: 'shell', command: interpolate(step.command, values) };
    case 'mision': return { kind: 'mision', team: interpolate(step.team, values).trim(), objective: interpolate(step.objective, values).trim() };
  }
}

/** Datos obligatorios del formulario que faltan. */
function missingFields(macro: Macro, inputs: VarValues): string[] {
  return macro.fields.filter((f) => f.required && (inputs[f.name] ?? '').trim() === '').map((f) => f.label || f.name);
}

/** Valores de los datos declarados por la macro (el resto de claves de `inputs` se ignora). */
function declaredInputs(macro: Macro, inputs: VarValues): VarValues {
  return Object.fromEntries(macro.fields.map((f) => [f.name, inputs[f.name] ?? '']));
}

/**
 * Valida la macro y resuelve todas sus variables sin ejecutar nada.
 *
 * @param macro macro a preparar.
 * @param ctx contexto actual.
 * @param inputs datos del formulario por nombre.
 * @returns la macro resuelta, con los pasos que piden confirmación marcados.
 * @throws MacroPrepareError si la macro es inválida, falta un dato obligatorio o una variable no existe o no tiene valor.
 */
export function prepareMacro(macro: Macro, ctx: MacroContext, inputs: VarValues = {}): PreparedMacro {
  const issues = validateMacro(macro);
  if (issues.length > 0) throw new MacroPrepareError(`La macro «${macro.name}» no es válida: ${issues.map((i) => i.message).join('; ')}`, issues);
  const missing = missingFields(macro, inputs);
  if (missing.length > 0) throw new MacroPrepareError(`Faltan datos: ${missing.join(', ')}`);
  const values = valuesFrom(ctx, declaredInputs(macro, inputs));
  try {
    const steps = macro.steps.map((step): PreparedStep => {
      const resolved = resolveStep(step, values);
      return { step: resolved, label: describeStep(resolved), destructive: isDestructive(step), confirm: needsConfirmation(macro, step) };
    });
    return { macro, steps, prompt: interpolate(macro.prompt, values) };
  } catch (e) {
    if (e instanceof MacroVarError) throw new MacroPrepareError(e.message);
    throw e;
  }
}

/** Ejecuta un paso; devuelve la sesión resultante o el error. */
async function runStep(step: ResolvedStep, session: string | null, host: MacroHost): Promise<{ session: string | null; error: string | null }> {
  if (step.kind === 'sesion') {
    const id = await host.openSession({ agent: step.agent, effort: step.effort, planPrompt: step.planPrompt });
    return id ? { session: id, error: null } : { session, error: 'No se pudo abrir la sesión nueva.' };
  }
  if (step.kind === 'mision') {
    return { session, error: (await host.mission(step.team, step.objective)) ? null : 'No se pudo iniciar la misión.' };
  }
  if (!session) return { session, error: 'No hay una sesión activa donde ejecutar el paso.' };
  const ok = step.kind === 'slash' ? await host.slash(session, step.command, step.arg) : await host.shell(session, step.command);
  return { session, error: ok ? null : `Falló el paso: ${describeStep(step)}` };
}

/** Aplica el prompt según el modo de la macro. */
async function finish(prepared: PreparedMacro, session: string | null, host: MacroHost): Promise<string | null> {
  const { mode } = prepared.macro;
  const text = prepared.prompt;
  if (mode === 'none' || text.trim() === '') return null;
  if (!session) return 'No hay una sesión activa donde dejar el texto.';
  if (mode === 'composer') {
    host.fill(session, text);
    return null;
  }
  return (await host.send(session, text)) ? null : 'No se pudo enviar el mensaje de la macro.';
}

/**
 * Prepara y ejecuta una macro. No lanza: los fallos vuelven en el resultado.
 *
 * Los pasos que piden confirmación (destructivos y, en macros propias o editadas, los de shell) se confirman una
 * sola vez antes de empezar; sin confirmación la macro no corre.
 *
 * @param macro macro a ejecutar.
 * @param host efectos de la app.
 * @param inputs datos del formulario (modo `form`).
 * @returns cómo terminó.
 */
export async function runMacro(macro: Macro, host: MacroHost, inputs: VarValues = {}): Promise<RunResult> {
  const ctx = await host.context();
  let prepared: PreparedMacro;
  try {
    prepared = prepareMacro(macro, ctx, inputs);
  } catch (e) {
    if (e instanceof MacroPrepareError) return { status: 'failed', completed: 0, total: macro.steps.length, error: e.message, session: ctx.session };
    throw e;
  }
  const total = prepared.steps.length;
  const risky = prepared.steps.flatMap((p, index) => (p.confirm ? [{ index, label: p.label, destructive: p.destructive }] : []));
  if (risky.length > 0 && !(await host.confirm({ macro: macro.name, steps: risky }))) {
    return { status: 'cancelled', completed: 0, total, error: null, session: ctx.session };
  }
  let session = ctx.session;
  let completed = 0;
  let error: string | null = null;
  for (const { step } of prepared.steps) {
    const outcome = await runStep(step, session, host);
    session = outcome.session;
    error = outcome.error;
    if (error) break;
    completed += 1;
  }
  if (!error) error = await finish(prepared, session, host);
  if (session && session !== ctx.session) host.reveal(session);
  return { status: error ? 'failed' : 'done', completed, total, error, session };
}
