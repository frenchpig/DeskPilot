import { installKeymap } from '../keys/dispatch.ts';
import type { CmdName } from '../keys/config.ts';
import { collectCommands, type Command } from '../keys/registry.ts';
import { palette, sessions, settings } from './index.ts';

/**
 * Ejecuta un comando y deja constancia de cuál fue (`palette.lastCommand` y `data-last-cmd` en `<html>`).
 *
 * @param command comando de una feature.
 * @param label nombre que se registra (el del atajo, o el id si vino de la paleta).
 * @returns `false` si el comando indicó que no aplicaba.
 */
export function runCommand(command: Command, label: string = command.id): boolean | void {
  palette.lastCommand = label;
  if (typeof document !== 'undefined') document.documentElement.dataset.lastCmd = label;
  return command.run() === false ? false : undefined;
}

/**
 * Instala el teclado global: atajos configurables, Alt+1..9 y cancelación de los atajos del navegador.
 * Con la paleta abierta solo se cancelan los reservados (la paleta gestiona sus propias teclas).
 *
 * @param target normalmente `window`.
 * @param commands comandos de todas las features (por defecto, los descubiertos por glob).
 * @returns función que desinstala el teclado.
 */
export function startKeyboard(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  commands: Command[] = collectCommands(),
): () => void {
  const byKey = new Map<CmdName, Command>(commands.flatMap((c) => (c.key ? [[c.key, c] as const] : [])));
  return installKeymap(target, {
    keymap: () => settings.keymap,
    suspended: () => palette.open,
    onCommand: (cmd) => {
      const command = byKey.get(cmd);
      return command ? runCommand(command, cmd) : false;
    },
    onGoto: (index) => {
      palette.lastCommand = `goto_tab_${index + 1}`;
      if (typeof document !== 'undefined') document.documentElement.dataset.lastCmd = palette.lastCommand;
      sessions.goto(index);
    },
  });
}
