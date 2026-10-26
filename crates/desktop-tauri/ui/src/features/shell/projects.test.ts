import { beforeEach, describe, expect, it } from 'vitest';
import { MockIpc } from '../../lib/ipc/mock.ts';
import { composeIpc } from './boot.ts';
import { parseCatalog, ProjectsStore } from './projects.svelte.ts';

async function fresh(): Promise<{ ipc: MockIpc; store: ProjectsStore }> {
  const ipc = new MockIpc({ stream: 'off', history: 5 });
  await composeIpc(ipc, [], { '/src/features/shell/mock.ts': () => import('./mock.ts') });
  const store = new ProjectsStore();
  await store.load(ipc);
  return { ipc, store };
}

describe('catálogo de proyectos', () => {
  let ctx: { ipc: MockIpc; store: ProjectsStore };
  beforeEach(async () => { ctx = await fresh(); });

  it('lee el catálogo y ordena por uso reciente', () => {
    const { store } = ctx;
    expect(store.loaded).toBe(true);
    expect(store.revision).toMatch(/^rev-/);
    expect(store.sorted.map((p) => p.name)[0]).toBe('agent-team-claude');
    expect(store.matches('pueblos').map((p) => p.name)).toEqual(['primeros-pueblos']);
    expect(store.matches('').length).toBe(store.items.length);
  });

  it('añade una carpeta válida y devuelve el proyecto nuevo', async () => {
    const { ipc, store } = ctx;
    const added = await store.add(ipc, '~/vacio/nuevo-proyecto');
    expect(added).toMatchObject({ name: 'nuevo-proyecto', path: '/home/wiwo/vacio/nuevo-proyecto' });
    expect(store.items.some((p) => p.path === added?.path)).toBe(true);
  });

  it('rechaza carpetas inexistentes, duplicadas o con «..» dejando el motivo', async () => {
    const { ipc, store } = ctx;
    expect(await store.add(ipc, '/home/wiwo/no-existe')).toBeNull();
    expect(store.error).toMatch(/no existe/);
    expect(await store.add(ipc, '/home/wiwo/vacio/portal-wiwo')).toBeNull();
    expect(store.error).toMatch(/ya está registrada/);
    expect(await store.add(ipc, '~/vacio/../x')).toBeNull();
    expect(store.error).toMatch(/\.\./);
    expect(await store.add(ipc, 'relativa')).toBeNull();
    expect(store.error).toMatch(/absoluta/);
  });

  it('renombra y quita sin tocar sesiones', async () => {
    const { ipc, store } = ctx;
    const path = store.items[0].path;
    expect(await store.rename(ipc, path, '  Nombre nuevo ')).toBe(true);
    expect(store.items.find((p) => p.path === path)?.name).toBe('Nombre nuevo');
    expect(await store.rename(ipc, path, '   ')).toBe(false);
    expect(store.error).toMatch(/vacío/);
    expect(await store.remove(ipc, path)).toBe(true);
    expect(store.items.some((p) => p.path === path)).toBe(false);
    expect(await store.remove(ipc, path)).toBe(false);
  });

  it('con una revisión obsoleta recarga el catálogo y conserva el aviso', async () => {
    const { ipc, store } = ctx;
    const other = new ProjectsStore();
    await other.load(ipc);
    await other.add(ipc, '~/proyectos/demo');
    const before = store.items.length;
    expect(await store.add(ipc, '~/proyectos/taller')).toBeNull();
    expect(store.error).toMatch(/el catálogo cambió/);
    expect(store.items.length).toBe(before + 1);
    expect(await store.add(ipc, '~/proyectos/taller')).not.toBeNull();
  });

  it('parseCatalog valida la forma y descarta filas inválidas', () => {
    expect(parseCatalog({ revision: 'r', projects: [{ name: 'a', path: '/a', last_used: '5' }, { path: 1 }, null] }).projects).toEqual([{ name: 'a', path: '/a', last_used: 5 }]);
    expect(() => parseCatalog({ projects: [] })).toThrow(/inválido/);
    expect(() => parseCatalog(null)).toThrow(/inválido/);
  });
});
