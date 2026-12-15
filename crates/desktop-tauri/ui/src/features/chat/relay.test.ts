/** Relevo de sesión: papel en la cadena, cuenta atrás, avisos y marca del medidor. */
import { describe, expect, it } from 'vitest';
import type { RelayInfo } from '../../lib/ipc/gen/index.ts';
import { graceSecs, relayChip, relayContinuesTitle, relayLabel, relayMark, relayNotice, relayRole, relayedText } from './relay.ts';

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

  it('la gracia dice qué pasará y es cancelable; el traspaso no se cancela; el fallo se reintenta o se descarta', () => {
    const armed = relayNotice({ ...BASE, state: 'armed', deadline: 18_000 }, 10_000);
    expect(armed).toMatchObject({ cancelable: true, tone: 'info', busy: false });
    expect(armed?.text).toBe('Paso a una sesión nueva en 8 s y cierro esta.');
    const handoff = relayNotice({ ...BASE, state: 'handoff' }, 0);
    expect(handoff).toMatchObject({ cancelable: false, tone: 'info', busy: true });
    const failed = relayNotice({ ...BASE, state: 'failed', reason: 'la plantilla está vacía' }, 0);
    expect(failed).toMatchObject({ cancelable: false, tone: 'danger', retryable: true, dismissable: true });
    expect(failed?.text).toBe('No se pudo relevar: la plantilla está vacía. Sigues en esta sesión.');
  });

  it('el texto para lectores de pantalla no cambia con la cuenta atrás', () => {
    const at = (now: number): string | undefined => relayNotice({ ...BASE, state: 'armed', deadline: 18_000 }, now)?.announce;
    expect(at(10_000)).toBe(at(15_000));
    expect(at(10_000)).toBeTruthy();
  });

  it('una sesión ya relevada lo dice sin ofrecer nada; en reposo o sin relevo no hay aviso', () => {
    expect(relayNotice({ ...BASE, state: 'done', to: 'b' }, 0)).toMatchObject({ tone: 'info', cancelable: false, retryable: false, dismissable: false });
    expect(relayNotice(BASE, 0)).toBeNull();
    expect(relayNotice(undefined, 0)).toBeNull();
  });

  it('la ficha de la pestaña solo marca el relevo en curso o fallido', () => {
    expect(relayChip({ ...BASE, state: 'armed' })).toMatchObject({ tone: 'info', text: 'Relevando' });
    expect(relayChip({ ...BASE, state: 'handoff' })).toMatchObject({ tone: 'info' });
    expect(relayChip({ ...BASE, state: 'failed', reason: 'x' })).toMatchObject({ tone: 'danger', text: 'Relevo fallido' });
    expect(relayChip(BASE)).toBeNull();
    expect(relayChip({ ...BASE, state: 'done', to: 'b' })).toBeNull();
    expect(relayChip(undefined)).toBeNull();
  });

  it('la sesión que continúa a otra lo dice en su título', () => {
    const known = [{ id: 'a', label: 'api' }];
    expect(relayContinuesTitle({ ...BASE, from: 'a' }, known)).toBe('Continúa «api»');
    expect(relayContinuesTitle({ ...BASE, from: 'z' }, known)).toBe('Continúa otra sesión');
    expect(relayContinuesTitle({ ...BASE, state: 'done', to: 'b' }, known)).toBeNull();
    expect(relayContinuesTitle(BASE, known)).toBeNull();
  });

  it('el aviso de deshacer nombra la sesión nueva', () => {
    expect(relayedText('api')).toBe('Contexto relevado a «api»');
  });

  it('la marca del medidor cae en la fracción del umbral y no se inventa sin ventana', () => {
    expect(relayMark(BASE, 1_000_000)).toMatchObject({ at: 0.2, kind: 'relay' });
    expect(relayMark(BASE, 0)).toBeNull();
    expect(relayMark({ ...BASE, at_tokens: 0 }, 1_000_000)).toBeNull();
    expect(relayMark(BASE, 100_000)).toBeNull();
    expect(relayMark(null, 1_000_000)).toBeNull();
  });
});
