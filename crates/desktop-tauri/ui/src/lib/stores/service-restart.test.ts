import { describe, expect, it, vi } from 'vitest';
import { IpcError } from '../ipc/client.ts';
import { RESTART_COPY, restartService } from './service-restart.ts';

describe('restartService', () => {
  it('avisa del reinicio ordenado', async () => {
    const say = vi.fn();
    const mode = await restartService({ call: async () => ({ mode: 'graceful' }), say });
    expect(mode).toBe('graceful');
    expect(say).toHaveBeenCalledWith(RESTART_COPY.graceful);
  });

  it('avisa de que la fuerza cortó los turnos', async () => {
    const say = vi.fn();
    expect(await restartService({ call: async () => ({ mode: 'forced' }), say })).toBe('forced');
    expect(say).toHaveBeenCalledWith(RESTART_COPY.forced);
  });

  it('un fallo se avisa con su mensaje y no se da por reiniciado', async () => {
    const say = vi.fn();
    const call = vi.fn().mockRejectedValue(new IpcError('unavailable', 'el reinicio forzado falló'));
    expect(await restartService({ call, say })).toBeNull();
    expect(say).toHaveBeenCalledWith('el reinicio forzado falló');
  });
});
