/**
 * Markdown mínimo a AST (contrato en `ast.ts`). En producción esto lo hace `pulldown-cmark` en Rust;
 * aquí sirve a las maquetas, a los mocks y a las pruebas, y es la referencia ejecutable del contrato.
 */
import { isSafeHref, type Align, type Block, type Inline, type ListItem } from './ast.ts';

export type { Block, Inline } from './ast.ts';

const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(~~[^~\n]+~~)|(\*[^*\n]+\*)|(!\[[^\]\n]*\]\([^)\s]+\))|(\[[^\]\n]+\]\([^)\s]+\))/g;

/**
 * Convierte texto en línea a nodos. Los enlaces con esquema no permitido pasan a texto.
 *
 * @param src texto con `**`, `*`, `~~`, `` ` ``, `[a](b)` y `![a](b)`.
 * @returns nodos en línea.
 */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: 'text', v: src.slice(last, at) });
    const tok = m[0];
    if (m[1]) out.push({ t: 'code', v: tok.slice(1, -1) });
    else if (m[2]) out.push({ t: 'strong', c: parseInline(tok.slice(2, -2)) });
    else if (m[3]) out.push({ t: 'del', c: parseInline(tok.slice(2, -2)) });
    else if (m[4]) out.push({ t: 'em', c: parseInline(tok.slice(1, -1)) });
    else if (m[5]) {
      const close = tok.indexOf('](');
      out.push({ t: 'img', alt: tok.slice(2, close), src: tok.slice(close + 2, -1) });
    } else {
      const close = tok.indexOf('](');
      const label = tok.slice(1, close);
      const href = tok.slice(close + 2, -1);
      out.push(isSafeHref(href) ? { t: 'link', href, c: parseInline(label) } : { t: 'text', v: label });
    }
    last = at + tok.length;
  }
  if (last < src.length) out.push({ t: 'text', v: src.slice(last) });
  return out;
}

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function alignOf(cell: string): Align {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':');
  return l && r ? 'center' : r ? 'right' : 'left';
}

const isTableSep = (line: string | undefined): boolean => !!line && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const LIST_ITEM = /^(\s*)(?:([-*+])|(\d+)\.)\s+(.*)$/;
const BLOCK_START = /^(```|#{1,6}\s|>|\s*(?:[-*+]|\d+\.)\s)/;

/** Lee una lista a partir de `lines[start]`; devuelve el bloque y la línea siguiente. */
function parseList(lines: string[], start: number): [Block, number] {
  const first = LIST_ITEM.exec(lines[start]) as RegExpExecArray;
  const indent = first[1].length;
  const ordered = first[3] !== undefined;
  const items: ListItem[] = [];
  let i = start;
  while (i < lines.length) {
    const m = LIST_ITEM.exec(lines[i]);
    if (!m || m[1].length !== indent || (m[3] !== undefined) !== ordered) break;
    let text = m[4];
    let task: boolean | undefined;
    const box = /^\[( |x|X)\]\s+/.exec(text);
    if (box) {
      task = box[1] !== ' ';
      text = text.slice(box[0].length);
    }
    const nested: string[] = [];
    i++;
    while (i < lines.length && lines[i].trim() && (/^\s*/.exec(lines[i]) as RegExpExecArray)[0].length > indent) {
      nested.push(lines[i].slice(indent + 2));
      i++;
    }
    const item: ListItem = { c: parseInline(text) };
    if (task !== undefined) item.task = task;
    if (nested.length) item.sub = parseMarkdown(nested.join('\n'));
    items.push(item);
  }
  const block: Block = { t: 'list', ordered, items };
  if (ordered && Number(first[3]) !== 1) block.start = Number(first[3]);
  return [block, i];
}

/**
 * Parsea un documento Markdown. Un bloque de código sin cerrar queda `closed: false`
 * (útil en streaming: no se resalta hasta cerrarse).
 *
 * @param src texto Markdown.
 * @returns bloques.
 */
export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^```([\w+-]*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      const block: Block = { t: 'code', lang: fence[1], text: body.join('\n') };
      if (i >= lines.length) block.closed = false;
      blocks.push(block);
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) { blocks.push({ t: 'h', level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6, c: parseInline(heading[2]) }); i++; continue; }
    if (/^-{3,}\s*$/.test(line)) { blocks.push({ t: 'hr' }); i++; continue; }
    if (line.includes('|') && isTableSep(lines[i + 1])) {
      const head = splitRow(line).map(parseInline);
      const align = splitRow(lines[i + 1]).map(alignOf);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]).map(parseInline));
      blocks.push({ t: 'table', head, align, rows });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const [block, next] = parseList(lines, i);
      blocks.push(block);
      i = next;
      continue;
    }
    if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ t: 'quote', c: parseMarkdown(body.join('\n')) });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !(para.length > 0 && BLOCK_START.test(lines[i]))) para.push(lines[i++]);
    blocks.push({ t: 'p', c: parseInline(para.join(' ')) });
  }
  return blocks;
}
