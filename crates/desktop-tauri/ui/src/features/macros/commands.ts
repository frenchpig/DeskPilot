import type { Command } from '../../lib/keys/registry.ts';
import { macros } from './store.svelte.ts';
import { macrosUi } from './ui.svelte.ts';

/**
 * Comandos de las macros para la paleta (Ctrl K): una entrada por macro del catálogo y la del gestor. La paleta
 * vuelve a pedir esta lista al abrirse, así una macro recién guardada aparece sin recargar.
 *
 * @returns los comandos, con ids `macro.run.<id>` y `macro.edit`.
 */
export function commands(): Command[] {
  return [
    ...macros.list.map((m): Command => ({ id: `macro.run.${m.id}`, title: `Macro: ${m.name}`, group: 'Macros', run: () => macrosUi.start(m.id) })),
    { id: 'macro.edit', title: 'Gestionar macros…', group: 'Macros', run: () => macrosUi.openEditor() },
  ];
}
