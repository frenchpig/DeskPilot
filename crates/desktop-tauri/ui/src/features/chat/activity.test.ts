import { describe, expect, it } from 'vitest';
import type { ChatEntry, Interaction } from '../../lib/types.ts';
import { activityText, agentsText, currentActivity, describeTool, elapsedText, sessionLine } from './activity.ts';

const tool = (sequence: number, name: string, label: string, kind: 'Search' | 'Edit' | 'Shell' | 'Spawn' | 'Web' | 'Other', status: 'Running' | 'Done' | 'Failed'): ChatEntry =>
  ({ sequence, item: { Tool: { id: `t${sequence}`, name, label, kind, status, detail: '' } } });
const base = { entries: [] as ChatEntry[], streaming: false, thinking: false, status: 'busy' as const, head: null };
const permission = { id: 'i1', revision: 1, kind: 'permission', payload: { tool: 'Bash' } } as unknown as Interaction;

describe('actividad actual', () => {
  it('describe la herramienta con verbo y objeto', () => {
    expect(describeTool('Read', 'src/app.rs', 'Search')).toEqual({ verb: 'Leyendo', object: 'src/app.rs' });
    expect(describeTool('Bash', 'cargo test', 'Shell')).toEqual({ verb: 'Ejecutando', object: 'cargo test' });
    expect(describeTool('Rara', 'x', 'Other')).toEqual({ verb: 'Usando', object: 'Rara x' });
  });

  it('toma la herramienta en curso más reciente', () => {
    const a = currentActivity({ ...base, entries: [tool(1, 'Read', 'a.rs', 'Search', 'Done'), tool(2, 'Bash', 'cargo test', 'Shell', 'Running')] });
    expect(a).toMatchObject({ kind: 'tool', verb: 'Ejecutando', object: 'cargo test', key: 't-2', waiting: false });
    expect(activityText(a!)).toBe('Ejecutando cargo test');
  });

  it('sin herramienta en curso distingue escritura, razonamiento y trabajo', () => {
    expect(currentActivity({ ...base, streaming: true })?.kind).toBe('writing');
    expect(currentActivity({ ...base, thinking: true })?.verb).toBe('Pensando…');
    expect(currentActivity(base)?.kind).toBe('working');
  });

  it('inactivo no tiene actividad, y lo que espera a la persona manda sobre el trabajo', () => {
    expect(currentActivity({ ...base, status: 'idle' })).toBeNull();
    expect(currentActivity({ ...base, head: permission })).toMatchObject({ kind: 'permission', verb: 'Esperando tu permiso', object: 'Bash', waiting: true });
    expect(currentActivity({ ...base, status: 'waiting', head: { ...permission, kind: 'question' } as Interaction })?.kind).toBe('question');
  });

  it('la pose de la mascota sigue a la herramienta; sin herramienta piensa y esperando no tiene pose', () => {
    const pose = (kind: 'Search' | 'Edit' | 'Shell' | 'Spawn' | 'Web' | 'Other') => currentActivity({ ...base, entries: [tool(1, 'X', 'y', kind, 'Running')] })?.pose;
    expect((['Search', 'Edit', 'Shell', 'Spawn', 'Web', 'Other'] as const).map(pose)).toEqual(['search', 'edit', 'shell', 'spawn', 'web', 'edit']);
    expect(currentActivity({ ...base, streaming: true })?.pose).toBe('edit');
    expect(currentActivity({ ...base, thinking: true })?.pose).toBe('think');
    expect(currentActivity(base)?.pose).toBe('think');
    expect(currentActivity({ ...base, head: permission })?.pose).toBeNull();
  });

  it('la línea del árbol cuenta los subagentes en singular y plural', () => {
    expect(agentsText(1)).toBe('1 subagente');
    expect(agentsText(3)).toBe('3 subagentes');
    expect(sessionLine({ ...base, agents: 1 })).toBe('Trabajando · 1 subagente');
    expect(sessionLine({ ...base, agents: 2 })).toBe('Trabajando · 2 subagentes');
    expect(sessionLine({ ...base, agents: 2, entries: [tool(1, 'Bash', 'cargo test', 'Shell', 'Running')] })).toBe('Ejecutando cargo test · 2 subagentes');
  });

  it('sin subagentes la línea no cambia y esperar a la persona manda sobre los subagentes', () => {
    expect(sessionLine({ ...base, agents: 0 })).toBe('Trabajando…');
    expect(sessionLine({ ...base, status: 'idle', agents: 0 })).toBe('');
    expect(sessionLine({ ...base, status: 'waiting', agents: 2 })).toBe('Esperando tu respuesta');
    expect(sessionLine({ ...base, head: permission, agents: 2 })).toBe('Esperando tu permiso Bash');
  });

  it('formatea el tiempo transcurrido', () => {
    expect([0, 4_900, 59_999, 65_000, 3_725_000].map(elapsedText)).toEqual(['0 s', '4 s', '59 s', '1 min 05 s', '62 min 05 s']);
  });
});

describe('línea del árbol', () => {
  it('idle recién terminado dice Listo; la espera manda sobre esa marca', () => {
    expect(sessionLine({ ...base, status: 'idle', unseen: true })).toBe('Listo');
    expect(sessionLine({ ...base, status: 'idle' })).toBe('');
    expect(sessionLine({ ...base, status: 'waiting', unseen: true, head: permission })).toContain('Esperando');
  });

  it('una sesión interrumpida dice por qué, y sin motivo conserva el texto genérico', () => {
    expect(sessionLine({ ...base, status: 'interrupted', end: { end_reason: 'service_shutdown' } })).toBe('Cortada al cerrar la app');
    expect(sessionLine({ ...base, status: 'interrupted', end: { end_reason: 'agent_crash', end_detail: 'código 1' } })).toBe('El agente falló (código 1)');
    expect(sessionLine({ ...base, status: 'interrupted' })).toBe('Interrumpida');
    expect(sessionLine({ ...base, status: 'ended' })).toBe('Terminada');
  });

  it('una sesión ocupada sin señales dice desde cuándo no responde', () => {
    const at = new Date(2026, 10, 18, 14, 32).getTime();
    expect(sessionLine({ ...base, status: 'busy', end: { silent_since: at } })).toBe('Sin respuesta desde 14:32');
    expect(sessionLine({ ...base, status: 'busy', end: { silent_since: null } })).toBe('Trabajando…');
  });
});
