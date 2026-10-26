// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { guardKeyboard, modalOpen } from './keyboard-guard.ts';

function fakeTarget() {
  const listeners = new Set<(e: Event) => void>();
  return {
    addEventListener: (_t: string, l: EventListenerOrEventListenerObject) => listeners.add(l as (e: Event) => void),
    removeEventListener: (_t: string, l: EventListenerOrEventListenerObject) => listeners.delete(l as (e: Event) => void),
    fire(key: string, init: KeyboardEventInit = {}) {
      const e = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
      listeners.forEach((l) => l(e));
      return e;
    },
    size: () => listeners.size,
  };
}

describe('guardia del teclado global', () => {
  it('reenvía las teclas cuando no hay nada modal encima', () => {
    const target = fakeTarget();
    const inner = vi.fn();
    guardKeyboard(target, () => false).addEventListener('keydown', inner);
    target.fire('F2');
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it('con un modal abierto no ejecuta atajos pero sigue cancelando los del navegador', () => {
    const target = fakeTarget();
    const inner = vi.fn();
    guardKeyboard(target, () => true).addEventListener('keydown', inner);
    expect(target.fire('F2').defaultPrevented).toBe(false);
    expect(target.fire('F5').defaultPrevented).toBe(true);
    expect(target.fire('f', { ctrlKey: true, code: 'KeyF' }).defaultPrevented).toBe(true);
    expect(target.fire('Control').defaultPrevented).toBe(false);
    expect(inner).not.toHaveBeenCalled();
  });

  it('desengancha el listener original y admite objetos con handleEvent', () => {
    const target = fakeTarget();
    const guarded = guardKeyboard(target, () => false);
    const handler = vi.fn();
    const object = { handleEvent: handler };
    guarded.addEventListener('keydown', object);
    target.fire('a');
    expect(handler).toHaveBeenCalledTimes(1);
    guarded.removeEventListener('keydown', object);
    expect(target.size()).toBe(0);
    guarded.removeEventListener('keydown', object);
  });

  it('modalOpen detecta un <dialog open>', () => {
    expect(modalOpen()).toBe(false);
    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    document.body.append(dialog);
    expect(modalOpen()).toBe(true);
    dialog.remove();
  });
});
