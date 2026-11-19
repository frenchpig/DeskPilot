import { describe, expect, it } from 'vitest';
import type { ChatEntry } from '../../lib/types.ts';
import { buildRows, highlightedSteps, rowOfSequence, summarizeSteps } from './steps.ts';

const tool = (sequence: number, status: 'Running' | 'Done' | 'Failed' = 'Done'): ChatEntry => ({
  sequence, item: { Tool: { id: `t${sequence}`, name: 'Bash', label: 'ls', kind: 'Shell', status, detail: '' } },
});
const think = (sequence: number): ChatEntry => ({ sequence, item: { Thinking: 'pienso' } as unknown as ChatEntry['item'] });
const text = (sequence: number): ChatEntry => ({ sequence, item: { Assistant: 'hola' } });

describe('agrupar pasos', () => {
  it('una herramienta sola no se agrupa', () => {
    expect(buildRows([text(1), tool(2), text(3)]).map((r) => r.kind)).toEqual(['entry', 'entry', 'entry']);
  });

  it('dos o más herramientas consecutivas forman un grupo con la secuencia del primero como clave', () => {
    const rows = buildRows([text(1), tool(2), tool(3), tool(4), text(5)]);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual({ kind: 'steps', key: 'steps-2', indices: [1, 2, 3] });
  });

  it('el razonamiento entre herramientas entra en el grupo; el de los extremos queda suelto', () => {
    const rows = buildRows([think(1), tool(2), think(3), tool(4), think(5)]);
    expect(rows.map((r) => r.kind)).toEqual(['entry', 'steps', 'entry']);
    expect(rows[1]).toMatchObject({ indices: [1, 2, 3] });
  });

  it('el texto del agente corta los tramos', () => {
    expect(buildRows([tool(1), tool(2), text(3), tool(4), tool(5)]).map((r) => r.kind)).toEqual(['steps', 'entry', 'steps']);
  });

  it('la clave no cambia al crecer el tramo', () => {
    const key = (n: number) => (buildRows(Array.from({ length: n }, (_, i) => tool(i + 1)))[0] as { key: string }).key;
    expect(key(2)).toBe(key(6));
  });

  it('encuentra la fila de una secuencia dentro de un grupo', () => {
    const entries = [text(1), tool(2), tool(3), text(4)];
    const rows = buildRows(entries);
    expect([rowOfSequence(rows, entries, 3), rowOfSequence(rows, entries, 4), rowOfSequence(rows, entries, 9)]).toEqual([1, 2, -1]);
  });

  it('resume y destaca en curso, fallidos y último', () => {
    const steps = [tool(1), tool(2, 'Failed'), tool(3), tool(4, 'Running'), tool(5)];
    expect(summarizeSteps(steps)).toEqual({ tools: 5, failed: 1, running: 1 });
    expect(highlightedSteps(steps)).toEqual([1, 3, 4]);
    expect(highlightedSteps([tool(1), tool(2)])).toEqual([1]);
  });
});
