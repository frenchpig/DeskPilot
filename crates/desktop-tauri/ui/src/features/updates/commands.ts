import type { Command } from '../../lib/keys/registry.ts';
import { updates } from './update-store.svelte.ts';

/** Paleta: busca ahora una versión nueva (en dev, Linux y WSL responde que ya está al día). */
export function commands(): Command[] {
  return [{ id: 'app.check-update', title: 'Buscar actualizaciones', group: 'Aplicación', run: () => updates.check(true) }];
}
