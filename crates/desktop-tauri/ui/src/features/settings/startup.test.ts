import { describe, expect, it, vi } from 'vitest';
import { FakeIpc } from '../../mocks/fake-ipc.ts';
import { DEFAULT_STUB_SEED, createServiceStub } from '../../mocks/service-stub.ts';
import { appliedCount, hasNews, otherNotes, parseStartup, pendingChanges, runStartupCheck, type StartupView } from './startup.ts';

const view = (over: Partial<StartupView> = {}): StartupView => ({ ready: true, dryRun: true, steps: [], notes: [], failed: null, summary: null, ...over });

describe('parseStartup', () => {
  it('tipa pasos, avisos y modo', () => {
    const parsed = parseStartup({
      ready: true, dry_run: true, notes: ['pendiente: sincronizar reglas', 'otro'], failed: null, summary: null,
      steps: [{ name: 'skills', state: 'ok', applied: 0 }, { name: 'hooks', state: 'issues', applied: 1, foreign: ['x'], errors: ['y'] }, { name: 'raro', state: 'nada' }, 5],
    });
    expect(parsed.steps.map((s) => [s.name, s.state, s.applied])).toEqual([['skills', 'ok', 0], ['hooks', 'issues', 1], ['raro', 'pending', 0]]);
    expect(parsed.steps[1]).toMatchObject({ foreign: ['x'], errors: ['y'] });
    expect(parsed.dryRun).toBe(true);
  });

  it('rechaza lo que no tiene la forma esperada y trata la ausencia de dry_run como solo planificar', () => {
    expect(() => parseStartup(null)).toThrow(/verificación/);
    expect(() => parseStartup({ ready: 'sí', steps: [] })).toThrow();
    expect(() => parseStartup({ ready: true })).toThrow();
    expect(parseStartup({ ready: false, steps: [] }).dryRun).toBe(true);
    expect(parseStartup({ ready: true, dry_run: false, steps: [], failed: 'sin HOME' }).failed).toBe('sin HOME');
  });
});

describe('lectura del avance', () => {
  it('separa los cambios pendientes de los demás avisos', () => {
    const v = view({ notes: ['pendiente: escribir ~/.claude/CLAUDE.md', 'nota suelta'] });
    expect(pendingChanges(v)).toEqual(['escribir ~/.claude/CLAUDE.md']);
    expect(otherNotes(v)).toEqual(['nota suelta']);
  });

  it('cuenta lo aplicado y detecta si hay novedades', () => {
    expect(appliedCount(view({ steps: [{ name: 'a', state: 'ok', applied: 2, foreign: [], errors: [] }, { name: 'b', state: 'ok', applied: 1, foreign: [], errors: [] }] }))).toBe(3);
    expect(hasNews(view())).toBe(false);
    expect(hasNews(view({ failed: 'x' }))).toBe(true);
    expect(hasNews(view({ notes: ['n'] }))).toBe(true);
    expect(hasNews(view({ steps: [{ name: 'a', state: 'issues', applied: 0, foreign: [], errors: [] }] }))).toBe(true);
  });
});

describe('runStartupCheck', () => {
  it('sondea hasta terminar y por defecto solo planifica sin aplicar nada', async () => {
    const service = createServiceStub(DEFAULT_STUB_SEED);
    const ipc = new FakeIpc(service.handlers);
    const seen: boolean[] = [];
    const final = await runStartupCheck(ipc, { apply: false, pollMs: 0, onProgress: (v) => seen.push(v.ready) });
    expect(final.ready).toBe(true);
    expect(final.dryRun).toBe(true);
    expect(seen.slice(0, -1).every((ready) => !ready)).toBe(true);
    expect(ipc.of('startup_check').every((a) => a.apply === false)).toBe(true);
    expect(service.state.startupApplies).toBe(0);
    expect(pendingChanges(final).length).toBeGreaterThan(0);
    expect(appliedCount(final)).toBe(0);
  });

  it('con apply:true aplica y lo informa', async () => {
    const service = createServiceStub(DEFAULT_STUB_SEED);
    const ipc = new FakeIpc(service.handlers);
    const final = await runStartupCheck(ipc, { apply: true, pollMs: 0 });
    expect(final.dryRun).toBe(false);
    expect(appliedCount(final)).toBeGreaterThan(0);
    expect(service.state.startupApplies).toBe(1);
  });

  it('se detiene al cancelar y devuelve el último avance', async () => {
    const service = createServiceStub(DEFAULT_STUB_SEED);
    const ipc = new FakeIpc(service.handlers);
    const controller = new AbortController();
    const final = await runStartupCheck(ipc, { apply: false, pollMs: 1, signal: controller.signal, onProgress: () => controller.abort() });
    expect(final.ready).toBe(false);
    expect(ipc.of('startup_check')).toHaveLength(1);
  });

  it('se rinde tras el máximo de sondeos', async () => {
    const forever = new FakeIpc({ startup_check: () => ({ ready: false, steps: [], dry_run: true }) });
    const final = await runStartupCheck(forever, { apply: false, pollMs: 0, maxPolls: 3 });
    expect(final.ready).toBe(false);
    expect(forever.of('startup_check')).toHaveLength(3);
  });

  it('propaga el rechazo del servicio (otra verificación con otro modo)', async () => {
    const service = createServiceStub(DEFAULT_STUB_SEED);
    const ipc = new FakeIpc(service.handlers);
    await ipc.call('startup_check', { apply: false });
    await expect(runStartupCheck(ipc, { apply: true, pollMs: 0 })).rejects.toMatchObject({ code: 'conflict' });
  });

  it('usa la cadencia por defecto si no se indica', async () => {
    vi.useFakeTimers();
    const ipc: FakeIpc = new FakeIpc({ startup_check: (): unknown => ({ ready: ipc.calls.length > 1, steps: [], dry_run: true }) });
    const promise = runStartupCheck(ipc, { apply: false });
    await vi.advanceTimersByTimeAsync(500);
    expect((await promise).ready).toBe(true);
    vi.useRealTimers();
  });
});
