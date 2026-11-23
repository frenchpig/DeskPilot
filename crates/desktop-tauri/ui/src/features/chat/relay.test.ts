/** Relevo de sesión: papel en la cadena, cuenta atrás, avisos y marca del medidor. */
import { describe, expect, it } from 'vitest';
import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
import { graceSecs, relayLabel, relayMark, relayNotice, relayRole } from './relay.ts';

const BASE: RelayInfo = { state: 'idle', at_tokens: 200_000, deadline: null, chain: 0, from: null, to: null, reason: null };

describe('relevo de sesión', () => {
  it('la relevada es from, la que continúa es to y una suelta no es nada', () => {
    expect(relayRole({ ...BASE, state: 'done', to: 'b' })).toBe('from');
    expect(relayRole({ ...BASE, from: 'a', chain: 1 })).toBe('to');
    expect(relayRole(BASE)).toBeNull();
    expect(relayRole(undefined)).toBeNull();
  });

  it('solo las sesiones de una cadena llevan el ↻ en su etiqueta', () => {
    expect(relayLabel('api', { ...BASE, from: 'a' })).toBe('↻ api');
    expect(relayLabel('api', BASE)).toBe('api');
    expect(relayLabel('api', null)).toBe('api');
  });

  it('la cuenta atrás redondea hacia arriba y no baja de cero', () => {
    expect(graceSecs(10_500, 10_000)).toBe(1);
    expect(graceSecs(20_000, 10_000)).toBe(10);
    expect(graceSecs(5_000, 10_000)).toBe(0);
  });

  it('la gracia es cancelable y cuenta; el traspaso no se cancela; el fallo es un error', () => {
    const armed = relayNotice({ ...BASE, state: 'armed', deadline: 18_000 }, 10_000);
    expect(armed).toMatchObject({ cancelable: true, tone: 'info' });
    expect(armed?.text).toContain('8 s');
    expect(relayNotice({ ...BASE, state: 'handoff' }, 0)).toMatchObject({ cancelable: false, tone: 'info' });
    const failed = relayNotice({ ...BASE, state: 'failed', reason: 'la plantilla está vacía' }, 0);
    expect(failed).toMatchObject({ cancelable: false, tone: 'danger' });
    expect(failed?.text).toContain('la plantilla está vacía');
  });

  it('en reposo, terminado o sin relevo no hay aviso', () => {
    expect(relayNotice(BASE, 0)).toBeNull();
    expect(relayNotice({ ...BASE, state: 'done', to: 'b' }, 0)).toBeNull();
    expect(relayNotice(undefined, 0)).toBeNull();
  });

  it('la marca del medidor cae en la fracción del umbral y no se inventa sin ventana', () => {
    expect(relayMark(BASE, 1_000_000)).toMatchObject({ at: 0.2, kind: 'relay' });
    expect(relayMark(BASE, 0)).toBeNull();
    expect(relayMark({ ...BASE, at_tokens: 0 }, 1_000_000)).toBeNull();
    expect(relayMark(BASE, 100_000)).toBeNull();
    expect(relayMark(null, 1_000_000)).toBeNull();
  });
});
