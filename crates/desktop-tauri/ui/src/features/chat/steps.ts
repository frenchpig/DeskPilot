/**
 * Agrupa los tramos consecutivos de herramientas del chat en un bloque de «Pasos», para que el texto del agente sea lo único
 * de primer nivel. Función pura sobre las entradas: la lista virtual pinta una fila por grupo.
 */
import type { ChatEntry } from '../../lib/types.ts';

/** Una fila de la conversación: una entrada suelta o un grupo de pasos (índices en `entries`, en orden). */
export type ChatRowModel = { kind: 'entry'; index: number } | { kind: 'steps'; key: string; indices: number[] };

/** Herramientas mínimas para que un tramo se agrupe (con una sola, la fila de herramienta ya basta). */
export const MIN_STEPS = 2;

const isTool = (entry: ChatEntry): boolean => 'Tool' in entry.item;
const isStep = (entry: ChatEntry): boolean => isTool(entry) || 'Thinking' in entry.item;

/**
 * Filas de la conversación con los pasos agrupados.
 *
 * Un tramo es una sucesión de herramientas y razonamientos; solo se agrupa si trae `MIN_STEPS` herramientas o más, y los
 * razonamientos de sus extremos quedan fuera (siguen siendo de primer nivel). La clave del grupo es la secuencia de su
 * primer paso, que no cambia al crecer el tramo.
 *
 * @param entries entradas del chat, por secuencia.
 * @returns las filas, en orden.
 */
export function buildRows(entries: readonly ChatEntry[]): ChatRowModel[] {
  const rows: ChatRowModel[] = [];
  let i = 0;
  while (i < entries.length) {
    if (!isStep(entries[i])) {
      rows.push({ kind: 'entry', index: i++ });
      continue;
    }
    let end = i;
    while (end < entries.length && isStep(entries[end])) end++;
    pushRun(rows, entries, i, end);
    i = end;
  }
  return rows;
}

/** Añade el tramo `[from, to)`: agrupado si procede; si no, entradas sueltas. */
function pushRun(rows: ChatRowModel[], entries: readonly ChatEntry[], from: number, to: number): void {
  let first = from;
  let last = to - 1;
  while (first <= last && !isTool(entries[first])) first++;
  while (last >= first && !isTool(entries[last])) last--;
  const tools = entries.slice(first, last + 1).filter(isTool).length;
  const loose = (a: number, b: number): void => {
    for (let k = a; k < b; k++) rows.push({ kind: 'entry', index: k });
  };
  if (tools < MIN_STEPS) {
    loose(from, to);
    return;
  }
  loose(from, first);
  rows.push({ kind: 'steps', key: `steps-${entries[first].sequence}`, indices: Array.from({ length: last - first + 1 }, (_, k) => first + k) });
  loose(last + 1, to);
}

/**
 * Posición de la fila que contiene una secuencia (entrada suelta o paso de un grupo).
 *
 * @param rows filas de la conversación.
 * @param entries entradas de las que salen.
 * @param sequence secuencia buscada.
 * @returns el índice de la fila, o -1 si no está cargada.
 */
export function rowOfSequence(rows: readonly ChatRowModel[], entries: readonly ChatEntry[], sequence: number): number {
  return rows.findIndex((row) => (row.kind === 'entry' ? [row.index] : row.indices).some((k) => entries[k].sequence === sequence));
}

/** Resumen de un grupo: cuántas herramientas, cuántas fallaron y cuántas siguen en curso. */
export interface StepsSummary { tools: number; failed: number; running: number }

/**
 * @param entries pasos del grupo.
 */
export function summarizeSteps(entries: readonly ChatEntry[]): StepsSummary {
  const out: StepsSummary = { tools: 0, failed: 0, running: 0 };
  for (const { item } of entries) {
    if (!('Tool' in item)) continue;
    out.tools++;
    if (item.Tool.status === 'Failed') out.failed++;
    else if (item.Tool.status === 'Running') out.running++;
  }
  return out;
}

/**
 * Pasos que se ven con el grupo plegado: los que están en curso, los fallidos y el último.
 *
 * @param entries pasos del grupo.
 * @returns índices dentro de `entries`, en orden.
 */
export function highlightedSteps(entries: readonly ChatEntry[]): number[] {
  const last = entries.map((e) => 'Tool' in e.item).lastIndexOf(true);
  return entries.flatMap((e, k) => ('Tool' in e.item && (e.item.Tool.status !== 'Done' || k === last) ? [k] : []));
}
