import type { Command } from '../../lib/keys/registry.ts';
import { settings } from '../../lib/stores/index.ts';
import { scrollPage } from '../chat/commands.ts';
import { openSwarmHistory, openWorktrees } from './api.ts';

/** Panel lateral y sus diálogos: historial del swarm (F12) y worktrees (Alt+W). */
export function commands(): Command[] {
  return [
    { id: 'side.toggle', title: 'Mostrar u ocultar el panel lateral', group: 'Vista', run: () => { settings.sideOpen = !settings.sideOpen; } },
    { id: 'side.up', title: 'Subir en el panel lateral', group: 'Vista', key: 'panel_up', run: () => scrollPage('.side', -1) },
    { id: 'side.down', title: 'Bajar en el panel lateral', group: 'Vista', key: 'panel_down', run: () => scrollPage('.side', 1) },
    { id: 'swarm.open', title: 'Historial del swarm', group: 'Equipo', key: 'swarm', run: openSwarmHistory },
    { id: 'worktrees.open', title: 'Worktrees del proyecto', group: 'Equipo', key: 'worktrees', run: openWorktrees },
  ];
}
