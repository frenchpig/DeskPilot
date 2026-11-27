import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError } from '../ipc/client.ts';
import { MockIpc } from '../ipc/mock.ts';
import type { ConnectionStatus, SnapshotDelta, SyncMsg } from '../ipc/types.ts';
import type { ChatEntry } from '../types.ts';
import { Actions, clipChars, COMPACT_INSTRUCTIONS_MAX, PERMISSION_MODES } from './actions.ts';
import { ChatStore } from './chat.svelte.ts';
import { InteractionsStore, MissionsStore, PanelsStore } from './collections.svelte.ts';
import { ConnectionStore } from './connection.svelte.ts';
import { PaletteStore } from './palette.svelte.ts';
import { SessionsStore } from './sessions.svelte.ts';
import { RESET_BACKOFF_MS, SHOW_WAIT_MS, SyncController, type SyncStores } from './sync.ts';

function makeStores(): SyncStores {
  return {
    connection: new ConnectionStore(), sessions: new SessionsStore(), chat: new ChatStore(),
    interactions: new InteractionsStore(), panels: new PanelsStore(), missions: new MissionsStore(),
  };
}

const note = (sequence: number): ChatEntry => ({ sequence, item: { Note: `n${sequence}` } });

/** Empuje del núcleo (`SyncMsg::Delta`) construido a partir del último resumen conocido de la sesión. */
function push(stores: SyncStores, session: string, instance: string, rev: number, delta: boolean, entries: ChatEntry[], nextBefore: number | null = null): SyncMsg {
  const snapshot: SnapshotDelta = {
    delta, history_rev: rev, history_epoch: 0, history_instance: instance, summary: stores.sessions.list.find((x) => x.id === session) as SnapshotDelta['summary'],
    history: { entries, next_before: nextBefore }, interactions: [], model: 'm', permission_mode: 'default', collaboration_mode: 'default',
    streaming: '', thinking: '', panels_rev: '1',
  };
  return { type: 'delta', data: { session, snapshot } };
}

const flush = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
};

describe('SyncController con el servidor simulado', () => {
  let ipc: MockIpc;
  let stores: SyncStores;
  let sync: SyncController;

  beforeEach(async () => {
    vi.useFakeTimers();
    ipc = new MockIpc({ stream: 'off', history: 50 });
    stores = makeStores();
    sync = new SyncController(ipc, stores);
    await sync.start();
  });
  afterEach(() => {
    sync.dispose();
    vi.useRealTimers();
  });

  it('start deja la conexión, las sesiones y las misiones en sus stores', () => {
    expect(stores.connection.online).toBe(true);
    expect(stores.sessions.list.length).toBe(8);
    expect(stores.sessions.activeId).toBe('s1');
    expect(stores.missions.board?.missions.length).toBeGreaterThan(0);
  });

  it('show deja que el núcleo empuje la sesión: aplica paneles e interacciones y toca el LRU', async () => {
    await sync.show('s1');
    await flush();
    expect(stores.chat.has('s1')).toBe(true);
    expect(stores.chat.slice('s1').entries.length).toBeGreaterThan(10);
    expect(stores.interactions.head('s1')?.kind).toBe('permission');
    expect(stores.panels.panels('s1')?.plan.steps.length).toBeGreaterThan(0);
    expect(stores.sessions.meta.s1.model).toBe('claude-opus-5-5');
    expect(ipc.calls.map((c) => c.cmd)).toContain('set_visible_session');
  });

  it('la UI nunca pide sessions_snapshot: ni en show, ni en resync, ni en fetch', async () => {
    await sync.show('s1');
    await sync.fetch('s1');
    sync.handle({ type: 'resync', data: { session: 's1', reason: 'x' } });
    await flush();
    expect(ipc.calls.filter((c) => c.cmd === 'sessions_snapshot')).toHaveLength(0);
    expect(stores.chat.has('s1')).toBe(false);
  });

  it('si sync_reset_follow falla, un delta huérfano no lo reintenta en cada empuje sino con espera creciente', async () => {
    await sync.show('s1');
    await flush();
    const { historyInstance, historyRev } = stores.chat.slice('s1');
    stores.chat.drop('s1');
    const errors: Error[] = [];
    sync.onError = (e) => errors.push(e);
    const original = ipc.call.bind(ipc) as (...a: unknown[]) => Promise<unknown>;
    const failing = vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'sync_reset_follow') throw new IpcError('unavailable', 'caído');
      return original(cmd, ...args);
    }) as never);
    const orphan = (rev: number) => sync.handle(push(stores, 's1', historyInstance, historyRev + rev, true, [note(rev)]));
    for (let i = 1; i <= 20; i++) {
      orphan(i);
      await flush(50);
    }
    expect(failing.mock.calls.filter(([cmd]) => cmd === 'sync_reset_follow')).toHaveLength(1);
    expect(errors).toHaveLength(1);
    await flush(RESET_BACKOFF_MS);
    orphan(30);
    await flush();
    expect(errors).toHaveLength(2);
    // El siguiente espera el doble.
    await flush(RESET_BACKOFF_MS);
    orphan(31);
    await flush();
    expect(errors).toHaveLength(2);
    await flush(RESET_BACKOFF_MS);
    orphan(32);
    await flush();
    expect(errors).toHaveLength(3);
  });

  it('fetch pide al núcleo reiniciar el seguimiento solo de la sesión visible', async () => {
    await sync.show('s1');
    await flush();
    ipc.calls.length = 0;
    await sync.fetch('s2');
    expect(ipc.calls).toHaveLength(0);
    await sync.fetch('s1');
    expect(ipc.calls.map((c) => c.cmd)).toEqual(['sync_reset_follow']);
  });

  it('un delta sin copia local no crea una rebanada parcial y pide reiniciar el seguimiento una sola vez', async () => {
    await sync.show('s1');
    await flush();
    const { entries, historyInstance, historyRev } = stores.chat.slice('s1');
    stores.chat.drop('s1');
    ipc.calls.length = 0;
    // El servidor simulado respondería a la vez con la copia completa: aquí se retiene para ver el estado intermedio.
    const original = ipc.call.bind(ipc) as (...a: unknown[]) => Promise<unknown>;
    const resets: unknown[] = [];
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => (cmd === 'sync_reset_follow' ? resets.push(cmd) && null : original(cmd, ...args))) as never);
    const last = entries.at(-1)?.sequence as number;
    sync.handle(push(stores, 's1', historyInstance, historyRev + 1, true, [note(last + 1)]));
    sync.handle(push(stores, 's1', historyInstance, historyRev + 2, true, [note(last + 2)]));
    await flush();
    expect(stores.chat.has('s1')).toBe(false);
    expect(resets).toHaveLength(1);
    sync.handle(push(stores, 's1', historyInstance, historyRev + 2, false, [...entries, note(last + 1), note(last + 2)]));
    expect(stores.chat.slice('s1').entries.length).toBe(entries.length + 2);
    sync.handle(push(stores, 's1', historyInstance, historyRev + 3, true, [note(last + 3)]));
    expect(resets).toHaveLength(1);
  });

  it('carrera show/empuje con respuestas desordenadas: el completo viejo no pisa el delta nuevo', async () => {
    await sync.show('s1');
    await flush();
    const { entries, historyInstance, historyRev, nextBefore } = stores.chat.slice('s1');
    const last = entries.at(-1)?.sequence as number;
    // R2 (delta empujado) llega antes que R1 (respuesta completa a una petición anterior).
    sync.handle(push(stores, 's1', historyInstance, historyRev + 1, true, [note(last + 1)]));
    sync.handle(push(stores, 's1', historyInstance, historyRev, false, entries, nextBefore));
    const slice = stores.chat.slice('s1');
    expect(slice.entries.map((e) => e.sequence).slice(-2)).toEqual([last, last + 1]);
    expect(slice.historyRev).toBe(historyRev + 1);
  });

  it('guarda la huella de los paneles aunque la vista no entienda su contenido', async () => {
    await sync.show('s1');
    await flush();
    sync.handle({ type: 'panels', data: { session: 's1', panels_rev: 'raro-1', panels: 'no es un objeto' } });
    expect(stores.panels.rev('s1')).toBe('raro-1');
    expect(stores.panels.raw('s1')).toBe('no es un objeto');
    expect(stores.panels.panels('s1')).toBeNull();
    const { historyInstance, historyRev } = stores.chat.slice('s1');
    const msg = push(stores, 's1', historyInstance, historyRev + 1, true, []);
    if (msg.type !== 'delta') throw new Error('delta esperado');
    sync.handle({ type: 'delta', data: { ...msg.data, snapshot: { ...msg.data.snapshot, panels_rev: 'raro-2', panels: 7 } } });
    expect(stores.panels.rev('s1')).toBe('raro-2');
  });

  it('los empujes del canal llegan al chat sin pedir nada', async () => {
    await sync.show('s1');
    await flush();
    const before = stores.chat.slice('s1').entries.length;
    ipc.calls.length = 0;
    await ipc.call('session_command', { request_id: 'r1', command: { type: 'send', data: { session: 's1', text: 'hola', attachments: [] } } });
    expect(stores.chat.slice('s1').entries.length).toBe(before + 1);
    expect(ipc.calls.filter((c) => c.cmd === 'sessions_snapshot')).toHaveLength(0);
  });

  it('show(null) y show de otra sesión', async () => {
    await sync.show(null);
    await sync.show('s2');
    await flush();
    expect(stores.chat.has('s2')).toBe(true);
    expect(stores.chat.has('s1')).toBe(false);
  });

  it('rechaza un snapshot etiquetado con otra sesión sin alterar el historial', async () => {
    await sync.show('s1');
    const before = stores.chat.slice('s1');
    const msg = push(stores, 's2', 'foreign', 99, false, [note(999)]);
    if (msg.type !== 'delta') throw new Error('delta esperado');
    const errors = vi.fn();
    sync.onError = errors;
    sync.handle({ type: 'delta', data: { ...msg.data, session: 's1' } });
    expect(stores.chat.slice('s1')).toEqual(before);
    expect(errors).toHaveBeenCalledOnce();
  });

  it('serializa una selección tardía para que prevalezca la última pestaña', async () => {
    const original = ipc.call.bind(ipc) as (...args: unknown[]) => Promise<unknown>;
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, args: { session?: string }) => {
      if (cmd === 'set_visible_session' && args.session === 's1') await held;
      return original(cmd, args);
    }) as typeof ipc.call);
    const first = sync.show('s1');
    await flush();
    const second = sync.show('s2');
    release();
    await Promise.all([first, second]);
    expect(ipc.calls.filter((c) => c.cmd === 'set_visible_session').at(-1)?.args).toEqual({ session: 's2' });
  });

  it('reintenta paneles ausentes aunque el chat ya llegó y conserva su historial', async () => {
    await sync.show('s1');
    const before = stores.chat.slice('s1').entries;
    stores.panels.drop('s1');
    const handle = sync.handle.bind(sync);
    const incoming = vi.spyOn(sync, 'handle').mockImplementation((msg) => {
      if (msg.type === 'delta') {
        const { panels: _panels, ...snapshot } = msg.data.snapshot;
        handle({ type: 'delta', data: { ...msg.data, snapshot } });
      } else handle(msg);
    });
    await sync.show('s1');
    const original = ipc.call.bind(ipc) as (...args: unknown[]) => Promise<unknown>;
    const calls = vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'sync_reset_follow') return undefined;
      return original(cmd, ...args);
    }) as typeof ipc.call);
    await flush(5_000);
    expect(calls.mock.calls.filter(([cmd]) => cmd === 'sync_reset_follow')).toHaveLength(1);
    await flush(5_000);
    expect(stores.chat.syncError('s1')).toMatch(/No se pudo cargar/);
    expect(stores.chat.slice('s1').entries).toEqual(before);
    expect(stores.panels.raw('s1')).toBeNull();
    calls.mockRestore();
    incoming.mockRestore();
    await sync.fetch('s1');
    expect(stores.panels.raw('s1')).not.toBeNull();
    expect(stores.chat.syncError('s1')).toBeNull();
  });

  it('una carga ausente termina en error sin fabricar una conversación vacía', async () => {
    const original = ipc.call.bind(ipc) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'set_visible_session' || cmd === 'sync_reset_follow') return undefined;
      return original(cmd, ...args);
    }) as typeof ipc.call);
    await sync.show('s1');
    await flush(10_000);
    expect(stores.chat.has('s1')).toBe(false);
    expect(stores.chat.syncError('s1')).not.toBeNull();
    await sync.show('s2');
    sync.dispose();
    await flush(10_000);
    expect(stores.chat.syncError('s2')).toBeNull();
  });

  it('también recupera una copia que no llegó después de resync', async () => {
    await sync.show('s1');
    sync.handle({ type: 'resync', data: { session: 's1', reason: 'reinicio' } });
    expect(stores.chat.has('s1')).toBe(false);
    await flush(5_000);
    expect(stores.chat.has('s1')).toBe(true);
    expect(stores.chat.syncError('s1')).toBeNull();
  });

  it('reintenta la selección rechazada antes de reiniciar el seguimiento', async () => {
    const original = ipc.call.bind(ipc) as (...args: unknown[]) => Promise<unknown>;
    let failed = false;
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'set_visible_session' && !failed) {
        failed = true;
        throw new IpcError('unavailable', 'puente ocupado');
      }
      return original(cmd, ...args);
    }) as typeof ipc.call);
    await sync.show('s1');
    expect(stores.chat.has('s1')).toBe(false);
    await flush(5_000);
    expect(stores.chat.has('s1')).toBe(true);
    expect(stores.panels.raw('s1')).not.toBeNull();
  });

  it('un show(null) tardío no pisa el id visible', async () => {
    const original = ipc.call.bind(ipc) as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'set_visible_session' && (args[0] as { session: string | null }).session === null) {
        await new Promise<void>((r) => { setTimeout(r, 80); });
      }
      return original(cmd, ...args);
    }) as never);
    const stale = sync.show(null);
    const current = sync.show('s1');
    await current;
    await flush();
    expect(stores.chat.has('s1')).toBe(true);
    const before = stores.chat.slice('s1').entries.length;
    expect(before).toBeGreaterThan(0);
    await stale;
    await flush(80);
    await ipc.call('session_command', {
      request_id: 'race-null',
      command: { type: 'send', data: { session: 's1', text: 'hola', attachments: [] } },
    });
    expect(stores.chat.slice('s1').entries.length).toBe(before + 1);
    const last = ipc.calls.filter((c) => c.cmd === 'set_visible_session').at(-1);
    expect(last?.args).toEqual({ session: 's1' });
  });

  describe('retomar una sesión en caché', () => {
    const lastVisibleArgs = () => ipc.calls.filter((c) => c.cmd === 'set_visible_session').at(-1)?.args;

    it('la primera vez no declara copia; al volver manda revisión, instancia y huella de paneles', async () => {
      await sync.show('s1');
      await flush();
      expect(lastVisibleArgs()).toEqual({ session: 's1' });
      const { after_rev, history_instance } = stores.chat.syncParams('s1');
      const panelsRev = stores.panels.rev('s1');
      expect(history_instance).toBeTruthy();
      expect(panelsRev).toBeTruthy();
      await sync.show('s2');
      await flush();
      await sync.show('s1');
      expect(lastVisibleArgs()).toEqual({ session: 's1', after_rev, history_instance, panels_rev: panelsRev });
    });

    it('sin paneles guardados solo declara el historial', async () => {
      await sync.show('s1');
      await flush();
      stores.panels.drop('s1');
      await sync.show('s2');
      await sync.show('s1');
      const args = lastVisibleArgs() as Record<string, unknown>;
      expect(args.after_rev).toBeTypeOf('number');
      expect(args).not.toHaveProperty('panels_rev');
    });

    it('una copia sin instancia o de un servicio sin delta se pide completa', async () => {
      await sync.show('s2');
      await flush();
      stores.chat.drop('s1');
      sync.handle(push(stores, 's1', 'legacy', 3, false, [note(1)]));
      await sync.show('s1');
      expect(lastVisibleArgs()).toEqual({ session: 's1' });
      stores.chat.drop('s1');
      sync.handle(push(stores, 's1', '', 0, false, []));
      await sync.show('s2');
      await sync.show('s1');
      expect(lastVisibleArgs()).toEqual({ session: 's1' });
    });

    it('show(null) no manda copia', async () => {
      await sync.show('s1');
      await flush();
      await sync.show(null);
      expect(lastVisibleArgs()).toEqual({ session: null });
    });
  });

  it('una sesión sin mensajes deja rebanada vacía, no skeleton', async () => {
    await sync.show('s1');
    await flush();
    const summary = stores.sessions.list.find((s) => s.id === 's1');
    if (!summary) throw new Error('s1');
    stores.chat.drop('s1');
    stores.panels.drop('s1');
    sync.handle(push(stores, 's1', 'empty', 0, false, []));
    expect(stores.chat.has('s1')).toBe(true);
    expect(stores.chat.slice('s1').entries).toHaveLength(0);
  });

  /** El servicio no responde a `set_visible_session`: no empuja nada. */
  function silenceService(): void {
    const original = ipc.call.bind(ipc) as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'set_visible_session' || cmd === 'sync_reset_follow') return null;
      return original(cmd, ...args);
    }) as never);
  }

  it('si no llega slice, a los N s queda «lento», no un historial vacío inventado', async () => {
    silenceService();
    await sync.show('s1');
    expect(stores.chat.isAwaiting('s1')).toBe(true);
    expect(stores.chat.isSlow('s1')).toBe(false);
    await flush(SHOW_WAIT_MS - 1);
    expect(stores.chat.isSlow('s1')).toBe(false);
    await flush(1);
    expect(stores.chat.isSlow('s1')).toBe(true);
    expect(stores.chat.isAwaiting('s1')).toBe(true);
    expect(stores.chat.has('s1')).toBe(false);
  });

  it('una respuesta vacía tardía limpia el estado lento y entonces sí es historial vacío', async () => {
    silenceService();
    await sync.show('s1');
    await flush(SHOW_WAIT_MS);
    expect(stores.chat.isSlow('s1')).toBe(true);
    sync.handle(push(stores, 's1', 'empty', 0, false, []));
    expect(stores.chat.isAwaiting('s1')).toBe(false);
    expect(stores.chat.isSlow('s1')).toBe(false);
    expect(stores.chat.has('s1')).toBe(true);
    expect(stores.chat.slice('s1').entries).toHaveLength(0);
  });

  describe('error persistente de la sesión visible', () => {
    const failing = (session: string, message: string | null): SyncMsg => ({ type: 'session_error', data: { session, message } });

    it('el error termina la espera: ni cargando ni lento, y la UI cuenta como lista', async () => {
      silenceService();
      await sync.show('s1');
      expect(stores.chat.isAwaiting('s1')).toBe(true);
      sync.handle(failing('s1', 'sesión desconocida'));
      expect(stores.chat.errorOf('s1')).toBe('sesión desconocida');
      expect(stores.chat.isAwaiting('s1')).toBe(false);
      await flush(SHOW_WAIT_MS * 2);
      expect(stores.chat.isSlow('s1')).toBe(false);
      expect(stores.chat.has('s1')).toBe(false);
    });

    it('sin aviso del núcleo (fallos transitorios) no hay error y la espera sigue su curso', async () => {
      silenceService();
      await sync.show('s1');
      await flush(SHOW_WAIT_MS);
      expect(stores.chat.errorOf('s1')).toBeNull();
      expect(stores.chat.isSlow('s1')).toBe(true);
    });

    it('la recuperación limpia el error, también cuando llega el primer delta', async () => {
      silenceService();
      await sync.show('s1');
      sync.handle(failing('s1', 'x'));
      sync.handle(failing('s1', null));
      expect(stores.chat.errorOf('s1')).toBeNull();
      sync.handle(failing('s1', 'otra vez'));
      sync.handle(push(stores, 's1', 'i1', 1, false, [note(1)]));
      expect(stores.chat.errorOf('s1')).toBeNull();
      expect(stores.chat.has('s1')).toBe(true);
    });

    it('cambiar de sesión descarta el error vigente', async () => {
      silenceService();
      await sync.show('s1');
      sync.handle(failing('s1', 'x'));
      await sync.show('s2');
      expect(stores.chat.errorOf('s1')).toBeNull();
    });

    it('reintentar limpia el error, vuelve a esperar y pide al núcleo un seguimiento nuevo', async () => {
      silenceService();
      await sync.show('s1');
      sync.handle(failing('s1', 'x'));
      const before = vi.mocked(ipc.call).mock.calls.filter(([cmd]) => cmd === 'sync_reset_follow').length;
      await sync.retry('s1');
      expect(stores.chat.errorOf('s1')).toBeNull();
      expect(stores.chat.isAwaiting('s1')).toBe(true);
      expect(vi.mocked(ipc.call).mock.calls.filter(([cmd]) => cmd === 'sync_reset_follow')).toHaveLength(before + 1);
      await flush(SHOW_WAIT_MS);
      expect(stores.chat.isSlow('s1')).toBe(true);
    });

    it('reintentar una sesión que ya no es la visible no hace nada', async () => {
      await sync.show('s1');
      await sync.show('s2');
      const before = ipc.calls.length;
      await sync.retry('s1');
      expect(ipc.calls).toHaveLength(before);
    });
  });

  describe('refreshing al cambiar de chat', () => {
    it('show lo activa con copia y el primer delta lo limpia conservándola', async () => {
      await sync.show('s1');
      await flush();
      expect(stores.chat.isAwaiting('s1')).toBe(false);
      const copy = stores.chat.slice('s1').entries.length;
      await sync.show('s2');
      await flush();
      silenceService();
      await sync.show('s1');
      expect(stores.chat.isAwaiting('s1')).toBe(true);
      expect(stores.chat.slice('s1').entries).toHaveLength(copy);
      const { history_instance, after_rev } = stores.chat.syncParams('s1');
      sync.handle(push(stores, 's1', history_instance as string, after_rev, true, []));
      expect(stores.chat.isAwaiting('s1')).toBe(false);
      expect(stores.chat.slice('s1').entries).toHaveLength(copy);
    });

    it('cambiar de sesión suelta la espera de la anterior; el plazo vencido solo afecta a la visible', async () => {
      silenceService();
      await sync.show('s1');
      await sync.show('s2');
      expect(stores.chat.isAwaiting('s1')).toBe(false);
      expect(stores.chat.isAwaiting('s2')).toBe(true);
      await flush(SHOW_WAIT_MS);
      expect(stores.chat.isSlow('s2')).toBe(true);
      expect(stores.chat.isSlow('s1')).toBe(false);
    });

    it('un delta rechazado como obsoleto no limpia la espera', async () => {
      await sync.show('s1');
      await flush();
      await sync.show('s2');
      await flush();
      silenceService();
      await sync.show('s1');
      const { history_instance, after_rev } = stores.chat.syncParams('s1');
      sync.handle(push(stores, 's1', history_instance as string, after_rev - 1, true, []));
      expect(stores.chat.isAwaiting('s1')).toBe(true);
    });

    it('con el servidor simulado, volver a un chat recibe solo lo nuevo y limpia la espera', async () => {
      await sync.show('s1');
      await flush();
      const copy = stores.chat.slice('s1').entries.length;
      await sync.show('s2');
      await flush();
      await sync.show('s1');
      await flush();
      expect(stores.chat.isAwaiting('s1')).toBe(false);
      expect(stores.chat.slice('s1').entries).toHaveLength(copy);
    });
  });

  it('caso borde: tras reanudar, un completo con revisión menor reemplaza la copia en vez de quedar obsoleto', async () => {
    sync.handle(push(stores, 's1', 'run-1', 9, false, [note(1), note(2), note(3)]));
    silenceService();
    await sync.show('s1');
    expect(stores.chat.isAwaiting('s1')).toBe(true);
    sync.handle(push(stores, 's1', 'run-1', 4, false, [note(1), note(2)]));
    expect(stores.chat.slice('s1').historyRev).toBe(4);
    expect(stores.chat.slice('s1').entries.map((e) => e.sequence)).toEqual([1, 2]);
    expect(stores.chat.isAwaiting('s1')).toBe(false);
  });

  it('un completo desordenado con revisión menor fuera de una reanudación sigue siendo obsoleto', async () => {
    sync.handle(push(stores, 's1', 'run-1', 9, false, [note(1), note(2), note(3)]));
    sync.handle(push(stores, 's1', 'run-1', 4, false, [note(1)]));
    expect(stores.chat.slice('s1').historyRev).toBe(9);
    expect(stores.chat.slice('s1').entries).toHaveLength(3);
  });
  it('resync de una sesión solo la olvida y no pide nada: la copia completa llega por el canal', async () => {
    await sync.show('s1');
    await sync.show('s2');
    await flush();
    ipc.calls.length = 0;
    sync.handle({ type: 'resync', data: { session: 's1', reason: 'x' } });
    expect(stores.chat.has('s1')).toBe(false);
    expect(stores.chat.has('s2')).toBe(true);
    await flush();
    expect(stores.chat.has('s1')).toBe(false);
    expect(ipc.calls).toHaveLength(0);
  });

  it('un corte del puente: reconectando y luego copia nueva con la ejecución nueva', async () => {
    await sync.show('s1');
    await flush();
    const oldInstance = stores.chat.slice('s1').historyInstance;
    ipc.simulateOutage();
    await flush();
    expect(stores.connection.online).toBe(true);
    expect(stores.chat.slice('s1').historyInstance).not.toBe(oldInstance);
  });

  it('loadOlder añade historia anterior y no se repite mientras carga', async () => {
    const big = new MockIpc({ stream: 'off', history: 500, pageSize: 100 });
    const s = makeStores();
    const c = new SyncController(big, s);
    await c.start();
    await c.show('s1');
    await flush();
    const first = s.chat.slice('s1').entries.length;
    expect(s.chat.slice('s1').nextBefore).not.toBeNull();
    const [a, b] = await Promise.all([c.loadOlder('s1'), c.loadOlder('s1')]);
    expect(a + b).toBe(100);
    expect(s.chat.slice('s1').entries.length).toBe(first + 100);
    expect(await c.loadOlder('s2')).toBe(0);
    c.dispose();
  });

  it('los errores de las peticiones salen por onError', async () => {
    const errors: Error[] = [];
    const bad = new MockIpc({ stream: 'off', history: 1 });
    vi.spyOn(bad, 'call').mockRejectedValue(new IpcError('unavailable', 'caído'));
    const c = new SyncController(bad, makeStores());
    c.onError = (e) => errors.push(e);
    await c.show('s1');
    await c.fetch('s1');
    expect(errors).toHaveLength(2);
    expect(errors[1]).toMatchObject({ code: 'unavailable' });
    expect(await c.loadOlder('s1')).toBe(0);
    const big = new MockIpc({ stream: 'off', history: 500, pageSize: 100 });
    const loader = new SyncController(big, makeStores());
    loader.onError = (e) => errors.push(e);
    await loader.start();
    await loader.show('s1');
    await flush();
    vi.spyOn(big, 'call').mockRejectedValue(new IpcError('not_found', 'sin historia'));
    expect(await loader.loadOlder('s1')).toBe(0);
    expect(errors[2]).toMatchObject({ code: 'not_found' });
    loader.dispose();
  });

  it('descarta paneles y sesiones expulsados del LRU', async () => {
    for (const id of ['s1', 's2', 's3', 's4', 's5', 's6']) await sync.show(id);
    await flush();
    for (let i = 0; i < 3; i++) {
      await ipc.call('session_command', { request_id: `c${i}`, command: { type: 'create', data: { agent: 'claude', cwd: `/w/p${i}`, config: null, resume: null, options: null } } });
    }
    for (const id of ['s7', 's8', 's9']) await sync.show(id);
    await flush();
    expect(stores.chat.size).toBe(8);
    expect(stores.panels.panels('s1')).toBeNull();
    expect(stores.interactions.list('s1')).toEqual([]);
  });

  it('dispose cierra el canal: los empujes posteriores ya no llegan', async () => {
    await sync.show('s1');
    await flush();
    sync.dispose();
    const before = stores.chat.slice('s1').entries.length;
    await ipc.call('session_command', { request_id: 'r2', command: { type: 'send', data: { session: 's1', text: 'x', attachments: [] } } });
    expect(stores.chat.slice('s1').entries.length).toBe(before);
  });
});

/** Intervalo con el que la UI sondeaba antes a un servicio antiguo; ahora no debe hacerlo. */
const LEGACY_POLL_MS = 500;

describe('modo degradado (servicio sin snapshot_delta_v1)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const status = (features: string[], state: ConnectionStatus['state'] = 'connected'): SyncMsg => ({
    type: 'status', data: { state, transport: 'mock', features, latency_ms: 5, attempt: 0, message: null },
  });

  it('la UI no sondea por su cuenta: con un servicio antiguo sondea solo el núcleo', async () => {
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    const s = makeStores();
    const sync = new SyncController(ipc, s);
    await sync.start();
    sync.handle(status([]));
    await sync.show('s1');
    ipc.calls.length = 0;
    await flush(LEGACY_POLL_MS * 4);
    expect(ipc.calls).toHaveLength(0);
    expect(s.connection.legacy).toBe(true);
    sync.dispose();
  });
});

describe('Actions', () => {
  let ipc: MockIpc;
  let stores: SyncStores;
  let palette: PaletteStore;
  let actions: Actions;
  let sync: SyncController;

  beforeEach(async () => {
    vi.useFakeTimers();
    ipc = new MockIpc({ stream: 'off', history: 10 });
    stores = makeStores();
    palette = new PaletteStore();
    sync = new SyncController(ipc, stores);
    await sync.start();
    await sync.show('s1');
    await flush();
    actions = new Actions(ipc, stores, sync, palette);
  });
  afterEach(() => {
    sync.dispose();
    vi.useRealTimers();
  });

  const lastCommand = () => (ipc.calls.filter((c) => c.cmd === 'session_command').at(-1)?.args as { command: { type: string; data: Record<string, unknown> } }).command;

  it('enviar ignora vacíos y manda el texto sin espacios sobrantes', async () => {
    expect(await actions.send('   ')).toBe(false);
    expect(await actions.send('  hola  ')).toBe(true);
    expect(lastCommand()).toMatchObject({ type: 'send', data: { session: 's1', text: 'hola' } });
  });

  it('sin sesión activa ninguna acción hace nada', async () => {
    stores.sessions.set([]);
    stores.sessions.close('s1');
    stores.sessions.activeId = null;
    const calls = ipc.calls.length;
    expect(await actions.send('x')).toBe(false);
    expect(await actions.interrupt()).toBe(false);
    expect(await actions.restart()).toBe(false);
    expect(await actions.compact()).toBe(false);
    expect(await actions.cyclePermissionMode()).toBe(false);
    expect(ipc.calls.length).toBe(calls);
  });

  it.each(['interrupted', 'ended'] as const)('retoma una sesión %s antes de enviar texto y adjuntos', async (status) => {
    stores.sessions.upsert({ ...stores.sessions.active!, status });
    ipc.calls.length = 0;
    const command = { type: 'send' as const, data: { session: 's1', text: 'ship it', attachments: ['/tmp/imagen.png'] } };
    expect(await actions.run(command)).toBe(true);
    const calls = ipc.calls.filter((c) => c.cmd === 'session_command');
    expect(calls.map((c) => (c.args as { command: unknown }).command)).toEqual([
      { type: 'restart', data: { session: 's1' } }, command,
    ]);
    expect(actions.lastError).toBeNull();
  });

  it('no envía el mensaje si falla la recuperación', async () => {
    stores.sessions.upsert({ ...stores.sessions.active!, status: 'interrupted' });
    const call = vi.spyOn(ipc, 'call').mockRejectedValue(new IpcError('conflict', 'límite de sesiones activas'));
    expect(await actions.send('ship it')).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('session_command', expect.objectContaining({ command: { type: 'restart', data: { session: 's1' } } }));
    expect(actions.lastError).toBe('límite de sesiones activas');
  });

  it('mantiene el destino aunque se cambie de pestaña al recuperar', async () => {
    stores.sessions.upsert({ ...stores.sessions.active!, status: 'interrupted' });
    const fetch = vi.spyOn(sync, 'fetch').mockImplementation(async () => { stores.sessions.activeId = 's2'; });
    expect(await actions.send('ship it')).toBe(true);
    expect(fetch).toHaveBeenCalledWith('s1');
    expect(lastCommand()).toMatchObject({ type: 'send', data: { session: 's1', text: 'ship it' } });
  });

  it('no reintenta un envío rechazado con estado local desactualizado', async () => {
    const call = vi.spyOn(ipc, 'call').mockRejectedValue(new IpcError('conflict', 'sesión interrumpida'));
    expect(await actions.send('ship it')).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('session_command', expect.objectContaining({ command: expect.objectContaining({ type: 'send' }) }));
  });

  it('el mensaje de servicio actualiza la fase del reinicio en el store', () => {
    sync.handle({ type: 'service', data: { phase: 'draining', busy: 2, interrupted: null } });
    expect(stores.connection.service).toEqual({ phase: 'draining', busy: 2, interrupted: null });
    sync.handle({ type: 'service', data: { phase: 'normal', busy: null, interrupted: null } });
    expect(stores.connection.restartInProgress).toBe(false);
  });

  it('durante el drenaje el envío se acepta (queda en cola) y crear se rechaza con un aviso claro, no de error', async () => {
    sync.handle({ type: 'service', data: { phase: 'draining', busy: 1, interrupted: null } });
    expect(await actions.send('sigue')).toBe(true);
    expect(actions.lastError).toBeNull();
    const call = vi.spyOn(ipc, 'call').mockRejectedValue(new IpcError('conflict', 'el servicio se está reiniciando; reintenta en unos segundos'));
    expect(await actions.createSession('codex', '/w/x')).toBe(false);
    expect(actions.lastError).toBe('El servicio se está reiniciando; reintenta en unos segundos.');
    expect(palette.toast).toMatchObject({ tone: 'info', text: actions.lastError });
    call.mockRestore();
  });

  it('un conflicto ajeno al reinicio sigue siendo un error persistente', async () => {
    vi.spyOn(ipc, 'call').mockRejectedValue(new IpcError('conflict', 'límite de sesiones activas'));
    expect(await actions.createSession('codex', '/w/x')).toBe(false);
    expect(palette.toast).toMatchObject({ tone: 'danger', text: 'límite de sesiones activas' });
  });

  it('interrumpir, reiniciar, compactar y crear sesión', async () => {
    expect(await actions.interrupt()).toBe(true);
    expect(lastCommand().type).toBe('interrupt');
    expect(await actions.restart()).toBe(true);
    expect(await actions.compact()).toBe(true);
    expect(await actions.createSession('codex', '/w/x')).toBe(true);
    expect(lastCommand()).toMatchObject({ type: 'create', data: { agent: 'codex', cwd: '/w/x' } });
  });

  it('compactar con instrucciones las deja en una línea y acotadas; vacías no viajan', async () => {
    expect(await actions.compact()).toBe(true);
    expect(lastCommand()).toEqual({ type: 'compact', data: { session: 's1' } });
    expect(await actions.compact('  \n ')).toBe(true);
    expect(lastCommand().data).toEqual({ session: 's1' });
    expect(await actions.compact('  conserva\nlos  tests\t')).toBe(true);
    expect(lastCommand().data).toEqual({ session: 's1', instructions: 'conserva los tests' });
    expect(await actions.compact('x'.repeat(900))).toBe(true);
    expect((lastCommand().data.instructions as string).length).toBe(COMPACT_INSTRUCTIONS_MAX);
  });

  it('compactar recorta por caracteres: un emoji en el borde no deja un subrogado suelto', async () => {
    expect(await actions.compact('x'.repeat(COMPACT_INSTRUCTIONS_MAX - 1) + '😀' + 'y')).toBe(true);
    const sent = lastCommand().data.instructions as string;
    expect(Array.from(sent)).toHaveLength(COMPACT_INSTRUCTIONS_MAX);
    expect(sent.endsWith('😀')).toBe(true);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(sent)).toBe(false);
    expect(clipChars('😀😀', 1)).toBe('😀');
  });

  it('compactar no envía instrucciones si el servicio no anuncia compact_instructions_v1', async () => {
    const status = stores.connection.status;
    stores.connection.status = { ...status, features: status.features.filter((f) => f !== 'compact_instructions_v1') };
    expect(await actions.compact('conserva los tests')).toBe(true);
    expect(lastCommand()).toEqual({ type: 'compact', data: { session: 's1' } });
  });

  it('cyclePermissionMode recorre los modos', async () => {
    stores.sessions.setMeta('s1', { model: 'm', permissionMode: 'default', collaborationMode: 'default' });
    await actions.cyclePermissionMode();
    expect(lastCommand().data.mode).toBe(PERMISSION_MODES[1]);
    stores.sessions.setMeta('s1', { model: 'm', permissionMode: 'force', collaborationMode: 'default' });
    await actions.cyclePermissionMode();
    expect(lastCommand().data.mode).toBe(PERMISSION_MODES[0]);
    stores.sessions.setMeta('s1', { model: 'm', permissionMode: 'rara', collaborationMode: 'default' });
    await actions.cyclePermissionMode();
    expect(PERMISSION_MODES).toContain(lastCommand().data.mode);
  });

  it('resolver permiso: permitir, recordar (con las reglas sugeridas) y denegar', async () => {
    expect(await actions.resolvePermission('always')).toBe(true);
    expect(lastCommand()).toMatchObject({ type: 'resolve', data: { reply: { type: 'allow' } } });
    expect((lastCommand().data.reply as { data: { updates: unknown[] } }).data.updates.length).toBeGreaterThan(0);
    expect(stores.interactions.head('s1')?.kind).toBe('question');
    expect(await actions.resolvePermission('allow')).toBe(false);
  });

  it('permitir una vez no manda reglas; denegar manda el motivo', async () => {
    await actions.resolvePermission('allow');
    expect((lastCommand().data.reply as { data: { updates: unknown[] } }).data.updates).toEqual([]);
    const second = new MockIpc({ stream: 'off', history: 10, questionFirst: false });
    expect(second).toBeDefined();
    const s2 = makeStores();
    const c2 = new SyncController(second, s2);
    await c2.start();
    await c2.show('s1');
    await flush();
    const a2 = new Actions(second, s2, c2, new PaletteStore());
    await a2.resolvePermission('deny');
    const cmd = (second.calls.filter((c) => c.cmd === 'session_command').at(-1)?.args as { command: { data: { reply: { type: string } } } }).command;
    expect(cmd.data.reply.type).toBe('deny');
    c2.dispose();
  });

  it('responder la pregunta cuando es la primera', async () => {
    const q = new MockIpc({ stream: 'off', history: 10, questionFirst: true });
    const s = makeStores();
    const c = new SyncController(q, s);
    await c.start();
    await c.show('s1');
    await flush();
    const a = new Actions(q, s, c, new PaletteStore());
    expect(await a.resolvePermission('allow')).toBe(false);
    expect(await a.resolveAnswers({ Backoff: ['x'] })).toBe(true);
    expect(s.interactions.head('s1')?.kind).toBe('permission');
    expect(await a.resolveAnswers({})).toBe(false);
    c.dispose();
  });

  it('si el servicio rechaza la orden avisa y restablece el estado real', async () => {
    const head = stores.interactions.head('s1');
    const original = ipc.call.bind(ipc) as (...a: unknown[]) => Promise<unknown>;
    vi.spyOn(ipc, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => {
      if (cmd === 'session_command') throw new IpcError('conflict', 'la interacción cambió');
      return original(cmd, ...args);
    }) as never);
    expect(await actions.resolvePermission('allow')).toBe(false);
    expect(palette.notice).toBe('la interacción cambió');
    expect(head).not.toBeNull();
  });
});
