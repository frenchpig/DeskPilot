import type { Command } from '../../lib/keys/registry.ts';
import { goToView } from '../../lib/stores/nav.ts';
import type { View } from '../../lib/stores/settings.svelte.ts';
import { soon } from '../../lib/stores/soon.ts';
import { missionsUi } from './controller.svelte.ts';

/** Id de la vista de misiones en la navegación (`views.ts`). */
const MISSIONS_VIEW = 'missions' as View;

/** Abre la vista de misiones; `page` decide qué pantalla muestra. */
async function open(page: 'summary' | 'teams'): Promise<void> {
  await goToView(MISSIONS_VIEW);
  await (page === 'teams' ? missionsUi.showTeams() : missionsUi.summary());
}

/**
 * Misiones y equipos. `swarm.open` y `worktrees.open` siguen aquí como avisos hasta que la feature de
 * paneles (fase 6) registre los suyos; al hacerlo deben quitarse de este archivo para no duplicar ids.
 */
export function commands(): Command[] {
  return [
    { id: 'missions.open', title: 'Abrir las misiones', group: 'Equipo', key: 'missions', run: () => open('summary') },
    { id: 'team.menu', title: 'Menú de equipos', group: 'Equipo', key: 'team_menu', run: () => open('teams') },
    { id: 'team.send', title: 'Enviar al equipo', group: 'Equipo', key: 'team_send', run: soon('Enviar al equipo', '5') },
    { id: 'swarm.open', title: 'Historial del swarm', group: 'Equipo', key: 'swarm', run: soon('Swarm', '6') },
    { id: 'worktrees.open', title: 'Worktrees del proyecto', group: 'Equipo', key: 'worktrees', run: soon('Worktrees', '6') },
  ];
}
