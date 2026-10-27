// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { settings } from '../../lib/stores/index.ts';
import { commands } from './commands.ts';
import { dialogs } from './feed.svelte.ts';
import { views } from './views.ts';

const byId = (id: string) => commands().find((c) => c.id === id);

describe('commands de paneles', () => {
  beforeEach(() => {
    dialogs.swarm = false;
    dialogs.worktrees = false;
    settings.sideOpen = false;
    settings.view = 'usage';
  });

  it('declara los atajos del panel y de sus diálogos, sin repetir ids ni teclas', () => {
    const list = commands();
    expect(list.map((c) => [c.id, c.key])).toEqual([
      ['side.toggle', undefined], ['side.up', 'panel_up'], ['side.down', 'panel_down'], ['swarm.open', 'swarm'], ['worktrees.open', 'worktrees'],
    ]);
    expect(new Set(list.map((c) => c.id)).size).toBe(list.length);
  });

  it('F12 abre el historial del swarm mostrando el panel y el chat', () => {
    void byId('swarm.open')?.run();
    expect([dialogs.swarm, settings.sideOpen, settings.view as string]).toEqual([true, true, 'chat']);
  });

  it('Alt+W abre los worktrees', () => {
    void byId('worktrees.open')?.run();
    expect([dialogs.worktrees, settings.sideOpen, settings.view as string]).toEqual([true, true, 'chat']);
  });

  it('el panel alterna su visibilidad', () => {
    void byId('side.toggle')?.run();
    expect(settings.sideOpen).toBe(true);
    void byId('side.toggle')?.run();
    expect(settings.sideOpen).toBe(false);
  });

  it('views exporta la vista de uso con la forma de ViewEntry', () => {
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ id: 'usage', label: 'Uso', key: '' });
  });
});
