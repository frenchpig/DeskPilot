import { describe, expect, it } from 'vitest';
import { applyRootState, clearRootState, deriveRootState } from './root-state.svelte.ts';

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
