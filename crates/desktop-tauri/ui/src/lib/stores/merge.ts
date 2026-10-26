import type { ChatEntry } from '../types.ts';

/** Tope de entradas que conserva una sesión en memoria. */
export const MAX_ENTRIES = 10_000;

/**
 * Inserta o reemplaza entradas por `sequence`, manteniendo el orden ascendente.
 * Camino rápido: si todas las nuevas son posteriores a la última, solo se añaden.
 *
 * @param existing entradas actuales, ordenadas por `sequence`.
 * @param incoming entradas nuevas o modificadas (cualquier orden).
 * @returns un array nuevo (nunca muta `existing`); el mismo array si no hay cambios.
 */
export function upsertEntries(existing: readonly ChatEntry[], incoming: readonly ChatEntry[]): ChatEntry[] {
  if (incoming.length === 0) return existing as ChatEntry[];
  const last = existing.at(-1)?.sequence ?? -1;
  const ordered = incoming.every((e, i) => e.sequence > last && (i === 0 || e.sequence > incoming[i - 1].sequence));
  if (ordered) return [...existing, ...incoming];
  const bySequence = new Map<number, ChatEntry>();
  for (const e of existing) bySequence.set(e.sequence, e);
  for (const e of incoming) bySequence.set(e.sequence, e);
  return [...bySequence.values()].sort((a, b) => a.sequence - b.sequence);
}

/**
 * Añade al principio una página de entradas anteriores sin duplicar las que ya existen.
 *
 * @param existing entradas actuales.
 * @param older página anterior (cualquier orden).
 * @returns entradas combinadas y cuántas se añadieron de verdad al principio.
 */
export function prependEntries(existing: readonly ChatEntry[], older: readonly ChatEntry[]): { entries: ChatEntry[]; added: number } {
  const first = existing[0]?.sequence ?? Number.POSITIVE_INFINITY;
  const fresh = [...older].filter((e) => e.sequence < first).sort((a, b) => a.sequence - b.sequence);
  const unique = fresh.filter((e, i) => i === 0 || e.sequence !== fresh[i - 1].sequence);
  return { entries: [...unique, ...existing], added: unique.length };
}

/**
 * Recorta las entradas más antiguas si se supera el tope.
 *
 * @param entries entradas ordenadas.
 * @param max tope (por defecto `MAX_ENTRIES`).
 * @returns las `max` más recientes y la `sequence` anterior a la que quedó fuera (para pedir más historia), o `null`.
 */
export function capEntries(entries: ChatEntry[], max = MAX_ENTRIES): { entries: ChatEntry[]; trimmedBefore: number | null } {
  if (entries.length <= max) return { entries, trimmedBefore: null };
  const kept = entries.slice(entries.length - max);
  return { entries: kept, trimmedBefore: kept[0].sequence };
}
