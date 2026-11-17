// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { CARD_SCOPE } from './card-keys.ts';
import { answered, dropDraft, hasReview, loadDraft, nextStep, saveDraft, sheetKey } from './question-sheet.ts';

/** Un elemento dentro del dock de tarjetas. */
function inDock<T extends HTMLElement>(el: T): T {
  const dock = document.createElement('div');
  dock.setAttribute(CARD_SCOPE, '');
  dock.append(el);
  document.body.append(dock);
  return el;
}

function input(type: string): HTMLInputElement {
  const el = document.createElement('input');
  el.type = type;
  return inDock(el);
}

const event = (over: Partial<Parameters<typeof sheetKey>[0]> = {}) => ({ key: '1', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: inDock(document.createElement('div')), isComposing: false, ...over });
const noDialog = { querySelector: () => null };
const empty = { picks: [], other: '' };

describe('borrador de la hoja', () => {
  it('conserva respuestas, paso y minimizado por interacción, y se olvida al descartarlo', () => {
    const draft = loadDraft('q1', 2);
    expect(draft).toEqual({ states: [empty, empty], step: 0, minimized: false });
    draft.states[0] = { picks: ['A'], other: '' };
    draft.step = 1;
    draft.minimized = true;
    saveDraft('q1', draft);
    draft.states[0].picks.push('mutado');
    expect(loadDraft('q1', 2)).toEqual({ states: [{ picks: ['A'], other: '' }, empty], step: 1, minimized: true });
    dropDraft('q1');
    expect(loadDraft('q1', 2).step).toBe(0);
  });

  it('un borrador con otro número de preguntas no se reutiliza; nace minimizada si se pide', () => {
    saveDraft('q2', { states: [{ picks: ['A'], other: '' }], step: 0, minimized: false });
    expect(loadDraft('q2', 3, true)).toEqual({ states: [empty, empty, empty], step: 0, minimized: true });
  });
});

describe('pasos', () => {
  it('avanza a la siguiente sin responder, vuelve a una anterior pendiente o llega a la revisión', () => {
    const a = { picks: ['x'], other: '' };
    expect(nextStep([a, empty, empty], 0)).toBe(1);
    expect(nextStep([empty, a, a], 1)).toBe(0);
    expect(nextStep([a, a, a], 1)).toBe(3);
    expect(answered({ picks: [], other: '  ' })).toBe(false);
    expect(answered({ picks: [], other: 'texto' })).toBe(true);
    expect(hasReview(1)).toBe(false);
    expect(hasReview(2)).toBe(true);
  });
});

describe('teclas de la hoja', () => {
  it('1–9 eligen opción, Enter avanza, Esc minimiza y Retroceso vuelve', () => {
    expect(sheetKey(event({ key: '3' }), noDialog)).toEqual({ type: 'pick', index: 2 });
    expect(sheetKey(event({ key: 'Enter' }), noDialog)).toEqual({ type: 'next' });
    expect(sheetKey(event({ key: 'Escape' }), noDialog)).toEqual({ type: 'minimize' });
    expect(sheetKey(event({ key: 'Backspace' }), noDialog)).toEqual({ type: 'back' });
    expect(sheetKey(event({ key: '0' }), noDialog)).toBeNull();
  });

  it('en un radio las cifras siguen valiendo; en un campo de texto solo Esc y Enter', () => {
    expect(sheetKey(event({ key: '2', target: input('radio') }), noDialog)).toEqual({ type: 'pick', index: 1 });
    const text = input('text');
    expect(sheetKey(event({ key: '2', target: text }), noDialog)).toBeNull();
    expect(sheetKey(event({ key: 'Backspace', target: text }), noDialog)).toBeNull();
    expect(sheetKey(event({ key: 'Enter', target: text }), noDialog)).toEqual({ type: 'next' });
    expect(sheetKey(event({ key: 'Escape', target: text }), noDialog)).toEqual({ type: 'minimize' });
  });

  it('fuera del dock, con modificadores, componiendo o con un diálogo abierto no hace nada (Esc ya no cancela nada global)', () => {
    const outside = document.createElement('div');
    document.body.append(outside);
    expect(sheetKey(event({ key: 'Escape', target: outside }), noDialog)).toBeNull();
    expect(sheetKey(event({ ctrlKey: true }), noDialog)).toBeNull();
    expect(sheetKey(event({ isComposing: true }), noDialog)).toBeNull();
    expect(sheetKey(event({ key: 'Escape' }), { querySelector: () => document.body })).toBeNull();
    expect(sheetKey(event({ key: 'Enter', target: inDock(document.createElement('button')) }), noDialog)).toBeNull();
  });
});
