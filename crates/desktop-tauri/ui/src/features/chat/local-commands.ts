/** Comandos `/` que resuelve la app sin pasar por el agente (`/export`, `/worktrees`, `/mision`, `/equipo`, `/team`, `/permissions`). */
import { collectCommands } from '../../lib/keys/registry.ts';
import { runCommand } from '../../lib/stores/keyboard.ts';
import { palette } from '../../lib/stores/index.ts';
import { chatView } from './view.svelte.ts';

/** Comando de la app al que corresponde cada `/` local (los define otra feature). */
const DELEGATED: Record<string, string> = { worktrees: 'worktrees.open', mision: 'missions.open', equipo: 'team.menu', team: 'team.menu', permissions: 'config.permissions' };

/**
 * Ejecuta un comando local.
 *
 * @param name nombre sin la `/`.
 * @param arg argumento escrito tras el nombre (para `/export`, el nombre del archivo).
 */
export function runLocalCommand(name: string, arg: string): void {
  if (name === 'export') {
    chatView.exportName = arg;
    chatView.exportOpen = true;
    return;
  }
  const id = DELEGATED[name];
  const command = id ? collectCommands().find((c) => c.id === id) : undefined;
  if (command) void runCommand(command, id);
  else palette.say(`/${name}: no está disponible en esta versión.`);
}
