import { describe, expect, it } from 'vitest';
import type { SessionSummary } from './types.ts';
import { UnseenStore } from './unseen.svelte.ts';

const s = (id: string, status: SessionSummary['status']): SessionSummary => ({ id, label: id, project: 'p', status } as SessionSummary);

describe('trabajo reciente no visto', () => {
  it('busy→idle en una pestaña de fondo marca unseen y emite done', () => {
    const u = new UnseenStore();
    expect(u.observe([s('a', 'busy')], 'b')).toEqual([]);
    expect(u.observe([s('a', 'idle')], 'b')).toEqual([{ id: 'a', kind: 'done' }]);
    expect(u.has('a')).toBe(true);
    expect(u.count).toBe(1);
  });

  it('la pestaña visible no se marca al terminar y no suena done', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], 'a');
    expect(u.observe([s('a', 'idle')], 'a')).toEqual([]);
    expect(u.has('a')).toBe(false);
  });

  it('abrir la sesión (pasar a visible) limpia la marca', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], null);
    u.observe([s('a', 'idle')], null);
    expect(u.has('a')).toBe(true);
    expect(u.observe([s('a', 'idle')], 'a')).toEqual([]);
    expect(u.has('a')).toBe(false);
  });

  it('pasar a waiting emite ask también en la pestaña visible; waiting no impide la marca si venía de busy', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], 'a');
    expect(u.observe([s('a', 'waiting')], 'a')).toEqual([{ id: 'a', kind: 'ask' }]);
    expect(u.has('a')).toBe(false);

    u.observe([s('b', 'busy')], 'a');
    expect(u.observe([s('b', 'waiting')], 'a')).toEqual([{ id: 'b', kind: 'ask' }]);
    expect(u.has('b')).toBe(true);
  });

  it('ended e interrupted en fondo emiten done y fail', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy'), s('b', 'busy')], 'c');
    expect(u.observe([s('a', 'ended'), s('b', 'interrupted')], 'c')).toEqual([
      { id: 'a', kind: 'done' },
      { id: 'b', kind: 'fail' },
    ]);
    expect(u.has('a')).toBe(true);
    expect(u.has('b')).toBe(true);
  });

  it('una sesión que desaparece de la lista deja de contar', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], null);
    u.observe([s('a', 'idle')], null);
    expect(u.count).toBe(1);
    u.observe([], null);
    expect(u.count).toBe(0);
  });
});
