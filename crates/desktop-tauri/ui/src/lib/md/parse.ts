/**
 * Markdown mínimo a AST. Sustituye en la maqueta al AST que en producción
 * genera `pulldown-cmark` en Rust; la interfaz es la misma idea: nunca HTML.
 */

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] };

export type Block =
  | { t: 'p'; c: Inline[] }
  | { t: 'h'; level: 1 | 2 | 3 | 4; c: Inline[] }
  | { t: 'code'; lang: string; text: string; closed: boolean }
  | { t: 'list'; ordered: boolean; items: Inline[][] }
  | { t: 'table'; head: Inline[][]; align: ('left' | 'right' | 'center')[]; rows: Inline[][][] }
  | { t: 'quote'; c: Inline[] }
  | { t: 'hr' };

const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
const SAFE_HREF = /^(https?:\/\/|\/|#|mailto:)/;

/**
 * Convierte texto en línea a nodos. Los enlaces con esquema no permitido pasan a texto.
 *
 * @param src texto con `**`, `*`, `` ` `` y `[a](b)`.
 * @returns nodos en línea.
 */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of src.matchAll(INLINE_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: 'text', v: src.slice(last, at) });
    const [tok] = m;
    if (m[1]) out.push({ t: 'code', v: tok.slice(1, -1) });
    else if (m[2]) out.push({ t: 'strong', c: parseInline(tok.slice(2, -2)) });
    else if (m[3]) out.push({ t: 'em', c: parseInline(tok.slice(1, -1)) });
    else {
      const close = tok.indexOf('](');
      const label = tok.slice(1, close);
      const href = tok.slice(close + 2, -1);
      out.push(SAFE_HREF.test(href) ? { t: 'link', href, c: parseInline(label) } : { t: 'text', v: label });
    }
    last = at + tok.length;
  }
  if (last < src.length) out.push({ t: 'text', v: src.slice(last) });
  return out;
}

function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
}

function alignOf(cell: string): 'left' | 'right' | 'center' {
  const l = cell.startsWith(':');
  const r = cell.endsWith(':');
  return l && r ? 'center' : r ? 'right' : 'left';
}

const isTableSep = (line: string | undefined): boolean => !!line && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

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
    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      const closed = i < lines.length;
      blocks.push({ t: 'code', lang: fence[1], text: body.join('\n'), closed });
      i++;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) { blocks.push({ t: 'h', level: heading[1].length as 1 | 2 | 3 | 4, c: parseInline(heading[2]) }); i++; continue; }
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
    const li = /^\s*(?:([-*])|(\d+)\.)\s+/.exec(line);
    if (li) {
      const ordered = !!li[2];
      const items: Inline[][] = [];
      while (i < lines.length) {
        const m = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push(parseInline(m[1]));
        i++;
      }
      blocks.push({ t: 'list', ordered, items });
      continue;
    }
    if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) body.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ t: 'quote', c: parseInline(body.join(' ')) });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(```|#{1,4}\s|>|\s*(?:[-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++]);
    blocks.push({ t: 'p', c: parseInline(para.join(' ')) });
  }
  return blocks;
}
