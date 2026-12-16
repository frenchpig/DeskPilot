import { afterEach, describe, expect, it, vi } from 'vitest';
import { IpcError } from '../../lib/ipc/client.ts';
import { checkIntervalMs, UPDATE_COPY, UpdateStore } from './update-store.svelte.ts';

type Calls = Record<string, (() => unknown) | undefined>;

/** Almacén sobre un cliente falso: cada comando devuelve lo que diga `calls` (sin definir, falla). */
function setup(calls: Calls) {
  const call = vi.fn(async (cmd: string) => {
    const handler = calls[cmd];
    if (!handler) throw new IpcError('unsupported', `sin ${cmd}`);
    return handler();
  });
  const say = vi.fn();
  const store = new UpdateStore({ ipc: () => ({ call }) as never, say });
  return { store, call, say };
}

const NEW = { version: '0.2.0', notes: 'mejoras' };

afterEach(() => vi.useRealTimers());

describe('checkIntervalMs', () => {
  it('convierte minutos a milisegundos y trata 0 o basura como sin periodicidad', () => {
    expect(checkIntervalMs(360)).toBe(21_600_000);
    expect(checkIntervalMs(0)).toBeNull();
    expect(checkIntervalMs(-5)).toBeNull();
    expect(checkIntervalMs(Number.NaN)).toBeNull();
  });
});

describe('UpdateStore', () => {
  it('ofrece la versión nueva y no enseña nada si ya está al día', async () => {
    const nueva = setup({ update_check: () => NEW });
    await nueva.store.check();
    expect(nueva.store.visible).toBe(true);
    expect(nueva.store.available).toEqual(NEW);
    const alDia = setup({ update_check: () => null });
    await alDia.store.check();
    expect(alDia.store.visible).toBe(false);
    expect(alDia.say).not.toHaveBeenCalled();
  });

  it('una búsqueda manual avisa de que está al día', async () => {
    const { store, say } = setup({ update_check: () => null });
    await store.check(true);
    expect(say).toHaveBeenCalledWith(UPDATE_COPY.upToDate);
  });

  it('un fallo automático es silencioso y uno manual queda visible', async () => {
    let n = 0;
    const { store } = setup({ update_check: () => { throw new IpcError('unavailable', `sin red ${++n}`); } });
    await store.check();
    expect(store.error).toBeNull();
    expect(store.visible).toBe(false);
    await store.check(true);
    expect(store.error).toBe('sin red 2');
  });

  it('«Más tarde» oculta esa versión pero no una más nueva', async () => {
    let version = '0.2.0';
    const { store } = setup({ update_check: () => ({ version, notes: null }) });
    await store.check();
    store.dismiss();
    expect(store.visible).toBe(false);
    version = '0.3.0';
    await store.check();
    expect(store.visible).toBe(true);
  });

  it('instalar llama al núcleo y un fallo se muestra sin dejar la instalación colgada', async () => {
    const { store, call } = setup({ update_check: () => NEW, update_install: () => { throw new IpcError('unavailable', 'firma inválida'); } });
    await store.check();
    await store.install();
    expect(call).toHaveBeenCalledWith('update_install');
    expect(store.installing).toBe(false);
    expect(store.error).toBe('firma inválida');
    store.dismiss();
    expect(store.error).toBeNull();
  });

  it('mientras instala no hace otra búsqueda ni otra instalación', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { store, call } = setup({ update_check: () => NEW, update_install: () => gate });
    const first = store.install();
    expect(store.installing).toBe(true);
    await store.install();
    await store.check();
    expect(call.mock.calls.map(([cmd]) => cmd)).toEqual(['update_install']);
    release();
    await first;
    expect(store.installing).toBe(false);
  });

  it('start busca al arrancar y repite con el intervalo configurado, sin repetir si es 0', async () => {
    vi.useFakeTimers();
    const periodic = setup({ local_config_get: () => ({ update_check_minutes: 10 }), update_check: () => null });
    await periodic.store.start();
    expect(periodic.call.mock.calls.filter(([cmd]) => cmd === 'update_check')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(periodic.call.mock.calls.filter(([cmd]) => cmd === 'update_check')).toHaveLength(2);
    periodic.store.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(periodic.call.mock.calls.filter(([cmd]) => cmd === 'update_check')).toHaveLength(2);

    const once = setup({ local_config_get: () => ({ update_check_minutes: 0 }), update_check: () => null });
    await once.store.start();
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000);
    expect(once.call.mock.calls.filter(([cmd]) => cmd === 'update_check')).toHaveLength(1);
  });
});
