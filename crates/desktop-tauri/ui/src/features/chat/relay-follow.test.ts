// @vitest-environment happy-dom
/** Aviso tras el cambio automático a la sesión nueva: nombra la nueva y «Deshacer» despierta la vieja. */
import { describe, expect, it, vi } from 'vitest';
import type { SessionSummary } from '../../lib/types.ts';
import { PaletteStore } from '../../lib/stores/palette.svelte.ts';
import { SessionsStore } from '../../lib/stores/sessions.svelte.ts';
import { startRelayFollow } from './relay-follow.ts';

const summary = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => ({
  id, label: id, project: 'p', cwd: `/w/${id}`, agent: 'claude', status: 'idle', active_agents: 0, revision: 1,
  capabilities: { compact: true, permissions: true, questions: true, images: true, model_selection: true, collaboration_mode: true, accepts_while_busy: true },
  end_reason: null, end_detail: null, silent_since: null,
  ...over,
});
const relay = (state: 'handoff' | 'done', over: Partial<NonNullable<SessionSummary['relay']>> = {}): SessionSummary['relay'] =>
  ({ state, at_tokens: 0, deadline: null, chain: 0, from: null, to: null, reason: null, ...over });

/** Deja `a` relevada a `n` (con `a` hibernada o viva) y devuelve las piezas. */
function relayed(old: Partial<SessionSummary> = { status: 'interrupted', end_reason: 'hibernated' }): { sessions: SessionsStore; palette: PaletteStore; restart: ReturnType<typeof vi.fn> } {
  const sessions = new SessionsStore();
  const palette = new PaletteStore();
  const restart = vi.fn(async () => true);
  sessions.set([summary('a', { relay: relay('handoff') }), summary('n', { label: 'api nueva', relay: relay('handoff', { from: 'a' }) })]);
  startRelayFollow({ sessions, palette, restart });
  sessions.upsert(summary('a', { relay: relay('done', { to: 'n' }), ...old }));
  return { sessions, palette, restart };
}

describe('startRelayFollow', () => {
  it('avisa del cambio nombrando la sesión nueva y ofrece deshacer', () => {
    const { palette } = relayed();
    expect(palette.toast?.text).toBe('Contexto relevado a «api nueva»');
    expect(palette.toast?.action?.label).toBe('Deshacer');
  });

  it('deshacer despierta la vieja y vuelve a ella', async () => {
    const { sessions, palette, restart } = relayed();
    expect(sessions.activeId).toBe('n');
    palette.toast?.action?.run();
    await vi.waitFor(() => expect(sessions.activeId).toBe('a'));
    expect(restart).toHaveBeenCalledWith('a');
    expect(sessions.openTabs).toContain('n');
  });

  it('deshacer con la vieja aún viva también pide recuperarla, para cancelar su cierre aplazado', async () => {
    const { sessions, palette, restart } = relayed({ status: 'idle', end_reason: null });
    palette.toast?.action?.run();
    await vi.waitFor(() => expect(sessions.activeId).toBe('a'));
    expect(restart).toHaveBeenCalledWith('a');
    expect(sessions.openTabs).toContain('n');
  });

  it('deshacer recupera la vieja aunque no terminara hibernada, por ejemplo caída', async () => {
    const { sessions, palette, restart } = relayed({ status: 'interrupted', end_reason: 'agent_crash' });
    palette.toast?.action?.run();
    await vi.waitFor(() => expect(sessions.activeId).toBe('a'));
    expect(restart).toHaveBeenCalledWith('a');
  });

  it('si despertar la vieja falla, no cambia de pestaña y lo dice', async () => {
    const { sessions, palette, restart } = relayed();
    restart.mockResolvedValueOnce(false);
    palette.toast?.action?.run();
    await vi.waitFor(() => expect(palette.toast?.text).toMatch(/No se pudo deshacer/));
    expect(sessions.activeId).toBe('n');
  });

  it('al detenerlo ya no avisa', () => {
    const sessions = new SessionsStore();
    const palette = new PaletteStore();
    sessions.set([summary('a', { relay: relay('handoff') }), summary('n', { relay: relay('handoff', { from: 'a' }) })]);
    startRelayFollow({ sessions, palette, restart: async () => true })();
    sessions.upsert(summary('a', { relay: relay('done', { to: 'n' }) }));
    expect(palette.toast).toBeNull();
  });
});
