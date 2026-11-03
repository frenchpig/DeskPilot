// @vitest-environment happy-dom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { palette, rt, sessions, startRuntime } from '../../lib/stores/index.ts';
import { composeIpc } from './boot.ts';
import { createSession, describeCreateError, finishSession, launchOptions, quitApp, renameSession } from './session-actions.ts';

let ipc: MockIpc;

beforeAll(async () => {
  ipc = new MockIpc({ stream: 'off', history: 5 });
  await composeIpc(ipc, [], { '/src/features/shell/mock.ts': () => import('./mock.ts') });
  await startRuntime(ipc);
});

afterEach(() => vi.restoreAllMocks());

describe('opciones de lanzamiento', () => {
  it('sin nada elegido no se envían opciones', () => {
    expect(launchOptions(undefined)).toBeNull();
    expect(launchOptions({})).toBeNull();
    expect(launchOptions({ model: '', permission_mode: '', plan_prompt: false, extra_args: [] })).toBeNull();
  });

  it('los campos vacíos usan la configuración del servicio y los elegidos viajan completos', () => {
    const cfg = launchOptions({ model: 'opus', permission_mode: '', sandbox: 'read-only', plan_prompt: true });
    expect(cfg).toMatchObject({ model: 'opus', permission_mode: '', sandbox: 'read-only', plan_prompt: true, bin: '', mode_cycle: [], extra_args: [] });
  });
});

describe('ciclo de vida de las sesiones', () => {
  it('crea una sesión, la abre como pestaña y la activa', async () => {
    const before = sessions.list.length;
    const id = await createSession('codex', '/home/wiwo/vacio/portal-wiwo', { options: { model: 'gpt' } });
    expect(id).toBeTruthy();
    expect(sessions.list.length).toBe(before + 1);
    expect(sessions.activeId).toBe(id);
    expect(sessions.list.find((s) => s.id === id)?.agent).toBe('codex');
    const create = ipc.calls.filter((c) => c.cmd === 'session_command').at(-1)?.args as { command: { data: { options: { model: string } | null; resume: string | null } } };
    expect(create.command.data.options?.model).toBe('gpt');
    expect(create.command.data.resume).toBeNull();
  });

  it('retomar envía el id del proveedor', async () => {
    const id = await createSession('cursor', '/home/wiwo/vacio/portal-wiwo', { resume: 'prev-2' });
    expect(id).toBeTruthy();
    const create = ipc.calls.filter((c) => c.cmd === 'session_command').at(-1)?.args as { command: { data: { resume: string } } };
    expect(create.command.data.resume).toBe('prev-2');
  });

  it('un fallo del servicio sale como aviso y devuelve null', async () => {
    vi.spyOn(rt().ipc, 'call').mockRejectedValueOnce(new Error('sin cupo'));
    expect(await createSession('claude', '/x')).toBeNull();
    expect(palette.notice).toMatch(/sin cupo/);
  });

  it('un ejecutable ausente se traduce y conserva el detalle técnico', async () => {
    expect(describeCreateError('codex', 'No such file or directory (os error 2)')).toEqual({
      text: 'No se encontró el ejecutable de codex; revisa la instalación o la ruta configurada.',
      detail: 'No such file or directory (os error 2)',
    });
    expect(describeCreateError('claude', 'sin cupo')).toEqual({ text: 'sin cupo', detail: null });
    expect(describeCreateError('claude', '  ')).toEqual({ text: 'No se pudo crear la sesión.', detail: null });
    vi.spyOn(rt().ipc, 'call').mockRejectedValueOnce(new Error('No such file or directory (os error 2)'));
    const onError = vi.fn();
    expect(await createSession('cursor', '/x', { onError })).toBeNull();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining('cursor') }));
  });

  it('renombrar valida el texto y finalizar cierra la pestaña', async () => {
    expect(await renameSession('s1', '   ')).toBe(false);
    expect(await renameSession('s1', '  nuevo nombre ')).toBe(true);
    await vi.waitFor(() => expect(sessions.list.find((s) => s.id === 's1')?.label).toBe('nuevo nombre'));
    sessions.open('s3');
    expect(await finishSession('s3')).toBe(true);
    expect(sessions.openTabs).not.toContain('s3');
    await vi.waitFor(() => expect(sessions.list.find((s) => s.id === 's3')?.status).toBe('ended'));
    expect(sessions.projects.flatMap((p) => p.sessions).some((s) => s.id === 's3')).toBe(false);
  });

  it('un cierre rechazado conserva la sesión y su pestaña', async () => {
    sessions.open('s1');
    vi.spyOn(rt().ipc, 'call').mockRejectedValueOnce(new Error('sin conexión'));
    expect(await finishSession('s1')).toBe(false);
    expect(sessions.openTabs).toContain('s1');
    expect(sessions.projects.flatMap((p) => p.sessions).some((s) => s.id === 's1')).toBe(true);
    expect(palette.notice).toBe('sin conexión');
  });

  it('salir fuera de la app avisa en lugar de cerrar', async () => {
    await quitApp();
    expect(palette.notice).toMatch(/ventana que cerrar/);
  });
});
