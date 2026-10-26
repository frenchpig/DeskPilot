import type { Command } from '../../lib/keys/registry.ts';
import { goToView } from '../../lib/stores/nav.ts';
import { palette, rt, sessions, settings } from '../../lib/stores/index.ts';
import type { View } from '../../lib/stores/settings.svelte.ts';

const VIEW_TITLES: Record<Exclude<View, 'docs'>, string> = { chat: 'Ir al chat', usage: 'Ir a uso', appearance: 'Ir a apariencia' };

/** Vistas, pestañas, proyectos y árbol. */
export function commands(): Command[] {
  const views: Command[] = (Object.keys(VIEW_TITLES) as (keyof typeof VIEW_TITLES)[]).map((v) => ({
    id: `view.${v}`, title: VIEW_TITLES[v], group: 'Vista', run: () => void goToView(v),
  }));
  return [
    ...views,
    { id: 'tab.new', title: 'Nueva sesión', group: 'Sesión', key: 'new_session', run: () => {
      const cwd = sessions.active?.cwd ?? sessions.list[0]?.cwd;
      if (!cwd) return false;
      void rt().actions.createSession('claude', cwd).then((ok) => {
        if (ok) palette.say('Sesión creada.');
      });
    } },
    { id: 'tab.close', title: 'Cerrar pestaña', group: 'Sesión', key: 'close_tab', run: () => {
      if (!sessions.activeId) return false;
      sessions.close(sessions.activeId);
    } },
    { id: 'tab.next', title: 'Pestaña siguiente', group: 'Sesión', key: 'next_tab', run: () => sessions.cycleTab(1) },
    { id: 'tab.prev', title: 'Pestaña anterior', group: 'Sesión', key: 'prev_tab', run: () => sessions.cycleTab(-1) },
    { id: 'project.next', title: 'Proyecto siguiente', group: 'Sesión', key: 'next_project', run: () => sessions.cycleProject(1) },
    { id: 'project.prev', title: 'Proyecto anterior', group: 'Sesión', key: 'prev_project', run: () => sessions.cycleProject(-1) },
    { id: 'tree.toggle', title: 'Mostrar u ocultar el árbol de proyectos', group: 'Vista', key: 'toggle_tree', run: () => { settings.treeOpen = !settings.treeOpen; } },
  ];
}
