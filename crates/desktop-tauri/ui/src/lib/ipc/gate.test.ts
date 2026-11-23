import { describe, expect, it, vi } from 'vitest';
import { IpcError, type IpcClient } from './client.ts';
import { gateFeatures, humanize, isRawProtocolError, unsupportedMessage } from './gate.ts';

function fake(call: (cmd: string) => Promise<unknown>): IpcClient {
  return { kind: 'mock', start: async () => () => undefined, call, uploadBytes: async () => { throw new Error('no'); } } as unknown as IpcClient;
}

describe('servicios antiguos', () => {
  it('reconoce los rechazos crudos del protocolo y no confunde los motivos humanos', () => {
    expect(isRawProtocolError('falta mission_id')).toBe(true);
    expect(isRawProtocolError('método desconocido: fs_dirs')).toBe(true);
    expect(isRawProtocolError('la carpeta no existe: /x')).toBe(false);
    expect(isRawProtocolError('ya está registrada: /x')).toBe(false);
  });

  it('cada comando de biblioteca tiene su explicación y el resto una genérica', () => {
    expect(unsupportedMessage('fs_dirs')).toMatch(/escribe la ruta completa/);
    expect(unsupportedMessage('github_clone')).toMatch(/GitHub/);
    expect(unsupportedMessage('algo_nuevo')).toMatch(/Actualiza el servicio/);
  });

  it('humanize traduce solo lo crudo', () => {
    expect(humanize('usage_get', new IpcError('remote', 'falta mission_id')).code).toBe('unsupported');
    expect(humanize('usage_get', new IpcError('remote', 'falta mission_id')).message).not.toMatch(/mission_id/);
    const real = new IpcError('not_found', 'carpeta no disponible: /x');
    expect(humanize('fs_dirs', real)).toBe(real);
  });

  it('corta en el cliente el comando cuyo servicio no anuncia la capacidad', async () => {
    const call = vi.fn(async () => 'ok');
    const ipc = gateFeatures(fake(call), () => ['shared_sessions_v1']);
    await expect(ipc.call('fs_dirs', { path: null })).rejects.toMatchObject({ code: 'unsupported' });
    expect(call).not.toHaveBeenCalled();
    await expect(ipc.call('sessions_list')).resolves.toBe('ok');
  });

  it('con capacidades desconocidas deja pasar la llamada y traduce el rechazo crudo', async () => {
    const ipc = gateFeatures(fake(async () => { throw new IpcError('remote', 'falta mission_id'); }), () => []);
    await expect(ipc.call('usage_get')).rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('uso') });
  });

  it('la limpieza de worktrees exige worktrees_cleanup_v1', async () => {
    const call = vi.fn(async () => 'ok');
    await expect(gateFeatures(fake(call), () => ['shared_sessions_v1', 'models_v1']).call('worktrees_cleanup', { session: 's1', mode: 'dry_run' }))
      .rejects.toMatchObject({ code: 'unsupported', message: expect.stringContaining('limpiar worktrees') });
    expect(call).not.toHaveBeenCalled();
    await expect(gateFeatures(fake(call), () => ['worktrees_cleanup_v1']).call('worktrees_cleanup', { session: 's1', mode: 'dry_run' })).resolves.toBe('ok');
  });

  it('con la capacidad presente llama al servicio', async () => {
    const call = vi.fn(async () => ({ dirs: [] }));
    const ipc = gateFeatures(fake(call), () => ['library_v1']);
    await expect(ipc.call('fs_dirs', { path: null })).resolves.toEqual({ dirs: [] });
  });
});
