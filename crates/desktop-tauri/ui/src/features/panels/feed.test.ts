import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { BoxState, Clock, DiskFeed, PanelFeed, SAMPLES_MAX, UsageSamples } from './feed.svelte.ts';
import { PANELS_FULL } from './fixtures.ts';

/** Cliente mínimo: solo `call` con el guion que se le dé. */
function client(call: (cmd: string, args: Record<string, unknown>) => unknown): IpcClient & { calls: { cmd: string; args: Record<string, unknown> }[] } {
  const calls: { cmd: string; args: Record<string, unknown> }[] = [];
  return {
    kind: 'mock', calls,
    start: async () => () => {},
    uploadBytes: async () => { throw new Error('sin subida'); },
    call: (async (cmd: string, args: Record<string, unknown>) => { calls.push({ cmd, args }); return call(cmd, args); }) as IpcClient['call'],
  };
}

describe('PanelFeed', () => {
  it('guarda los paneles completos de una sesión y drop la olvida', () => {
    const feed = new PanelFeed();
    feed.set('s1', PANELS_FULL, 123);
    expect(feed.entry('s1')?.data.contextWindow).toBe(200_000);
    expect(feed.entry('s1')?.at).toBe(123);
    expect(feed.entry(null)).toBeNull();
    expect(feed.entry('otra')).toBeNull();
    feed.drop('s1');
    feed.drop('nunca');
    expect(feed.entry('s1')).toBeNull();
  });
});

describe('DiskFeed', () => {
  it('carga una vez, comparte la lectura en curso y conserva el último dato ante un fallo', async () => {
    let fail = false;
    let release: () => void = () => {};
    const ipc = client(() => (fail ? Promise.reject(new IpcError('unavailable', 'roto')) : new Promise((r) => { release = () => r({ content: 'texto', items: [{ run_id: 'r1' }] }); })));
    const disk = new DiskFeed();
    const first = disk.load(ipc, 's1', 'flows');
    void disk.load(ipc, 's1', 'flows');
    expect(disk.entry('s1', 'flows')?.status).toBe('loading');
    expect(ipc.calls).toHaveLength(1);
    release();
    await first;
    expect(disk.entry('s1', 'flows')).toMatchObject({ status: 'ready', text: 'texto', items: [{ run_id: 'r1' }], error: null });
    fail = true;
    await disk.load(ipc, 's1', 'flows');
    expect(disk.entry('s1', 'flows')).toMatchObject({ status: 'error', text: 'texto', items: [{ run_id: 'r1' }], error: 'roto' });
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
