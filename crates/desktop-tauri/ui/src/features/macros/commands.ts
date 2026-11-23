import type { Command } from '../../lib/keys/registry.ts';

/**
 * Carga la interfaz de las macros (host, ejecutor y diálogos) al ejecutar una: no hace falta para listar los comandos.
 *
 * @returns el módulo `ui.svelte.ts`.
 */
const loadUi = () => import('./ui.svelte.ts');

/**
 * Comandos de las macros para la paleta (Ctrl K): una entrada por macro del catálogo y la del gestor. La paleta
 * vuelve a pedir esta lista al abrirse, así una macro recién guardada aparece sin recargar. Se declaran como
 * diferidos: el catálogo solo se descarga al abrir la paleta y el resto al ejecutar una macro.
 *
 * @returns los comandos, con ids `macro.run.<id>` y `macro.edit`.
 */
export async function lazyCommands(): Promise<Command[]> {
  const { macros } = await import('./store.svelte.ts');
  return [
    ...macros.list.map((m): Command => ({ id: `macro.run.${m.id}`, title: `Macro: ${m.name}`, group: 'Macros', run: async () => (await loadUi()).macrosUi.start(m.id) })),
    { id: 'macro.edit', title: 'Gestionar macros…', group: 'Macros', run: async () => (await loadUi()).macrosUi.openEditor() },
  ];
}
