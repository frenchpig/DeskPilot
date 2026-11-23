/** Autocompletado del compositor: `/comando` al principio del mensaje y `@archivo` en cualquier parte (port de `src/complete.rs`). */
import { filterIndices } from '../shell/fuzzy.ts';
import type { SlashCommand } from './extras.svelte.ts';

/** Sugerencias que se muestran a la vez. */
export const MAX_ITEMS = 8;

/**
 * Comandos `/` que resuelve la app sin pasar por el agente (`export.rs::LOCAL_COMMANDS`). `/permissions` es solo
 * del escritorio: el `/permissions` de Claude es interactivo y no funciona en modo `stream-json`.
 */
export const LOCAL_COMMANDS: readonly SlashCommand[] = [
  { name: 'export', description: '(local) guarda la conversación en Markdown' },
  { name: 'worktrees', description: '(local) worktrees del proyecto y sus cambios recientes' },
  { name: 'mision', description: '(local) equipos, planes y misiones coordinadas' },
  { name: 'equipo', description: '(local) activa un equipo de pestañas' },
  { name: 'team', description: '(local) activa un equipo de pestañas' },
  { name: 'permissions', description: '(local) reglas de permisos de los agentes' },
];

export type SuggestKind = 'command' | 'file';

export interface SuggestItem {
  /** Texto que reemplaza la palabra (incluye `/` o `@` y un espacio final). */
  insert: string;
  label: string;
  detail: string;
}

export interface Suggestions {
  kind: SuggestKind;
  /** Rango de la palabra en el texto (`start` incluido, `end` excluido: el cursor). */
  start: number;
  end: number;
  /** Palabra escrita, para no reabrir una lista descartada con Esc. */
  word: string;
  items: SuggestItem[];
}

/**
 * Palabra que termina en el cursor (desde el último espacio de la línea).
 *
 * @param text contenido del compositor.
 * @param cursor posición del cursor (índice en UTF-16, como `selectionStart`).
 * @returns rango y palabra; vacía si el cursor sigue a un espacio.
 */
export function wordBeforeCursor(text: string, cursor: number): { start: number; end: number; word: string; row: number } {
  const end = Math.max(0, Math.min(cursor, text.length));
  const before = text.slice(0, end);
  const lineStart = before.lastIndexOf('\n') + 1;
  const line = before.slice(lineStart);
  const space = Math.max(line.lastIndexOf(' '), line.lastIndexOf('\t'));
  const start = lineStart + space + 1;
  return { start, end, word: before.slice(start), row: before.split('\n').length - 1 };
}

/** Texto que se inserta para un archivo: `@ruta` o `@"ruta con espacios"`, más un espacio. */
export function mention(path: string): string {
  return path.includes(' ') ? `@"${path}" ` : `@${path} `;
}

/**
 * Sugerencias para la palabra que termina en el cursor.
 *
 * @param text contenido del compositor.
 * @param cursor posición del cursor.
 * @param commands comandos `/` de la sesión (la app añade los locales).
 * @param files índice de archivos del proyecto.
 * @returns la lista, o `null` si no hay nada que sugerir.
 */
export function suggest(text: string, cursor: number, commands: readonly SlashCommand[], files: readonly string[]): Suggestions | null {
  const { start, end, word, row } = wordBeforeCursor(text, cursor);
  if (word.startsWith('/') && row === 0 && start === 0) {
    const all = mergeCommands(commands);
    const hits = filterIndices(word.slice(1), all.map((c) => c.name)).slice(0, MAX_ITEMS);
    const items = hits.map((i) => ({ insert: `/${all[i].name} `, label: `/${all[i].name}`, detail: all[i].description }));
    return items.length > 0 ? { kind: 'command', start, end, word, items } : null;
  }
  if (!word.startsWith('@')) return null;
  const hits = filterIndices(word.slice(1), files).slice(0, MAX_ITEMS);
  const items = hits.map((i) => ({ insert: mention(files[i]), label: files[i], detail: '' }));
  return items.length > 0 ? { kind: 'file', start, end, word, items } : null;
}

/** Comandos del agente más los locales, sin repetir nombres (gana el del agente). */
export function mergeCommands(agent: readonly SlashCommand[]): SlashCommand[] {
  const names = new Set(agent.map((c) => c.name));
  return [...agent, ...LOCAL_COMMANDS.filter((c) => !names.has(c.name))];
}

/**
 * Sustituye la palabra por la sugerencia elegida.
 *
 * @returns el texto nuevo y la posición del cursor (al final de lo insertado).
 */
export function applySuggestion(text: string, s: Suggestions, item: SuggestItem): { text: string; cursor: number } {
  return { text: text.slice(0, s.start) + item.insert + text.slice(s.end), cursor: s.start + item.insert.length };
}

/**
 * Comando local al principio del mensaje (`/export ruta`).
 *
 * @param text mensaje.
 * @returns nombre y argumento, o `null` si no es un comando local.
 */
export function localCommand(text: string): { name: string; arg: string } | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;
  const rest = trimmed.slice(1);
  const at = rest.search(/\s/);
  const name = at < 0 ? rest : rest.slice(0, at);
  const arg = at < 0 ? '' : rest.slice(at).trim();
  return LOCAL_COMMANDS.some((c) => c.name === name) ? { name, arg } : null;
}

/**
 * `/compact` al principio del mensaje, con instrucciones opcionales para el resumen (`/compact conserva los tests`).
 * No es un comando local de la lista: solo se intercepta si el agente admite compactar (lo decide quien la llama).
 *
 * @param text mensaje.
 * @returns las instrucciones (vacías si no hay), o `null` si el mensaje no es `/compact`.
 */
export function compactCommand(text: string): { instructions: string } | null {
  const match = /^\/compact(?:\s+([\s\S]*))?$/.exec(text.trim());
  return match ? { instructions: (match[1] ?? '').trim() } : null;
}
