import { describe, expect, it } from 'vitest';
import { agentFromProvider, agentLabel, AGENTS, isAgentKind } from './agents.ts';

describe('agentes', () => {
  it('los tres backends tienen marca distinta y nombre propio', () => {
    expect(AGENTS.map((a) => a.id)).toEqual(['claude', 'codex', 'cursor']);
    expect(new Set(AGENTS.map((a) => a.initial)).size).toBe(3);
    expect(agentLabel('claude')).toBe('Claude');
    expect(agentLabel('codex')).toBe('Codex');
    expect(agentLabel('cursor')).toBe('Cursor');
  });

  it('interpreta el proveedor de una sesión anterior', () => {
    expect(agentFromProvider('cursor')).toBe('cursor');
    expect(agentFromProvider('codex')).toBe('codex');
    expect(agentFromProvider('claude')).toBe('claude');
    expect(agentFromProvider('otro')).toBe('claude');
    expect(isAgentKind('codex')).toBe(true);
    expect(isAgentKind('haiku')).toBe(false);
  });
});
