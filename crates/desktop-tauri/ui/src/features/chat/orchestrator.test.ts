import { describe, expect, it } from 'vitest';
import type { ChatEntry } from '../../lib/types.ts';
import { lastCommittedAssistant, turnAssistant } from './orchestrator.ts';

const user = (sequence: number, text: string): ChatEntry => ({ sequence, item: { User: text } });
const assistant = (sequence: number, text: string): ChatEntry => ({ sequence, item: { Assistant: text } });
const tool = (sequence: number): ChatEntry =>
  ({ sequence, item: { Tool: { id: `t${sequence}`, name: 'Read', label: 'a.rs', kind: 'Search', status: 'Running', detail: '' } } });

describe('texto del orquestador en el turno', () => {
  it('el stream manda sobre el historial', () => {
    expect(turnAssistant([assistant(1, 'viejo')], 'nuevo')).toBe('nuevo');
  });

  it('tras herramientas conserva el último Assistant del turno', () => {
    expect(turnAssistant([user(1, 'hazlo'), assistant(2, 'delego'), tool(3)], '')).toBe('delego');
  });

  it('un User nuevo cierra el turno anterior', () => {
    expect(turnAssistant([assistant(1, 'ayer'), user(2, 'sigue')], '')).toBe('');
    expect(turnAssistant([assistant(1, 'ayer'), user(2, 'sigue'), assistant(3, 'hoy')], '')).toBe('hoy');
  });

  it('sin texto ni stream queda vacío', () => {
    expect(turnAssistant([user(1, 'hola'), tool(2)], '')).toBe('');
  });
});

describe('última respuesta enviada', () => {
  it('ignora el stream y no se corta en el User nuevo', () => {
    expect(lastCommittedAssistant([assistant(1, 'ayer'), user(2, 'sigue')])).toBe('ayer');
    expect(lastCommittedAssistant([assistant(1, 'ayer'), user(2, 'sigue'), assistant(3, 'hoy')])).toBe('hoy');
    expect(lastCommittedAssistant([user(1, 'hola'), tool(2)])).toBe('');
    expect(turnAssistant([assistant(1, 'ayer')], 'stream vivo')).toBe('stream vivo');
    expect(lastCommittedAssistant([assistant(1, 'ayer')])).toBe('ayer');
  });
});
