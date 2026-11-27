import { describe, expect, it } from 'vitest';
import { IpcError } from '../../lib/ipc/client.ts';
import { FakeIpc } from '../../mocks/fake-ipc.ts';
import { MockWorktrees } from '../../mocks/worktrees.ts';
import { branchNote, BUSY_NOTICE, CONFLICT_NOTICE, WorktreeCleanup } from './cleanup.svelte.ts';

/** Un cliente cuyo `worktrees_cleanup` lo atiende la maqueta del servicio. */
function setup(): { ipc: FakeIpc; mock: MockWorktrees; cleanup: WorktreeCleanup } {
  const mock = new MockWorktrees();
  const ipc = new FakeIpc({ worktrees_cleanup: (args) => mock.cleanup(args) });
  return { ipc, mock, cleanup: new WorktreeCleanup() };
}

describe('WorktreeCleanup', () => {
  it('plan: lista todo, marca nada y solo deja marcar los removibles', async () => {
    const { ipc, cleanup } = setup();
    await cleanup.plan(ipc, 's1');
    expect(cleanup.phase).toBe('ready');
    expect(cleanup.items.map((i) => [i.label, i.removable])).toEqual([
      ['master', false], ['feat/hecha', true], ['feat/pendiente', false], ['feat/ignorados', false], ['feat/vacia', false],
    ]);
    expect(cleanup.items.find((i) => i.label === 'feat/ignorados')?.reason).toMatch(/archivos ignorados/);
    expect(cleanup.items.find((i) => i.label === 'feat/vacia')?.reason).toMatch(/sin commits propios/);
    expect(cleanup.removable).toBe(1);
    cleanup.toggle('/w/deskpilot-wt-ignorados');
    cleanup.toggle('/w/deskpilot-wt-vacia');
    cleanup.toggle('/w/deskpilot-wt-pendiente');
    cleanup.toggle('/w/deskpilot');
    expect(cleanup.picked.size).toBe(0);
    expect(cleanup.canApply).toBe(false);
    cleanup.toggle('/w/deskpilot-wt-hecha');
    expect(cleanup.canApply).toBe(true);
    cleanup.toggle('/w/deskpilot-wt-hecha');
    expect(cleanup.picked.size).toBe(0);
  });

  it('apply: envía el token del dry_run y las rutas marcadas, muestra el resultado y relee el plan', async () => {
    const { ipc, cleanup } = setup();
    await cleanup.plan(ipc, 's1');
    cleanup.toggle('/w/deskpilot-wt-hecha');
    expect(await cleanup.apply(ipc, 's1')).toBe(true);
    const sent = ipc.of('worktrees_cleanup');
    expect(sent[1]).toMatchObject({ session: 's1', mode: 'apply', paths: ['/w/deskpilot-wt-hecha'], token: 'mock-token-1' });
    expect(cleanup.results).toEqual([{ path: '/w/deskpilot-wt-hecha', ok: true, error: null, branch_deleted: true }]);
    expect(cleanup.items.map((i) => i.label)).toEqual(['master', 'feat/pendiente', 'feat/ignorados', 'feat/vacia']);
    expect(cleanup.picked.size).toBe(0);
    expect(cleanup.error).toBeNull();
  });

  it('conflict: relee el plan, avisa y no deja resultados', async () => {
    const { ipc, mock, cleanup } = setup();
    await cleanup.plan(ipc, 's1');
    cleanup.toggle('/w/deskpilot-wt-hecha');
    mock.cleanup({ mode: 'dry_run' });
    expect(await cleanup.apply(ipc, 's1')).toBe(false);
    expect(cleanup.notice).toBe(CONFLICT_NOTICE);
    expect(cleanup.results).toEqual([]);
    expect(cleanup.removable).toBe(1);
    expect(cleanup.picked.has('/w/deskpilot-wt-hecha')).toBe(true);
    expect(await cleanup.apply(ipc, 's1')).toBe(true);
    expect(cleanup.notice).toBeNull();
  });

  it('otro fallo se muestra como error y conserva la selección', async () => {
    const ipc = new FakeIpc({
      worktrees_cleanup: (args) => {
        if (args.mode === 'apply') throw new IpcError('internal', 'git falló');
        return { mode: 'dry_run', repo: '/r', base: 'main', token: 't', items: [{ path: '/r-a', label: 'a', branch: 'a', main: false, locked: false, dirty: 0, merged: true, removable: true, reason: '', subject: '', commit_ts: 0 }], results: [] };
      },
    });
    const cleanup = new WorktreeCleanup();
    await cleanup.plan(ipc, 's1');
    cleanup.toggle('/r-a');
    expect(await cleanup.apply(ipc, 's1')).toBe(false);
    expect(cleanup.error).toBe('git falló');
    expect(cleanup.picked.has('/r-a')).toBe(true);
    expect(cleanup.phase).toBe('ready');
  });

  it('un servicio sin la capacidad deja el error y ningún plan aplicable', async () => {
    const ipc = new FakeIpc({ worktrees_cleanup: () => { throw new IpcError('unsupported', 'Este servicio no puede limpiar worktrees todavía.'); } });
    const cleanup = new WorktreeCleanup();
    await cleanup.plan(ipc, 's1');
    expect(cleanup.error).toMatch(/no puede limpiar/);
    expect(cleanup.canApply).toBe(false);
  });

  it('descarta la respuesta de una sesión que ya no es la vigente', async () => {
    const mock = new MockWorktrees();
    const slow: { release?: () => void } = {};
    const ipc = new FakeIpc({
      worktrees_cleanup: (args) => {
        if (args.session !== 's1') return mock.cleanup(args);
        return new Promise((resolve) => { slow.release = () => resolve({ ...mock.cleanup(args), base: 'vieja', items: [], token: 'viejo' }); });
      },
    });
    const cleanup = new WorktreeCleanup();
    const first = cleanup.plan(ipc, 's1');
    expect(cleanup.requestSession).toBe('s1');
    await cleanup.plan(ipc, 's2');
    expect(cleanup.requestSession).toBe('s2');
    expect(cleanup.items.length).toBe(5);
    slow.release?.();
    await first;
    expect([cleanup.base, cleanup.items.length, cleanup.phase]).toEqual(['master', 5, 'ready']);
    cleanup.toggle('/w/deskpilot-wt-hecha');
    expect(cleanup.canApply).toBe(true);
  });

  it('descarta la respuesta que llega tras un reset', async () => {
    const mock = new MockWorktrees();
    const slow: { release?: () => void } = {};
    const ipc = new FakeIpc({ worktrees_cleanup: (args) => new Promise((resolve) => { slow.release = () => resolve(mock.cleanup(args)); }) });
    const cleanup = new WorktreeCleanup();
    const pending = cleanup.plan(ipc, 's1');
    cleanup.reset();
    slow.release?.();
    await pending;
    expect([cleanup.phase, cleanup.items.length, cleanup.requestSession]).toEqual(['idle', 0, null]);
  });

  it('busy: avisa de que hay demasiadas limpiezas sin tratarlo como cambio de estado', async () => {
    const ipc = new FakeIpc({ worktrees_cleanup: () => { throw new IpcError('busy', 'hay demasiadas limpiezas de worktrees pendientes'); } });
    const cleanup = new WorktreeCleanup();
    await cleanup.plan(ipc, 's1');
    expect(cleanup.error).toBe(BUSY_NOTICE);
    expect(cleanup.notice).toBeNull();
    expect(cleanup.phase).toBe('ready');
  });

  it('reset: vuelve al estado inicial', async () => {
    const { ipc, cleanup } = setup();
    await cleanup.plan(ipc, 's1');
    cleanup.toggle('/w/deskpilot-wt-hecha');
    cleanup.reset();
    expect([cleanup.phase, cleanup.items.length, cleanup.picked.size, cleanup.canApply]).toEqual(['idle', 0, 0, false]);
  });
});

describe('branchNote', () => {
  it('distingue rama borrada, conservada y retiro fallido', () => {
    expect(branchNote({ path: '/a', ok: true, error: null, branch_deleted: true })).toBe('rama borrada');
    expect(branchNote({ path: '/a', ok: true, error: 'sin fusionar', branch_deleted: false })).toBe('rama conservada');
    expect(branchNote({ path: '/a', ok: false, error: 'x', branch_deleted: false })).toBe('');
  });
});
