/** Ir a un mensaje concreto de una lista virtualizada (resultado de búsqueda), cargando historia anterior si hace falta. */
import { chat, rt } from '../../lib/stores/index.ts';
import { buildRows, rowOfSequence } from './steps.ts';

const MAX_PAGES = 60;
const MAX_TRIES = 14;

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Posición de una secuencia entre las entradas cargadas.
 *
 * @param entries entradas en orden.
 * @param sequence secuencia buscada.
 * @returns el índice, o -1 si no está cargada.
 */
export function indexOfSequence(entries: readonly { sequence: number }[], sequence: number): number {
  let lo = 0;
  let hi = entries.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (entries[mid].sequence === sequence) return mid;
    if (entries[mid].sequence < sequence) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Lleva la lista hasta la fila `index`. La virtualización solo monta unas pocas filas, así que se acerca por
 * proporción y se afina cuando la fila ya está montada.
 *
 * @param scroller contenedor con desplazamiento (`.vlist`).
 * @param index índice de la fila.
 * @param count filas totales.
 * @returns `true` si la fila quedó visible.
 */
export async function scrollToRow(scroller: HTMLElement, index: number, count: number): Promise<boolean> {
  for (let i = 0; i < MAX_TRIES; i++) {
    const row = scroller.querySelector<HTMLElement>(`[data-index="${index}"]`);
    // El ancla al fondo de la lista solo se suelta ante una acción del usuario: se avisa como tal.
    scroller.dispatchEvent(new WheelEvent('wheel'));
    if (row) {
      row.scrollIntoView({ block: 'center' });
      return true;
    }
    const room = Math.max(scroller.scrollHeight - scroller.clientHeight, 0);
    scroller.scrollTop = (index / Math.max(count - 1, 1)) * room;
    await nextFrame();
  }
  return false;
}

/**
 * Va al mensaje con esa secuencia: trae páginas de historia anterior hasta tenerlo y lo centra.
 *
 * @param session sesión.
 * @param sequence secuencia del mensaje.
 * @param scroller contenedor con desplazamiento.
 * @param rows cómo se reparten las secuencias en las filas de la lista (por defecto, una fila por entrada); con pasos
 * agrupados varias secuencias comparten fila.
 * @returns `true` si se llegó a la fila.
 */
export async function jumpToSequence(session: string, sequence: number, scroller: HTMLElement, rows: RowMap = entryRows(session)): Promise<boolean> {
  for (let page = 0; page < MAX_PAGES && rows.indexOf(sequence) < 0; page++) {
    if (chat.slice(session).nextBefore === null || (await rt().sync.loadOlder(session)) === 0) break;
  }
  const index = rows.indexOf(sequence);
  return index < 0 ? false : scrollToRow(scroller, index, rows.count());
}

/** Posición de una secuencia en las filas de la lista y cuántas filas hay. */
export interface RowMap {
  indexOf: (sequence: number) => number;
  count: () => number;
}

/** Las filas de la lista de la conversación (pasos agrupados), más la de la respuesta en curso. */
function entryRows(session: string): RowMap {
  return {
    indexOf: (sequence) => {
      const { entries } = chat.slice(session);
      return rowOfSequence(buildRows(entries), entries, sequence);
    },
    count: () => buildRows(chat.slice(session).entries).length + (chat.slice(session).streaming ? 1 : 0),
  };
}
