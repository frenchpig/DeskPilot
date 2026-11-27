import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError, newRequestId, toIpcError } from './client.ts';
import { createIpc, parseMockOptions } from './index.ts';
import { MAX_PAGE_SIZE, MockIpc, STREAM_INTERVAL_MS } from './mock.ts';
import { createTauriIpc, insideTauri, type TauriCore } from './tauri.ts';
import type { SnapshotDelta, SyncMsg } from './types.ts';

describe('client', () => {
  it('toIpcError normaliza cadenas, objetos y valores raros', () => {
    const e = new IpcError('conflict', 'x');
    expect(toIpcError(e)).toBe(e);
    expect(toIpcError('boom')).toMatchObject({ code: 'unavailable', message: 'boom' });
    expect(toIpcError({ code: 'not_found', message: 'no hay' })).toMatchObject({ code: 'not_found', message: 'no hay' });
    expect(toIpcError({ message: 'sin código' }).code).toBe('unavailable');
    expect(toIpcError(new Error('nativo')).message).toBe('nativo');
    expect(toIpcError(42).message).toBe('error desconocido');
    expect(e.name).toBe('IpcError');
  });

  it('newRequestId no se repite', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newRequestId()));
    expect(ids.size).toBe(50);
  });
});

describe('createTauriIpc', () => {
  function fakeCore() {
    const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
    class Channel<T> {
      onmessage: (m: T) => void = () => undefined;
    }
    const core = {
      invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
        calls.push({ cmd, args });
        if (cmd === 'boom') throw { code: 'conflict', message: 'choque' };
        if (cmd === 'sync_start' && args?.fail) throw 'no arranca';
        return { cmd } as never;
      }),
      Channel,
    } as unknown as TauriCore;
    return { core, calls };
  }

  it('abre un único canal, reenvía los mensajes y lo cierra', async () => {
    const { core, calls } = fakeCore();
    const load = vi.fn(async () => core);
    const ipc = createTauriIpc(load);
    expect(ipc.kind).toBe('tauri');
    const got: SyncMsg[] = [];
    const stop = await ipc.start((m) => got.push(m));
    const channel = calls[0].args?.channel as { onmessage: (m: SyncMsg) => void };
    channel.onmessage({ type: 'resync', data: { session: null, reason: 'x' } });
    expect(got).toHaveLength(1);
    stop();
    await Promise.resolve();
    expect(calls.map((c) => c.cmd)).toEqual(['sync_start', 'sync_stop']);
    await ipc.call('usage_get');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('llama con invoke tipado y normaliza errores', async () => {
    const { core } = fakeCore();
    const ipc = createTauriIpc(async () => core);
    await expect(ipc.call('usage_get')).resolves.toEqual({ cmd: 'usage_get' });
    (core.invoke as ReturnType<typeof vi.fn>).mockRejectedValueOnce({ code: 'conflict', message: 'choque' });
    await expect(ipc.call('mission_board', {})).rejects.toMatchObject({ code: 'conflict', message: 'choque' });
    (core.invoke as ReturnType<typeof vi.fn>).mockRejectedValueOnce('no arranca');
    await expect(ipc.start(() => undefined)).rejects.toMatchObject({ message: 'no arranca' });
  });

  it('el stop no falla si sync_stop rechaza', async () => {
    const { core } = fakeCore();
    const ipc = createTauriIpc(async () => core);
    const stop = await ipc.start(() => undefined);
    (core.invoke as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('x'));
    expect(() => stop()).not.toThrow();
    await Promise.resolve();
  });

  it('insideTauri detecta __TAURI_INTERNALS__', () => {
    expect(insideTauri({ __TAURI_INTERNALS__: {} })).toBe(true);
    expect(insideTauri({})).toBe(false);
    expect(insideTauri()).toBe(false);
  });
});

describe('createIpc y parseMockOptions', () => {
  it('lee y valida las opciones de la URL', () => {
    expect(parseMockOptions('')).toMatchObject({ history: 120, stream: 'live', questionFirst: false, pageSize: MAX_PAGE_SIZE, latencyMs: 0, legacy: false });
    expect(parseMockOptions('?history=10000&page=10000&stream=frozen&q=1&latency=40&legacy=1&fx=native')).toEqual({
      history: 10000, pageSize: 10000, stream: 'frozen', questionFirst: true, latencyMs: 40, legacy: true, nativeFx: true, empty: false, swarm: 0, perm: null, relay: false,
    });
    expect(parseMockOptions('?perm=1').perm).toBe(true);
    expect(parseMockOptions('?perm=0').perm).toBe(false);
    expect(parseMockOptions('?perm=x').perm).toBeNull();
    expect(parseMockOptions('?swarm=12').swarm).toBe(12);
    expect(parseMockOptions('?swarm=61').swarm).toBe(0);
    expect(parseMockOptions('?swarm=x').swarm).toBe(0);
    expect(parseMockOptions('?relay=1').relay).toBe(true);
    expect(parseMockOptions('?relay=x').relay).toBe(false);
    expect(parseMockOptions('?history=-1&page=0&stream=x&latency=99999&history=')).toMatchObject({ history: 120, pageSize: 1, stream: 'live', latencyMs: 0 });
    expect(parseMockOptions('?history=1.5').history).toBe(120);
  });

  it('elige Tauri dentro de Tauri o con ?ipc=tauri, y el mock si no', async () => {
    expect((await createIpc('')).kind).toBe('mock');
    expect((await createIpc('?ipc=tauri')).kind).toBe('tauri');
    expect((await createIpc('', { __TAURI_INTERNALS__: {} })).kind).toBe('tauri');
    expect((await createIpc('?ipc=mock', { __TAURI_INTERNALS__: {} })).kind).toBe('mock');
  });
});

describe('MockIpc', () => {
  let ipc: MockIpc;
  let msgs: SyncMsg[];
  beforeEach(() => {
    vi.useFakeTimers();
    msgs = [];
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function boot(opts: ConstructorParameters<typeof MockIpc>[0] = { stream: 'off', history: 30 }) {
    ipc = new MockIpc(opts);
    const stop = await ipc.start((m) => msgs.push(m));
    return stop;
  }
  const snapshot = (params: Record<string, unknown>) => ipc.call('sessions_snapshot', { session: 's1', ...params }) as Promise<SnapshotDelta>;
  const send = (data: Record<string, unknown>, type = 'send', id = Math.random().toString()) =>
    ipc.call('session_command', { request_id: id, command: { type, data } as never });

  it('al arrancar anuncia conexión, sesiones y misiones', async () => {
    await boot();
    expect(msgs.map((m) => m.type)).toEqual(['status', 'status', 'sessions', 'missions']);
    const connected = msgs[1];
    expect(connected.type === 'status' && connected.data.features).toContain('snapshot_delta_v1');
    expect(connected.type === 'status' && connected.data.state).toBe('connected');
  });

  it('snapshot completo: última página, next_before y paneles', async () => {
    await boot({ stream: 'off', history: 500, pageSize: 200 });
    const full = await snapshot({});
    expect(full.delta).toBe(false);
    expect(full.history.entries).toHaveLength(200);
    expect(full.history.next_before).toBe(full.history.entries[0].sequence);
    expect(full.panels).toBeDefined();
    expect(full.history_instance).toMatch(/^mock-/);
    const same = await snapshot({ after_rev: full.history_rev, history_instance: full.history_instance, panels_rev: full.panels_rev });
    expect(same.delta).toBe(true);
    expect(same.history.entries).toEqual([]);
    expect(same.panels).toBeUndefined();
  });

  it('delta tras nuevos mensajes; otra ejecución, revisión futura o hueco grande piden reemplazo', async () => {
    await boot({ stream: 'off', history: 30, pageSize: 200 });
    const first = await snapshot({});
    await send({ session: 's1', text: 'hola', attachments: [] });
    const delta = await snapshot({ after_rev: first.history_rev, history_instance: first.history_instance });
    expect(delta.delta).toBe(true);
    expect(delta.history.entries.map((e) => e.item)).toEqual([{ User: 'hola' }]);
    expect((await snapshot({ after_rev: first.history_rev, history_instance: 'otra' })).delta).toBe(false);
    expect((await snapshot({ after_rev: 99_999 })).delta).toBe(false);
    expect((await snapshot({ after_rev: 0 })).delta).toBe(true);

    const small = new MockIpc({ stream: 'off', history: 300, pageSize: 50 });
    const big = (await small.call('sessions_snapshot', { session: 's1', after_rev: 0 })) as SnapshotDelta;
    expect(big.delta).toBe(false);
  });

  it('sessions_history pagina hacia atrás', async () => {
    await boot({ stream: 'off', history: 500, pageSize: 200 });
    const full = await snapshot({});
    const page = await ipc.call('sessions_history', { session: 's1', before: full.history.next_before as number });
    expect(page.entries).toHaveLength(200);
    expect(page.entries.at(-1)?.sequence).toBe((full.history.next_before as number) - 1);
    const last = await ipc.call('sessions_history', { session: 's1', before: page.next_before as number, limit: 1000 });
    expect(last.entries.length).toBeGreaterThan(0);
    const none = await ipc.call('sessions_history', { session: 's1', before: 1 });
    expect(none).toEqual({ entries: [], next_before: null });
    await expect(ipc.call('sessions_history', { session: 'nada', before: 1 })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('set_visible_session empuja un snapshot completo y los cambios posteriores como delta', async () => {
    await boot();
    msgs.length = 0;
    await ipc.call('set_visible_session', { session: 's1' });
    expect(msgs[0]).toMatchObject({ type: 'delta', data: { session: 's1', snapshot: { delta: false } } });
    await send({ session: 's1', text: 'x', attachments: [] });
    const push = msgs.find((m) => m.type === 'delta' && m.data.snapshot.delta);
    expect(push).toBeDefined();
    msgs.length = 0;
    await ipc.call('set_visible_session', { session: null });
    await send({ session: 's2', text: 'otra', attachments: [] });
    expect(msgs.filter((m) => m.type === 'delta')).toHaveLength(0);
  });

  it('enviar responde con streaming a 20 Hz y termina con la entrada del asistente', async () => {
    await boot();
    await ipc.call('set_visible_session', { session: 's1' });
    msgs.length = 0;
    await send({ session: 's1', text: 'cuéntame', attachments: [] });
    await vi.advanceTimersByTimeAsync(400 + STREAM_INTERVAL_MS * 3);
    const streams = msgs.flatMap((m) => (m.type === 'delta' ? [m.data.snapshot.streaming] : [])).filter(Boolean);
    expect(streams.length).toBeGreaterThanOrEqual(2);
    expect(streams.at(-1)?.length).toBeGreaterThan(streams[0].length);
    await vi.advanceTimersByTimeAsync(60_000);
    const last = await snapshot({});
    expect(last.streaming).toBe('');
    expect(last.history.entries.some((e) => 'Assistant' in e.item && e.item.Assistant.includes('supervisor'))).toBe(true);
    expect(msgs.some((m) => m.type === 'sessions')).toBe(true);
  });

  it('interrumpir conserva lo emitido como respuesta', async () => {
    await boot();
    await send({ session: 's1', text: 'x', attachments: [] });
    await vi.advanceTimersByTimeAsync(500);
    await send({ session: 's1' }, 'interrupt');
    const s = await snapshot({});
    expect(s.streaming).toBe('');
    expect(s.history.entries.at(-1)?.item).toHaveProperty('Assistant');
    await send({ session: 's1' }, 'interrupt');
  });

  it('en modo live repite la respuesta tras una pausa', async () => {
    await boot({ stream: 'live', history: 5 });
    await vi.advanceTimersByTimeAsync(40_000);
    const s = await snapshot({});
    expect(s.history.entries.filter((e) => 'Assistant' in e.item && e.item.Assistant.length > 500).length).toBeGreaterThanOrEqual(2);
  });

  it('frozen deja el streaming a medias; reset restaura y avisa', async () => {
    await boot({ stream: 'frozen', history: 5 });
    const s = await snapshot({});
    expect(s.streaming).toContain('```rust');
    expect(s.streaming).not.toContain('Los tres comparten');
    msgs.length = 0;
    ipc.reset();
    expect(msgs.map((m) => m.type)).toContain('resync');
  });

  it('resolver: éxito deja una nota; revisión distinta o id desconocido fallan', async () => {
    await boot();
    const before = await snapshot({});
    const [perm, question] = before.interactions;
    const reply = { type: 'allow', data: { updates: [] } };
    await expect(send({ session: 's1', interaction_id: perm.id, expected_revision: 99, reply }, 'resolve')).rejects.toMatchObject({ code: 'conflict' });
    await expect(send({ session: 's1', interaction_id: 'nada', expected_revision: 1, reply }, 'resolve')).rejects.toMatchObject({ code: 'not_found' });
    await send({ session: 's1', interaction_id: perm.id, expected_revision: perm.revision, reply }, 'resolve');
    await send({ session: 's1', interaction_id: question.id, expected_revision: question.revision, reply: { type: 'answers', data: { answers: {} } } }, 'resolve');
    const after = await snapshot({});
    expect(after.interactions).toEqual([]);
    const notes = after.history.entries.flatMap((e) => ('Note' in e.item ? [e.item.Note] : []));
    expect(notes).toContain('Permiso concedido.');
    expect(notes).toContain('Respuestas enviadas al agente.');
  });

  it('notas según la respuesta: recordado y denegado', async () => {
    await boot();
    const [perm, question] = (await snapshot({})).interactions;
    await send({ session: 's1', interaction_id: perm.id, expected_revision: perm.revision, reply: { type: 'allow', data: { updates: [{}] } } }, 'resolve');
    await send({ session: 's1', interaction_id: question.id, expected_revision: question.revision, reply: { type: 'deny', data: { reason: 'no' } } }, 'resolve');
    const notes = (await snapshot({})).history.entries.flatMap((e) => ('Note' in e.item ? [e.item.Note] : []));
    expect(notes).toContain('Permiso concedido y recordado para esta sesión.');
    expect(notes).toContain('Permiso denegado.');
  });

  it('crear, renombrar, finalizar y ajustar modelo y modo', async () => {
    await boot();
    await send({ agent: 'codex', cwd: '/w/nuevo-proyecto', config: null, resume: null }, 'create');
    const list = msgs.filter((m) => m.type === 'sessions').at(-1);
    expect(list?.type === 'sessions' && list.data.at(-1)).toMatchObject({ project: 'nuevo-proyecto', agent: 'codex' });
    await send({ session: 's2', label: 'nuevo nombre' }, 'rename');
    await send({ session: 's2' }, 'finish');
    const last = msgs.filter((m) => m.type === 'sessions').at(-1);
    expect(last?.type === 'sessions' && last.data.find((s) => s.id === 's2')).toMatchObject({ label: 'nuevo nombre', status: 'ended' });
    await ipc.call('set_visible_session', { session: 's1' });
    await send({ session: 's1', model: 'otro-modelo' }, 'set_model');
    await send({ session: 's1', mode: 'force' }, 'set_permission_mode');
    const s = await snapshot({});
    expect([s.model, s.permission_mode]).toEqual(['otro-modelo', 'force']);
    await send({ session: 's1' }, 'compact');
    await send({ session: 's1' }, 'restart');
    const notes = (await snapshot({})).history.entries.flatMap((e) => ('Note' in e.item ? [e.item.Note] : []));
    expect(notes).toEqual(expect.arrayContaining(['Contexto compactado.', 'Sesión reiniciada.']));
  });

  it('compactar con instrucciones: Claude las recibe, Codex las ignora con aviso y Cursor lo rechaza', async () => {
    await boot();
    const notesOf = async (session: string) => (await snapshot({ session })).history.entries.flatMap((e) => ('Note' in e.item ? [e.item.Note] : []));
    await send({ session: 's1', instructions: 'conserva\n los tests' }, 'compact');
    expect(await notesOf('s1')).toContain('Contexto compactado. Indicaciones: conserva los tests');
    await send({ session: 's2', instructions: 'céntrate en la API' }, 'compact');
    expect((await notesOf('s2')).some((n) => /Codex compacta sin instrucciones/.test(n))).toBe(true);
    await send({ session: 's4' }, 'compact');
    expect(await notesOf('s4')).toContain('Contexto compactado.');
    await expect(send({ session: 's3', instructions: 'x' }, 'compact')).rejects.toMatchObject({ code: 'unsupported' });
  });

  it('worktrees_cleanup: dry_run con un removible y uno no; apply exige el token y no retira lo sucio', async () => {
    await boot();
    expect(msgs.find((m) => m.type === 'status' && m.data.features.includes('worktrees_cleanup_v1'))).toBeDefined();
    const plan = await ipc.call('worktrees_cleanup', { session: 's1', mode: 'dry_run' });
    const removable = plan.items.filter((i) => i.removable);
    const blocked = plan.items.filter((i) => !i.removable && !i.main);
    expect([removable.length, blocked.length]).toEqual([1, 3]);
    expect(blocked.map((b) => b.label)).toEqual(['feat/pendiente', 'feat/ignorados', 'feat/vacia']);
    expect(blocked[0]).toMatchObject({ dirty: 1 });
    expect(blocked[0].reason).toMatch(/sin seguimiento/);
    const paths = [removable[0].path, blocked[0].path];
    await expect(ipc.call('worktrees_cleanup', { session: 's1', mode: 'apply', paths })).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(ipc.call('worktrees_cleanup', { session: 's1', mode: 'apply', paths, token: 'falso' })).rejects.toMatchObject({ code: 'conflict' });
    const done = await ipc.call('worktrees_cleanup', { session: 's1', mode: 'apply', paths, token: plan.token });
    expect(done.results).toEqual([
      { path: removable[0].path, ok: true, error: null, branch_deleted: true },
      { path: blocked[0].path, ok: false, error: blocked[0].reason, branch_deleted: false },
    ]);
    const after = await ipc.call('worktrees_cleanup', { session: 's1', mode: 'dry_run' });
    expect(after.items.some((i) => i.path === removable[0].path)).toBe(false);
    await expect(ipc.call('worktrees_cleanup', { session: 's1', mode: 'apply', paths, token: plan.token })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('un request_id repetido no vuelve a ejecutar el comando', async () => {
    await boot();
    await send({ session: 's1', text: 'una vez', attachments: [] }, 'send', 'mismo-id');
    await send({ session: 's1', text: 'una vez', attachments: [] }, 'send', 'mismo-id');
    const s = await snapshot({});
    expect(s.history.entries.filter((e) => 'User' in e.item && e.item.User === 'una vez')).toHaveLength(1);
  });

  it('biblioteca, uso, ajustes y misiones', async () => {
    await boot();
    expect((await ipc.call('docs_list', {})).length).toBeGreaterThan(0);
    expect((await ipc.call('plans_list', {})).length).toBeGreaterThan(0);
    expect(await ipc.call('docs_read', { path: 'docs/index.md' })).toContain('# DeskPilot');
    expect(await ipc.call('plans_read', { path: 'plans/transporte-y-supervisor.md' })).toContain('Plan');
    await expect(ipc.call('docs_read', { path: 'no/existe.md' })).rejects.toMatchObject({ code: 'not_found' });
    expect((await ipc.call('usage_get')).agents).toHaveLength(3);
    expect((await ipc.call('settings_get', {})).keys.quit).toBe('f10');
    expect((await ipc.call('mission_board', {})).missions.length).toBeGreaterThan(0);
    expect(ipc.calls.length).toBeGreaterThan(5);
  });

  it('sesión desconocida, latencia simulada y cierre del canal', async () => {
    const stop = await boot({ stream: 'off', history: 5, latencyMs: 30 });
    const p = ipc.call('sessions_snapshot', { session: 'nada' });
    const settled = expect(p).rejects.toMatchObject({ code: 'not_found' });
    await vi.advanceTimersByTimeAsync(31);
    await settled;
    stop();
    msgs.length = 0;
    ipc.reset();
    expect(msgs).toEqual([]);
  });

  it('un servicio antiguo anuncia sus funciones y siempre manda snapshots completos', async () => {
    await boot({ stream: 'off', history: 10, legacy: true });
    const status = msgs.find((m) => m.type === 'status' && m.data.state === 'connected');
    expect(status?.type === 'status' && status.data.features).toEqual(['shared_sessions_v1']);
    const first = await snapshot({});
    expect((await snapshot({ after_rev: first.history_rev, history_instance: first.history_instance })).delta).toBe(false);
  });

  it('simulateOutage con retención espera antes de recuperarse', async () => {
    await boot();
    msgs.length = 0;
    ipc.simulateOutage(500);
    expect(msgs.map((m) => m.type)).toEqual(['status']);
    await vi.advanceTimersByTimeAsync(501);
    const types = msgs.map((m) => m.type);
    expect(types.slice(0, 2)).toEqual(['status', 'status']);
    expect(types.length).toBeGreaterThan(2);
    expect(types.slice(2).every((type) => type === 'resync')).toBe(true);
  });

  it('anuncia drain_v1 salvo en modo antiguo', async () => {
    await boot();
    const modern = msgs.find((m) => m.type === 'status');
    expect(modern?.type === 'status' && modern.data.features).toContain('drain_v1');
    msgs.length = 0;
    await boot({ stream: 'off', history: 5, legacy: true });
    const legacy = msgs.find((m) => m.type === 'status');
    expect(legacy?.type === 'status' && legacy.data.features).not.toContain('drain_v1');
  });

  it('simulateRestart recorre drenaje, reinicio y aviso final, y rechaza crear mientras drena', async () => {
    await boot();
    msgs.length = 0;
    const done = ipc.simulateRestart({ busy: 1, stepMs: 100, downMs: 200, updatedMs: 300 });
    const phases = () => msgs.flatMap((m) => (m.type === 'service' ? [m.data.phase] : []));
    expect(msgs.map((m) => m.type === 'service' && m.data.busy)).toEqual([1]);
    await expect(send({ agent: 'claude', cwd: '/w/x', config: null, resume: null, options: null }, 'create')).rejects.toMatchObject({ code: 'conflict' });
    await expect(send({ session: 's1', text: 'en cola', attachments: [] })).resolves.toEqual({ ok: true });
    await vi.advanceTimersByTimeAsync(1_000);
    await done;
    expect(phases()).toEqual(['draining', 'draining', 'restarting', 'updated', 'normal']);
    expect(msgs.some((m) => m.type === 'resync')).toBe(true);
    await expect(send({ agent: 'claude', cwd: '/w/x', config: null, resume: null, options: null }, 'create')).resolves.toEqual({ ok: true });
  });

  it('simulateRestart se interrumpe con reset', async () => {
    await boot();
    msgs.length = 0;
    const done = ipc.simulateRestart({ busy: 2, stepMs: 100 });
    ipc.reset();
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(msgs.filter((m) => m.type === 'service')).toHaveLength(1);
  });

  it('simulateOutage deja reconectando, cambia la ejecución y pide resync', async () => {
    await boot();
    const before = (await snapshot({})).history_instance;
    msgs.length = 0;
    ipc.simulateOutage();
    expect(msgs.map((m) => m.type).slice(0, 3)).toEqual(['status', 'status', 'resync']);
    expect(msgs.every((m) => m.type !== 'resync' || m.data.session !== null)).toBe(true);
    expect((await snapshot({})).history_instance).not.toBe(before);
  });
});
