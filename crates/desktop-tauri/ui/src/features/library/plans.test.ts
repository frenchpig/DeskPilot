import { describe, expect, it } from 'vitest';
import { IpcError } from '../../lib/ipc/client.ts';
import type { SessionSummary } from '../../lib/types.ts';
import { FakeIpc } from '../../mocks/fake-ipc.ts';
import { implementPlan, parseSessionPlan, planBlockReason, readSessionPlan } from './plans.ts';

const session = (over: Partial<SessionSummary> = {}): SessionSummary => ({
  id: 's1', label: 's1', project: 'p', cwd: '/w/p', agent: 'claude', status: 'idle', active_agents: 0, revision: 7,
  capabilities: { compact: true, permissions: true, questions: true, images: true, model_selection: true, collaboration_mode: true, accepts_while_busy: true },
  end_reason: null, end_detail: null, silent_since: null,
  ...over,
});

const snapshot = (panels: unknown, revision = 8) => ({ summary: session({ revision }), panels });

describe('plan propio de la sesión', () => {
  it('lee plan_markdown y plan_path de los paneles', () => {
    expect(parseSessionPlan({ plan_markdown: '# Plan', plan_path: '/p/a.md' })).toEqual({ markdown: '# Plan', path: '/p/a.md' });
    expect(parseSessionPlan({ plan_markdown: '# Borrador', plan_path: null })).toEqual({ markdown: '# Borrador', path: null });
  });

  it('un panel sin texto, vacío o mal formado no es un plan', () => {
    expect(parseSessionPlan(undefined)).toBeNull();
    expect(parseSessionPlan([])).toBeNull();
    expect(parseSessionPlan({ plan_markdown: '   ' })).toBeNull();
    expect(parseSessionPlan({ plan_markdown: 4 })).toBeNull();
    expect(parseSessionPlan({ plan: [] })).toBeNull();
  });
});

describe('puerta de implementación', () => {
  const file = (listed = true) => ({ kind: 'file' as const, path: '/p/a.md', listed });

  it('permite el plan propio y los archivos de la lista de esta sesión', () => {
    expect(planBlockReason({ session: session(), scopeCwd: null, target: { kind: 'own' } })).toBeNull();
    expect(planBlockReason({ session: session(), scopeCwd: '/w/p', target: file() })).toBeNull();
  });

  it('rechaza un archivo cargado para la carpeta de otro proyecto', () => {
    expect(planBlockReason({ session: session(), scopeCwd: '/w/otro', target: file() })).toMatch(/otro proyecto/);
    expect(planBlockReason({ session: session(), scopeCwd: null, target: file() })).toMatch(/otro proyecto/);
  });

  it('rechaza un archivo que no está en la lista de la sesión', () => {
    expect(planBlockReason({ session: session(), scopeCwd: '/w/p', target: file(false) })).toMatch(/no está en la lista/);
  });

  it('rechaza sin sesión, con la sesión terminada u ocupada', () => {
    expect(planBlockReason({ session: null, scopeCwd: null, target: { kind: 'own' } })).toMatch(/sesión abierta/);
    expect(planBlockReason({ session: session({ status: 'ended' }), scopeCwd: null, target: { kind: 'own' } })).toMatch(/terminó/);
    for (const status of ['busy', 'waiting', 'starting'] as const) {
      expect(planBlockReason({ session: session({ status }), scopeCwd: null, target: { kind: 'own' } })).toMatch(/Espera/);
    }
  });
});

describe('implementPlan', () => {
  const ok = () => ({ ok: true });

  it('abre el archivo, relee la revisión y pide implementarlo con ella', async () => {
    const ipc = new FakeIpc({
      session_command: ok,
      sessions_snapshot: () => snapshot({ plan_markdown: '# Plan', plan_path: '/p/a.md' }, 9),
    });
    const outcome = await implementPlan(ipc, { session: session(), scopeCwd: '/w/p', target: { kind: 'file', path: '/p/a.md', listed: true } });
    expect(outcome).toEqual({ ok: true });
    const commands = ipc.of('session_command').map((a) => a.command);
    expect(commands).toEqual([
      { type: 'load_plan', data: { session: 's1', path: '/p/a.md' } },
      { type: 'implement_plan', data: { session: 's1', expected_revision: 9 } },
    ]);
    expect(ipc.calls.map((c) => c.cmd)).toEqual(['session_command', 'sessions_snapshot', 'session_command']);
  });

  it('el plan propio no vuelve a cargar ningún archivo', async () => {
    const ipc = new FakeIpc({ session_command: ok, sessions_snapshot: () => snapshot({ plan_markdown: '# Borrador' }, 3) });
    expect(await implementPlan(ipc, { session: session(), scopeCwd: null, target: { kind: 'own' } })).toEqual({ ok: true });
    expect(ipc.of('session_command').map((a) => (a.command as { type: string }).type)).toEqual(['implement_plan']);
  });

  it('un plan de otro proyecto no envía nada al servicio', async () => {
    const ipc = new FakeIpc({});
    const outcome = await implementPlan(ipc, { session: session(), scopeCwd: '/w/otro', target: { kind: 'file', path: '/o/x.md', listed: true } });
    expect(outcome).toMatchObject({ ok: false, kind: 'blocked' });
    expect(ipc.calls).toEqual([]);
  });

  it('si la sesión ya no tiene plan no pide implementar', async () => {
    const ipc = new FakeIpc({ session_command: ok, sessions_snapshot: () => snapshot({ plan_markdown: '' }) });
    const outcome = await implementPlan(ipc, { session: session(), scopeCwd: null, target: { kind: 'own' } });
    expect(outcome).toMatchObject({ ok: false, kind: 'blocked' });
    expect(ipc.of('session_command')).toEqual([]);
  });

  it('traduce el conflicto de revisión y los demás rechazos', async () => {
    const conflict = new FakeIpc({
      session_command: (a) => {
        if ((a.command as { type: string }).type === 'implement_plan') throw new IpcError('conflict', 'el plan o la sesión cambió');
        return { ok: true };
      },
      sessions_snapshot: () => snapshot({ plan_markdown: '# P' }),
    });
    expect(await implementPlan(conflict, { session: session(), scopeCwd: null, target: { kind: 'own' } })).toEqual({ ok: false, kind: 'conflict', message: 'el plan o la sesión cambió' });
    const failing = new FakeIpc({ sessions_snapshot: () => { throw new IpcError('unavailable', 'sin servicio'); } });
    expect(await implementPlan(failing, { session: session(), scopeCwd: null, target: { kind: 'own' } })).toEqual({ ok: false, kind: 'failed', message: 'sin servicio' });
    const odd = new FakeIpc({ sessions_snapshot: () => { throw new Error('raro'); } });
    expect(await implementPlan(odd, { session: session(), scopeCwd: null, target: { kind: 'own' } })).toMatchObject({ ok: false, kind: 'failed' });
  });

  it('readSessionPlan devuelve el plan y la revisión', async () => {
    const ipc = new FakeIpc({ sessions_snapshot: () => snapshot({ plan_markdown: '# P', plan_path: '/p.md' }, 12) });
    expect(await readSessionPlan(ipc, 's1')).toEqual({ plan: { markdown: '# P', path: '/p.md' }, revision: 12 });
    expect(ipc.of('sessions_snapshot')).toEqual([{ session: 's1' }]);
  });
});
