// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { palette, rt, sessions, startRuntime } from '../../lib/stores/index.ts';
import { drafts } from '../chat/history.ts';
import { composeIpc } from '../shell/boot.ts';
import { commands as commands_ } from '../shell/commands.ts';
import { dialogs } from '../shell/dialogs.svelte.ts';
import { launchAnalysis } from './launch.ts';

let ipc: MockIpc;
const PROJECT = '/home/wiwo/vacio/portal-wiwo';

beforeAll(async () => {
  ipc = new MockIpc({ stream: 'off', history: 5 });
  await composeIpc(ipc, [], { '/src/features/shell/mock.ts': () => import('../shell/mock.ts') });
  await startRuntime(ipc);
});

afterEach(() => vi.restoreAllMocks());

/** Últimas órdenes `session_command` de un tipo. */
function commands(type: string): { type: string; data: Record<string, unknown> }[] {
  return ipc.calls
    .filter((c) => c.cmd === 'session_command')
    .map((c) => (c.args as { command: { type: string; data: Record<string, unknown> } }).command)
    .filter((c) => c.type === type);
}

describe('lanzar un análisis', () => {
  it('crea una sesión Claude en el proyecto, la activa y le envía el comando', async () => {
    const result = await launchAnalysis(PROJECT, '/equipo-mejoras src');
    expect(result).toMatchObject({ sent: true });
    expect(result?.session).toBe(sessions.activeId);
    const create = commands('create').at(-1);
    expect(create?.data).toMatchObject({ agent: 'claude', cwd: PROJECT });
    expect(commands('send').at(-1)?.data).toMatchObject({ session: result?.session, text: '/equipo-mejoras src' });
  });

  it('si el envío falla, el comando queda como borrador de la sesión nueva', async () => {
    vi.spyOn(rt().actions, 'run').mockResolvedValueOnce(false);
    const result = await launchAnalysis(PROJECT, '/auditoria-suite proyecto');
    expect(result).toMatchObject({ sent: false });
    expect(drafts.get(result!.session)).toBe('/auditoria-suite proyecto');
    expect(palette.notice).toMatch(/borrador/i);
    expect(sessions.activeId).toBe(result!.session);
  });

  it('la pestaña se abre después de guardar el borrador (el compositor lo lee al montarse)', async () => {
    vi.spyOn(rt().actions, 'run').mockResolvedValueOnce(false);
    const open = vi.spyOn(sessions, 'open');
    let draftAtOpen: string | null = null;
    open.mockImplementation(function (this: typeof sessions, id: string) {
      draftAtOpen = drafts.get(id);
    });
    const result = await launchAnalysis(PROJECT, '/equipo-mejoras src');
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(result!.session);
    expect(draftAtOpen).toBe('/equipo-mejoras src');
  });

  it('si no se puede crear la sesión devuelve null y pasa el error', async () => {
    vi.spyOn(rt().ipc, 'call').mockRejectedValueOnce(new Error('sin cupo'));
    const onError = vi.fn();
    expect(await launchAnalysis(PROJECT, '/equipo-mejoras .', { onError })).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ text: 'sin cupo' }));
  });

  it('la paleta abre el lanzador con el proyecto de la sesión activa', () => {
    const cmd = commands_().find((c) => c.id === 'analysis.open');
    expect(cmd?.title).toBe('Buscar mejoras o auditar…');
    cmd?.run();
    expect(dialogs.current?.id).toBe('analysis');
    expect(dialogs.current?.props.project).toMatchObject({ path: sessions.active?.cwd });
    dialogs.close();
  });

  it('un comando vacío no crea nada', async () => {
    const before = commands('create').length;
    expect(await launchAnalysis(PROJECT, '   ')).toBeNull();
    expect(commands('create').length).toBe(before);
  });
});
