import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { BoxState, Clock, DiskFeed, PanelFeed, REFRESH_MS, SAMPLES_MAX, UsageSamples } from './feed.svelte.ts';
import { PANELS_FULL } from './fixtures.ts';

/** Cliente mínimo: solo `call` con el guion que se le dé. */
function client(call: (cmd: string, args: Record<string, unknown>) => unknown): IpcClient & { calls: { cmd: string; args: Record<string, unknown> }[] } {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  return {
    kind: 'mock', calls,
    start: async () => () => {},
    call: (async (cmd: string, args: Record<string, unknown>) => { calls.push({ cmd, args }); return call(cmd, args); }) as IpcClient['call'],
  };
}

describe('PanelFeed', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('pide el snapshot con el delta conocido, sin huella de paneles, y guarda los paneles', async () => {
    const ipc = client(() => ({ panels: PANELS_FULL }));
    const feed = new PanelFeed();
    feed.refresh(ipc, 's1', () => ({ after_rev: 7, history_instance: 'i1' }), vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    expect(ipc.calls).toEqual([{ cmd: 'sessions_snapshot', args: { session: 's1', after_rev: 7, history_instance: 'i1', panels_rev: null } }]);
    expect(feed.entry('s1')?.data.contextWindow).toBe(200_000);
    expect(feed.entry(null)).toBeNull();
    expect(feed.entry('otra')).toBeNull();
  });

  it('agrupa las lecturas seguidas y respeta el intervalo mínimo', async () => {
    const ipc = client(() => ({ panels: {} }));
    const feed = new PanelFeed();
    const params = () => ({});
    feed.refresh(ipc, 's1', params, vi.fn());
    feed.refresh(ipc, 's1', params, vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    expect(ipc.calls).toHaveLength(1);
    feed.refresh(ipc, 's1', params, vi.fn());
    await vi.advanceTimersByTimeAsync(REFRESH_MS - 10);
    expect(ipc.calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(ipc.calls).toHaveLength(2);
  });

  it('una respuesta vieja no pisa a una más nueva', async () => {
    const resolvers: ((v: unknown) => void)[] = [];
    const ipc = client(() => new Promise((r) => resolvers.push(r)));
    const feed = new PanelFeed();
    feed.refresh(ipc, 's1', () => ({}), vi.fn());
    await vi.advanceTimersByTimeAsync(1);
    feed.refresh(ipc, 's1', () => ({}), vi.fn());
    await vi.advanceTimersByTimeAsync(REFRESH_MS + 1);
    expect(resolvers).toHaveLength(2);
    resolvers[1]({ panels: { asked: 'nuevo' } });
    await vi.advanceTimersByTimeAsync(1);
    resolvers[0]({ panels: { asked: 'viejo' } });
    await vi.advanceTimersByTimeAsync(1);
    expect(feed.entry('s1')?.data.asked).toBe('nuevo');
  });

  it('avisa del error, ignora respuestas sin paneles y drop olvida la sesión', async () => {
    const onError = vi.fn();
    const ipc = client((_c, a) => { if (a.session === 'mala') throw new IpcError('unavailable', 'sin servicio'); return { panels: undefined }; });
    const feed = new PanelFeed();
    feed.refresh(ipc, 'mala', () => ({}), onError);
    feed.refresh(ipc, 'sin', () => ({}), onError);
    await vi.advanceTimersByTimeAsync(1);
    expect(onError).toHaveBeenCalledWith('sin servicio');
    expect(feed.entry('sin')).toBeNull();
    feed.set('s2', { asked: 'x' });
    feed.drop('s2');
    feed.drop('nunca');
    expect(feed.entry('s2')).toBeNull();
    feed.refresh(ipc, 'pendiente', () => ({}), onError);
    feed.drop('pendiente');
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(ipc.calls.filter((c) => c.args.session === 'pendiente')).toHaveLength(0);
  });
});

describe('DiskFeed', () => {
  it('carga una vez, comparte la lectura en curso y conserva el último dato ante un fallo', async () => {
    let fail = false;
    let release: () => void = () => {};
    const ipc = client(() => (fail ? Promise.reject(new IpcError('unavailable', 'roto')) : new Promise((r) => { release = () => r('texto'); })));
    const disk = new DiskFeed();
    const first = disk.load(ipc, 's1', 'flows');
    void disk.load(ipc, 's1', 'flows');
    expect(disk.entry('s1', 'flows')?.status).toBe('loading');
    expect(ipc.calls).toHaveLength(1);
    release();
    await first;
    expect(disk.entry('s1', 'flows')).toMatchObject({ status: 'ready', text: 'texto', error: null });
    fail = true;
    await disk.load(ipc, 's1', 'flows');
    expect(disk.entry('s1', 'flows')).toMatchObject({ status: 'error', text: 'texto', error: 'roto' });
    expect(disk.entry('s1', 'worktrees')).toBeNull();
    expect(disk.entry(null, 'flows')).toBeNull();
    disk.clear();
    expect(disk.entry('s1', 'flows')).toBeNull();
  });

  it('una respuesta que no es texto queda vacía', async () => {
    const disk = new DiskFeed();
    await disk.load(client(() => null), 's', 'worktrees');
    expect(disk.entry('s', 'worktrees')).toMatchObject({ status: 'ready', text: '' });
  });
});

describe('Clock', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('solo corre mientras alguien lo usa', () => {
    const clock = new Clock();
    const stopA = clock.watch();
    const stopB = clock.watch();
    const start = clock.now;
    vi.advanceTimersByTime(3000);
    expect(clock.now - start).toBeGreaterThanOrEqual(3000);
    stopA();
    expect(vi.getTimerCount()).toBe(1);
    stopB();
    expect(vi.getTimerCount()).toBe(0);
    stopB();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('UsageSamples y BoxState', () => {
  it('guarda una muestra por ventana y acota la serie', () => {
    const samples = new UsageSamples();
    const snap = (u: number) => ({ now: 1, agents: [{ id: 'claude', name: 'Claude', five_hour: { utilization: u, resets_at: 1 }, context: { used: 50, window: 100 } }, { id: 'codex', name: 'Codex', context: { used: 0, window: 0 } }] });
    for (let i = 0; i < SAMPLES_MAX + 5; i++) samples.record(snap(i / 100));
    expect(samples.series('claude:five')).toHaveLength(SAMPLES_MAX);
    expect(samples.series('claude:five').at(-1)).toBeCloseTo((SAMPLES_MAX + 4) / 100);
    expect(samples.series('claude:ctx')[0]).toBe(0.5);
    expect(samples.series('claude:week')).toEqual([]);
    expect(samples.series('codex:ctx')).toEqual([]);
  });

  it('BoxState: abierta por defecto y alterna', () => {
    const boxes = new BoxState();
    expect(boxes.isOpen('plan')).toBe(true);
    boxes.toggle('plan');
    expect(boxes.isOpen('plan')).toBe(false);
    expect(boxes.isOpen('diff')).toBe(true);
    boxes.toggle('plan');
    expect(boxes.isOpen('plan')).toBe(true);
  });
});
