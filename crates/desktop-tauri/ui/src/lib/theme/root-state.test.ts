import { describe, expect, it } from 'vitest';
import {
  applyRootState, applyShellState, clearRootState, clearShellState, deriveRootState, deriveShellState, type ShellInput,
} from './root-state.svelte.ts';

const s = (status: 'idle' | 'busy' | 'waiting' | 'interrupted' | 'ended', pending = 0, agents = 0, end?: 'fail' | 'calm') => ({ status, pending, agents, end });

describe('estado de la raíz', () => {
  it('sin sesión: idle y 0 subagentes', () => {
    expect(deriveRootState(undefined, true)).toEqual({ mood: 'idle', subagents: 0 });
  });

  it('sin enlace: error', () => {
    expect(deriveRootState(s('busy'), false).mood).toBe('error');
  });

  it('mapea el estado del servicio', () => {
    expect(deriveRootState(s('busy'), true).mood).toBe('running');
    expect(deriveRootState(s('ended'), true).mood).toBe('ok');
    expect(deriveRootState(s('interrupted', 0, 0, 'fail'), true).mood).toBe('killed');
  });

  it('una interrupción sin fallo (o sin motivo) no pinta la mascota como detenida', () => {
    expect(deriveRootState(s('interrupted'), true).mood).toBe('idle');
    expect(deriveRootState(s('interrupted', 0, 0, 'calm'), true).mood).toBe('idle');
  });

  it('lo pendiente gana a busy, pero no a una sesión terminada', () => {
    expect(deriveRootState(s('busy', 1), true).mood).toBe('waiting');
    expect(deriveRootState(s('interrupted', 2, 0, 'fail'), true).mood).toBe('killed');
  });

  it('cuenta subagentes activos y sanea valores raros', () => {
    expect(deriveRootState(s('busy', 0, 3), true).subagents).toBe(3);
    expect(deriveRootState(s('busy', 0, -2), true).subagents).toBe(0);
    expect(deriveRootState(s('busy', 0, Number.NaN), true).subagents).toBe(0);
  });

  it('escribe atributos solo si cambian y los limpia', () => {
    let writes = 0;
    const store: Record<string, string> = {};
    const dataset = new Proxy(store, { set: (o, k: string, v: string) => { writes++; o[k] = v; return true; } });
    const el = { dataset } as unknown as HTMLElement;
    applyRootState(el, { mood: 'running', subagents: 2 });
    expect([el.dataset.mood, el.dataset.subagents]).toEqual(['running', '2']);
    expect(writes).toBe(2);
    applyRootState(el, { mood: 'running', subagents: 2 });
    expect(writes).toBe(2);
    clearRootState(el);
    expect(el.dataset.mood).toBeUndefined();
    expect(el.dataset.subagents).toBeUndefined();
  });
});

const shell = (over: Partial<ShellInput> = {}): ShellInput => ({
  online: true, old: false, layout: 'framed', narrow: false, world: false, tree: true, side: true, ...over,
});

describe('estado del shell para el revamp', () => {
  it('traduce las banderas del shell a los valores del contrato', () => {
    expect(deriveShellState(shell({ layout: 'framed', narrow: true, world: true, tree: false, side: false }))).toEqual({
      st: 'vacio', conn: 'ok', layout: 'marcos', narrow: 'on', mode: 'mundo', tree: 'off', side: 'off', drawer: '',
    });
    expect(deriveShellState(shell({ layout: 'zen', drawer: 'tree' })).layout).toBe('zen');
    expect(deriveShellState(shell({ drawer: 'side' })).drawer).toBe('side');
  });

  it('el enlace distingue caído, servicio antiguo y correcto', () => {
    expect(deriveShellState(shell()).conn).toBe('ok');
    expect(deriveShellState(shell({ old: true })).conn).toBe('old');
    expect(deriveShellState(shell({ online: false, old: true })).conn).toBe('down');
  });

  it('data-st: sin enlace desconectado; sin sesión o sin entradas vacío', () => {
    const live = { status: 'idle' as const, entries: 3 };
    expect(deriveShellState(shell({ online: false, session: live })).st).toBe('desconectado');
    expect(deriveShellState(shell()).st).toBe('vacio');
    expect(deriveShellState(shell({ session: { ...live, entries: 0 } })).st).toBe('vacio');
    expect(deriveShellState(shell({ session: live })).st).toBe('terminada');
  });

  it('data-st: trabajando, pendientes y finales', () => {
    expect(deriveShellState(shell({ session: { status: 'busy', entries: 2 } })).st).toBe('trabajando');
    expect(deriveShellState(shell({ session: { status: 'busy', entries: 2, interaction: 'permission' } })).st).toBe('permiso');
    expect(deriveShellState(shell({ session: { status: 'waiting', entries: 2, interaction: 'plan' } })).st).toBe('plan');
    expect(deriveShellState(shell({ session: { status: 'waiting', entries: 2, interaction: 'question' } })).st).toBe('pregunta');
    expect(deriveShellState(shell({ session: { status: 'interrupted', entries: 2, end: 'fail' } })).st).toBe('error');
    expect(deriveShellState(shell({ session: { status: 'ended', entries: 2, interaction: 'plan' } })).st).toBe('terminada');
  });

  it('escribe solo lo que cambia y limpia todo', () => {
    let writes = 0;
    const store: Record<string, string> = {};
    const dataset = new Proxy(store, { set: (o, k: string, v: string) => { writes++; o[k] = v; return true; } });
    const el = { dataset } as unknown as HTMLElement;
    const state = deriveShellState(shell());
    applyShellState(el, state);
    expect(writes).toBe(8);
    applyShellState(el, state);
    expect(writes).toBe(8);
    clearShellState(el);
    expect(Object.keys(store)).toEqual([]);
  });
});
