import type { Command } from '../../lib/keys/registry.ts';
import { sessions, settings } from '../../lib/stores/index.ts';
import { dialogs } from './dialogs.svelte.ts';
import { allViews, navigate } from './registry.ts';

/** `Ir al chat`, `Ir a uso`...: el artículo cambia solo para el chat, como en el resto de la interfaz. */
function viewTitle(title: string): string {
  return title === 'Chat' ? 'Ir al chat' : `Ir a ${title.toLowerCase()}`;
}

/** Vistas, pestañas, proyectos y árbol. */
export function commands(): Command[] {
  const views: Command[] = allViews()
    .filter((v) => v.command !== false)
    .map((v) => ({ id: `view.${v.id}`, title: viewTitle(v.title), group: 'Vista', run: () => void navigate(v.id) }));
  return [
    ...views,
    { id: 'tab.new', title: 'Nueva sesión', group: 'Sesión', key: 'new_session', run: () => {
      const active = sessions.active ?? sessions.list[0];
      if (active) dialogs.open('launcher', { project: { path: active.cwd, name: active.project } });
      else dialogs.open('projects');
    } },
    { id: 'analysis.open', title: 'Buscar mejoras o auditar…', group: 'Sesión', run: () => {
      const active = sessions.active ?? sessions.list[0];
      dialogs.open('analysis', active ? { project: { path: active.cwd, name: active.project } } : {});
    } },
    { id: 'project.open', title: 'Elegir proyecto', group: 'Sesión', run: () => dialogs.open('projects') },
    { id: 'project.add', title: 'Añadir carpeta como proyecto', group: 'Sesión', run: () => { dialogs.open('projects'); dialogs.push('path'); } },
    { id: 'project.github', title: 'Clonar un repositorio de GitHub', group: 'Sesión', run: () => { dialogs.open('projects'); dialogs.push('github'); } },
    { id: 'tab.close', title: 'Cerrar pestaña', group: 'Sesión', key: 'close_tab', run: () => {
      if (!sessions.activeId) return false;
      dialogs.open('close', { session: sessions.activeId });
    } },
    { id: 'tab.rename', title: 'Renombrar la pestaña activa', group: 'Sesión', key: 'rename_session', run: () => {
      if (!sessions.activeId) return false;
      dialogs.open('rename', { session: sessions.activeId });
    } },
    { id: 'tab.next', title: 'Pestaña siguiente', group: 'Sesión', key: 'next_tab', run: () => sessions.cycleTab(1) },
    { id: 'tab.prev', title: 'Pestaña anterior', group: 'Sesión', key: 'prev_tab', run: () => sessions.cycleTab(-1) },
    { id: 'project.next', title: 'Proyecto siguiente', group: 'Sesión', key: 'next_project', run: () => sessions.cycleProject(1) },
    { id: 'project.prev', title: 'Proyecto anterior', group: 'Sesión', key: 'prev_project', run: () => sessions.cycleProject(-1) },
    { id: 'tree.toggle', title: 'Mostrar u ocultar el árbol de proyectos', group: 'Vista', key: 'toggle_tree', run: () => { settings.treeOpen = !settings.treeOpen; } },
  ];
}
