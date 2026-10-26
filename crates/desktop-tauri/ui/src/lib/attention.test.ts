import { describe, expect, it } from 'vitest';
import { newlyWaiting, titleFor, waitingMessage, waitingSessions } from './attention.ts';
import type { SessionSummary } from './types.ts';

const s = (id: string, status: SessionSummary['status']): SessionSummary => ({ id, label: `sesión ${id}`, project: 'p', status } as SessionSummary);

describe('señales de atención', () => {
  it('el título lleva el contador solo si alguien espera', () => {
    expect(titleFor(0)).toBe('Agent Team');
    expect(titleFor(2)).toBe('(2) esperando · Agent Team');
  });

  it('separa las sesiones que esperan y las que acaban de empezar a esperar', () => {
    const list = [s('a', 'waiting'), s('b', 'busy'), s('c', 'waiting')];
    expect(waitingSessions(list).map((x) => x.id)).toEqual(['a', 'c']);
    expect(newlyWaiting(new Set(['a']), waitingSessions(list)).map((x) => x.id)).toEqual(['c']);
  });

  it('el aviso nombra la sesión y su proyecto', () => {
    expect(waitingMessage(s('a', 'waiting'))).toBe('sesión a (p) necesita tu respuesta.');
  });
});
