// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { cardKey } from './card-keys.ts';

const event = (over: Partial<Parameters<typeof cardKey>[0]> = {}) => ({ key: 'y', ctrlKey: false, metaKey: false, altKey: false, target: document.body, isComposing: false, ...over });
const noDialog = { querySelector: () => null };

describe('teclas sueltas de las tarjetas', () => {
  it('actúa con una letra suelta y la devuelve en minúscula', () => {
    expect(cardKey(event({ key: 'Y' }), noDialog)).toBe('y');
    expect(cardKey(event({ key: 'n' }), noDialog)).toBe('n');
  });

  it('ignora modificadores, teclas con nombre y la composición de IME', () => {
    expect(cardKey(event({ ctrlKey: true }), noDialog)).toBeNull();
    expect(cardKey(event({ altKey: true }), noDialog)).toBeNull();
    expect(cardKey(event({ metaKey: true }), noDialog)).toBeNull();
    expect(cardKey(event({ key: 'Enter' }), noDialog)).toBeNull();
    expect(cardKey(event({ isComposing: true }), noDialog)).toBeNull();
  });

  it('no actúa al escribir en un campo ni con un diálogo modal abierto', () => {
    const area = document.createElement('textarea');
    const input = document.createElement('input');
    const combo = document.createElement('div');
    combo.setAttribute('role', 'combobox');
    for (const target of [area, input, combo]) expect(cardKey(event({ target }), noDialog)).toBeNull();
    expect(cardKey(event(), { querySelector: () => document.createElement('dialog') })).toBeNull();
  });

  it('un botón enfocado no es un campo de texto', () => {
    expect(cardKey(event({ target: document.createElement('button') }), noDialog)).toBe('y');
  });
});
