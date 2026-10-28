/**
 * Texto del orquestador en el turno vigente: el stream, o el último mensaje Assistant
 * posterior al último User. `said` del panel se borra al empezar el turno; esto no.
 */
import type { ChatEntry } from '../../lib/types.ts';

/**
 * Respuesta del orquestador que sigue a la vista durante el turno.
 *
 * @param entries historial cargado.
 * @param streaming texto que aún llega.
 * @returns Markdown del turno, o `''` si todavía no habló.
 */
export function turnAssistant(entries: readonly ChatEntry[], streaming: string): string {
  if (streaming !== '') return streaming;
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i].item;
    if ('User' in item) break;
    if ('Assistant' in item && item.Assistant.trim() !== '') return item.Assistant;
  }
  return '';
}

/**
 * Último Assistant ya persistido, ignorando el stream y sin cortar en el User más reciente.
 * El panel derecho ancla esta respuesta mientras llega la siguiente.
 *
 * @param entries historial cargado.
 * @returns Markdown del último Assistant, o `''`.
 */
export function lastCommittedAssistant(entries: readonly ChatEntry[]): string {
  for (let i = entries.length - 1; i >= 0; i--) {
    const item = entries[i].item;
    if ('Assistant' in item && item.Assistant.trim() !== '') return item.Assistant;
  }
  return '';
}
