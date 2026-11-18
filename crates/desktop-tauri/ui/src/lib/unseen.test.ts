import { describe, expect, it } from 'vitest';
import type { SessionSummary } from './types.ts';
import { UnseenStore } from './unseen.svelte.ts';

const s = (id: string, status: SessionSummary['status'], end_reason: SessionSummary['end_reason'] = null): SessionSummary =>
  ({ id, label: id, project: 'p', status, end_reason, end_detail: null, silent_since: null } as SessionSummary);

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

  it('ended en fondo emite done; interrumpida por un fallo del agente emite fail', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy'), s('b', 'busy')], 'c');
    expect(u.observe([s('a', 'ended'), s('b', 'interrupted', 'agent_crash')], 'c')).toEqual([
      { id: 'a', kind: 'done' },
      { id: 'b', kind: 'fail' },
    ]);
    expect(u.has('a')).toBe(true);
    expect(u.has('b')).toBe(true);
  });

  it('cortada al cerrar la app o reiniciar el servicio no emite fail ni deja marca', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy'), s('b', 'busy'), s('c', 'busy')], 'z');
    const hits = u.observe(
      [s('a', 'interrupted', 'service_shutdown'), s('b', 'interrupted', 'service_restart'), s('c', 'interrupted', 'system_suspend')],
      'z',
    );
    expect(hits).toEqual([]);
    expect(u.count).toBe(0);
  });

  it('interrumpida sin motivo (servicio antiguo) no se pinta como error', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], 'z');
    expect(u.observe([s('a', 'interrupted', null)], 'z')).toEqual([]);
    expect(u.has('a')).toBe(false);
  });

  it('un fallo en la pestaña visible también avisa', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], 'a');
    expect(u.observe([s('a', 'interrupted', 'agent_crash')], 'a')).toEqual([{ id: 'a', kind: 'fail' }]);
  });

  it('resume_failed tras quedar interrumpida avisa una sola vez', () => {
    const u = new UnseenStore();
    u.observe([s('a', 'busy')], 'z');
    u.observe([s('a', 'interrupted', 'service_shutdown')], 'z');
    expect(u.observe([s('a', 'interrupted', 'resume_failed')], 'z')).toEqual([{ id: 'a', kind: 'fail' }]);
    expect(u.observe([s('a', 'interrupted', 'resume_failed')], 'z')).toEqual([]);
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
