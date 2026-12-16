import { describe, expect, it } from 'vitest';
import { isBackdropDismiss } from './dialog-dismiss.ts';

describe('cierre de un diálogo por el fondo', () => {
  const dialog = {} as EventTarget;
  const button = {} as EventTarget;

  it('cierra cuando se pulsa y se suelta en el fondo', () => {
    expect(isBackdropDismiss(dialog, dialog, dialog)).toBe(true);
  });

  it('no cierra si la pulsación empezó en un control, aunque el clic llegue al diálogo', () => {
    expect(isBackdropDismiss(button, dialog, dialog)).toBe(false);
  });

  it('no cierra sin pulsación previa (clic sintético) ni si el clic fue dentro', () => {
    expect(isBackdropDismiss(null, dialog, dialog)).toBe(false);
    expect(isBackdropDismiss(dialog, button, dialog)).toBe(false);
  });

  it('no cierra mientras el diálogo no existe', () => {
    expect(isBackdropDismiss(null, null, undefined)).toBe(false);
  });
});
