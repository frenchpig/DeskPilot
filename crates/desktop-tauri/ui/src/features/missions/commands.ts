import type { Command } from '../../lib/keys/registry.ts';
import { soon } from '../../lib/stores/soon.ts';

/** Misiones, equipos, swarm y worktrees: sus pantallas llegan en la fase 8 y 6. */
export function commands(): Command[] {
  return [
    { id: 'missions.open', title: 'Abrir las misiones', group: 'Equipo', key: 'missions', run: soon('Misiones', '8') },
    { id: 'team.menu', title: 'Menú de equipos', group: 'Equipo', key: 'team_menu', run: soon('Equipos', '8') },
    { id: 'team.send', title: 'Enviar al equipo', group: 'Equipo', key: 'team_send', run: soon('Enviar al equipo', '8') },
    { id: 'swarm.open', title: 'Historial del swarm', group: 'Equipo', key: 'swarm', run: soon('Swarm', '6') },
    { id: 'worktrees.open', title: 'Worktrees del proyecto', group: 'Equipo', key: 'worktrees', run: soon('Worktrees', '6') },
  ];
}
