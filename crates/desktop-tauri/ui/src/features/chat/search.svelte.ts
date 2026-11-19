/** Búsqueda en la conversación (Ctrl+F): coincidencias del servicio, navegación y resaltado. */
import { toIpcError, type IpcClient } from '../../lib/ipc/client.ts';
import { itemKind, type ChatEntry, type ChatItem } from '../../lib/types.ts';

/** Coincidencias máximas (las que devuelve el servicio). */
export const MAX_MATCHES = 200;
/** Nombre del resaltado en la API `CSS.highlights`. */
export const HIGHLIGHT_NAME = 'chat-search';

/**
 * Texto buscable de un elemento del chat.
 *
 * @param item elemento.
 */
export function entryText(item: ChatItem): string {
  switch (itemKind(item)) {
    case 'User': return (item as { User: string }).User;
    case 'Assistant': return (item as { Assistant: string }).Assistant;
    case 'Thinking': return (item as { Thinking: string }).Thinking;
    case 'Note': return (item as { Note: string }).Note;
    case 'Error': return (item as { Error: string }).Error;
    default: {
      const t = (item as { Tool: { name: string; label: string; detail: string } }).Tool;
      return `${t.name} ${t.label} ${t.detail}`;
    }
  }
}

/**
 * Búsqueda local (sin mayúsculas) sobre las entradas cargadas; sirve cuando el servicio no responde.
 *
 * @param entries entradas en orden.
 * @param query texto buscado.
 * @returns hasta `MAX_MATCHES` coincidencias, las más recientes.
 */
export function localSearch(entries: readonly ChatEntry[], query: string): ChatEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return entries.filter((e) => entryText(e.item).toLowerCase().includes(q)).slice(-MAX_MATCHES);
}

/**
 * Posiciones (inicio, fin) de cada aparición de `query` en `text`, sin distinguir mayúsculas.
 *
 * @param text texto donde buscar.
 * @param query texto buscado.
 */
export function occurrences(text: string, query: string): [number, number][] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const hay = text.toLowerCase();
  const out: [number, number][] = [];
  for (let at = hay.indexOf(q); at >= 0; at = hay.indexOf(q, at + q.length)) out.push([at, at + q.length]);
  return out;
}

/** Estado de la búsqueda de la sesión visible. */
export class SearchStore {
  open = $state(false);
  query = $state('');
  loading = $state(false);
  error = $state<string | null>(null);
  /** Secuencias de las coincidencias, de más antigua a más reciente. */
  matches = $state.raw<number[]>([]);
  /** Índice de la coincidencia vigente en `matches`; -1 si no hay. */
  index = $state(-1);
  private run = 0;

  get current(): number | null {
    return this.index >= 0 ? (this.matches[this.index] ?? null) : null;
  }

  get total(): number {
    return this.matches.length;
  }

  /** Abre o cierra la búsqueda; al cerrar se limpia. */
  toggle(): void {
    if (this.open) this.close();
    else this.open = true;
  }

  close(): void {
    this.open = false;
    this.reset();
  }

  reset(): void {
    this.run += 1;
    this.query = '';
    this.matches = [];
    this.index = -1;
    this.loading = false;
    this.error = null;
  }

  /**
   * Busca en la sesión. Las respuestas de búsquedas anteriores a la última se descartan.
   *
   * @param ipc cliente.
   * @param session sesión.
   * @param query texto; vacío limpia.
   * @param local entradas cargadas, para el respaldo si el servicio falla.
   */
  async search(ipc: IpcClient, session: string, query: string, local: readonly ChatEntry[]): Promise<void> {
    this.query = query;
    const mine = ++this.run;
    if (!query.trim()) {
      this.matches = [];
      this.index = -1;
      this.loading = false;
      this.error = null;
      return;
    }
    this.loading = true;
    let found: ChatEntry[];
    try {
      found = (await ipc.call('session_search', { session, query: query.trim() })).entries;
      this.error = null;
    } catch (e) {
      found = localSearch(local, query);
      this.error = `Búsqueda local (${toIpcError(e).message})`;
    }
    if (mine !== this.run) return;
    this.matches = [...found].map((m) => m.sequence).sort((a, b) => a - b).slice(-MAX_MATCHES);
    this.index = this.matches.length - 1;
    this.loading = false;
  }

  /** Va a la coincidencia anterior (más antigua); da la vuelta al llegar al principio. */
  older(): void {
    if (this.total > 0) this.index = (this.index - 1 + this.total) % this.total;
  }

  /** Va a la siguiente (más reciente); da la vuelta al llegar al final. */
  newer(): void {
    if (this.total > 0) this.index = (this.index + 1) % this.total;
  }
}

export const search = new SearchStore();

/**
 * Resalta las apariciones de `query` dentro de `root` con la API de resaltado de CSS (no altera el DOM).
 *
 * @param root contenedor de la fila.
 * @param query texto buscado.
 * @returns cuántas apariciones se resaltaron (0 si el navegador no soporta la API).
 */
export function highlightIn(root: HTMLElement, query: string): number {
  const registry = (globalThis.CSS as unknown as { highlights?: Map<string, unknown> } | undefined)?.highlights;
  const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight;
  if (!registry || !HighlightCtor) return 0;
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (const [start, end] of occurrences(node.textContent ?? '', query)) {
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      ranges.push(range);
    }
  }
  if (ranges.length === 0) registry.delete(HIGHLIGHT_NAME);
  else registry.set(HIGHLIGHT_NAME, new HighlightCtor(...ranges));
  return ranges.length;
}

/** Quita el resaltado de la búsqueda. */
export function clearHighlight(): void {
  (globalThis.CSS as unknown as { highlights?: Map<string, unknown> } | undefined)?.highlights?.delete(HIGHLIGHT_NAME);
}
