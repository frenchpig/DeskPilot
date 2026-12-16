// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { lastInputWasTouch, trackInputKind } from './input-kind.ts';

function press(type: string, init: Record<string, unknown> = {}): void {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, init);
  document.body.dispatchEvent(event);
}

describe('última entrada', () => {
  it('distingue táctil, ratón y teclado', () => {
    trackInputKind(document);
    expect(lastInputWasTouch()).toBe(false);
    press('pointerdown', { pointerType: 'touch' });
    expect(lastInputWasTouch()).toBe(true);
    press('keydown');
    expect(lastInputWasTouch()).toBe(false);
    press('pointerdown', { pointerType: 'pen' });
    expect(lastInputWasTouch()).toBe(true);
    press('pointerdown', { pointerType: 'mouse' });
    expect(lastInputWasTouch()).toBe(false);
  });

  it('seguir dos veces el mismo documento no duplica oyentes', () => {
    trackInputKind(document);
    trackInputKind(document);
    press('pointerdown', { pointerType: 'touch' });
    expect(lastInputWasTouch()).toBe(true);
  });
});
