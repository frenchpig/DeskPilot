import type { Command } from '../../lib/keys/registry.ts';
import { palette } from '../../lib/stores/index.ts';
import { goToView } from '../../lib/stores/nav.ts';

/** Id de la vista de misiones en la navegación (`views.ts`). */
const MISSIONS_VIEW = 'missions';

/** Abre la vista de misiones; `page` decide qué pantalla muestra. El controlador se carga al abrirla (no pesa en el JS inicial). */
async function open(page: 'summary' | 'teams'): Promise<void> {
  const { missionsUi } = await import('./controller.svelte.ts');
  await goToView(MISSIONS_VIEW);
  await (page === 'teams' ? missionsUi.showTeams() : missionsUi.summary());
}

/**
 * Misiones y equipos. El historial del swarm y los worktrees (F12, Alt+W) los registra `features/panels`.
 * `team_send` (difundir el borrador a las pestañas de un equipo) no tiene equivalente en el escritorio: las
 * pestañas de equipo de la TUI se sustituyen por misiones, que se coordinan desde su vista.
 */
export function commands(): Command[] {
  return [
    { id: 'missions.open', title: 'Abrir las misiones', group: 'Equipo', key: 'missions', run: () => open('summary') },
    { id: 'team.menu', title: 'Menú de equipos', group: 'Equipo', key: 'team_menu', run: () => open('teams') },
    { id: 'team.send', title: 'Enviar al equipo', group: 'Equipo', key: 'team_send', run: () => palette.say('Enviar al equipo: en el escritorio se coordina desde una misión (Alt+M).') },
  ];
}
