import { afterEach, describe, expect, it } from 'vitest';
import { allowClose, guardClose, installCloseGuard, resetCloseGuard, workingCount } from './close-guard.ts';
import { dialogs } from './dialogs.svelte.ts';

const list = (...status: ('busy' | 'idle' | 'waiting' | 'ended')[]) => status.map((s) => ({ status: s }));

afterEach(() => {
  resetCloseGuard();
  dialogs.close();
});

describe('aviso al cerrar la ventana', () => {
  it('cuenta solo las sesiones con un turno en marcha', () => {
    expect(workingCount(list('busy', 'idle', 'busy', 'ended', 'waiting'))).toBe(2);
    expect(workingCount([])).toBe(0);
  });

  it('sin turnos en marcha el cierre pasa y no se abre ningún diálogo', () => {
    expect(guardClose(list('idle', 'ended'))).toBe(false);
    expect(dialogs.current).toBeNull();
  });

  it('con un turno en marcha frena el cierre y abre el diálogo de salir', () => {
    expect(guardClose(list('busy'))).toBe(true);
    expect(dialogs.current?.id).toBe('quit');
  });

  it('tras confirmar, el cierre siguiente pasa aunque haya turnos', () => {
    allowClose();
    expect(guardClose(list('busy'))).toBe(false);
    expect(dialogs.current).toBeNull();
  });

  it('fuera de la app de escritorio el enganche es inerte', async () => {
    const stop = await installCloseGuard();
    expect(stop).toBeTypeOf('function');
    expect(() => stop()).not.toThrow();
  });
});
