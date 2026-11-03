import { afterEach, describe, expect, it } from 'vitest';
import { newlyWaiting, titleFor, waitingMessage, waitingSessions, workingSessions } from './attention.ts';
import { interactions } from './stores/index.ts';
import type { Interaction, SessionSummary } from './types.ts';

afterEach(() => interactions.clear());

const s = (id: string, status: SessionSummary['status']): SessionSummary => ({ id, label: `sesión ${id}`, project: 'p', status } as SessionSummary);

describe('señales de atención', () => {
  it('el título lleva el contador de quien espera; si nadie espera, el de listos', () => {
    expect(titleFor(0)).toBe('DeskPilot');
    expect(titleFor(2)).toBe('(2) esperando · DeskPilot');
    expect(titleFor(0, 3)).toBe('(3) listo · DeskPilot');
    expect(titleFor(1, 3)).toBe('(1) esperando · DeskPilot');
  });

  it('el título suma las sesiones trabajando, con o sin esperas', () => {
    expect(titleFor(0, 0, 0)).toBe('DeskPilot');
    expect(titleFor(0, 0, 3)).toBe('3 trabajando · DeskPilot');
    expect(titleFor(2, 0, 3)).toBe('(2) esperando · 3 trabajando · DeskPilot');
    expect(titleFor(0, 2, 3)).toBe('(2) listo · 3 trabajando · DeskPilot');
  });

  it('cuenta como trabajando solo las sesiones ocupadas, no las que esperan', () => {
    const list = [s('a', 'waiting'), s('b', 'busy'), s('c', 'idle'), s('d', 'busy')];
    expect(workingSessions(list).map((x) => x.id)).toEqual(['b', 'd']);
  });

  it('separa las sesiones que esperan y las que acaban de empezar a esperar', () => {
    const list = [s('a', 'waiting'), s('b', 'busy'), s('c', 'waiting')];
    expect(waitingSessions(list).map((x) => x.id)).toEqual(['a', 'c']);
    expect(newlyWaiting(new Set(['a']), waitingSessions(list)).map((x) => x.id)).toEqual(['c']);
  });

  it('una sesión ocupada con un permiso pendiente espera y no cuenta como trabajando', () => {
    interactions.set('b', [{ id: 'p1', revision: 1 } as Interaction]);
    const list = [s('a', 'busy'), s('b', 'busy')];
    expect(waitingSessions(list).map((x) => x.id)).toEqual(['b']);
    expect(workingSessions(list).map((x) => x.id)).toEqual(['a']);
  });

  it('una sesión terminada no espera aunque conserve una interacción vieja', () => {
    interactions.set('a', [{ id: 'p1', revision: 1 } as Interaction]);
    expect(waitingSessions([s('a', 'ended')])).toEqual([]);
  });

  it('el aviso nombra la sesión y su proyecto', () => {
    expect(waitingMessage(s('a', 'waiting'))).toBe('sesión a (p) necesita tu respuesta.');
  });
});
