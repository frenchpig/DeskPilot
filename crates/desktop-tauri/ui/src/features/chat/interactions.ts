/** Permisos, planes y preguntas: lectura de la carga del servicio y construcción de las respuestas (`Resolve`). */
import type { InteractionReply } from '../../lib/ipc/types.ts';
import type { Interaction, JsonValue } from '../../lib/types.ts';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
/** La carga de una interacción es JSON libre: se lee como `unknown` y se valida campo a campo. */
const payloadOf = (i: Interaction): Record<string, unknown> => {
  const raw: unknown = i.payload;
  return isObj(raw) ? raw : {};
};

/** Modos a los que se puede pasar al aprobar un plan, en el orden en que se ofrecen (`config::APPROVE_MODES`). */
export const APPROVE_MODES = ['default', 'acceptEdits', 'auto'] as const;

export interface PermissionView {
  tool: string;
  description: string;
  input: Record<string, unknown>;
  suggestions: Record<string, unknown>[];
  /** Modo en que se aprueba un plan con «aprobar»; `null` si ninguno está disponible. */
  approveMode: string | null;
  isPlan: boolean;
}

/**
 * Lee la carga de un permiso o de la aprobación de un plan.
 *
 * @param i interacción de tipo `permission` o `plan`.
 */
export function permissionView(i: Interaction): PermissionView {
  const p = payloadOf(i);
  const tool = text(p.tool);
  return {
    tool,
    description: text(p.description),
    input: isObj(p.input) ? p.input : {},
    suggestions: Array.isArray(p.suggestions) ? p.suggestions.filter(isObj) : [],
    approveMode: typeof p.approve_mode === 'string' && p.approve_mode ? p.approve_mode : null,
    isPlan: i.kind === 'plan' || tool === 'ExitPlanMode',
  };
}

/**
 * Reglas que propone el agente para no volver a preguntar, sin los cambios de modo.
 *
 * @param suggestions sugerencias tal como llegaron.
 * @param session `true` para las de esta sesión, `false` para las que se guardan en disco.
 */
export function rulesFor(suggestions: readonly Record<string, unknown>[], session: boolean): Record<string, unknown>[] {
  return suggestions.filter((s) => s.type !== 'setMode' && (s.destination === 'session') === session);
}

/**
 * Texto de las reglas que se recordarían: `Bash(cargo test:*)`, `Read`... Lo que no tiene la forma conocida se
 * resume con su tipo, nunca con JSON crudo.
 *
 * @param rules reglas propuestas (salida de `rulesFor`).
 * @returns las reglas separadas por coma, o `''` si no hay ninguna legible.
 */
export function ruleText(rules: readonly Record<string, unknown>[]): string {
  const out: string[] = [];
  for (const update of rules) {
    const list = Array.isArray(update.rules) ? update.rules : [];
    for (const rule of list) {
      if (!isObj(rule) || typeof rule.toolName !== 'string') continue;
      out.push(typeof rule.ruleContent === 'string' && rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName);
    }
  }
  return out.join(', ');
}

/** Actualización que cambia el modo de la sesión al aprobar un plan. */
export function setModeUpdate(mode: string): Record<string, unknown> {
  return { type: 'setMode', mode, destination: 'session' };
}

/**
 * Texto del plan propuesto.
 *
 * @param view permiso leído con `permissionView`.
 */
export function planText(view: PermissionView): string {
  return text(view.input.plan);
}

/**
 * Modos de aprobación ofrecidos: los de `APPROVE_MODES` presentes en los modos disponibles (lista vacía = todos).
 *
 * @param available modos de la sesión (`permission_modes`).
 */
export function offeredModes(available: readonly string[]): string[] {
  return APPROVE_MODES.filter((m) => available.length === 0 || available.includes(m));
}

export const allow = (updates: readonly unknown[] = []): InteractionReply => ({ type: 'allow', data: { updates: updates as JsonValue[] } });
export const deny = (reason = ''): InteractionReply => ({ type: 'deny', data: { reason } });
export const answers = (values: Record<string, string>): InteractionReply => ({ type: 'answers', data: { answers: values } });

export interface QuestionOption {
  label: string;
  description: string;
  /** Vista previa opcional (código, maqueta) que la hoja muestra junto a la opción enfocada. */
  preview: string;
}

export interface QuestionView {
  /** Clave bajo la que viaja la respuesta: el `id`, o el texto de la pregunta si no lo tiene. */
  key: string;
  header: string;
  question: string;
  multi: boolean;
  secret: boolean;
  options: QuestionOption[];
}

/**
 * Lee las preguntas de un formulario del agente. Acepta los nombres del servicio (`multi`, `secret`)
 * y los de la herramienta original (`multiSelect`, `isSecret`).
 *
 * @param i interacción de tipo `question`.
 */
export function questionViews(i: Interaction): QuestionView[] {
  const raw = payloadOf(i).questions;
  const list: unknown[] = Array.isArray(raw) ? raw : [];
  return list.filter(isObj).map((q) => {
    const question = text(q.question) || text(q.prompt);
    const options = (Array.isArray(q.options) ? q.options : []).flatMap((o): QuestionOption[] => {
      if (typeof o === 'string') return o ? [{ label: o, description: '', preview: '' }] : [];
      return isObj(o) && text(o.label) ? [{ label: text(o.label), description: text(o.description), preview: text(o.preview) }] : [];
    });
    return {
      key: text(q.id) || question,
      header: text(q.header),
      question,
      multi: q.multi === true || q.multiSelect === true,
      secret: q.secret === true || q.isSecret === true,
      options,
    };
  });
}

export interface QuestionState {
  picks: string[];
  other: string;
}

/**
 * Respuesta de una pregunta: etiquetas elegidas y texto libre, unidos con coma (como `AskForm::answers`).
 *
 * @param state lo que eligió y escribió el usuario.
 */
export function answerText(state: QuestionState): string {
  const parts = [...state.picks];
  if (state.other.trim()) parts.push(state.other.trim());
  return parts.join(', ');
}

/** Todas las preguntas tienen una opción o texto. */
export function isComplete(states: readonly QuestionState[]): boolean {
  return states.length > 0 && states.every((s) => s.picks.length > 0 || s.other.trim() !== '');
}

/**
 * Respuestas listas para `Resolve`: una cadena por pregunta, con la clave que espera el servicio.
 *
 * @param questions preguntas del formulario.
 * @param states estado de cada una, en el mismo orden.
 */
export function collectAnswers(questions: readonly QuestionView[], states: readonly QuestionState[]): Record<string, string> {
  return Object.fromEntries(questions.map((q, i) => [q.key, answerText(states[i])]));
}

/**
 * Alterna o fija una opción: en selección simple sustituye (y borra el texto libre); en múltiple alterna.
 *
 * @returns el estado nuevo (no modifica el recibido).
 */
export function togglePick(state: QuestionState, label: string, multi: boolean): QuestionState {
  if (!multi) return { picks: [label], other: '' };
  const picks = state.picks.includes(label) ? state.picks.filter((p) => p !== label) : [...state.picks, label];
  return { ...state, picks };
}

/**
 * Escribe en el texto libre; en selección simple, quita la opción elegida.
 *
 * @returns el estado nuevo.
 */
export function typeOther(state: QuestionState, value: string, multi: boolean): QuestionState {
  return { picks: multi || value === '' ? state.picks : [], other: value };
}
