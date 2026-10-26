/**
 * CONTRATO del AST de Markdown entre el núcleo Tauri (Rust) y la UI.
 *
 * El núcleo (`src-tauri/src/markdown.rs`, `pulldown-cmark`) convierte el texto del servicio en este
 * árbol y lo envía como JSON. La UI nunca recibe HTML ni usa `{@html}`: solo recorre el árbol.
 *
 * Reglas para quien lo emite (Fase 3):
 * - Documento = `Block[]`. Cada nodo es un objeto con la etiqueta `t` (nombres cortos, sin campos vacíos).
 * - `Inline[]` y `Block[]` nunca contienen `null`; los campos opcionales se omiten.
 * - HTML crudo (`Event::Html`, `InlineHtml`) se emite como `{ t: 'text' }` con el texto literal.
 * - `SoftBreak` se emite como `{ t: 'text', v: ' ' }` y `HardBreak` como `{ t: 'br' }`.
 * - Las imágenes se emiten como `{ t: 'img', alt, src }`; la UI no las descarga, solo muestra `alt`.
 * - Los enlaces con esquema distinto de `http`, `https`, `mailto`, ruta (`/`) o ancla (`#`) se emiten
 *   como `text` (la UI vuelve a comprobarlo: ver `isSafeHref`).
 * - Un bloque de código sin cerrar (solo en streaming) lleva `closed: false`; `pulldown-cmark` siempre
 *   emite `closed` omitido (= cerrado).
 * - Las listas "tight" llevan el contenido en línea (`c`); las "loose" o con anidación añaden `sub`.
 * - Límite: el núcleo trunca documentos de más de 1 MiB antes de convertirlos.
 *
 * Versionado: `MD_AST_VERSION` sube si cambia la forma; el núcleo lo envía en `MarkdownDoc.v`.
 */

export const MD_AST_VERSION = 1;

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'del'; c: Inline[] }
  | { t: 'link'; href: string; title?: string; c: Inline[] }
  | { t: 'img'; alt: string; src: string }
  | { t: 'br' };

/** Elemento de lista: contenido en línea más bloques anidados (sublistas, código). */
export interface ListItem {
  c: Inline[];
  /** `true`/`false` si es una casilla de tarea (`- [x]`); omitido si no lo es. */
  task?: boolean;
  sub?: Block[];
}

export type Align = 'left' | 'right' | 'center';

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: 'code'; lang: string; text: string; closed?: boolean }
  | { t: 'list'; ordered: boolean; start?: number; items: ListItem[] }
  | { t: 'table'; head: Inline[][]; align: Align[]; rows: Inline[][][] }
  | { t: 'quote'; c: Block[] }
  | { t: 'hr' };

/** Documento tal como viaja por IPC. */
export interface MarkdownDoc {
  v: typeof MD_AST_VERSION;
  blocks: Block[];
}

const SAFE_HREF = /^(https?:\/\/|\/|#|mailto:)/i;

/**
 * Si un destino de enlace es seguro para abrir desde la UI.
 *
 * @param href destino del enlace.
 * @returns `true` para `http(s)`, `mailto:`, rutas y anclas.
 */
export function isSafeHref(href: string): boolean {
  return SAFE_HREF.test(href.trim());
}

/**
 * Texto plano de un conjunto de nodos en línea (para ids de encabezados, búsqueda e índices).
 *
 * @param nodes nodos en línea.
 * @returns el texto sin formato.
 */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => {
      switch (n.t) {
        case 'text':
        case 'code':
          return n.v;
        case 'img':
          return n.alt;
        case 'br':
          return ' ';
        default:
          return inlineText(n.c);
      }
    })
    .join('');
}

/** Encabezado del documento, para índices y navegación. */
export interface Heading {
  level: number;
  text: string;
  /** Identificador estable y único dentro del documento. */
  id: string;
}

/**
 * Convierte texto en un identificador de ancla (`mi-seccion`).
 *
 * @param text texto del encabezado.
 * @returns identificador en minúsculas, sin tildes ni signos.
 */
export function slugify(text: string): string {
  const slug = text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'seccion';
}

/**
 * Lista los encabezados de primer nivel de bloque (no entra en citas ni listas), con ids únicos.
 *
 * @param blocks documento.
 * @returns encabezados en orden de aparición.
 */
export function outline(blocks: readonly Block[]): Heading[] {
  const seen = new Map<string, number>();
  const out: Heading[] = [];
  for (const b of blocks) {
    if (b.t !== 'h') continue;
    const text = inlineText(b.c);
    const base = slugify(text);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    out.push({ level: b.level, text, id: n === 0 ? base : `${base}-${n}` });
  }
  return out;
}
