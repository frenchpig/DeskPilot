/** Captura y restauración de la posición de lectura de la conversación (ancla a un mensaje, no a píxeles). */
import { scrollToRow } from '../../features/chat/jump.ts';
import { buildRows, rowOfSequence } from '../../features/chat/steps.ts';
import { chat } from '../stores/index.ts';
import type { ScrollAnchor } from './state.ts';

/** Lista virtualizada de la conversación. */
export const CHAT_SCROLLER = '.chat .vlist';
/** Distancia al final (px) por debajo de la cual se considera que la lista sigue pegada al fondo. */
const NEAR_BOTTOM_PX = 48;
/** Cuadros que se esperan a que aparezca la lista tras cargar la sesión. */
const WAIT_FRAMES = 60;
/** Correcciones del desplazamiento tras montar filas (cada una espera un cuadro). */
const SETTLE_PASSES = 6;

const nextFrame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));

/**
 * Calcula el ancla de lectura actual.
 *
 * @param scroller contenedor con desplazamiento (`.vlist`).
 * @returns `bottom` si está al final; si no, el primer mensaje visible y cuánto sobresale por arriba;
 *   `null` si no hay ningún mensaje identificable a la vista.
 */
export function captureAnchor(scroller: HTMLElement): ScrollAnchor | null {
  if (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR_BOTTOM_PX) return { bottom: true, seq: null, offset: 0 };
  const top = scroller.getBoundingClientRect().top;
  for (const row of scroller.querySelectorAll<HTMLElement>('.vlist__row')) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom <= top + 1) continue;
    const seq = Number(row.querySelector<HTMLElement>('[data-seq]')?.dataset.seq);
    if (Number.isSafeInteger(seq)) return { bottom: false, seq, offset: Math.round(top - rect.top) };
  }
  return null;
}

/**
 * Espera a que la lista de la conversación esté en el documento (siempre tras al menos un cuadro, para que
 * la vista ya haya pintado la sesión que se acaba de mostrar).
 *
 * @param root nodo donde buscar.
 * @returns la lista, o `null` si no apareció a tiempo.
 */
export async function waitForScroller(root: ParentNode = document): Promise<HTMLElement | null> {
  for (let i = 0; i < WAIT_FRAMES; i++) {
    await nextFrame();
    const found = root.querySelector<HTMLElement>(CHAT_SCROLLER);
    if (found) return found;
  }
  return null;
}

/**
 * Devuelve la lista al mensaje anclado. Solo usa lo ya cargado: no pide historia anterior.
 *
 * @param scroller contenedor con desplazamiento.
 * @param anchor ancla guardada.
 * @param session sesión mostrada.
 * @returns `true` si se alcanzó el mensaje.
 */
export async function restoreAnchor(scroller: HTMLElement, anchor: ScrollAnchor, session: string): Promise<boolean> {
  if (anchor.bottom || anchor.seq === null) return false;
  const { entries, streaming } = chat.slice(session);
  const rows = buildRows(entries);
  const index = rowOfSequence(rows, entries, anchor.seq);
  if (index < 0 || !(await scrollToRow(scroller, index, rows.length + (streaming ? 1 : 0)))) return false;
  await settleOffset(scroller, index, anchor.offset);
  return true;
}

/**
 * Coloca la fila `index` con `offset` px por encima del borde superior. Al montar filas nuevas el virtualizador
 * las mide y el contenido se reacomoda, así que se corrige un par de veces hasta que deja de moverse.
 */
async function settleOffset(scroller: HTMLElement, index: number, offset: number): Promise<void> {
  for (let i = 0; i < SETTLE_PASSES; i++) {
    const row = scroller.querySelector<HTMLElement>(`[data-index="${index}"]`);
    if (!row) return;
    const delta = row.getBoundingClientRect().top - (scroller.getBoundingClientRect().top - offset);
    if (Math.abs(delta) <= 1) return;
    scroller.scrollTop += delta;
    await nextFrame();
  }
}
