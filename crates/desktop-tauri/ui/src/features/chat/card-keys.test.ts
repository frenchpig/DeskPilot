// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { CARD_SCOPE, cardKey } from './card-keys.ts';

/** Un elemento dentro del dock de tarjetas (donde rigen las teclas sueltas). */
function inDock<T extends HTMLElement>(el: T): T {
  const dock = document.createElement('div');
  dock.setAttribute(CARD_SCOPE, '');
  dock.append(el);
  document.body.append(dock);
  return el;
}

const event = (over: Partial<Parameters<typeof cardKey>[0]> = {}) => ({ key: 'y', ctrlKey: false, metaKey: false, altKey: false, target: inDock(document.createElement('button')), isComposing: false, ...over });
const noDialog = { querySelector: () => null };

describe('teclas sueltas de las tarjetas', () => {
  it('actúa con una letra suelta y la devuelve en minúscula', () => {
    expect(cardKey(event({ key: 'Y' }), noDialog)).toBe('y');
    expect(cardKey(event({ key: 'n' }), noDialog)).toBe('n');
  });

  it('solo rige con el foco dentro del dock: una letra tecleada sobre el chat no aprueba nada', () => {
    expect(cardKey(event({ target: document.body }), noDialog)).toBeNull();
    expect(cardKey(event({ target: document.createElement('div') }), noDialog)).toBeNull();
  });

  it('ignora modificadores, teclas con nombre y la composición de IME', () => {
    expect(cardKey(event({ ctrlKey: true }), noDialog)).toBeNull();
    expect(cardKey(event({ altKey: true }), noDialog)).toBeNull();
    expect(cardKey(event({ metaKey: true }), noDialog)).toBeNull();
    expect(cardKey(event({ key: 'Enter' }), noDialog)).toBeNull();
    expect(cardKey(event({ isComposing: true }), noDialog)).toBeNull();
  });

  it('no actúa al escribir en un campo ni con un diálogo modal abierto', () => {
    const area = inDock(document.createElement('textarea'));
    const input = inDock(document.createElement('input'));
    const combo = inDock(document.createElement('div'));
    combo.setAttribute('role', 'combobox');
    for (const target of [area, input, combo]) expect(cardKey(event({ target }), noDialog)).toBeNull();
    expect(cardKey(event(), { querySelector: () => document.createElement('dialog') })).toBeNull();
  });

  it('un botón enfocado no es un campo de texto', () => {
    expect(cardKey(event({ target: inDock(document.createElement('button')) }), noDialog)).toBe('y');
  });
});
