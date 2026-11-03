import { tick } from 'svelte';

/**
 * Lleva el foco a un elemento que acaba de aparecer, cuando Svelte ya lo pintó.
 *
 * @param id `id` del elemento. Si no existe (p. ej. el panel se cerró) no hace nada.
 */
export async function focusById(id: string): Promise<void> {
  await tick();
  document.getElementById(id)?.focus();
}
