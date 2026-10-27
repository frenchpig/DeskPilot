import { afterEach, describe, expect, it, vi } from 'vitest';
import { setRemoteMarkdown, renderMarkdown } from '../md/provider.ts';
import { LibraryStore } from '../stores/library.svelte.ts';
import { toIpcError } from './client.ts';
import { toPanels } from './panels.ts';

describe('toPanels', () => {
  it('rechaza lo que no es un objeto', () => {
    expect(toPanels(undefined)).toBeNull();
    expect(toPanels(null)).toBeNull();
    expect(toPanels([])).toBeNull();
    expect(toPanels('x')).toBeNull();
  });

  it('convierte los paneles del servicio: plan en Debug, contexto en tokens', () => {
    const p = toPanels({
      plan: [{ title: 'Uno', status: 'Done' }, { title: 'Dos', status: 'InProgress' }, { title: 'Tres', status: 'Pending' }, 'raro'],
      context_tokens: 1200, context_window: 200000,
    });
    expect(p?.plan.steps.map((s) => s.status)).toEqual(['done', 'active', 'pending']);
    expect(p?.plan.title).toBe('Plan de la sesión');
    expect(p?.usage).toEqual({ context: { used: 1200, window: 200000 } });
    expect(p?.diff).toEqual({ files: [] });
  });

  it('sin plan, sin contexto o con valores no numéricos', () => {
    const p = toPanels({ context_tokens: 'x' });
    expect(p?.plan).toEqual({ title: 'Sin plan', steps: [] });
    expect(p?.usage.context).toEqual({ used: 0, window: 0 });
  });

  it('acepta la forma de vista tal cual (servidor simulado)', () => {
    const view = { plan: { title: 't', steps: [{ text: 'a', status: 'done' }] }, diff: { files: [{ path: 'a', add: 1, del: 0, lines: [] }] }, usage: { context: { used: 1, window: 2 } } };
    expect(toPanels(view as never)).toEqual(view);
  });
});

describe('toIpcError con CallError', () => {
  it('usa kind y, en protocol, el code del servicio', () => {
    expect(toIpcError({ kind: 'protocol', code: 'conflict', message: 'choque', retry_after_ms: null })).toMatchObject({ code: 'conflict', message: 'choque' });
    expect(toIpcError({ kind: 'unavailable', message: 'caído', retry_after_ms: 250 })).toMatchObject({ code: 'unavailable', message: 'caído' });
    expect(toIpcError({ kind: 'incompatible_version' })).toMatchObject({ code: 'incompatible_version', message: expect.stringContaining('incompatible') });
    expect(toIpcError({ kind: 'remote' })).toMatchObject({ code: 'remote', message: 'error desconocido' });
    expect(toIpcError({})).toMatchObject({ code: 'unavailable' });
  });
});

describe('Markdown del núcleo', () => {
  afterEach(() => setRemoteMarkdown(null));

  it('sin núcleo devuelve null; con núcleo cachea y comparte las peticiones en curso', async () => {
    expect(await renderMarkdown('# a')).toBeNull();
    const fetcher = vi.fn(async (t: string) => [{ t: 'p' as const, c: [{ t: 'text' as const, v: t }] }]);
    setRemoteMarkdown(fetcher);
    const [a, b] = await Promise.all([renderMarkdown('x'), renderMarkdown('x')]);
    expect(a).toBe(b);
    await renderMarkdown('x');
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('un fallo del núcleo cae al parser local (null) y la caché expulsa las más antiguas', async () => {
    setRemoteMarkdown(async () => { throw new Error('caído'); });
    expect(await renderMarkdown('x')).toBeNull();
    const fetcher = vi.fn(async () => []);
    setRemoteMarkdown(fetcher);
    for (let i = 0; i < 305; i++) await renderMarkdown(`t${i}`);
    await renderMarkdown('t0');
    expect(fetcher).toHaveBeenCalledTimes(306);
  });
});

describe('LibraryStore con ámbito de proyecto', () => {
  it('setScope descarta lo cargado al cambiar de proyecto y pasa cwd a las llamadas', async () => {
    const call = vi.fn(async (cmd: string) => (cmd.endsWith('_list') ? [{ path: 'a.md', title: 'A', modified: 0 }] : '# x'));
    const ipc = { kind: 'mock', start: vi.fn(), call } as never;
    const lib = new LibraryStore();
    lib.setScope('/w/a');
    await lib.loadDocs(ipc);
    await lib.open(ipc, 'docs', 'a.md');
    expect(call).toHaveBeenCalledWith('docs_list', { cwd: '/w/a' });
    expect(call).toHaveBeenCalledWith('docs_read', { path: 'a.md', cwd: '/w/a' });
    lib.setScope('/w/a');
    expect(lib.docs.status).toBe('ready');
    lib.setScope('/w/b');
    expect(lib.docs.status).toBe('idle');
    expect(lib.openPath).toBeNull();
    await lib.loadPlans(ipc);
    expect(call).toHaveBeenCalledWith('plans_list', { cwd: '/w/b' });
    lib.setScope(undefined);
    expect(lib.plans.status).toBe('idle');
  });
});
