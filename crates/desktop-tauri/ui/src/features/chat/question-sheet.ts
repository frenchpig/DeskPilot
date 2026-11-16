import { CARD_SCOPE } from './card-keys.ts';
import type { QuestionState } from './interactions.ts';

/** Borrador de una hoja de preguntas: sobrevive a cambiar de sesión o minimizar mientras la interacción siga viva. */
export interface SheetDraft {
  states: QuestionState[];
  /** Paso visible: `0..n-1` preguntas, `n` revisión. */
  step: number;
  minimized: boolean;
}

/** Acción que una tecla pide a la hoja. */
export type SheetAction = { type: 'pick'; index: number } | { type: 'next' } | { type: 'back' } | { type: 'minimize' };

/** Opciones elegibles con las teclas 1–9. */
export const KEYED_OPTIONS = 9;

const drafts = new Map<string, SheetDraft>();

/**
 * Recupera el borrador de una interacción o crea uno vacío.
 *
 * @param id id de la interacción.
 * @param count número de preguntas.
 * @param minimized cómo debe nacer si no había borrador.
 * @returns copia del borrador; un borrador con otro número de preguntas se descarta.
 */
export function loadDraft(id: string, count: number, minimized = false): SheetDraft {
  const saved = drafts.get(id);
  if (saved && saved.states.length === count) return { states: saved.states.map((s) => ({ picks: [...s.picks], other: s.other })), step: saved.step, minimized: saved.minimized };
  return { states: Array.from({ length: count }, () => ({ picks: [], other: '' })), step: 0, minimized };
}

/** Guarda el borrador de una interacción. */
export function saveDraft(id: string, draft: SheetDraft): void {
  drafts.set(id, { states: draft.states.map((s) => ({ picks: [...s.picks], other: s.other })), step: draft.step, minimized: draft.minimized });
}

/** Olvida el borrador (interacción respondida o descartada). */
export function dropDraft(id: string): void {
  drafts.delete(id);
}

/** Una pregunta tiene respuesta (opción o texto). */
export function answered(state: QuestionState | undefined): boolean {
  return !!state && (state.picks.length > 0 || state.other.trim() !== '');
}

/**
 * Siguiente paso tras `from`: la primera pregunta sin responder después de él (o desde el principio), o la revisión.
 *
 * @param states estado de cada pregunta.
 * @param from paso actual.
 * @returns índice de pregunta o `states.length` (revisión).
 */
export function nextStep(states: readonly QuestionState[], from: number): number {
  const after = states.findIndex((s, i) => i > from && !answered(s));
  if (after >= 0) return after;
  const before = states.findIndex((s) => !answered(s));
  return before >= 0 && before !== from ? before : states.length;
}

/** Con una sola pregunta no hay paso de revisión: se envía desde la propia pregunta. */
export function hasReview(count: number): boolean {
  return count > 1;
}

/**
 * Traduce una tecla a una acción de la hoja. Solo actúa con el foco dentro del dock de tarjetas, sin modificadores y
 * sin diálogo modal encima. En un campo de texto solo Esc (minimizar) y Enter (avanzar) tienen efecto.
 *
 * @param e evento de teclado.
 * @param doc documento (inyectable en pruebas).
 * @returns la acción o `null`.
 */
export function sheetKey(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'target' | 'isComposing'>, doc: Pick<Document, 'querySelector'> = document): SheetAction | null {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return null;
  const target = e.target as HTMLElement | null;
  if (!target?.closest?.(`[${CARD_SCOPE}]`) || doc.querySelector('dialog[open]')) return null;
  if (e.key === 'Escape') return { type: 'minimize' };
  const typing = target.closest('textarea, [contenteditable], input:not([type="radio"], [type="checkbox"])') !== null;
  if (e.key === 'Enter' && !e.shiftKey && !target.closest('button, textarea')) return { type: 'next' };
  if (typing) return null;
  if (e.key === 'Backspace') return { type: 'back' };
  const digit = Number(e.key);
  return Number.isInteger(digit) && digit >= 1 && digit <= KEYED_OPTIONS ? { type: 'pick', index: digit - 1 } : null;
}
