import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError } from '../ipc/client.ts';
import { MockIpc } from '../ipc/mock.ts';
import type { ConnectionStatus, SnapshotDelta, SyncMsg } from '../ipc/types.ts';
import { Actions, PERMISSION_MODES } from './actions.ts';
import { ChatStore } from './chat.svelte.ts';
import { InteractionsStore, MissionsStore, PanelsStore } from './collections.svelte.ts';
import { ConnectionStore } from './connection.svelte.ts';
import { PaletteStore } from './palette.svelte.ts';
import { SessionsStore } from './sessions.svelte.ts';
import { LEGACY_POLL_MS, SyncController, normalizeSnapshot, type SyncStores } from './sync.ts';

function makeStores(): SyncStores {
  return {
    connection: new ConnectionStore(), sessions: new SessionsStore(), chat: new ChatStore(),
    interactions: new InteractionsStore(), panels: new PanelsStore(), missions: new MissionsStore(),
  };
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
    expect(stores.sessions.list.length).toBe(6);
    expect(stores.sessions.activeId).toBe('s1');
    expect(stores.missions.board?.missions.length).toBeGreaterThan(0);
  });

  it('show pide el snapshot si falta, aplica paneles e interacciones y toca el LRU', async () => {
    await sync.show('s1');
    await flush();
    expect(stores.chat.has('s1')).toBe(true);
    expect(stores.chat.slice('s1').entries.length).toBeGreaterThan(10);
    expect(stores.interactions.head('s1')?.kind).toBe('permission');
    expect(stores.panels.panels('s1')?.plan.steps.length).toBeGreaterThan(0);
    expect(stores.sessions.meta.s1.model).toBe('claude-opus-5-5');
    expect(ipc.calls.map((c) => c.cmd)).toContain('set_visible_session');
  });

  it('si el núcleo no empuja nada tras set_visible_session, show pide el snapshot', async () => {
    const quiet = new MockIpc({ stream: 'off', history: 20 });
    const s = makeStores();
    const c = new SyncController(quiet, s);
    await c.start();
    const original = quiet.call.bind(quiet);
    vi.spyOn(quiet, 'call').mockImplementation((async (cmd: string, ...args: unknown[]) => (cmd === 'set_visible_session' ? null : (original as (...a: unknown[]) => unknown)(cmd, ...args))) as never);
    await c.show('s1');
    expect(s.chat.has('s1')).toBe(true);
    expect(quiet.calls.map((x) => x.cmd)).toContain('sessions_snapshot');
    c.dispose();
  });

  it('con copia local pide solo lo nuevo (after_rev) y los paneles solo si cambian', async () => {
    await sync.show('s1');
    await flush();
    ipc.calls.length = 0;
    await sync.fetch('s1');
    const args = ipc.calls.find((c) => c.cmd === 'sessions_snapshot')?.args as Record<string, unknown>;
    expect(args.after_rev).toBeGreaterThan(0);
    expect(args.history_instance).toMatch(/^mock-/);
    expect(args.panels_rev).toBe('1');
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

  it('resync total vacía y vuelve a pedir la sesión visible; resync de otra sesión solo la olvida', async () => {
    await sync.show('s1');
    await sync.show('s2');
    await flush();
    sync.handle({ type: 'resync', data: { session: 's1', reason: 'x' } });
    expect(stores.chat.has('s1')).toBe(false);
    expect(stores.chat.has('s2')).toBe(true);
    await flush();
    expect(stores.chat.has('s1')).toBe(false);
    sync.handle({ type: 'resync', data: { session: null, reason: 'reinicio' } });
    await flush();
    expect(stores.chat.has('s2')).toBe(true);
    expect(stores.interactions.list('s1')).toEqual([]);
  });

  it('resync sin sesión visible no pide nada', async () => {
    const quiet = new SyncController(ipc, makeStores());
    ipc.calls.length = 0;
    quiet.handle({ type: 'resync', data: { session: null, reason: 'x' } });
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
    sync.onError = (e) => errors.push(e);
    await sync.fetch('nada');
    expect(errors[0]).toMatchObject({ code: 'not_found' });
    const bad = new MockIpc({ stream: 'off', history: 1 });
    vi.spyOn(bad, 'call').mockRejectedValue(new IpcError('unavailable', 'caído'));
    const c = new SyncController(bad, makeStores());
    c.onError = (e) => errors.push(e);
    await c.show('s1');
    expect(await c.loadOlder('s1')).toBe(0);
    expect(errors.length).toBeGreaterThanOrEqual(2);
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

describe('modo degradado (servicio sin snapshot_delta_v1)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const status = (features: string[], state: ConnectionStatus['state'] = 'connected'): SyncMsg => ({
    type: 'status', data: { state, transport: 'mock', features, latency_ms: 5, attempt: 0, message: null },
  });

  it('sondea la sesión visible cada 500 ms con snapshot completo y deja de hacerlo al actualizarse', async () => {
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    const s = makeStores();
    const sync = new SyncController(ipc, s);
    await sync.start();
    sync.handle(status([]));
    await sync.show('s1');
    ipc.calls.length = 0;
    await flush(LEGACY_POLL_MS * 3 + 10);
    const polls = ipc.calls.filter((c) => c.cmd === 'sessions_snapshot');
    expect(polls.length).toBeGreaterThanOrEqual(3);
    expect(polls[0].args).toEqual({ session: 's1' });
    expect(s.connection.legacy).toBe(true);

    sync.handle(status([]));
    sync.handle(status(['snapshot_delta_v1']));
    ipc.calls.length = 0;
    await flush(LEGACY_POLL_MS * 2);
    expect(ipc.calls.filter((c) => c.cmd === 'sessions_snapshot')).toHaveLength(0);
    sync.dispose();
  });

  it('sin sesión visible el sondeo no pide nada', async () => {
    const ipc = new MockIpc({ stream: 'off', history: 5 });
    const sync = new SyncController(ipc, makeStores());
    await sync.start();
    sync.handle(status([]));
    ipc.calls.length = 0;
    await flush(LEGACY_POLL_MS * 2);
    expect(ipc.calls).toHaveLength(0);
    sync.dispose();
  });

  it('normalizeSnapshot completa un snapshot antiguo', () => {
    const raw = { summary: {}, history: { entries: [], next_before: null }, interactions: [], model: 'm', permission_mode: 'p', collaboration_mode: 'c', streaming: '', thinking: '' } as never;
    expect(normalizeSnapshot(raw)).toMatchObject({ delta: false, history_rev: 0, history_instance: 'legacy', panels_rev: '' });
    const full: SnapshotDelta = { ...(normalizeSnapshot(raw) as SnapshotDelta), delta: true, history_instance: 'x' };
    expect(normalizeSnapshot(full)).toMatchObject({ delta: true, history_instance: 'x' });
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

  it('interrumpir, reiniciar, compactar y crear sesión', async () => {
    expect(await actions.interrupt()).toBe(true);
    expect(lastCommand().type).toBe('interrupt');
    expect(await actions.restart()).toBe(true);
    expect(await actions.compact()).toBe(true);
    expect(await actions.createSession('codex', '/w/x')).toBe(true);
    expect(lastCommand()).toMatchObject({ type: 'create', data: { agent: 'codex', cwd: '/w/x' } });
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
