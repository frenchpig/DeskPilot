import type { Block } from './ast.ts';
import { parseMarkdown } from './parse.ts';

let provider: (source: string) => Block[] = parseMarkdown;

/**
 * Sustituye el conversor de Markdown a AST. En producción, la Fase 3 lo conecta al núcleo
 * (`pulldown-cmark` con caché LRU); mientras tanto rige el parser local de `parse.ts`.
 *
 * @param fn conversor texto → bloques.
 */
export function setMarkdownProvider(fn: (source: string) => Block[]): void {
  provider = fn;
}

/**
 * Convierte texto Markdown en el AST que pintan los componentes.
 *
 * @param source texto Markdown.
 * @returns bloques según el contrato de `ast.ts`.
 */
export function toBlocks(source: string): Block[] {
  return provider(source);
}

type Fetcher = (text: string) => Promise<Block[]>;

/** Textos que ya se enviaron al núcleo; evita volver a convertir el mismo mensaje al hacer scroll. */
const CACHE_MAX = 300;
let remote: Fetcher | null = null;
const cache = new Map<string, Block[]>();
const inflight = new Map<string, Promise<Block[] | null>>();

/**
 * Conecta la conversión del núcleo (`markdown_render`, `pulldown-cmark` con caché LRU). Sin él, `renderMarkdown`
 * devuelve `null` y la UI se queda con el parser local de `parse.ts`.
 *
 * @param fetcher llama al comando del núcleo; `null` lo desconecta.
 */
export function setRemoteMarkdown(fetcher: Fetcher | null): void {
  remote = fetcher;
  cache.clear();
  inflight.clear();
}

/**
 * Convierte un texto con el núcleo. Los fallos devuelven `null` (la UI sigue con el parser local).
 *
 * @param source texto Markdown.
 * @returns bloques del núcleo, o `null` si no hay núcleo conectado o falló.
 */
export function renderMarkdown(source: string): Promise<Block[] | null> {
  if (!remote) return Promise.resolve(null);
  const hit = cache.get(source);
  if (hit) return Promise.resolve(hit);
  let pending = inflight.get(source);
  if (!pending) {
    pending = remote(source)
      .then((blocks) => {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
        cache.set(source, blocks);
        return blocks;
      })
      .catch(() => null)
      .finally(() => inflight.delete(source));
    inflight.set(source, pending);
  }
  return pending;
}
