import type { Command } from '../../lib/keys/registry.ts';
import { dialogs } from '../shell/dialogs.svelte.ts';

/** Paleta: abre el generador de prompts. */
export function commands(): Command[] {
  return [
    { id: 'promptgen.open', title: 'Generador de prompts', group: 'Herramientas', run: () => dialogs.open('promptgen') },
  ];
}
