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
